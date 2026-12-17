const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder,
} = require("discord.js");
const confessionStore = require("../services/confessionStore");

const BUTTON_ID = confessionStore.CONFESSION_BUTTON_ID;
const MODAL_ID = confessionStore.CONFESSION_MODAL_ID;

module.exports = (client) => {
  client.on("interactionCreate", async (interaction) => {
    try {
      if (interaction.isButton()) {
        if (interaction.customId === BUTTON_ID) {
          await handleConfessButton(interaction);
        } else if (interaction.customId === confessionStore.CONFESSION_REPLY_PANEL_ID) {
          await handleReplyButton(interaction, true);
        } else if (interaction.customId.startsWith("confess_reply_btn_")) {
          await handleReplyButton(interaction, false);
        }
      } else if (interaction.isModalSubmit()) {
        if (interaction.customId === MODAL_ID) {
          await handleConfessModal(client, interaction);
        } else if (interaction.customId === "confess_reply_panel_modal") {
          await handlePanelReplyModalSubmit(interaction);
        } else if (interaction.customId.startsWith("confess_reply_modal_")) {
          await handleReplyModalSubmit(client, interaction);
        }
      }
    } catch (err) {
      console.error("❌ [CONFESSION_INTERACTIONS]:", err);
      const errorMessage = "❌ The confession could not be posted. Please try again later.";
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(errorMessage);
        } else if (interaction.isRepliable?.()) {
          await interaction.reply({ content: errorMessage, ephemeral: true });
        }
      } catch (replyError) {
        console.error("❌ [CONFESSION_INTERACTIONS] Failed to report interaction error:", replyError);
      }
    }
  });
};

async function handleConfessButton(interaction) {
  if (!interaction.guildId) {
    return interaction.reply({ content: "❌ Server only.", ephemeral: true });
  }

  // Check ban status
  if (await confessionStore.isUserBanned(interaction.guildId, interaction.user.id)) {
    return interaction.reply({
      content: "❌ You are banned from creating confessions in this server.",
      ephemeral: true,
    });
  }

  const config = await confessionStore.getConfessionConfig(interaction.guildId);
  if (!config.confessionChannel) {
    return interaction.reply({
      content: "❌ Confessions are not set up on this server yet.",
      ephemeral: true,
    });
  }

  const modal = new ModalBuilder()
    .setCustomId(MODAL_ID)
    .setTitle("Anonymous Confession")
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("confession_text")
          .setLabel("Your confession (stays anonymous)")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(confessionStore.MAX_TEXT_LENGTH)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("confession_media_url")
          .setLabel("Optional media URL")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("confession_color")
          .setLabel("Optional color (#RRGGBB)")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      )
    );

  return interaction.showModal(modal);
}

async function handleConfessModal(client, interaction) {
  const guild = interaction.guild;
  if (!guild) return;

  if (await confessionStore.isUserBanned(guild.id, interaction.user.id)) {
    return interaction.reply({
      content: "❌ You are banned from creating confessions.",
      ephemeral: true,
    });
  }

  const text = interaction.fields.getTextInputValue("confession_text").trim();
  const mediaUrl = interaction.fields.getTextInputValue("confession_media_url").trim();
  const color = confessionStore.normalizeConfessionColor(
    interaction.fields.getTextInputValue("confession_color"),
  );
  let imageAttachment = null;

  if (mediaUrl) {
    imageAttachment = createMediaAttachment(mediaUrl);
    if (!imageAttachment) {
      return interaction.reply({ content: "❌ The media URL is invalid.", ephemeral: true });
    }
  }

  if (!text && !imageAttachment) {
    return interaction.reply({ content: "❌ Add confession text or an image URL.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });

  const number = await confessionStore.allocateConfessionNumber(guild.id);
  const posted = await confessionStore.postConfession(client, guild, {
    number,
    text,
    authorId: interaction.user.id,
    imageAttachment,
    color,
  });

  if (!posted.success) return interaction.editReply(`❌ ${posted.error}`);

  await confessionStore.sendConfessionLog(client, guild, {
    number,
    text,
    authorId: interaction.user.id,
    imageUrl: posted.imageUrl || null,
    imageName: posted.imageName || null,
    attachments: imageAttachment ? [imageAttachment] : [],
  });

  return interaction.deleteReply();
}

async function handleReplyButton(interaction, isPanel) {
  const number = interaction.customId.replace("confess_reply_btn_", "");
  const modal = createReplyModal(
    isPanel ? "confess_reply_panel_modal" : `confess_reply_modal_${number}`,
    isPanel ? "Reply to this message" : `Reply to Confession #${number}`,
  );

  return interaction.showModal(modal);
}

function createReplyModal(customId, title) {
  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title)
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reply_text")
          .setLabel("Your anonymous reply")
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1000)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reply_media_url")
          .setLabel("Optional media URL")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId("reply_color")
          .setLabel("Optional color (#RRGGBB)")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
      )
    );

}

async function handlePanelReplyModalSubmit(interaction) {
  const text = interaction.fields.getTextInputValue("reply_text").trim();
  const mediaUrl = interaction.fields.getTextInputValue("reply_media_url").trim();
  const color = confessionStore.normalizeConfessionColor(
    interaction.fields.getTextInputValue("reply_color"),
  );
  const imageAttachment = mediaUrl ? createMediaAttachment(mediaUrl) : null;

  if (mediaUrl && !imageAttachment) {
    return interaction.reply({ content: "❌ The media URL is invalid.", ephemeral: true });
  }
  if (!text && !imageAttachment) {
    return interaction.reply({ content: "❌ Add reply text or an image URL.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });
  let thread = interaction.message.thread;
  if (!thread) {
    thread = await interaction.message.startThread({
      name: "💬 Confession Replies",
      autoArchiveDuration: 1440,
    });
  }

  let imageFile = null;
  if (imageAttachment) {
    try {
      imageFile = await confessionStore.downloadFileAttachment(
        imageAttachment,
        "confession-panel-reply.png",
      );
    } catch (err) {
      return interaction.editReply(`❌ Failed to capture the reply image: ${err.message}`);
    }
  }

  const replyEmbed = confessionStore.buildConfessionEmbed(
    "Reply",
    text,
    imageFile && imageFile.contentType.startsWith("image/") ? `attachment://${imageFile.name}` : null,
    color,
  ).setAuthor({ name: "👤 Anonymous Reply" });

  await thread.send({
    embeds: [replyEmbed],
    ...(imageFile
      ? { files: [new AttachmentBuilder(imageFile.buffer, { name: imageFile.name })] }
      : {}),
  });
  return interaction.deleteReply();
}

async function handleReplyModalSubmit(client, interaction) {
  const number = parseInt(interaction.customId.replace("confess_reply_modal_", ""), 10);
  const text = interaction.fields.getTextInputValue("reply_text").trim();
  const mediaUrl = interaction.fields.getTextInputValue("reply_media_url").trim();
  const color = confessionStore.normalizeConfessionColor(
    interaction.fields.getTextInputValue("reply_color"),
  );
  const guild = interaction.guild;
  const imageAttachment = mediaUrl ? createMediaAttachment(mediaUrl) : null;

  if (mediaUrl && !imageAttachment) {
    return interaction.reply({ content: "❌ The media URL is invalid.", ephemeral: true });
  }
  if (!text && !imageAttachment) {
    return interaction.reply({ content: "❌ Add reply text or an image URL.", ephemeral: true });
  }

  await interaction.deferReply({ ephemeral: true });

  const record = await confessionStore.getConfessionRecord(guild.id, number);
  if (!record) return interaction.editReply("❌ Confession record not found.");

  const channel = await guild.channels.fetch(record.channelId).catch(() => null);
  if (!channel) return interaction.editReply("❌ Channel not found.");

  const parentMsg = await channel.messages.fetch(record.messageId).catch(() => null);
  if (!parentMsg) return interaction.editReply("❌ Confession message not found.");

  // Get or create thread on the confession message
  let thread = parentMsg.thread;
  if (!thread) {
    thread = await parentMsg.startThread({
      name: `💬 Confession #${number} Discussion`,
      autoArchiveDuration: 1440,
    });
  }

  const replyNumber = await confessionStore.allocateConfessionReplyNumber(guild.id, number);
  let imageFile = null;
  if (imageAttachment) {
    try {
      imageFile = await confessionStore.downloadFileAttachment(
        imageAttachment,
        `confession-${number}-reply-${replyNumber}.png`,
      );
    } catch (err) {
      return interaction.editReply(`❌ Failed to capture the reply image: ${err.message}`);
    }
  }

  // Identity Check: Is user the original author?
  const isOP = interaction.user.id === record.authorId;
  const authorTag = isOP ? "👤 Anonymous (Original Author)" : "👤 Anonymous Reply";
  const embedColor = isOP ? 0x9b59b6 : 0x7289da;

  const replyEmbed = confessionStore.buildConfessionEmbed(
    `${number} Reply #${replyNumber}`,
    text,
    imageFile && imageFile.contentType.startsWith("image/") ? `attachment://${imageFile.name}` : null,
    color,
  )
    .setAuthor({ name: authorTag })
    .setColor(embedColor);

  await thread.send({
    embeds: [replyEmbed],
    ...(imageFile
      ? { files: [new AttachmentBuilder(imageFile.buffer, { name: imageFile.name })] }
      : {}),
  });

  return interaction.deleteReply();
}

function createMediaAttachment(mediaUrl) {
  try {
    const parsedUrl = new URL(mediaUrl);
    if (!/^https?:$/.test(parsedUrl.protocol)) return null;
    const name = decodeURIComponent(parsedUrl.pathname.split("/").pop() || "confession-file");
    return { url: mediaUrl, name, size: 0 };
  } catch {
    return null;
  }
}
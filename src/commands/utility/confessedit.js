const { PermissionFlagsBits, AttachmentBuilder } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "confessedit",
  description:
    "Edit one of your anonymous confessions by its number.",
  category: "utility",
  options: [
    {
      name: "number",
      description: "The confession number (e.g. 3).",
      type: 4, // INTEGER
      required: true,
    },
    {
      name: "message",
      description: "The new confession text.",
      type: 3, // STRING
      required: true,
    },
    {
      name: "image",
      description: "Optional replacement image.",
      type: 11, // ATTACHMENT
      required: false,
    },
  ],
  async execute(context, args, client) {
    const isSlash = !context.author;
    const guild = context.guild;
    const user = isSlash ? context.user : context.author;

    let number = null;
    let newText = "";
    let newImage = null;

    if (isSlash) {
      number = context.options.getInteger("number");
      newText = (context.options.getString("message") || "").trim();
      newImage = context.options.getAttachment("image") || null;
    } else {
      if (args[0] && /^\d+$/.test(args[0])) number = parseInt(args[0], 10);
      newText = args.slice(1).join(" ").trim();
      newImage = context.attachments?.first() || null;
    }

    const replyMsg = (msg) => {
      if (!isSlash) return context.reply(msg);
      // Handles both pre-defer (reply) and post-defer (editReply) slash states
      return context.deferred || context.replied
        ? context.editReply(msg)
        : context.reply({ content: msg, ephemeral: true });
    };

    if (!Number.isInteger(number) || number <= 0) {
      return replyMsg(
        "❌ You must provide a valid confession number (e.g. `a!confessedit 3 My new text`).",
      );
    }
    if (!newText) {
      return replyMsg("❌ You must provide the new confession text.");
    }
    if (newText.length > confessionStore.MAX_TEXT_LENGTH) {
      return replyMsg(
        `❌ The new confession text is too long (${newText.length}/${confessionStore.MAX_TEXT_LENGTH} characters).`,
      );
    }

    const imageError = confessionStore.validateImageAttachment(newImage);
    if (imageError) return replyMsg(`❌ ${imageError}`);

    // 🔐 Ownership: author of the confession, or staff with Manage Messages
    const perms = isSlash
      ? context.memberPermissions
      : context.member?.permissions;
    const isStaff = !!perms?.has(PermissionFlagsBits.ManageMessages);

    // Slash interactions expire after 3s — defer before any slow RTDB/discord work
    if (isSlash) await context.deferReply({ ephemeral: true });

    const record = await confessionStore.getConfessionRecord(guild.id, number);
    if (!record) {
      return replyMsg(
        `❌ No confession with number **#${number}** exists on this server.`,
      );
    }
    if (record.authorId !== user.id && !isStaff) {
      return replyMsg("❌ You can only edit your own confessions.");
    }

    // 📌 Locate the posted confession message
    const channel = await guild.channels
      .fetch(record.channelId)
      .catch(() => null);
    if (!channel || !channel.isTextBased()) {
      return replyMsg(
        "❌ The confession channel for this confession no longer exists.",
      );
    }
    const oldMessage = await channel.messages
      .fetch(record.messageId)
      .catch(() => null);
    if (!oldMessage) {
      return replyMsg(
        "❌ The original confession message could not be found (it may have been deleted).",
      );
    }

    // 🖼️ Resolve image: new upload > original attachment > existing embed image
    const embed = confessionStore.buildConfessionEmbed(number, newText, null, record.color);
    let imageUrl = null;
    let imageName = null;

    const oldAttachment = oldMessage.attachments?.first?.() || null;
    const oldEmbedUrl = oldMessage.embeds?.[0]?.image?.url || null;

    if (newImage) {
      const fileName = newImage.name || "confession.png";
      embed.setImage(newImage.url);
      imageUrl = newImage.url;
      imageName = fileName;
    } else if (
      oldAttachment &&
      confessionStore.isImageAttachment(oldAttachment)
    ) {
      const fileName = oldAttachment.name || "confession.png";
      embed.setImage(oldAttachment.url);
      imageUrl = oldAttachment.url;
      imageName = fileName;
    } else if (oldEmbedUrl) {
      imageUrl = oldEmbedUrl;
      imageName = record.imageName || `confession-${number}.png`;
    }

    let imageFile = null;
    if (imageUrl) {
      try {
        imageFile = await confessionStore.downloadImageAttachment(
          { url: imageUrl, name: imageName },
          `confession-${number}.png`,
        );
      } catch (err) {
        return replyMsg(`❌ Failed to capture the image: ${err.message}`);
      }
      imageName = imageFile.name;
      embed.setImage(`attachment://${imageName}`);
    }

    const edited = await oldMessage
      .edit({
        embeds: [embed],
        ...(imageFile
          ? { files: [new AttachmentBuilder(imageFile.buffer, { name: imageFile.name })] }
          : { files: [] }),
      })
      .catch(() => null);

    if (!edited) {
      return replyMsg(
        "❌ Failed to edit the confession message. Check my permissions in the confession channel.",
      );
    }

    await confessionStore.updateConfessionRecord(guild.id, number, {
      text: newText,
      imageUrl,
      imageName,
      color: record.color ?? null,
      hasImage: !!imageUrl,
    });

    const who = record.authorId === user.id ? "" : " (staff edit)";
    return replyMsg(`✅ Confession **#${number}** was updated${who}.`);
  },
};

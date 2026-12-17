const { PermissionFlagsBits, AttachmentBuilder } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "confessrecover",
  description: "Recover a soft-deleted confession's original content.",
  category: "utility",
  options: [
    {
      name: "number",
      description: "The confession number.",
      type: 4,
      required: true,
    },
  ],
  async execute(context, args) {
    const isSlash = !context.author;
    const guild = context.guild;
    const user = isSlash ? context.user : context.author;

    let number = isSlash ? context.options.getInteger("number") : parseInt(args[0], 10);
    const replyMsg = (msg) => (isSlash ? context.editReply(msg) : context.reply(msg));

    if (isSlash) await context.deferReply({ ephemeral: true });

    const record = await confessionStore.getConfessionRecord(guild.id, number);
    if (!record || !record.isDeleted) {
      return replyMsg(`❌ Confession **#${number}** is not soft-deleted or does not exist.`);
    }

    const perms = isSlash ? context.memberPermissions : context.member?.permissions;
    const isStaff = !!perms?.has(PermissionFlagsBits.ManageMessages);

    if (record.authorId !== user.id && !isStaff) {
      return replyMsg("❌ You can only recover your own confessions.");
    }

    const channel = await guild.channels.fetch(record.channelId).catch(() => null);
    const targetMsg = channel ? await channel.messages.fetch(record.messageId).catch(() => null) : null;

    if (!targetMsg) return replyMsg("❌ Original message lost.");

    const restoredEmbed = confessionStore.buildConfessionEmbed(
      number,
      record.text,
      null,
      record.color,
    );
    let imageFile = null;
    if (record.imageUrl) {
      try {
        imageFile = await confessionStore.downloadImageAttachment(
          { url: record.imageUrl, name: record.imageName },
          `confession-${number}.png`,
        );
      } catch (err) {
        return replyMsg(`❌ Failed to capture the image: ${err.message}`);
      }
      restoredEmbed.setImage(`attachment://${imageFile.name}`);
    }
    await targetMsg.edit({
      embeds: [restoredEmbed],
      ...(imageFile
        ? {
            files: [new AttachmentBuilder(imageFile.buffer, { name: imageFile.name })],
          }
        : { files: [] }),
    });

    await confessionStore.updateConfessionRecord(guild.id, number, {
      isDeleted: false,
    });

    return replyMsg(`♻️ Confession **#${number}** content has been restored.`);
  },
};
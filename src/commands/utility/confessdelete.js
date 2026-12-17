const { PermissionFlagsBits, EmbedBuilder } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "confessdelete",
  description: "Remove the content of a confession without deleting the message.",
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
    const replyMsg = (msg) =>
      isSlash ? context.editReply(msg) : context.reply(msg);

    if (isSlash) await context.deferReply({ ephemeral: true });

    const record = await confessionStore.getConfessionRecord(guild.id, number);
    if (!record) return replyMsg(`❌ No confession found for **#${number}**.`);

    const perms = isSlash ? context.memberPermissions : context.member?.permissions;
    const isStaff = !!perms?.has(PermissionFlagsBits.ManageMessages);

    if (record.authorId !== user.id && !isStaff) {
      return replyMsg("❌ You can only delete your own confessions.");
    }

    const channel = await guild.channels.fetch(record.channelId).catch(() => null);
    const targetMsg = channel ? await channel.messages.fetch(record.messageId).catch(() => null) : null;

    if (targetMsg) {
      const deletedEmbed = new EmbedBuilder()
        .setTitle(`🕊️ Confession #${number}`)
        .setDescription("*[This confession content has been removed by the author or staff]*")
        .setColor(0x2f3136)
        .setFooter({ text: "Content Deleted" });

      await targetMsg.edit({ embeds: [deletedEmbed], files: [] }).catch(() => {});
    }

    // Save state for recovery
    await confessionStore.updateConfessionRecord(guild.id, number, {
      isDeleted: true,
      deletedAt: Date.now(),
      deletedBy: user.id,
    });

    return replyMsg(`🗑️ Confession **#${number}** content has been cleared.`);
  },
};
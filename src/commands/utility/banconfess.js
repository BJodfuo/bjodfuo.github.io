const { PermissionFlagsBits } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "banconfess",
  description: "Ban a user from confessing by using their confession message ID or number.",
  category: "moderation",
  options: [
    {
      name: "target",
      description: "The Confession Message ID or Confession Number.",
      type: 3,
      required: true,
    },
    {
      name: "reason",
      description: "Reason for the ban.",
      type: 3,
      required: false,
    },
  ],
  async execute(context, args) {
    const isSlash = !context.author;
    const guild = context.guild;
    const perms = isSlash ? context.memberPermissions : context.member?.permissions;

    if (!perms?.has(PermissionFlagsBits.ManageMessages)) {
      const msg = "❌ You need `Manage Messages` to ban users from confessing.";
      return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
    }

    const targetInput = isSlash ? context.options.getString("target") : args[0];
    const reason = isSlash ? context.options.getString("reason") : args.slice(1).join(" ") || "No reason given";

    if (isSlash) await context.deferReply({ ephemeral: true });

    let record = null;
    if (/^\d+$/.test(targetInput)) {
      // Check a safe confession number first, then preserve the exact message ID string.
      const number = Number(targetInput);
      if (Number.isSafeInteger(number)) {
        record = await confessionStore.getConfessionRecord(guild.id, number);
      }
      if (!record) {
        record = await confessionStore.findRecordByMessageId(guild.id, targetInput);
      }
    }

    if (!record) {
      const err = `❌ Could not resolve confession with ID/Number \`${targetInput}\`.`;
      return isSlash ? context.editReply(err) : context.reply(err);
    }

    await confessionStore.banUser(guild.id, record.authorId, reason);

    const confirm = `🔨 The author of Confession **#${record.number}** has been banned from submitting confessions.`;
    return isSlash ? context.editReply(confirm) : context.reply(confirm);
  },
};
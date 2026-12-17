const { PermissionFlagsBits } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "unbanconfess",
  slash: true,
  description: "Unban a user from submitting confessions by User ID.",
  category: "moderation",
  options: [
    {
      name: "userid",
      description: "The Discord User ID to unban.",
      type: 3,
      required: true,
    },
  ],
  async execute(context, args) {
    const isSlash = !context.author;
    const guild = context.guild;
    const perms = isSlash ? context.memberPermissions : context.member?.permissions;

    if (!guild) {
      return isSlash
        ? context.reply({ content: "❌ This command can only be used in a server.", ephemeral: true })
        : context.reply("❌ This command can only be used in a server.");
    }

    if (!perms?.has(PermissionFlagsBits.ManageMessages)) {
      const msg = "❌ You need `Manage Messages` permission.";
      return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
    }

    const rawUserId = isSlash
      ? context.options.getString("userid") || context.options.getString("user")
      : args[0];
    const userId = normalizeUserId(rawUserId);
    if (!userId) {
      const msg = "❌ Provide a valid Discord user ID or user mention.";
      return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
    }

    if (isSlash) await context.deferReply({ ephemeral: true });

    try {
      await confessionStore.unbanUser(guild.id, userId);
    } catch (err) {
      console.error(`❌ [UNBAN_CONFESS]: Failed to unban ${userId}:`, err);
      const msg = "❌ I could not update the confession ban. Please try again later.";
      return isSlash ? context.editReply(msg) : context.reply(msg);
    }

    const confirm = `✅ User \`${userId}\` has been unbanned from submitting confessions.`;
    return isSlash ? context.editReply(confirm) : context.reply(confirm);
  },
};

function normalizeUserId(value) {
  const match = /^(?:<@!?)(\d+)>$/.exec(String(value || "").trim()) || /^(\d+)$/.exec(String(value || "").trim());
  return match ? match[1] : null;
}
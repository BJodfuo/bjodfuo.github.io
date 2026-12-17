const { PermissionFlagsBits } = require("discord.js");
const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "reply",
  slash: true,
  description: "Post an anonymous confession reply in the current thread.",
  category: "utility",
  options: [
    { name: "color", description: "Optional hex color, such as #ff0000.", type: 3, required: false },
    { name: "message", description: "Your anonymous reply text.", type: 3, required: false },
    { name: "image", description: "Optional image attachment.", type: 11, required: false },
    { name: "file", description: "Optional audio, video, document, or other file.", type: 11, required: false },
  ],
  async execute(context, args) {
    const isSlash = !context.author;
    const thread = context.channel;
    const user = isSlash ? context.user : context.author;
    const perms = isSlash ? context.memberPermissions : context.member?.permissions;

    if (!thread?.isThread?.()) {
      const error = "❌ This command can only be used inside a confession thread.";
      return isSlash ? context.reply({ content: error, ephemeral: true }) : context.reply(error);
    }

    let text = "";
    let color = null;
    let attachments = [];
    if (isSlash) {
      text = (context.options.getString("message") || "").trim();
      color = confessionStore.normalizeConfessionColor(context.options.getString("color"));
      attachments = [
        context.options.getAttachment("image"),
        context.options.getAttachment("file"),
      ].filter(Boolean);
    } else {
      color = confessionStore.normalizeConfessionColor(args[0]);
      if (color !== null) args = args.slice(1);
      text = args.join(" ").trim();
      attachments = Array.from(context.attachments?.values?.() || []);
    }

    if (!text && !attachments.length) {
      const error = "❌ Add reply text or attach at least one file.";
      return isSlash ? context.reply({ content: error, ephemeral: true }) : context.reply(error);
    }
    if (text.length > confessionStore.MAX_TEXT_LENGTH) {
      const error = `❌ Your reply is too long (${text.length}/${confessionStore.MAX_TEXT_LENGTH} characters).`;
      return isSlash ? context.reply({ content: error, ephemeral: true }) : context.reply(error);
    }

    if (isSlash) await context.deferReply({ ephemeral: true });
    if (!isSlash && context.deletable) await context.delete().catch(() => {});

    try {
      await confessionStore.postConfessionReply(thread, { text, color, attachments });
      if (isSlash) await context.deleteReply();
    } catch (error) {
      const message = `❌ Failed to post the reply: ${error.message}`;
      return isSlash ? context.editReply(message) : thread.send(message);
    }
  },
};
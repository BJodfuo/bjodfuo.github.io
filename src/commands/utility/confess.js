const confessionStore = require("../../services/confessionStore");

module.exports = {
  name: "confess",
  slash: true,
  description:
    "Submit an anonymous confession to this server (optionally attach an image).",
  category: "utility",
  options: [
    {
      name: "color",
      description: "Optional hex color, such as #ff0000.",
      type: 3, // STRING
      required: false,
    },
    {
      name: "message",
      description: "Your confession text (posted anonymously).",
      type: 3, // STRING
      required: false,
    },
    {
      name: "image",
      description: "Optional image to attach to the confession.",
      type: 11, // ATTACHMENT
      required: false,
    },
    {
      name: "file",
      description: "Optional audio, video, document, or other file.",
      type: 11, // ATTACHMENT
      required: false,
    },
  ],
  async execute(context, args, client) {
    const isSlash = !context.author;
    const guild = context.guild;
    const user = isSlash ? context.user : context.author;
    const failSilently = async (message) => {
      if (!isSlash) {
        if (context.deletable) await context.delete().catch(() => {});
        return;
      }
      return context.reply({ content: message, ephemeral: true });
    };

    if (await confessionStore.isUserBanned(guild.id, user.id)) {
      const err = "❌ You are banned from creating confessions in this server.";
      return failSilently(err);
    }

    let text = "";
    let imageAttachment = null;
    let attachments = [];
    let color = null;

    if (isSlash) {
      text = (context.options.getString("message") || "").trim();
      imageAttachment = context.options.getAttachment("image") || null;
      const fileAttachment = context.options.getAttachment("file") || null;
      attachments = [imageAttachment, fileAttachment].filter(Boolean);
      color = confessionStore.normalizeConfessionColor(context.options.getString("color"));
    } else {
      const parsedColor = confessionStore.normalizeConfessionColor(args[0]);
      if (parsedColor !== null) {
        color = parsedColor;
        args = args.slice(1);
      }
      text = args.join(" ").trim();
      imageAttachment = context.attachments?.first() || null;
      attachments = Array.from(context.attachments?.values?.() || []);
    }

    if (!text && !attachments.length) {
      const usage =
        "`a!confess <message>` — optionally attach an image, or use the 🕊️ button in the confession channel.";
      const err = `❌ You must include a message. Usage: ${usage}`;
      return failSilently(err);
    }

    if (text.length > confessionStore.MAX_TEXT_LENGTH) {
      const err = `❌ Your confession is too long (${text.length}/${confessionStore.MAX_TEXT_LENGTH} characters).`;
      return failSilently(err);
    }

    if (isSlash) await context.deferReply({ ephemeral: true });

    // #️⃣ Reserve the next per-server confession number
    let number;
    try {
      number = await confessionStore.allocateConfessionNumber(guild.id);
    } catch (err) {
      const msg = `❌ Failed to allocate a confession number: ${err.message}`;
      if (!isSlash) return failSilently(msg);
      return context.editReply(msg);
    }

    const posted = await confessionStore.postConfession(client, guild, {
      number,
      text,
      authorId: user.id,
      imageAttachment,
      attachments,
      color,
    });

    if (!posted.success) {
      if (!isSlash) return failSilently(posted.error);
      return context.editReply(`❌ ${posted.error}`);
    }

    if (!isSlash && context.deletable) await context.delete().catch(() => {});

    // 🕵️ Private staff log (spoilered author)
    await confessionStore.sendConfessionLog(client, guild, {
      number,
      text,
      authorId: user.id,
      imageUrl: posted.imageUrl || null,
      imageName: posted.imageName || null,
      attachments,
    });

    if (isSlash) {
      await context.deleteReply();
    }
  },
};

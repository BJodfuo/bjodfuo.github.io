const system = require('./systemController');
const { AttachmentBuilder, EmbedBuilder } = require('discord.js');

// controllers/discordController.js

exports.getStats = async (req, res, client) => {
    try {
        // 1. Ensure client and client.user are available
        if (!client || !client.isReady()) {
            return res.status(503).json({ 
                error: "Discord client is not ready or re-connecting." 
            });
        }

        // 2. Safely collect basic telemetry
        const ping = client.ws ? Math.round(client.ws.ping) : -1;
        const guildsCount = client.guilds?.cache?.size || 0;
        const totalMembers = client.guilds?.cache?.reduce((acc, g) => acc + (g.memberCount || 0), 0) || 0;

        const guilds = client.guilds.cache.map(g => ({
            id: g.id,
            name: g.name
        }));

        // 3. Aggregate custom Emojis across all guilds
        // Map all accessible emojis with full animation metadata
        const emojis = client.emojis.cache.map(e => ({
            id: e.id,
            name: e.name,
            animated: Boolean(e.animated),
            identifier: e.animated ? `a:${e.name}:${e.id}` : `${e.name}:${e.id}`,
            formatted: e.animated ? `<a:${e.name}:${e.id}>` : `<:${e.name}:${e.id}>`,
            url: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}`
        }));

        // 4. Fetch and aggregate custom Guild Stickers across all guilds
        const stickers = [];
        for (const guild of client.guilds.cache.values()) {
            try {
                // Fetch stickers directly to bypass empty startup cache
                const fetchedStickers = await guild.stickers.fetch();
                fetchedStickers.forEach(s => {
                    stickers.push({
                        id: s.id,
                        name: s.name,
                        format: s.format,
                        url: s.url || `https://cdn.discordapp.com/stickers/${s.id}.${s.format === 4 ? 'gif' : 'png'}`
                    });
                });
            } catch (stickerErr) {
                // Fallback to cache if permission error or rate limited
                guild.stickers?.cache?.forEach(s => {
                    stickers.push({
                        id: s.id,
                        name: s.name,
                        format: s.format,
                        url: s.url || `https://cdn.discordapp.com/stickers/${s.id}.${s.format === 4 ? 'gif' : 'png'}`
                    });
                });
            }
        }

        // 5. Return complete payload to dashboard.js
        return res.json({
            ping,
            tag: client.user.tag,
            guildsCount,
            totalMembers,
            guilds,
            emojis,
            stickers
        });

    } catch (err) {
        console.error("[ERROR] Failed inside getStats controller:", err);
        return res.status(500).json({ error: "Failed to retrieve bot metrics." });
    }
};

exports.getChannels = async (req, res, client) => {
    try {
        const guild = await client.guilds.fetch(req.params.guildId);
        if (!guild) return res.status(404).json({ error: "Guild connection unavailable" });

        const channels = await guild.channels.fetch();
        const textChannels = channels
            .filter(ch => ch && ch.isTextBased() && ch.viewable)
            .map(ch => ({ id: ch.id, name: ch.name }));

        res.json(textChannels);
    } catch (err) {
        res.status(500).json({ error: "Could not retrieve text target channels." });
    }
};

// Unified Transmission Pipeline: Supports Text, Uploaded Files, & Rich Embeds
exports.transmit = async (req, res, client) => {
    const channelId = req.body.channelId || req.body.userId;
    const messageContent = req.body.message || '';
    const replyTo = req.body.replyTo || null;
    let rawEmbed = req.body.embed || null;

    if (!channelId) {
        return res.status(400).json({ success: false, error: "Target destination channel required." });
    }

    try {
        let channel = null;
        try {
            channel = await client.channels.fetch(channelId);
        } catch (chErr) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM();
        }

        if (!channel) {
            return res.status(404).json({ success: false, error: "Target channel/user context unresolved." });
        }

        const payload = {};
        if (messageContent.trim()) payload.content = messageContent;

        // Process File Attachments (Images, Videos, Audio, Docs)
        if (req.files && req.files.length > 0) {
            payload.files = req.files.map(file => new AttachmentBuilder(file.buffer, { name: file.originalname }));
        }

        // Process Embed Payload
        if (rawEmbed) {
            if (typeof rawEmbed === 'string') {
                try { rawEmbed = JSON.parse(rawEmbed); } catch (e) { rawEmbed = null; }
            }
            if (rawEmbed && Object.keys(rawEmbed).length > 0) {
                const embed = new EmbedBuilder();
                if (rawEmbed.title) embed.setTitle(rawEmbed.title);
                if (rawEmbed.description) embed.setDescription(rawEmbed.description);
                if (rawEmbed.color) embed.setColor(rawEmbed.color);
                if (rawEmbed.imageUrl) embed.setImage(rawEmbed.imageUrl);
                if (rawEmbed.thumbnailUrl) embed.setThumbnail(rawEmbed.thumbnailUrl);
                if (rawEmbed.footer) embed.setFooter({ text: rawEmbed.footer });
                if (rawEmbed.author) embed.setAuthor({ name: rawEmbed.author });
                if (Array.isArray(rawEmbed.fields) && rawEmbed.fields.length > 0) {
                    embed.addFields(rawEmbed.fields.filter(f => f.name && f.value));
                }
                payload.embeds = [embed];
            }
        }

        if (!payload.content && (!payload.files || payload.files.length === 0) && (!payload.embeds || payload.embeds.length === 0)) {
            return res.status(400).json({ success: false, error: "Transmission payload cannot be empty." });
        }

        // Handle Reply Routing
        if (replyTo) {
            try {
                const targetMsg = await channel.messages.fetch(replyTo);
                const sentMsg = await targetMsg.reply(payload);
                system.log(`[DISPATCH]: Replied to message ID ${replyTo} in channel ${channelId}`);
                return res.json({ success: true, id: sentMsg.id });
            } catch (fetchErr) {
                system.log(`[WARNING]: Message target ${replyTo} unavailable. Sending regular payload.`);
            }
        }

        const sentMsg = await channel.send(payload);
        system.log(`[DISPATCH]: Sent message payload to channel ${channelId}`);
        return res.json({ success: true, id: sentMsg.id });

    } catch (err) {
        system.log(`[ERROR]: Transmission pipeline fault: ${err.message}`);
        return res.status(500).json({ success: false, error: err.message });
    }
};

exports.transmitDM = async (req, res, client) => {
    req.body.channelId = req.body.userId || req.body.channelId;
    return exports.transmit(req, res, client);
};

exports.getMessages = async (req, res, client) => {
    try {
        const { channelId } = req.params;
        const limit = parseInt(req.query.limit) || 50;
        const before = req.query.before;

        const channel = await client.channels.fetch(channelId);
        if (!channel || !channel.isTextBased()) {
            return res.status(400).json({ error: "Invalid or inaccessible channel." });
        }

        const fetchOptions = { limit };
        if (before) fetchOptions.before = before;

        const messages = await channel.messages.fetch(fetchOptions);

        // ⚡ Zero-processing lightweight JSON mapping
        const lightweightPayload = messages.map(msg => ({
            id: msg.id,
            content: msg.content,
            authorId: msg.author.id,
            authorName: msg.author.username,
            authorAvatar: msg.author.displayAvatarURL({ extension: 'webp', size: 64 }),
            timestamp: msg.createdTimestamp,
            // Offload attachment handling: send raw CDN URLs only
            attachments: msg.attachments.map(att => ({
                name: att.name,
                url: att.url,
                contentType: att.contentType
            })),
            stickers: msg.stickers.map(st => ({
                id: st.id,
                name: st.name
            })),
            embeds: msg.embeds.map(e => ({
                title: e.title,
                description: e.description,
                color: e.color,
                author: e.author,
                image: e.image,
                footer: e.footer
            })),
            reactions: msg.reactions.cache.map(r => ({
                emoji: r.emoji.id || r.emoji.name,
                count: r.count,
                reacted: r.me
            })),
            poll: msg.poll || null
        }));

        return res.json(lightweightPayload);
    } catch (err) {
        console.error("❌ [GET MESSAGES ERROR]:", err.message);
        return res.status(500).json({ error: "Failed to fetch messages." });
    }
};

exports.getUserMessages = async (req, res, client) => {
    try {
        const { userId } = req.params;
        const limit = parseInt(req.query.limit) || 50;
        const before = req.query.before;

        // 1. Fetch user and create/get DM channel
        const user = await client.users.fetch(userId);
        if (!user) {
            return res.status(404).json({ error: "User not found." });
        }

        const dmChannel = await user.createDM();

        // 2. Fetch DM history
        const fetchOptions = { limit };
        if (before) fetchOptions.before = before;

        const messages = await dmChannel.messages.fetch(fetchOptions);

        // 3. ⚡ Zero-processing lightweight payload (Same fast format)
        const lightweightPayload = messages.map(msg => ({
            id: msg.id,
            content: msg.content,
            authorId: msg.author.id,
            authorName: msg.author.username,
            authorAvatar: msg.author.displayAvatarURL({ extension: 'webp', size: 64 }),
            timestamp: msg.createdTimestamp,
            attachments: msg.attachments.map(att => ({
                name: att.name,
                url: att.url,
                contentType: att.contentType
            })),
            stickers: msg.stickers.map(st => ({
                id: st.id,
                name: st.name
            })),
            embeds: msg.embeds.map(e => ({
                title: e.title,
                description: e.description,
                color: e.color,
                author: e.author,
                image: e.image,
                footer: e.footer
            })),
            reactions: msg.reactions.cache.map(r => ({
                emoji: r.emoji.id || r.emoji.name,
                count: r.count,
                reacted: r.me
            }))
        }));

        return res.json(lightweightPayload);
    } catch (err) {
        console.error("❌ [GET USER MESSAGES ERROR]:", err.message);
        return res.status(500).json({ error: "Failed to fetch DM messages." });
    }
};
exports.getUserInfo = async (req, res, client) => {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: "User ID required" });

    try {
        const user = await client.users.fetch(userId, { force: true });
        if (!user) return res.status(404).json({ error: "User not found" });

        const mutualGuilds = client.guilds.cache.filter(g => g.members.cache.has(userId));
        
        res.json({
            id: user.id,
            tag: user.tag,
            username: user.username,
            avatar: user.displayAvatarURL({ size: 256 }),
            createdAt: user.createdTimestamp,
            isBot: user.bot,
            mutualGuilds: Array.from(mutualGuilds.values()).map(g => ({
                id: g.id,
                name: g.name
            }))
        });
    } catch (err) {
        system.log(`[ERROR]: Failed to fetch user ${userId}: ${err.message}`);
        res.status(500).json({ error: "Could not retrieve user information." });
    }
};

exports.addReaction = async (req, res, client) => {
    const { channelId, messageId, emoji } = req.body;
    if (!channelId || !messageId || !emoji) {
        return res.status(400).json({ success: false, error: "Missing required parameters." });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM();
        }
        if (!channel) return res.status(404).json({ success: false, error: "Channel context unresolved." });

        const message = await channel.messages.fetch(messageId);
        await message.react(emoji);
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

exports.removeReaction = async (req, res, client) => {
    const { channelId, messageId, emoji } = req.body;
    if (!channelId || !messageId || !emoji) {
        return res.status(400).json({ success: false, error: "Missing required parameters." });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM();
        }
        if (!channel) return res.status(404).json({ success: false, error: "Channel context unresolved." });

        const message = await channel.messages.fetch(messageId);
        const userReaction = message.reactions.cache.find(r => r.emoji.name === emoji || r.emoji.id === emoji || r.emoji.identifier === emoji);
        if (userReaction) {
            await userReaction.users.remove(client.user.id);
        }
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

// Fetch Detailed Reaction User Breakdown for "View Reactions" feature
exports.getReactions = async (req, res, client) => {
    const { channelId, messageId } = req.params;
    if (!channelId || !messageId) {
        return res.status(400).json({ error: "Missing parameters." });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM();
        }
        if (!channel) return res.status(404).json({ error: "Channel not found." });

        const message = await channel.messages.fetch(messageId);
        const reactionsData = [];

        for (const reaction of message.reactions.cache.values()) {
            const users = await reaction.users.fetch();
            reactionsData.push({
                emoji: reaction.emoji.name,
                emojiId: reaction.emoji.id,
                url: reaction.emoji.url || null,
                count: reaction.count,
                users: users.map(u => ({
                    id: u.id,
                    username: u.username,
                    tag: u.tag,
                    avatar: u.displayAvatarURL({ size: 32 })
                }))
            });
        }

        res.json({ messageId: message.id, reactions: reactionsData });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

exports.deleteMessage = async (req, res, client) => {
    const { channelId, messageId } = req.body;
    if (!channelId || !messageId) {
        return res.status(400).json({ success: false, error: "Missing parameters" });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM();
        }
        if (!channel) return res.status(404).json({ success: false, error: "Channel context unresolved." });

        const msg = await channel.messages.fetch(messageId);
        await msg.delete();
        return res.json({ success: true });
    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
};

exports.sendSticker = async (req, res, client) => {
    const { channelId, stickerId } = req.body;
    if (!channelId || !stickerId) {
        return res.status(400).json({ success: false, error: "Missing required parameters." });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM().catch(() => null);
        }

        if (!channel) {
            return res.status(404).json({ success: false, error: "Channel context unresolved." });
        }

        const sticker = await client.fetchSticker(stickerId).catch(() => null);
        const stickerUrl = sticker ? sticker.url : `https://cdn.discordapp.com/stickers/${stickerId}.png`;

        if (channel.isDMBased()) {
            const embed = new EmbedBuilder()
                .setImage(stickerUrl)
                .setColor('#5865f2');

            if (sticker?.name) {
                embed.setFooter({ text: `✨ Sticker: ${sticker.name}` });
            }

            const sentMsg = await channel.send({ embeds: [embed] });
            system.log(`[DISPATCH]: Sent sticker image fallback (DM) to ${channelId}`);
            return res.json({ success: true, id: sentMsg.id, fallback: true });
        }

        try {
            const sentMsg = await channel.send({ stickers: [stickerId] });
            system.log(`[DISPATCH]: Sent native sticker to channel ${channelId}`);
            return res.json({ success: true, id: sentMsg.id });
        } catch (nativeErr) {
            const embed = new EmbedBuilder().setImage(stickerUrl).setColor('#5865f2');
            const sentMsg = await channel.send({ embeds: [embed] });
            system.log(`[DISPATCH]: Native sticker failed, sent fallback embed to ${channelId}`);
            return res.json({ success: true, id: sentMsg.id, fallback: true });
        }

    } catch (err) {
        system.log(`[ERROR]: Failed to send sticker to ${channelId}: ${err.message}`);
        return res.status(500).json({ success: false, error: err.message });
    }
};

// Create a Native Discord Poll (with Embed + Reaction fallback)
exports.createPoll = async (req, res, client) => {
    const { channelId, question, options, duration = 24, allowMultiselect = false } = req.body;

    if (!channelId || !question || !Array.isArray(options) || options.length < 2) {
        return res.status(400).json({ 
            success: false, 
            error: "Required parameters: channelId, question, options (Array with 2-10 items)." 
        });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM().catch(() => null);
        }

        if (!channel) {
            return res.status(404).json({ success: false, error: "Channel context unresolved." });
        }

        // Format options into Discord API payload structure
        const formattedAnswers = options.slice(0, 10).map(opt => {
            if (typeof opt === 'string') return { text: opt };
            return { text: opt.text || opt.label, emoji: opt.emoji || undefined };
        });

        // 1. Attempt Native Discord Poll Dispatch
        try {
            const sentMsg = await channel.send({
                poll: {
                    question: { text: question },
                    answers: formattedAnswers,
                    duration: Math.min(Math.max(parseInt(duration), 1), 168), // 1h to 7 days
                    allowMultiselect: Boolean(allowMultiselect)
                }
            });

            system.log(`[DISPATCH]: Created native poll in channel ${channelId}`);
            return res.json({ success: true, id: sentMsg.id, native: true });

        } catch (nativeErr) {
            // 2. Fallback to Reaction-based Embed Poll
            const numberEmojis = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

            const pollDescription = formattedAnswers.map((ans, idx) => {
                const emoji = ans.emoji || numberEmojis[idx];
                return `${emoji} **${ans.text}**`;
            }).join('\n\n');

            const embed = new EmbedBuilder()
                .setTitle(`📊 ${question}`)
                .setDescription(pollDescription)
                .setColor('#5865F2')
                .setFooter({ text: 'React below to cast your vote!' });

            const sentMsg = await channel.send({ embeds: [embed] });

            for (let i = 0; i < formattedAnswers.length; i++) {
                const emoji = formattedAnswers[i].emoji || numberEmojis[i];
                await sentMsg.react(emoji).catch(() => null);
            }

            system.log(`[DISPATCH]: Sent fallback embed poll to channel ${channelId}`);
            return res.json({ success: true, id: sentMsg.id, native: false });
        }

    } catch (err) {
        system.log(`[ERROR]: Failed to create poll in ${channelId}: ${err.message}`);
        return res.status(500).json({ success: false, error: err.message });
    }
};

// Immediately End/Close an Active Native Poll
exports.endPoll = async (req, res, client) => {
    const { channelId, messageId } = req.body;

    if (!channelId || !messageId) {
        return res.status(400).json({ success: false, error: "Missing parameters (channelId, messageId)." });
    }

    try {
        let channel = await client.channels.fetch(channelId).catch(() => null);
        if (!channel) {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) channel = await user.createDM().catch(() => null);
        }

        if (!channel) {
            return res.status(404).json({ success: false, error: "Channel context unresolved." });
        }

        const msg = await channel.messages.fetch(messageId);
        if (!msg.poll) {
            return res.status(400).json({ success: false, error: "Specified message does not contain a native poll." });
        }

        await msg.poll.end();
        system.log(`[DISPATCH]: Ended poll ${messageId} in channel ${channelId}`);
        return res.json({ success: true, ended: true });

    } catch (err) {
        return res.status(500).json({ success: false, error: err.message });
    }
};
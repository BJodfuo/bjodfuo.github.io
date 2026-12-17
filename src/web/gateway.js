const express = require('express'), path = require('path'), fs = require('fs'), multer = require('multer');
const auth = require('./controllers/authController'), discord = require('./controllers/discordController'), system = require('./controllers/systemController');
const serverConfig = require('../services/serverConfig'), applicationStore = require('../services/applicationStore'), discordOAuth = require('../services/discordOAuth');
const { reviewApplication } = require('../services/applicationReview');

function mountGateway(client) {
    const app = express(), port = Number.parseInt(process.env.PORT || '3000', 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid PORT value: ${process.env.PORT}`);

    const primaryPublicPath = path.join(__dirname, 'public'), rootPublicPath = path.join(process.cwd(), 'public');
    const publicDir = fs.existsSync(primaryPublicPath) ? primaryPublicPath : rootPublicPath;
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 5 } });

    // Adonis dashboard REST API (consumed by https://bjodfuo.github.io/adonis/dashboard/).
    // Mounted before the global body parsers: it parses JSON and handles errors itself,
    // with strict CORS + bearer-token auth. See src/web/dashboardApi/index.js.
    app.use('/api/v1', require('./dashboardApi')(client));

    app.use(express.json({ limit: '2mb' }));
    app.use(express.urlencoded({ extended: true, limit: '2mb' }));
    app.use(express.static(publicDir));

    const safeSendFile = (res, filename) => res.sendFile(path.join(publicDir, filename), (err) => {
        if (err && !res.headersSent) {
            console.error(`❌ [GATEWAY ERROR]: Failed to send ${filename}:`, err.message);
            res.status(500).send(`Server Error: Unable to load ${filename}.`);
        }
    });

    const getSessionToken = req => (req.headers.cookie || '').match(/(?:^|; )adonis_session=([^;]*)/)?.[1] || null;

    function requireAuth(req, res, next) {
        const token = getSessionToken(req), session = token && auth.getSessionUser(token);
        if (session) {
            req.username = session.username;
            req.sessionInfo = session;
            return next();
        }
        res.status(401).json({ error: "Access token is missing or expired." });
    }

    app.get('/health', (req, res) => {
        const botReady = Boolean(client && typeof client.isReady === 'function' && client.isReady());
        res.status(200).json({
            status: 'online',
            botReady,
            startupState: client?.startupState || 'unknown',
            commandsLoaded: client?.commands?.size || 0,
            guilds: client?.guilds?.cache?.size || 0,
            listeners: {
                interactions: client?.listenerCount('interactionCreate') || 0,
                messages: client?.listenerCount('messageCreate') || 0
            },
            uptime: Math.floor(process.uptime())
        });
    });

    app.post('/api/login', (req, res) => auth.login(req, res, client));
    app.post('/api/logout', requireAuth, (req, res) => {
        system.log(`[LOGOUT]: Operator "${req.username}" manually terminated session.`);
        auth.logout(req, res);
    });

    app.get('/', (req, res) => getSessionToken(req) && auth.getSessionUser(getSessionToken(req)) ? res.redirect('/dashboard') : safeSendFile(res, 'index.html'));
    app.get('/apply', (req, res) => safeSendFile(res, 'apply.html'));

    app.get('/api/apply/oauth', (req, res) => {
        const guildId = req.query.guild || '';
        if (!discordOAuth.oauthEnabled()) return res.json({ enabled: false, message: 'Discord OAuth is not configured on the server.' });
        res.json({ enabled: true, authorizeUrl: discordOAuth.buildAuthorizeURL(guildId), guildId });
    });

    app.get('/api/oauth/discord', (req, res) => res.redirect(discordOAuth.buildAuthorizeURL(req.query.guild || '')));
    app.get('/api/oauth/discord/callback', async (req, res) => {
        const { code, state } = req.query;
        if (!code) return res.status(400).send('Missing authorization code.');
        try {
            const did = await discordOAuth.handleCallback(code, state || '');
            res.redirect(`/apply?guild=${encodeURIComponent(state || '')}&did=${encodeURIComponent(did)}`);
        } catch (err) {
            console.error('❌ [OAUTH CALLBACK ERROR]:', err.message);
            res.status(500).send('Discord authorization failed. Please try again.');
        }
    });

    app.get('/api/apply/oauth/identity', (req, res) => {
        const identity = discordOAuth.consumeDid(req.query.did || '');
        if (!identity) return res.status(404).json({ success: false, error: 'No verified Discord identity found. Please authorize again.' });
        res.json({ success: true, identity });
    });

    app.post('/api/apply', async (req, res) => {
        const { guildId, applicantId, applicantTag, qa } = req.body || {};
        if (!guildId) return res.status(400).json({ success: false, error: 'Missing guildId.' });
        try {
            const result = await applicationStore.submitApplication(guildId, { applicantId, applicantTag, qa });
            if (!result.success) return res.status(400).json({ success: false, error: result.error });
            system.log(`[APPLICATION]: New application submitted for guild ${guildId} by ${applicantTag || applicantId || 'Unknown'}`);
            res.json({ success: true, application: result.application });
        } catch (err) {
            console.error('❌ [/api/apply ERROR]:', err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.get('/dashboard', (req, res) => getSessionToken(req) && auth.getSessionUser(getSessionToken(req)) ? safeSendFile(res, 'dashboard.html') : res.redirect('/'));
    app.get('/api/logs', requireAuth, system.getLogs);

    app.post('/api/transmit', requireAuth, upload.array('attachments', 10), (req, res) => {
        system.log(`[ACTION] [MSG_SEND] Operator: "${req.username}" | Channel: ${req.body.channelId || 'Unknown'} | Attachments: ${req.files ? req.files.length : 0}`);
        discord.transmit(req, res, client);
    });

    app.post('/api/transmit-dm', requireAuth, upload.array('attachments', 10), (req, res) => {
        system.log(`[ACTION] [DM_SEND] Operator: "${req.username}" | Target User ID: ${req.body.userId || 'Unknown'}`);
        discord.transmitDM(req, res, client);
    });

    app.post('/api/reaction/add', requireAuth, (req, res) => discord.addReaction(req, res, client));
    app.post('/api/reaction/remove', requireAuth, (req, res) => discord.removeReaction(req, res, client));
    app.get('/api/channel/:channelId/message/:messageId/reactions', requireAuth, (req, res) => discord.getReactions(req, res, client));
    app.post('/api/message/delete', requireAuth, (req, res) => discord.deleteMessage(req, res, client));
    app.post('/api/sticker/send', requireAuth, (req, res) => discord.sendSticker(req, res, client));

    app.post('/api/control/ai-toggle', requireAuth, (req, res) => {
        client.aiAutomationActive = !!req.body.active;
        res.json({ active: client.aiAutomationActive });
    });
    app.post('/api/control', requireAuth, (req, res) => system.control(req, res, client));

    app.get('/api/stats', requireAuth, async (req, res) => {
        try {
            if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
                return res.status(200).json({ ready: false, tag: 'Connecting...', botTag: 'Connecting...', ping: 0, guilds: [], guildsCount: 0, totalMembers: 0, users: 0, uptime: 0, message: "Discord client initializing..." });
            }
            return await discord.getStats(req, res, client);
        } catch (err) {
            console.error("❌ [/api/stats ERROR]:", err);
            if (!res.headersSent) res.status(500).json({ error: "Failed to retrieve bot stats.", details: err.message });
        }
    });

    app.get('/api/guild/:guildId/channels', requireAuth, (req, res) => discord.getChannels(req, res, client));
    app.get('/api/channel/:channelId/messages', requireAuth, (req, res) => discord.getMessages(req, res, client));
    app.get('/api/user/:userId/messages', requireAuth, (req, res) => discord.getUserMessages(req, res, client));
    app.get('/api/user/:userId/info', requireAuth, (req, res) => discord.getUserInfo(req, res, client));
    app.post('/api/poll/create', requireAuth, (req, res) => discord.createPoll(req, res, client));

    app.get('/api/apply/questions', async (req, res) => {
        if (!req.query.guild) return res.status(400).json({ success: false, error: 'Missing guildId.' });
        try {
            const config = await serverConfig.getServerConfig(req.query.guild, true);
            res.json({ success: true, questions: config.applicationQuestions || [] });
        } catch (err) {
            console.error(`❌ [/api/apply/questions ERROR]:`, err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.get('/api/servers/:guildId/config', requireAuth, async (req, res) => {
        try {
            const config = await serverConfig.getServerConfig(req.params.guildId, true);
            res.json({ success: true, config });
        } catch (err) {
            system.log(`[SERVER_CONFIG]: Failed to fetch config for ${req.params.guildId}: ${err.message}`);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.post('/api/servers/:guildId/config', requireAuth, async (req, res) => {
        const { guildId } = req.params, patch = req.body || {}, cleanPatch = {};
        if ('aiAutoReply' in patch) cleanPatch.aiAutoReply = Boolean(patch.aiAutoReply);
        if ('autoReviewInstructions' in patch) cleanPatch.autoReviewInstructions = String(patch.autoReviewInstructions || '');
        if ('autoReviewLogChannel' in patch) cleanPatch.autoReviewLogChannel = String(patch.autoReviewLogChannel || '');
        if ('applicationQuestions' in patch && Array.isArray(patch.applicationQuestions)) cleanPatch.applicationQuestions = patch.applicationQuestions;

        if (Object.keys(cleanPatch).length === 0) return res.status(400).json({ success: false, error: 'No valid config fields provided.' });

        try {
            const result = await serverConfig.updateServerConfig(guildId, cleanPatch);
            if (!result.success) return res.status(400).json({ success: false, error: result.error || 'Update failed.' });
            system.log(`[SERVER_CONFIG]: Operator "${req.username}" updated config for guild ${guildId}`);
            res.json({ success: true, config: result.config });
        } catch (err) {
            system.log(`[SERVER_CONFIG]: Failed to update config for ${guildId}: ${err.message}`);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.post('/api/servers/:guildId/review', requireAuth, async (req, res) => {
        const { guildId } = req.params, { applicantId, applicantTag, qa } = req.body || {};
        try {
            const result = await reviewApplication(client, { guildId, applicantId, applicantTag, qa });
            if (!result.reviewed) return res.status(200).json({ success: true, reviewed: false, message: result.reason });
            system.log(`[AUTO-REVIEW]: Manual review for ${applicantTag || applicantId || 'Unknown'} on guild ${guildId} -> ${result.decision}`);
            res.json({ success: true, reviewed: true, decision: result.decision, reason: result.reason });
        } catch (err) {
            console.error(`❌ [/api/servers/:guildId/review ERROR]:`, err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.get('/api/servers/:guildId/applications', requireAuth, async (req, res) => {
        try {
            const result = await applicationStore.listApplications(req.params.guildId, req.query.status);
            if (!result.success) return res.status(400).json({ success: false, error: result.error });
            res.json({ success: true, applications: result.applications });
        } catch (err) {
            console.error(`❌ [/api/servers/:guildId/applications ERROR]:`, err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.post('/api/servers/:guildId/applications/:id/review', requireAuth, async (req, res) => {
        const { guildId, id } = req.params;
        try {
            const fetched = await applicationStore.getApplication(guildId, id);
            if (!fetched.success) return res.status(404).json({ success: false, error: fetched.error });
            const app = fetched.application;
            const result = await reviewApplication(client, { guildId, applicantId: app.applicantId, applicantTag: app.applicantTag, qa: app.qa });

            if (result.decision) {
                const statusMap = { ACCEPT: 'accepted', DECLINE: 'declined', IGNORE: 'ignored' };
                await applicationStore.setApplicationStatus(guildId, id, statusMap[result.decision] || 'pending', result.reason);
            }
            system.log(`[AUTO-REVIEW]: Review completed for application ${id} on guild ${guildId} -> ${result.decision}`);
            res.json({ success: true, reviewed: result.reviewed, decision: result.decision, reason: result.reason });
        } catch (err) {
            console.error(`❌ [/api/servers/:guildId/applications/:id/review ERROR]:`, err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    app.post('/api/control/execute-command', requireAuth, async (req, res) => {
        const { command, contextId } = req.body;
        if (!command) return res.status(400).json({ error: "No command provided." });

        let cleanInput = command.trim();
        const prefix = process.env.PREFIX || 'a!';
        if (cleanInput.startsWith(prefix)) cleanInput = cleanInput.slice(prefix.length).trim();

        const args = cleanInput.split(/ +/), commandName = args.shift().toLowerCase();

        try {
            if (commandName === 'clear') return res.json({ log: "CLEAR_CONSOLE" });
            if (commandName === 'ping') return res.json({ log: `Pong! Latency: ${Math.round(client.ws ? client.ws.ping : 0)}ms` });
            if (commandName === 'stats') {
                const totalMembers = client.guilds ? client.guilds.cache.reduce((acc, g) => acc + g.memberCount, 0) : 0;
                return res.json({ log: `📊 Stats: ${client.user ? client.user.tag : 'Connecting'} | Ping: ${Math.round(client.ws ? client.ws.ping : 0)}ms | Guilds: ${client.guilds ? client.guilds.cache.size : 0} | Users: ${totalMembers} | Uptime: ${(client.uptime / 3600000).toFixed(2)}h` });
            }

            if (commandName === 'status') {
                if (!client.user) return res.json({ log: `❌ Bot client is not ready.` });
                const validStatuses = ['online', 'idle', 'dnd', 'invisible'];
                if (!args.length) {
                    return res.json({ log: `ℹ️ Current Status: [${(client.user.presence?.status || 'unknown').toUpperCase()}] | Custom Text: "${client.user.presence?.activities?.[0]?.state || 'None'}"\n⚠️ Usage:\n• status <online|idle|dnd|invisible> [custom text]\n• status <custom text>\n• status clear` });
                }
                let presenceStatus = client.user.presence?.status || 'online', customText = '', firstArgLower = args[0].toLowerCase();
                if (firstArgLower === 'clear' || firstArgLower === 'reset') {
                    client.user.setPresence({ status: presenceStatus, activities: [] });
                    return res.json({ log: `🧹 Cleared custom status text.` });
                }
                if (validStatuses.includes(firstArgLower)) {
                    presenceStatus = firstArgLower;
                    customText = args.slice(1).join(' ');
                } else customText = args.join(' ');

                const { ActivityType } = require('discord.js'), presenceOptions = { status: presenceStatus };
                if (customText) presenceOptions.activities = [{ name: 'Custom Status', type: ActivityType.Custom, state: customText }];
                client.user.setPresence(presenceOptions);
                return res.json({ log: `🟢 Online status set to [${presenceStatus.toUpperCase()}]${customText ? ` with text: "${customText}"` : ''}` });
            }

            if (['activity', 'presence', 'rpc'].includes(commandName)) {
                if (!client.user) return res.json({ log: `❌ Bot client is not ready.` });
                if (!args.length || args[0].toLowerCase() === 'help') {
                    return res.json({ log: `⚠️ Usage: ${commandName} <playing|watching|listening|streaming|competing|clear> <text> [stream_url]\nExamples:\n• ${commandName} playing Hex Wreck\n• ${commandName} watching over the server\n• ${commandName} listening to music\n• ${commandName} streaming Live on Twitch https://twitch.tv/username\n• ${commandName} clear` });
                }
                const typeMap = { playing: 0, streaming: 1, listening: 2, watching: 3, custom: 4, competing: 5 }, subAction = args[0].toLowerCase();
                if (['clear', 'reset', 'none'].includes(subAction)) {
                    client.user.setActivity();
                    return res.json({ log: `🧹 Cleared Rich Presence / Activity.` });
                }
                if (!(subAction in typeMap)) return res.json({ log: `❌ Invalid activity type "${subAction}". Valid types: playing, watching, listening, streaming, competing, clear.` });
                const activityText = args.slice(1).join(' ');
                if (!activityText) return res.json({ log: `⚠️ Please specify text for the activity. Example: ${commandName} ${subAction} Something` });

                const activityOptions = { type: typeMap[subAction] };
                if (subAction === 'streaming') {
                    const lastArg = args[args.length - 1];
                    if (lastArg.startsWith('http://') || lastArg.startsWith('https://')) {
                        activityOptions.url = lastArg;
                        const nameWithoutUrl = args.slice(1, -1).join(' ');
                        client.user.setActivity(nameWithoutUrl || 'Live', activityOptions);
                        return res.json({ log: `📺 Set STREAMING presence: "${nameWithoutUrl || 'Live'}" (${lastArg})` });
                    }
                    return res.json({ log: `❌ Streaming activity requires a valid Twitch or YouTube URL at the end. Example: activity streaming Live https://twitch.tv/channel` });
                }
                client.user.setActivity(activityText, activityOptions);
                return res.json({ log: `🎮 Set ${subAction.toUpperCase()} activity: "${activityText}"` });
            }

            let targetChannel = null, targetGuild = null;
            if (contextId && client.channels) {
                targetChannel = await client.channels.fetch(contextId).catch(() => null);
                if (targetChannel) targetGuild = targetChannel.guild || null;
            }

            const targetCommand = client.commands ? (client.commands.get(commandName) || client.commands.find(cmd => cmd.aliases && cmd.aliases.includes(commandName))) : null;
            if (!targetCommand) return res.json({ log: `❌ Command [${commandName}] not found in command collection.` });

            const outputBuffer = [], captureOutput = content => {
                if (!content) return;
                if (typeof content === 'string') outputBuffer.push(content);
                else if (content.content) outputBuffer.push(content.content);
                else if (content.embeds?.length) {
                    const embedText = [content.embeds[0].title, content.embeds[0].description].filter(Boolean).join(' - ');
                    if (embedText) outputBuffer.push(`[Embed]: ${embedText}`);
                }
            };

            const mockInteraction = {
                commandName, client, channelId: targetChannel?.id || null, guildId: targetGuild?.id || null, guild: targetGuild, channel: targetChannel, user: client.user, member: targetGuild?.members.me || null,
                options: { getString: () => args[0] || null, getUser: () => null, getMember: () => null, getChannel: () => targetChannel, getInteger: () => parseInt(args[0], 10) || null, getNumber: () => parseFloat(args[0]) || null, getBoolean: () => args[0] === 'true', getMentionable: () => null, getRole: () => null, getAttachment: () => null, get: () => args[0] || null },
                isChatInputCommand: () => true, isCommand: () => true, deferred: false, replied: false,
                deferReply: async () => { mockInteraction.deferred = true; return mockInteraction; },
                reply: async (payload) => { mockInteraction.replied = true; captureOutput(payload); if (targetChannel) await targetChannel.send(payload).catch(() => null); return mockInteraction; },
                editReply: async (payload) => { captureOutput(payload); if (targetChannel) await targetChannel.send(payload).catch(() => null); return mockInteraction; },
                followUp: async (payload) => { captureOutput(payload); if (targetChannel) await targetChannel.send(payload).catch(() => null); return mockInteraction; }
            };

            await targetCommand.execute(mockInteraction, args, client);
            return res.json({ log: outputBuffer.length ? outputBuffer.join('\n') : `⚡ Command /${commandName} executed.` });
        } catch (err) {
            console.error(`❌ [COMMAND EXECUTION ERROR] /${commandName}:`, err);
            return res.json({ log: `❌ Execution Error: ${err.message}` });
        }
    });

    app.use((err, req, res, next) => {
        console.error("❌ [UNHANDLED EXPRESS ERROR]:", err.stack || err);
        if (!res.headersSent) res.status(500).json({ error: "Internal Gateway Error", details: err.message });
    });

    const host = '0.0.0.0';
    const server = app.listen(port, host, () => {
        system.log(`⚡ [GATEWAY]: Server active and bound to ${host}:${port}`);
    });
    server.on('error', err => {
        console.error(`❌ [GATEWAY]: Failed to bind ${host}:${port}:`, err.message);
        process.exitCode = 1;
        process.exit();
    });

    return server;
}

module.exports = mountGateway;
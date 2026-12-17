const { EmbedBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType } = require('discord.js');
const confessionStore = require('../../services/confessionStore');

module.exports = {
    name: 'initconfession',
    description: 'Set up anonymous confessions with an optional private log channel.',
    category: 'utility',
    options: [
        {
            name: 'channel',
            description: 'Channel where anonymous confessions will be posted.',
            type: 7, // CHANNEL
            required: true
        },
        {
            name: 'logs',
            description: 'Optional staff-only channel where private confession logs will be posted.',
            type: 7, // CHANNEL
            required: false
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;

        // 🔒 Server-only + Manage Server gate
        const perms = isSlash ? context.memberPermissions : context.member?.permissions;
        if (!perms?.has(PermissionFlagsBits.ManageGuild)) {
            const denied = '❌ Access Denied: You need the `Manage Server` permission to initialize confessions.';
            return isSlash ? context.reply({ content: denied, ephemeral: true }) : context.reply(denied);
        }

        // Parse both channels (slash options or prefix mention/ID)
        let channelId = null;
        let logChannelId = null;
        if (isSlash) {
            channelId = context.options.getChannel('channel')?.id;
            logChannelId = context.options.getChannel('logs')?.id;
        } else {
            channelId = parseChannelRef(args[0]);
            logChannelId = parseChannelRef(args[1]);
        }

        if (!channelId) {
            const usage = new EmbedBuilder()
                .setTitle('⚠️ Missing Parameters')
                .setColor(0xffaa00)
                .setDescription('You must provide a confession channel.')
                .addFields(
                    { name: '💡 Slash Usage', value: '`/initconfession channel:#confessions` (optional: `logs:#confession-logs`)', inline: false },
                    { name: '💡 Prefix Usage', value: '`a!initconfession #confessions` (optional: `#confession-logs`)', inline: false }
                );
            return isSlash ? context.reply({ embeds: [usage], ephemeral: true }) : context.reply({ embeds: [usage] });
        }

        // Slash interactions expire after 3s — defer before any slow RTDB/discord work
        const replyMsg = (payload) => {
            const data = typeof payload === 'string' ? { content: payload } : payload;
            if (!isSlash) return context.reply(data);
            return context.deferred || context.replied
                ? context.editReply(data)
                : context.reply({ ...data, ephemeral: true });
        };
        if (isSlash) await context.deferReply({ ephemeral: true });

            const confessionChannel = await guild.channels.fetch(channelId).catch(() => null);
            let logChannel = logChannelId ? await guild.channels.fetch(logChannelId).catch(() => null) : null;

        if (!confessionChannel || !confessionChannel.isTextBased() ||
            ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(confessionChannel.type)) {
            return replyMsg('❌ The confession channel is invalid — please pick a text channel in this server.');
        }
        if (logChannelId && (!logChannel || !logChannel.isTextBased() ||
            ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(logChannel.type))) {
            return replyMsg('❌ The log channel is invalid — please pick a text channel in this server.');
        }

        if (!logChannel) {
            if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
                return replyMsg('I need **Manage Channels** to create a private `ConfessLog`. Confession setup was not completed.');
            }

            const promptRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`adonis_confess_log_yes_${context.id || Date.now()}`)
                    .setLabel('Create private ConfessLog')
                    .setStyle(ButtonStyle.Success),
                new ButtonBuilder()
                    .setCustomId(`adonis_confess_log_no_${context.id || Date.now()}`)
                    .setLabel('No log channel')
                    .setStyle(ButtonStyle.Secondary)
            );
            const prompt = await replyMsg({
                content: 'No confession log channel is configured. Should I create/use `AdonisLogs > ConfessLog` with the same private category permissions?',
                components: [promptRow]
            });
            const promptMessage = isSlash ? await context.fetchReply() : prompt;
            const buttonInteraction = await promptMessage.awaitMessageComponent({
                filter: interaction => interaction.user.id === (isSlash ? context.user.id : context.author.id),
                time: 60_000
            }).catch(() => null);

            if (!buttonInteraction) {
                return replyMsg('Confession setup expired without a log-channel choice. Nothing was changed.');
            }
            await buttonInteraction.deferUpdate();
            if (buttonInteraction.customId.endsWith('_no_' + (context.id || '').toString()) || buttonInteraction.customId.startsWith('adonis_confess_log_no_')) {
                logChannel = null;
            } else {
                const category = guild.channels.cache.find(channel =>
                    channel.type === ChannelType.GuildCategory && channel.name === 'AdonisLogs'
                ) || await guild.channels.create({
                    name: 'AdonisLogs',
                    type: ChannelType.GuildCategory,
                    permissionOverwrites: [
                        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
                        { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory] }
                    ],
                    reason: `Confession log setup requested by ${isSlash ? context.user.tag : context.author.tag}`
                });
                await category.permissionOverwrites.edit(guild.roles.everyone, {
                    ViewChannel: false
                });
                await category.permissionOverwrites.edit(client.user.id, {
                    ViewChannel: true,
                    SendMessages: true,
                    EmbedLinks: true,
                    ReadMessageHistory: true
                });
                logChannel = await guild.channels.create({
                    name: 'ConfessLog',
                    type: ChannelType.GuildText,
                    parent: category.id,
                    reason: `Confession log setup requested by ${isSlash ? context.user.tag : context.author.tag}`
                });
                logChannelId = logChannel.id;
            }
        }

        if (!(await confessionStore.canBotPostIn(confessionChannel)) ||
            (logChannel && !(await confessionStore.canBotPostIn(logChannel)))) {
            return replyMsg(logChannel
                ? '❌ I need `View Channel`, `Send Messages` and `Embed Links` in both channels before confessions can be initialized.'
                : '❌ I need `View Channel`, `Send Messages` and `Embed Links` in the confession channel before it can be initialized.');
        }

        // 💾 Persist to datastore: servers/{guildId}/confession (counter reset to 0)
        const saved = await confessionStore.setConfessionChannels(guild.id, channelId, logChannelId);
        if (!saved.success) {
            return replyMsg(`❌ Failed to save confession settings: ${saved.error}`);
        }

        // 🕊️ Post the interactive confession panel (button submission)
        const panelEmbed = new EmbedBuilder()
            .setTitle('🕊️ Anonymous Confessions')
            .setColor(0x9b59b6)
            .setDescription(
                'Click the button below to submit an anonymous confession.\n\n' +
                '• **Completely anonymous** — no name, avatar or identity is attached to the post.\n' +
                '• Every confession gets its own number so you can edit or delete it later.\n' +
                '• Abuse is still logged privately and may get you moderated.'
            )
            .setFooter({ text: 'Your confession stays anonymous' })
            .setTimestamp();

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(confessionStore.CONFESSION_BUTTON_ID)
                .setLabel('Make a Confession')
                .setEmoji('🕊️')
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId(confessionStore.CONFESSION_REPLY_PANEL_ID)
                    .setLabel('Reply')
                    .setEmoji('💬')
                    .setStyle(ButtonStyle.Secondary)
        );

        const panel = await confessionChannel.send({ embeds: [panelEmbed], components: [row] }).catch(() => null);
        if (!panel) {
            return replyMsg('❌ Settings were saved, but I failed to post the confession panel in the confession channel.');
        }

        // ✅ Confirmation
        const confirm = new EmbedBuilder()
            .setTitle('🕊️ Anonymous Confessions Initialized')
            .setColor(0x2ecc71)
            .addFields(
                { name: '📢 Confession Channel', value: `<#${channelId}>`, inline: true },
                { name: '🕵️ Log Channel', value: logChannelId ? `<#${logChannelId}>` : 'Disabled', inline: true },
                { name: '#️⃣ Counter', value: 'Reset to `0` — the next confession will be `#1`.', inline: false },
                {
                    name: '🧰 Member Commands',
                    value: '`a!confess <message>` (+ optional image attachment)\n' +
                        '`a!confessedit <number> <new message>`\n' +
                        '`a!confessdelete <number>`',
                    inline: false
                },
                { name: '🛡️ Staff Log', value: logChannelId
                    ? 'Every confession is privately logged with the **spoilered** author identity.'
                    : 'Private confession logs are disabled.', inline: false }
            )
            .setTimestamp();

        return replyMsg({ embeds: [confirm] });
    }
};

/** Accepts `<#1234567890>` mentions or raw channel IDs. */
function parseChannelRef(input) {
    if (!input) return null;
    const m = /^<#(\d+)>$/.exec(input) || /^(\d+)$/.exec(input);
    return m ? m[1] : null;
}

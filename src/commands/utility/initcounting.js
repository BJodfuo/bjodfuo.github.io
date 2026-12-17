const { PermissionFlagsBits, ChannelType } = require('discord.js');
const games = require('../../services/communityGameStore');

module.exports = {
    name: 'initcounting',
    slash: true,
    description: 'Configure the counting channel and math behavior.',
    category: 'utility',
    options: [
        { name: 'channel', description: 'Channel for counting.', type: 7, required: true },
        { name: 'math', description: 'Allow arithmetic expressions by default.', type: 5, required: false },
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const guild = context.guild;
        const perms = isSlash ? context.memberPermissions : context.member?.permissions;
        if (!guild || !perms?.has(PermissionFlagsBits.ManageGuild)) {
            const message = '❌ You need Manage Server permission in a server.';
            return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
        }

        const channelId = isSlash ? context.options.getChannel('channel')?.id : parseChannel(args[0]);
        const allowMath = isSlash ? context.options.getBoolean('math') ?? true : args[1]?.toLowerCase() !== 'false';
        const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
        if (!channel || channel.type !== ChannelType.GuildText) {
            const message = '❌ Choose a valid text channel.';
            return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
        }

        const existing = await games.getConfig(guild.id);
        const existingState = existing.success
            ? existing.config?.counting?.state
            : null;
        const saved = await games.setConfig(guild.id, 'counting', {
            channelId: channel.id,
            allowMath,
            state: existingState || { current: 0, highestCount: 0, lastUserId: null, lastMessageId: null, reviveUntil: 0 },
        });
        const message = saved.success ? `✅ Counting configured in <#${channel.id}>. Math: **${allowMath ? 'on' : 'off'}**.` : `❌ ${saved.error}`;
        return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
    },
};

function parseChannel(value) {
    const match = /^(?:<#)?(\d+)>?$/.exec(String(value || '').trim());
    return match?.[1] || null;
}
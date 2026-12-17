const { PermissionFlagsBits, ChannelType } = require('discord.js');
const games = require('../../services/communityGameStore');

module.exports = {
    name: 'initstory',
    slash: true,
    description: 'Configure the one-word story channel.',
    category: 'utility',
    options: [{ name: 'channel', description: 'Channel for the one-word story.', type: 7, required: true }],
    async execute(context, args) {
        const isSlash = !context.author;
        const guild = context.guild;
        const perms = isSlash ? context.memberPermissions : context.member?.permissions;
        if (!guild || !perms?.has(PermissionFlagsBits.ManageGuild)) {
            const message = '❌ You need Manage Server permission in a server.';
            return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
        }

        const channelId = isSlash ? context.options.getChannel('channel')?.id : parseChannel(args[0]);
        const channel = channelId ? await guild.channels.fetch(channelId).catch(() => null) : null;
        if (!channel || channel.type !== ChannelType.GuildText) {
            const message = '❌ Choose a valid text channel.';
            return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
        }

        const saved = await games.setConfig(guild.id, 'oneWordStory', { channelId: channel.id });
        const message = saved.success ? `✅ One-word story configured in <#${channel.id}>.` : `❌ ${saved.error}`;
        return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
    },
};

function parseChannel(value) {
    const match = /^(?:<#)?(\d+)>?$/.exec(String(value || '').trim());
    return match?.[1] || null;
}
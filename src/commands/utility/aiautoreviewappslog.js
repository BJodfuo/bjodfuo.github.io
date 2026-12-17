const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const serverConfig = require('../../services/serverConfig');

module.exports = {
    name: 'aiautoreviewappslog',
    description: 'Set the AI review decision log channel.',
    category: 'utility',
    options: [
        {
            name: 'channel',
            description: 'Channel to log review decisions. Blank clears.',
            type: 7, // CHANNEL
            required: false
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;
        const executor = isSlash ? context.user : context.author;

        if (!guild) {
            return context.reply({ content: '❌ This command can only be used inside a server.', ephemeral: true });
        }

        // Permission guard
        try {
            const executorMember = isSlash
                ? await guild.members.fetch(executor.id)
                : context.member;
            if (!executorMember.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return context.reply({ content: '❌ Invalid Permissions: You require `ManageGuild` privileges.', ephemeral: true });
            }
        } catch (err) {
            return context.reply({ content: '❌ Could not verify your permissions.', ephemeral: true });
        }

        let channel = null;
        let channelId = '';
        let channelName = null;

        if (isSlash) {
            channel = context.options.getChannel('channel');
            if (channel) {
                channelId = channel.id;
                channelName = channel.name;
            }
        } else {
            const raw = args[0] || '';
            const match = raw.match(/(?:^|<#)(\d{17,20})(?:>|$)/);
            if (match) {
                channelId = match[1];
            }
        }

        try {
            let result;
            if (!channelId) {
                // Blank -> clear the log channel
                result = await serverConfig.deleteServerConfigField(guild.id, 'autoReviewLogChannel');
            } else {
                // Resolve the channel to confirm it's valid & text-based
                const resolvedChannel = await guild.channels.fetch(channelId).catch(() => null);
                if (!resolvedChannel || !resolvedChannel.isTextBased()) {
                    return context.reply({ content: '❌ Invalid channel provided. Please provide a text channel.', ephemeral: true });
                }
                channelName = resolvedChannel.name;
                result = await serverConfig.updateServerConfig(guild.id, {
                    autoReviewLogChannel: channelId
                });
            }

            if (!result.success) {
                return context.reply({ content: `❌ Failed to update log channel: ${result.error || 'Unknown error'}`, ephemeral: true });
            }

            const isCleared = !channelId;

            const embed = new EmbedBuilder()
                .setTitle('📋 AI Review Log Channel')
                .setColor(isCleared ? 0x95a5a6 : 0x2ecc71)
                .setDescription(
                    isCleared
                        ? 'Review decision logging has been **cleared** (no log channel set).'
                        : `Review decisions will be logged to <#${channelId}> (${channelName}).`
                )
                .setFooter({ text: `Server: ${guild.name}` })
                .setTimestamp();

            if (isSlash) await context.reply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [AIAUTOREVIEWAPPSLOG ERROR]:', err);
            return context.reply({ content: '❌ An error occurred while updating the log channel.', ephemeral: true });
        }
    }
};

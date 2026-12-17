const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'aitoggle',
    description: 'Toggle AI auto-reply for this server.',
    category: 'utility',
    options: [
        {
            name: 'status',
            description: 'Enable (true) or disable (false).',
            type: 5, // BOOLEAN
            required: true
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

        let status;
        if (isSlash) {
            status = context.options.getBoolean('status');
        } else {
            const arg = args[0]?.toLowerCase();
            if (arg !== 'true' && arg !== 'false' && arg !== 'on' && arg !== 'off') {
                return context.reply({ content: `❌ Usage: \`aitoggle <true|false>\``, ephemeral: true });
            }
            status = (arg === 'true' || arg === 'on');
        }

        if (typeof status !== 'boolean') {
            return context.reply({ content: '❌ Invalid status value provided.', ephemeral: true });
        }

        try {
            const result = await client.serverConfig.updateServerConfig(guild.id, {
                aiAutoReply: status
            });

            if (!result.success) {
                return context.reply({ content: `❌ Failed to update AI setting: ${result.error || 'Unknown error'}`, ephemeral: true });
            }

            const embed = new EmbedBuilder()
                .setTitle('🤖 AI Auto-Reply Setting')
                .setColor(status ? 0x2ecc71 : 0xe74c3c)
                .setDescription(`AI auto-reply is now **${status ? 'ENABLED' : 'DISABLED'}** for this server.`)
                .setFooter({ text: `Server: ${guild.name}` })
                .setTimestamp();

            if (isSlash) await context.reply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [AITOGGLE ERROR]:', err);
            return context.reply({ content: '❌ An error occurred while updating the AI setting.', ephemeral: true });
        }
    }
};

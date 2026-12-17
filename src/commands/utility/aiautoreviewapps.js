const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const serverConfig = require('../../services/serverConfig');

module.exports = {
    name: 'aiautoreviewapps',
    description: 'Set AI application review instructions for this server.',
    category: 'utility',
    options: [
        {
            name: 'instructions',
            description: 'AI review criteria. Blank clears.',
            type: 3, // STRING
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

        let instructions;
        if (isSlash) {
            instructions = context.options.getString('instructions') || '';
        } else {
            instructions = args.join(' ').trim() || '';
        }

        // Validate length
        if (instructions.length > serverConfig.MAX_INSTRUCTIONS_LENGTH) {
            return context.reply({
                content: `❌ Instructions must be ${serverConfig.MAX_INSTRUCTIONS_LENGTH} characters or fewer. You provided ${instructions.length}.`,
                ephemeral: true
            });
        }

        try {
            let result;
            if (instructions.trim().length === 0) {
                // Blank instructions -> erase to disable the automated review engine
                result = await serverConfig.deleteServerConfigField(guild.id, 'autoReviewInstructions');
            } else {
                result = await serverConfig.updateServerConfig(guild.id, {
                    autoReviewInstructions: instructions
                });
            }

            if (!result.success) {
                return context.reply({ content: `❌ Failed to update review instructions: ${result.error || 'Unknown error'}`, ephemeral: true });
            }

            const isCleared = instructions.trim().length === 0;

            const embed = new EmbedBuilder()
                .setTitle('🤖 AI Application Review Instructions')
                .setColor(isCleared ? 0x95a5a6 : 0x2ecc71)
                .setDescription(
                    isCleared
                        ? 'Automated application review has been **disabled** (instructions cleared).'
                        : `Review instructions saved. **${instructions.length}** characters.`
                )
                .setFooter({ text: `Server: ${guild.name}` })
                .setTimestamp();

            if (!isCleared) {
                embed.addFields({
                    name: 'Instructions',
                    value: instructions.slice(0, 1000) + (instructions.length > 1000 ? '…' : '')
                });
            }

            if (isSlash) await context.reply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [AIAUTOREVIEWAPPS ERROR]:', err);
            return context.reply({ content: '❌ An error occurred while updating review instructions.', ephemeral: true });
        }
    }
};

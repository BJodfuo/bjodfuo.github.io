const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'untimeout',
    description: 'Removes an active isolation timeout restriction from a guild member.',
    category: 'moderation',
    options: [
        {
            name: 'target',
            description: 'The target server member to untimeout.',
            type: 6, // USER Type
            required: true
        },
        {
            name: 'reason',
            description: 'Reason framework tracking notes log input entry.',
            type: 3, // STRING Type
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const guild = context.guild;
        const executor = isSlash ? context.user : context.author;

        // 1. Verify administrative infrastructure permission structures
        const executorMember = await guild.members.fetch(executor.id);
        if (!executorMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            const err = '❌ Invalid Permissions: You require `ModerateMembers` access privileges.';
            return isSlash ? context.reply({ content: err, ephemeral: true }) : context.reply(err);
        }

        // 2. Transpile positional parameters
        let targetId;
        let reason = 'No comprehensive communication restoration reason provided.';

        if (isSlash) {
            targetId = context.options.getUser('target')?.id;
            reason = context.options.getString('reason') || reason;
        } else {
            // Legacy prefix syntax: a!untimeout @user [reason]
            const mention = context.mentions.users.first();
            targetId = mention ? mention.id : args[0]?.replace(/[<@!>]/g, '');
            if (args.length > 1) {
                reason = args.slice(1).join(' ');
            }
        }

        // Error Guard: Missing Target
        if (!targetId || !/^\d{17,20}$/.test(targetId)) {
            const missingTargetError = new EmbedBuilder()
                .setTitle('⚠️ Missing Parameter: Target Required')
                .setColor(0xffaa00)
                .setDescription('You must point the command parameters at a specific user identity.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/untimeout target: @user reason: text`', inline: false },
                    { name: '💡 Legacy Text Prefix Usage', value: '`a!untimeout @user [reason text]`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [missingTargetError], ephemeral: true }) : context.reply({ embeds: [missingTargetError] });
        }

        try {
            const targetMember = await guild.members.fetch(targetId).catch(() => null);

            if (!targetMember) {
                return context.reply({ content: '❌ Search Defect: Target user could not be located within this server instance.', ephemeral: true });
            }

            // Verify if the user is actually timed out
            if (!targetMember.communicationDisabledUntilTimestamp || targetMember.communicationDisabledUntilTimestamp < Date.now()) {
                return context.reply({ content: '❌ State Error: This target signature does not currently possess an active timeout restriction.', ephemeral: true });
            }

            // Hierarchy Guard
            if (!targetMember.manageable || targetMember.roles.highest.position >= executorMember.roles.highest.position) {
                return context.reply({ content: '❌ Hierarchy Breach: Target parameters occupy an equal or superior privilege layer.', ephemeral: true });
            }

            if (isSlash) await context.deferReply();

            // 3. Fire the communication restriction removal layer (Pass null to lift a timeout)
            await targetMember.disableCommunicationUntil(null, `Executed by ${executor.tag} | Log: ${reason}`);

            const successEmbed = new EmbedBuilder()
                .setTitle('🔊 Security Node Action: Timeout Removed')
                .setColor(0x00ff00)
                .addFields(
                    { name: '👤 Target Identity', value: `<@${targetId}> (\`${targetId}\`)`, inline: true },
                    { name: '🛡️ Authorization Officer', value: `<@${executor.id}>`, inline: true },
                    { name: '🗒️ Operational Reason Track', value: `\`\`\`${reason}\`\`\`` }
                )
                .setTimestamp();

            if (isSlash) {
                await context.editReply({ embeds: [successEmbed] });
            } else {
                await context.reply({ embeds: [successEmbed] });
            }

        } catch (error) {
            console.error(error);
            const fail = '❌ System Exception: Untimeout sequence aborted. Verify internal bot client privilege layers.';
            if (isSlash) await context.editReply({ content: fail }); else await context.reply(fail);
        }
    }
};
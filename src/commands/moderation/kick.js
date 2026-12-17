const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'kick',
    description: 'Kicks a specified member from the Discord server.',
    category: 'moderation',
    options: [
        {
            name: 'target',
            description: 'The target server member to kick.',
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
        if (!executorMember.permissions.has(PermissionFlagsBits.KickMembers)) {
            const err = "🚫 Invalid Permissions: You require `KickMembers` access privileges.";
            return isSlash ? context.reply({ content: err, ephemeral: true }) : context.reply(err);
        }

        // 2. Transpile parameters down via positional order compatibility layers
        let targetId;
        let reason = 'No reason provided';

        if (isSlash) {
            targetId = context.options.getUser('target')?.id;
            reason = context.options.getString('reason') || reason;
        } else {
            // Legacy prefix syntax: a!kick @user [reason text]
            const mention = context.mentions.users.first();
            targetId = mention ? mention.id : args[0];
            if (args.length > 1) {
                reason = args.slice(1).join(' ');
            }
        }

        // Error Guard: Missing Target Parameters
        if (!targetId) {
            const missingTargetError = new EmbedBuilder()
                .setTitle('⚠️ Missing Parameter: Target Required')
                .setColor(0xffaa00)
                .setDescription('You must point the command parameters at a specific user identity to kick them.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/kick target: @user reason: text`', inline: false },
                    { name: '💡 Legacy Text Prefix Usage', value: '`a!kick @user [reason text]`', inline: false },
                    { name: '⚙️ Example Patterns', value: '`a!kick @BJodfuo Alternative account cleanup` \n`a!kick @BJodfuo`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [missingTargetError], ephemeral: true }) : context.reply({ embeds: [missingTargetError] });
        }

        try {
            const targetMember = await guild.members.fetch(targetId).catch(() => null);

            if (!targetMember) {
                return context.reply({ content: '❌ Target Found Fault: Specified user identity could not be fetched from this guild.', ephemeral: true });
            }

            // Prevent self-harm actions across automation matrices
            if (targetMember.id === executor.id) {
                return context.reply({ content: '❌ Structural Fault: You cannot kick your own identity signature.', ephemeral: true });
            }

            // Structural role hierarchy check validation
            if (!targetMember.kickable || targetMember.roles.highest.position >= executorMember.roles.highest.position) {
                return context.reply({ content: '❌ Hierarchy Breach: Target parameters occupy an equal or superior privilege layer, or my role position is beneath them.', ephemeral: true });
            }

            if (isSlash) await context.deferReply();

            // 3. Execute kick action sequence
            await targetMember.kick(`Executed by ${executor.tag} | Log: ${reason}`);

            const successEmbed = new EmbedBuilder()
                .setTitle('🥾 Security Node Action: User Kicked')
                .setColor(0xff5500)
                .addFields(
                    { name: '👤 Target Identity', value: `<@${targetId}> (\`${targetId}\`)`, inline: true },
                    { name: '🛡️ Executor Officer', value: `<@${executor.id}>`, inline: true },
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
            const fail = '❌ System Exception: Matrix action aborted. Verify internal bot client hierarchy layers.';
            if (isSlash) await context.editReply({ content: fail }); else await context.reply(fail);
        }
    }
};
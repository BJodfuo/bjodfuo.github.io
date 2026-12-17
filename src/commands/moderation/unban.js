const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'unban',
    description: 'Revokes a user ban sequence from the guild infrastructure.',
    category: 'moderation',
    options: [
        {
            name: 'target_id',
            description: 'The raw Discord Snowflake ID signature of the user to unban.',
            type: 3, // STRING Type (IDs are safer as strings to avoid overflow and allow blind unbans)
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
        if (!executorMember.permissions.has(PermissionFlagsBits.BanMembers)) {
            const err = '❌ Invalid Permissions: You require `BanMembers` access privileges.';
            return isSlash ? context.reply({ content: err, ephemeral: true }) : context.reply(err);
        }

        // 2. Transpile positional parameters
        let targetId;
        let reason = 'No comprehensive revocation reason provided.';

        if (isSlash) {
            targetId = context.options.getString('target_id');
            reason = context.options.getString('reason') || reason;
        } else {
            // Legacy prefix syntax: a!unban <UserId> [reason]
            // We scrub out any accidental mentions or brackets to isolate the raw Snowflake ID
            targetId = args[0] ? args[0].replace(/[<@!>]/g, '') : null;
            if (args.length > 1) {
                reason = args.slice(1).join(' ');
            }
        }

        // Error Guard: Missing Target Snowflake ID
        if (!targetId || !/^\d{17,20}$/.test(targetId)) {
            const missingTargetError = new EmbedBuilder()
                .setTitle('⚠️ Missing/Invalid Parameter: Target ID Required')
                .setColor(0xffaa00)
                .setDescription('You must point the command parameters at a valid raw user Snowflake ID.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/unban target_id: 987654321012345678 reason: text`', inline: false },
                    { name: '💡 Legacy Text Prefix Usage', value: '`a!unban 987654321012345678 [reason text]`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [missingTargetError], ephemeral: true }) : context.reply({ embeds: [missingTargetError] });
        }

        try {
            if (isSlash) await context.deferReply();

            // 3. Verify the ban record physically exists inside the guild security parameters
            const banRecord = await guild.bans.fetch(targetId).catch(() => null);
            if (!banRecord) {
                const notBanned = `❌ Search Defect: Target ID \`${targetId}\` does not possess an active ban registration on this server node.`;
                return isSlash ? context.editReply({ content: notBanned }) : context.reply(notBanned);
            }

            // 4. Fire the unban operation layer
            await guild.bans.remove(targetId, `Revoked by ${executor.tag} | Log: ${reason}`);

            const successEmbed = new EmbedBuilder()
                .setTitle('🔓 Security Node Action: User Unbanned')
                .setColor(0x00ff00)
                .addFields(
                    { name: '👤 Target Target Identity', value: `**${banRecord.user.tag}** (\`${targetId}\`)`, inline: true },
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
            const fail = '❌ System Exception: Unban sequence aborted. Verify internal bot client permission layers.';
            if (isSlash) await context.editReply({ content: fail }); else await context.reply(fail);
        }
    }
};
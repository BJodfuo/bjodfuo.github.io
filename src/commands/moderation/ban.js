const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'ban',
    description: 'Bans a user from the guild with a flexible custom message history purge window.',
    category: 'moderation',
    options: [
        {
            name: 'target',
            description: 'The target server member to ban.',
            type: 6, // USER Type
            required: true
        },
        {
            name: 'purge_history',
            description: 'Custom duration footprint to delete (e.g., 5m, 1h, 2d). Use 0 to skip.',
            type: 3, // STRING Type
            required: false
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
        let purgeInput = '0'; // Default to no deletion if omitted
        let reason = 'No comprehensive reason provided.';

        if (isSlash) {
            targetId = context.options.getUser('target')?.id;
            purgeInput = context.options.getString('purge_history') || '0';
            reason = context.options.getString('reason') || reason;
        } else {
            // Legacy prefix syntax: a!ban @user [purge_history] [reason]
            const mention = context.mentions.users.first();
            targetId = mention ? mention.id : args[0];
            
            purgeInput = args[1] || '0';
            if (args.length > 2) {
                reason = args.slice(2).join(' ');
            }
        }

        // Error Guard: Missing Target
        if (!targetId) {
            const missingTargetError = new EmbedBuilder()
                .setTitle('⚠️ Missing Parameter: Target Required')
                .setColor(0xffaa00)
                .setDescription('You must point the command parameters at a specific user identity.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/ban target: @user purge_history: 12h reason: text`', inline: false },
                    { name: '💡 Legacy Text Prefix Usage', value: '`a!ban @user [purge_time] [reason text]`', inline: false },
                    { name: '⚙️ Example Patterns', value: '`a!ban @BJodfuo 2d Trolling chat rows` \n`a!ban @BJodfuo 0 Left server permanently`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [missingTargetError], ephemeral: true }) : context.reply({ embeds: [missingTargetError] });
        }

        // 3. Process the dynamic purge range string into standard seconds
        let deleteSeconds = 0;
        if (purgeInput !== '0') {
            deleteSeconds = parseBanDurationToSeconds(purgeInput);
            
            // Error Guard: Faulty Custom Time Format Range
            if (deleteSeconds === null || deleteSeconds < 0 || deleteSeconds > 604800) {
                const invalidTimeError = new EmbedBuilder()
                    .setTitle('❌ Format Error: Invalid Purge Window')
                    .setColor(0xff0000)
                    .setDescription(`The time value \`${purgeInput}\` could not be interpreted by the timeline processing engine.`)
                    .addFields(
                        { name: '📏 Constraints', value: 'Discord only allows clearing chat logs up to a maximum of **7 days** (`7d`).', inline: false },
                        { name: '📝 Allowed Time Suffix Units', value: 'Use **s** (seconds), **m** (minutes), **h** (hours), or **d** (days).', inline: false },
                        { name: '⚙️ Examples', value: '`30m` (30 Minutes), `12h` (12 Hours), `3d` (3 Days), `0` (Skip purge completely)', inline: false }
                    );

                return isSlash ? context.reply({ embeds: [invalidTimeError], ephemeral: true }) : context.reply({ embeds: [invalidTimeError] });
            }
        }

        try {
            const targetMember = await guild.members.fetch(targetId).catch(() => null);

            if (targetMember) {
                if (targetMember.id === executor.id) {
                    return context.reply({ content: '❌ Structural Fault: You cannot ban your own identity signature.', ephemeral: true });
                }
                if (!targetMember.bannable || targetMember.roles.highest.position >= executorMember.roles.highest.position) {
                    return context.reply({ content: '❌ Hierarchy Breach: Target parameters occupy an equal or superior privilege layer.', ephemeral: true });
                }
            }

            if (isSlash) await context.deferReply();

            // 4. Fire the ban execution layer
            await guild.members.ban(targetId, {
                deleteMessageSeconds: deleteSeconds,
                reason: `Executed by ${executor.tag} | Log: ${reason}`
            });

            const successEmbed = new EmbedBuilder()
                .setTitle('🔨 Security Node Action: User Banned')
                .setColor(0xff0000)
                .addFields(
                    { name: '👤 Target ID Signature', value: `\`${targetId}\``, inline: true },
                    { name: '🛡️ Executor Officer', value: `<@${executor.id}>`, inline: true },
                    { name: '🧹 Cleared Logs Range', value: `\`${purgeInput === '0' ? 'None' : purgeInput}\` (${deleteSeconds}s)`, inline: true },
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

// Custom parser utility function translating scale metrics down into raw integer seconds
function parseBanDurationToSeconds(inputStr) {
    const matchedTokens = inputStr.toLowerCase().match(/^(\d+)([smhd])$/);
    if (!matchedTokens) return null;

    const value = parseInt(matchedTokens[1], 10);
    const scale = matchedTokens[2];

    switch (scale) {
        case 's': return value;
        case 'm': return value * 60;
        case 'h': return value * 60 * 60;
        case 'd': return value * 60 * 60 * 24;
        default: return null;
    }
}
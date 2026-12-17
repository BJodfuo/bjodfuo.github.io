const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'timeout',
    description: 'Isolates a member with a timeout duration parameters tracking matrix and cleans up text clutter.',
    category: 'moderation',
    options: [
        {
            name: 'target',
            description: 'The target member signature to mutate.',
            type: 6, // USER Type
            required: true
        },
        {
            name: 'duration',
            description: 'Time length configuration (e.g. 60s, 10m, 2h, 1d).',
            type: 3, // STRING Type
            required: true
        },
        {
            name: 'reason',
            description: 'Reason data logs.',
            type: 3, // STRING Type
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const guild = context.guild;
        const channel = context.channel;
        const executor = isSlash ? context.user : context.author;

        // 1. Structural authentication gate
        const executorMember = await guild.members.fetch(executor.id);
        if (!executorMember.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            const err = '❌ Access Denied: Missing operational `ModerateMembers` permission layer.';
            return isSlash ? context.reply({ content: err, ephemeral: true }) : context.reply(err);
        }

        let targetId;
        let durationInput;
        let reason = 'No clear behavioral breach flags logged.';

        if (isSlash) {
            targetId = context.options.getUser('target')?.id;
            durationInput = context.options.getString('duration');
            reason = context.options.getString('reason') || reason;
        } else {
            // Legacy prefix syntax match mapping: a!timeout @user [duration] [reason]
            const mention = context.mentions.users.first();
            targetId = mention ? mention.id : args[0];
            durationInput = args[1];
            if (args.length > 2) {
                reason = args.slice(2).join(' ');
            }
        }

        // Error Guard: Missing required configuration input parameters
        if (!targetId || !durationInput) {
            const missingParamsError = new EmbedBuilder()
                .setTitle('⚠️ Missing Parameters: Action Aborted')
                .setColor(0xffaa00)
                .setDescription('You must specify both a target member and a precise duration string parameter.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/timeout target: @user duration: 10m reason: Text`', inline: false },
                    { name: '💡 Legacy Text Prefix Usage', value: '`a!timeout @user [duration_time] [reason text]`', inline: false },
                    { name: '⚙️ Example Patterns', value: '`a!timeout @BJodfuo 45m Caps spam` \n`a!timeout @BJodfuo 1d Severe toxic chat`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [missingParamsError], ephemeral: true }) : context.reply({ embeds: [missingParamsError] });
        }

        // 2. Transpile clean functional standard runtime milliseconds
        const msDuration = parseDurationToMs(durationInput);
        if (msDuration === null || msDuration < 5000 || msDuration > 1000 * 60 * 60 * 24 * 28) {
            const invalidTimeError = new EmbedBuilder()
                .setTitle('❌ Format Error: Invalid Duration Window')
                .setColor(0xff0000)
                .setDescription(`The time parameter \`${durationInput}\` could not be structuralized.`)
                .addFields(
                    { name: '📏 Constraints', value: 'Discord timeouts must fall between **5 seconds** (`5s`) and **28 days** (`28d`).', inline: false },
                    { name: '📝 Allowed Time Suffix Units', value: 'Use **s** (seconds), **m** (minutes), **h** (hours), or **d** (days).', inline: false },
                    { name: '⚙️ Examples', value: '`60s` (60 Seconds), `15m` (15 Minutes), `2h` (2 Hours), `7d` (7 Days)', inline: false }
                );

            return isSlash ? context.reply({ embeds: [invalidTimeError], ephemeral: true }) : context.reply({ embeds: [invalidTimeError] });
        }

        try {
            const targetMember = await guild.members.fetch(targetId).catch(() => null);
            if (!targetMember) {
                return context.reply({ content: '❌ Target Found Fault: Specified user identity could not be fetched from this guild.', ephemeral: true });
            }

            if (targetMember.id === executor.id) {
                return context.reply({ content: '❌ System Refusal: Cannot put yourself in a timeout.', ephemeral: true });
            }
            if (!targetMember.moderatable || targetMember.roles.highest.position >= executorMember.roles.highest.position) {
                return context.reply({ content: '❌ Security Exception: Target bounds match or exceed security authorizations.', ephemeral: true });
            }

            if (isSlash) await context.deferReply();

            // 3. Scrape past text footprints up to 100 entries max to clear chat past before execution
            const structuralHistory = await channel.messages.fetch({ limit: 100 });
            const targetedViolatorFootprints = structuralHistory.filter(msg => msg.author.id === targetId);
            
            if (targetedViolatorFootprints.size > 0) {
                await channel.bulkDelete(targetedViolatorFootprints, true).catch(() => {
                    console.log('⚠️ Notice: Some target messages older than 14 days could not be bulk deleted.');
                });
            }

            // 4. Assign structural execution cooldown lockdown tracking configuration metrics
            await targetMember.timeout(msDuration, `Enforced by ${executor.tag} | Log: ${reason}`);

            const timeoutEmbed = new EmbedBuilder()
                .setTitle('⏱️ Communication Restriction Applied')
                .setColor(0xffaa00)
                .addFields(
                    { name: '👤 Isolated User Signature', value: `<@${targetId}>`, inline: true },
                    { name: '⏳ Lockdown Lifetime', value: `\`${durationInput}\` (${msDuration / 1000}s Total)`, inline: true },
                    { name: '🧹 History Purged', value: `Cleared active context items from current visibility index channel.`, inline: false },
                    { name: '🗒️ Internal Audit Notes', value: `\`\`\`${reason}\`\`\`` }
                )
                .setTimestamp();

            if (isSlash) {
                await context.editReply({ embeds: [timeoutEmbed] });
            } else {
                await context.reply({ embeds: [timeoutEmbed] });
            }

        } catch (error) {
            console.error(error);
            const fail = '❌ Execution Node Crash: Processing failed. Verify bot deployment role elevations.';
            if (isSlash) await context.editReply({ content: fail }); else await context.reply(fail);
        }
    }
};

// Custom light string interpreter parsing mechanism configuration matrix logic 
function parseDurationToMs(inputStr) {
    const matchedTokens = inputStr.toLowerCase().match(/^(\d+)([smhd])$/);
    if (!matchedTokens) return null;

    const value = parseInt(matchedTokens[1], 10);
    const scale = matchedTokens[2];

    switch (scale) {
        case 's': return value * 1000;
        case 'm': return value * 1000 * 60;
        case 'h': return value * 1000 * 60 * 60;
        case 'd': return value * 1000 * 60 * 60 * 24;
        default: return null;
    }
}
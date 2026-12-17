const { EmbedBuilder } = require('discord.js');
const economy = require('../../services/economyStore');
const { getStreakEmoji } = require('../../utils/streakPhases');

module.exports = {
    name: 'aura',
    description: 'View your global aura balance and economy stats.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'target',
            description: 'View another user\'s aura balance.',
            type: 6, // USER
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;

        let targetUser;
        if (isSlash) {
            targetUser = context.options.getUser('target') || context.user;
        } else {
            const mention = context.mentions?.users?.first();
            targetUser = mention || context.author;
        }

        const userId = targetUser.id;
        const userTag = targetUser.tag || targetUser.username;

        try {
            if (isSlash) await context.deferReply();

            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load aura profile: ${error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const streakEmoji = getStreakEmoji(profile.dailyStreak);
            const streakDisplay = profile.dailyStreak > 0 
                ? `**${profile.dailyStreak} day(s)** ${streakEmoji}`.trim() 
                : '**0 days**';

            const embed = new EmbedBuilder()
                .setTitle(`⚡ ${userTag}'s Aura`)
                .setColor(0xff7b00)
                .setDescription('The measure of your divine presence across the global economy.')
                .addFields(
                    { name: 'Balance', value: `**${profile.aura} aura**`, inline: true },
                    { name: 'Total Earned', value: `**${profile.totalEarned} aura**`, inline: true },
                    { name: 'Total Spent', value: `**${profile.totalSpent} aura**`, inline: true },
                    { name: 'Daily Streak', value: streakDisplay, inline: true }
                )
                .setFooter({ text: 'BECOME ADONIS!' })
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [AURA ERROR]:', err);
            const msg = '❌ An error occurred while viewing aura.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};

const { EmbedBuilder } = require('discord.js');
const economy = require('../../services/economyStore');
const { getStreakEmoji } = require('../../utils/streakPhases');

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE_DAILY = 20;
const STREAK_BONUS = 5;
const MAX_STREAK_BONUS = 50;

module.exports = {
    name: 'daily',
    description: 'Claim your daily aura bonus. Keep your streak going for bigger rewards.',
    category: 'economy',
    canBeUsedExternally: true,
    async execute(context) {
        const isSlash = !context.author;
        const userId = isSlash ? context.user.id : context.author.id;
        const userTag = isSlash ? context.user.tag : context.author.tag;

        try {
            if (isSlash) await context.deferReply();

            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load your economy profile: ${error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const now = Date.now();

            if (now - profile.lastDaily < DAY_MS) {
                const nextIn = Math.ceil((profile.lastDaily + DAY_MS - now) / 3600000);
                const currentEmoji = getStreakEmoji(profile.dailyStreak);
                const embed = new EmbedBuilder()
                    .setTitle('⏳ Daily Already Claimed')
                    .setColor(0xffaa00)
                    .setDescription(`You've already claimed today's aura. Come back in **${nextIn} hour(s)**.`)
                    .addFields({ name: 'Current Streak', value: `**${profile.dailyStreak} day(s)** ${currentEmoji}`.trim(), inline: true });
                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            let newStreak = 1;
            if (profile.lastDaily > 0 && now - profile.lastDaily < 2 * DAY_MS) {
                newStreak = profile.dailyStreak + 1;
            }

            const bonus = Math.min((newStreak - 1) * STREAK_BONUS, MAX_STREAK_BONUS);
            const dailyAmount = BASE_DAILY + bonus;

            const result = await economy.addAura(userId, dailyAmount, 'daily', `Daily claim (streak ${newStreak}).`);
            if (!result.success) {
                const msg = `❌ Failed to process daily reward: ${result.error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const finalProfile = result.profile;
            await economy.setProfileField(userId, 'dailyStreak', newStreak);
            await economy.setProfileField(userId, 'lastDaily', now);

            const phaseEmoji = getStreakEmoji(newStreak);

            const embed = new EmbedBuilder()
                .setTitle('📅 Daily Aura Claimed')
                .setColor(0x9b59b6)
                .setDescription(`${userTag} keeps the discipline alive. Every day is a step toward becoming Adonis.`)
                .addFields(
                    { name: 'Claimed', value: `**+${dailyAmount} aura** ⚡`, inline: true },
                    { name: 'Streak', value: `**${newStreak} day(s)** ${phaseEmoji}`.trim(), inline: true },
                    { name: 'New Balance', value: `**${finalProfile.aura} aura**`, inline: false }
                )
                .setFooter({ text: 'Miss a day and the streak resets. Stay locked in.' })
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [DAILY ERROR]:', err);
            const msg = '❌ An error occurred while executing the daily command.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};
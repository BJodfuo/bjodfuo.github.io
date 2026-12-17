const { EmbedBuilder } = require('discord.js');
const economy = require('../../services/economyStore');
const { getStreakEmoji } = require('../../utils/streakPhases');

module.exports = {
    name: 'leaderboard',
    description: 'View the global top aura leaderboard across all servers.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'limit',
            description: 'How many entries to show (1-20, default 10).',
            type: 4,
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const client = context.client;

        let limit = 10;
        if (isSlash) {
            limit = context.options.getInteger('limit') || 10;
        } else {
            limit = parseInt(args[0], 10) || 10;
        }
        limit = Math.max(1, Math.min(20, limit));

        try {
            if (isSlash) await context.deferReply();

            const { success, entries, error } = await economy.getLeaderboard(limit);
            if (!success) {
                const msg = `❌ Failed to fetch leaderboard: ${error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            if (!entries || entries.length === 0) {
                const msg = '📭 No aura has been earned yet. Be the first to grind! Use `/work` to start.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const medalEmojis = ['🥇', '🥈', '🥉'];
            const lines = [];

            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                const cached = client?.users?.cache?.get(entry.userId);
                const displayName = cached ? cached.username : `<@${entry.userId}>`;
                const medal = medalEmojis[i] || `**${i + 1}.**`;
                
                let streakText = '';
                if (entry.dailyStreak > 0) {
                    const phaseEmoji = getStreakEmoji(entry.dailyStreak);
                    streakText = ` ${phaseEmoji} (${entry.dailyStreak}d streak)`;
                }

                lines.push(`${medal} ${displayName} — **${entry.aura} aura**${streakText}`);
            }

            const embed = new EmbedBuilder()
                .setTitle('🏆 Global Aura Leaderboard')
                .setColor(0xffd700)
                .setDescription(`The apex of divine presence across the **entire global economy**.\n\n${lines.join('\n')}`)
                .setFooter({ text: 'BECOME ADONIS! Grind your way to the top.' })
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [LEADERBOARD ERROR]:', err);
            const msg = '❌ An error occurred while fetching the leaderboard.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};
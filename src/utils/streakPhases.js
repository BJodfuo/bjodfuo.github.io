const STREAK_PHASES = [
    { minDays: 70, emoji: '<:streakphase7:1565749717810548746>' },
    { minDays: 50, emoji: '<:streakphase6:1565749676693528738>' },
    { minDays: 30, emoji: '<:streakphase5:1536304818488868864>' },
    { minDays: 20, emoji: '<:streakphase4:1536304754433458226>' },
    { minDays: 10, emoji: '<:streakphase3:1536304712381370430>' },
    { minDays: 5,  emoji: '<:streakphase2:1536304676214014012>' },
    { minDays: 1,  emoji: '<:streakphase1:1536304653065523273>' }
];

function getStreakEmoji(days) {
    if (!days || days <= 0) return '';
    const phase = STREAK_PHASES.find(p => days >= p.minDays);
    return phase ? phase.emoji : '';
}

module.exports = { getStreakEmoji };

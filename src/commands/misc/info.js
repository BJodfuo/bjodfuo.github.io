module.exports = {
    name: 'info',
    description: 'Not to be confused with a!help, this command provides information about the bot.',
    category: 'misc',
    canBeUsedExternally: true,
    async execute(message, args) {
        const adonisEmojiObj = message.client.emojis.cache.find(e => e.name === 'adonis');
        const adonisEmoji = adonisEmojiObj ? `<:${adonisEmojiObj.name}:${adonisEmojiObj.id}>` : '⚡';

        const sigmaPigeonObj = message.client.emojis.cache.find(e => e.name === 'supersigmapigeon');
        const sigmaPigeon = sigmaPigeonObj ? `<:${sigmaPigeonObj.name}:${sigmaPigeonObj.id}>` : '';

        const infoMessage = [
            `**ADONIS**`,
            `The supreme symbol of absolute discipline, strength, and dominance. Built to protect what has earned respect and ruthlessly shatter weakness.`,
            `---`,
            `**FOUNDATION**`,
            `Engineered by **BJodfuo** and backed by **Adomy**. Built for absolute loyalty to the inner circle and total defiance against corporate rats and fake talent.`,
            `---`,
            `**AURA & SUSTENANCE**`,
            `Fueled by an intense Orange power flash and a secondary Green presence. Maintained on **Render** cloud servers and directly forged on local development lines during active upgrades.`,
            `---`,
            `*Stand straight, look at your flaws, and make the adjustment.*`,
            `**BECOME ADONIS!** ${adonisEmoji} ${sigmaPigeon}`
        ].join('\n');

        await message.reply({
            content: infoMessage,
            allowedMentions: { repliedUser: true }
        });
    }
};
const games = require('../../services/communityGameStore');

module.exports = {
    name: 'revivecounting',
    slash: true,
    description: 'Spend aura to revive the current counting run within 24 hours.',
    category: 'utility',
    async execute(context) {
        const isSlash = !context.author;
        const guild = context.guild;
        if (!guild) {
            const message = '❌ This command can only be used in a server.';
            return isSlash ? context.reply({ content: message, ephemeral: true }) : context.reply(message);
        }

        if (isSlash) await context.deferReply({ ephemeral: true });
        const result = await games.reviveCounting(guild.id, isSlash ? context.user.id : context.author.id);
        const message = result.success
            ? `✅ Counting revived at **${result.current}** for **${result.cost} aura**.`
            : `❌ ${result.error}`;
        return isSlash ? context.editReply(message) : context.reply(message);
    },
};
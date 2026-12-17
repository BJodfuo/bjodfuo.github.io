const chess = require('./chess');

module.exports = {
  name: 'chess-stop',
  description: 'Stop every active chess game you are playing, including games in inaccessible servers.',
  category: 'fun',
  canBeUsedExternally: true,

  async execute(context) {
    const userId = context.user?.id || context.author?.id;
    if (!userId) return respond(context, '❌ I could not identify the player who requested this.', true);

    const stopped = await chess.stopActiveGames(userId);
    const content = stopped
      ? `🛑 Stopped ${stopped === 1 ? 'your active chess game' : `${stopped} active chess games`}.`
      : '♟️ You do not have an active chess game.';
    return respond(context, content, true);
  },
};

function respond(context, content, ephemeral) {
  if (context.reply) return context.reply({ content, ephemeral });
  return context.channel.send(content);
}

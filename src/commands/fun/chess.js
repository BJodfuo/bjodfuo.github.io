const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    StringSelectMenuBuilder,
} = require('discord.js');
const { Chess } = require('chess.js');
const { PNG } = require('pngjs');

// Games intentionally live in memory: this keeps the command server-focused and
// avoids adding another persistence schema. A restart ends active games cleanly.
const games = new Map();
const botPickers = new Map();
const activePlayers = new Map();
const GAME_TTL_MS = 30 * 60 * 1000;
const QUEUE_TTL_MS = 60 * 1000;
const VARIANTS = {
    classic: { name: 'Classic', description: 'Normal chess rules.' },
    hill: { name: 'King of the Hill', description: 'Win by moving your king onto one of the four center squares.' },
    loot: { name: 'Capture Rush', description: 'Capture 10 points of enemy material first. Checkmate still wins.' },
    giveaway: { name: 'Giveaway', description: 'Captures are mandatory. Win by losing all your pieces or having no legal moves.' },
    chaos: { name: 'Chaos Cycle', description: 'Every 4th move, a random non-king piece is teleported to a random empty square.' },
    portal: { name: 'Portal Panic', description: 'Landing on a portal instantly teleports your piece to its paired square.' },
};
const BOTS = {
    beginner: { name: 'Beginner', elo: 400, depth: 1, randomness: 0.55 },
    rookie: { name: 'Rookie', elo: 600, depth: 2, randomness: 0.38 },
    scout: { name: 'Scout', elo: 750, depth: 2, randomness: 0.26 },
    casual: { name: 'Casual', elo: 900, depth: 2, randomness: 0.15 },
    grinder: { name: 'Grinder', elo: 1050, depth: 2, randomness: 0.09 },
    tactician: { name: 'Tactician', elo: 1200, depth: 3, randomness: 0.06 },
    attacker: { name: 'Attacker', elo: 1350, depth: 3, randomness: 0.045 },
    positional: { name: 'Positional', elo: 1500, depth: 3, randomness: 0.035 },
    expert: { name: 'Expert', elo: 1650, depth: 3, randomness: 0.025 },
    master: { name: 'Master', elo: 1800, depth: 4, randomness: 0.018 },
    grandmaster: { name: 'Grandmaster', elo: 1950, depth: 4, randomness: 0.012 },
    engine: { name: 'Engine', elo: 2100, depth: 4, randomness: 0.006 },
    adonis: { name: 'Adonis', elo: 2300, depth: 4, randomness: 0.002 },
};
const PIECES = {
    p: ['♟', '♙'], n: ['♞', '♘'], b: ['♝', '♗'], r: ['♜', '♖'],
    q: ['♛', '♕'], k: ['♚', '♔'],
};

module.exports = {
    name: 'chess',
    description: 'Play a game of chess with another member.',
    category: 'fun',
    canBeUsedExternally: true,
    stopActiveGames,
    options: [
        {
            name: 'action', description: 'What to do', type: 3, required: false,
            choices: [
                { name: 'Start a game', value: 'start' },
                { name: 'Play against bot', value: 'bot' },
                { name: 'Bot vs Bot', value: 'botbattle' },
                { name: 'Join queue', value: 'join' },
                { name: 'Resign', value: 'resign' },
                { name: 'Offer draw', value: 'draw' },
                { name: 'Show game', value: 'status' },
            ]
        },
        {
            name: 'variant', description: 'Choose a chess variant', type: 3, required: false,
            choices: Object.entries(VARIANTS).map(([value, variant]) => ({ name: variant.name, value }))
        },
        { name: 'opponent', description: 'Optional human opponent', type: 6, required: false },
    ],

    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
        const channelId = context.channelId || context.channel?.id || context.message?.channelId;
        const guildId = context.guildId || context.guild?.id;
        const userId = context.user?.id || context.author?.id;
        if (!channelId) return reply(context, '❌ Chess needs a valid Discord channel.', true);
        if (!userId) return reply(context, '❌ Chess could not identify the player.', true);

        const action = isSlash ? (context.options.getString('action') || 'start') : ((args[0] || 'start').toLowerCase());
        const requestedVariant = String(isSlash ? (context.options.getString('variant') || 'classic') : (args[1] || 'classic')).toLowerCase();
        const variant = VARIANTS[requestedVariant] ? requestedVariant : 'classic';
        const key = chessKey(guildId, channelId);
        if (action === 'resign') return resign(context, key);
        if (action === 'draw') return offerDraw(context, key);
        if (action === 'status') {
            const game = games.get(key);
            return game ? sendGame(context, game, false) : reply(context, '♟️ There is no active game in this channel.', true);
        }
        if (action === 'join') return joinQueue(context, key);
        if (games.has(key) && !games.get(key).ended) return reply(context, '♟️ A game is already active here. Use **Resign** to end it first.', true);

        const againstBot = action === 'bot';
        const botBattle = action === 'botbattle';
        if (['start', 'bot', 'botbattle'].includes(action) && activePlayers.has(userId)) {
            return reply(context, '♟️ You already have an active chess game or setup. Finish it before starting another game.', true);
        }
        const opponent = isSlash ? context.options.getUser('opponent') : null;
        if (opponent?.bot || opponent?.id === userId) {
            return reply(context, '❌ Choose another human member as your opponent.', true);
        }
        if (opponent && activePlayers.has(opponent.id)) {
            return reply(context, '❌ That player already has an active chess game.', true);
        }
        if (againstBot || botBattle) return showBotPicker(context, key, variant, botBattle);
        const game = {
            chess: new Chess(),
            variant,
            creator: userId,
            captureScore: { w: 0, b: 0 },
            moveCount: 0,
            white: botBattle ? 'adonis-white' : userId,
            black: botBattle ? 'adonis-black' : (againstBot ? 'adonis-bot' : (opponent?.id || null)),
            againstBot,
            botBattle,
            botWhite: BOTS.adonis,
            botBlack: BOTS.adonis,
            botWhiteName: null,
            botBlackName: BOTS.adonis.name,
            channelId,
            guildId,
            key,
            channel: context.channel || context.message?.channel || null,
            lastMove: null,
            drawOffer: null,
            createdAt: Date.now(),
            expiresAt: Date.now() + (againstBot || opponent ? GAME_TTL_MS : QUEUE_TTL_MS),
        };
        games.set(key, game);
        lockPlayer(game.creator, key);
        if (game.black && !game.botBattle) lockPlayer(game.black, key);
        scheduleExpiry(key, game);
        const result = await sendGame(context, game, true);
        if (botBattle) return runBotBattle(game, key);
        return result;
    },

    async handleInteraction(interaction) {
        if (interaction.isStringSelectMenu?.()) return handleBotPicker(interaction);
        if (!interaction.isButton()) return false;
        const [kind, key, value, extra, pageText] = interaction.customId.split('|');
        if (kind !== 'chess') return false;
        const game = games.get(key);
        if (!game) return updateStaleGameMessage(interaction, '⏰ This chess game has expired or is no longer active.');
        const player = game.chess.turn() === 'w' ? game.white : game.black;

        if (value === 'join') return joinQueue(interaction, key);
        if (value === 'stop-queue') return stopQueue(interaction, key);
        if (value === 'resign') return resign(interaction, key);
        if (value === 'rematch') return rematch(interaction, key);
        if (game.ended) return chessInteractionReply(interaction, 'This chess game has ended. Use Rematch to start a new game.');
        if (game.botBattle) return chessInteractionReply(interaction, `🤖 This is a ${battleLabel(game)} battle. Watch the board for the next move.`);
        if (interaction.user.id !== game.white && (!game.againstBot && interaction.user.id !== game.black)) {
            return chessInteractionReply(interaction, 'You are not one of the players in this game.');
        }
        if (!game.black) return chessInteractionReply(interaction, 'Waiting for Black to join first.');
        if (value === 'draw-accept' || value === 'draw-decline') {
            if (!game.drawOffer || game.drawOffer.from === interaction.user.id) {
                return chessInteractionReply(interaction, 'There is no draw offer for you to answer.');
            }
            if (value === 'draw-accept') {
                clearExpiry(game);
                game.ended = true;
                return editEndedGame(interaction, game, `🤝 <@${interaction.user.id}> accepted the draw offer. The game is a draw.\n${finalScore(game, 'draw')}`);
            }
            game.drawOffer = null;
            return sendGame(interaction, game, true);
        }
        if (value === 'draw') return offerDraw(interaction, key);
        if (game.drawOffer) return chessInteractionReply(interaction, 'A draw offer is waiting for a response. Accept or decline it first.');
        if (game.againstBot && game.chess.turn() === 'b') {
            return chessInteractionReply(interaction, 'Adonis is thinking. Wait for its move.');
        }
        if (interaction.user.id !== player) return chessInteractionReply(interaction, 'It is not your turn.');

        if (value === 'back') return sendGame(interaction, game, false);
        if (value === 'piece') {
            if (interaction.user.id !== player) return chessInteractionReply(interaction, 'It is not your turn.');
            return sendDestinations(interaction, game, extra, 0);
        }
        if (value === 'dest') {
            if (interaction.user.id !== player) return chessInteractionReply(interaction, 'It is not your turn.');
            const destination = extra;
            const legal = getLegalMoves(game).filter(move => move.from === destination.split(':')[0])
                .find(move => move.to === destination.split(':')[1]);
            if (!legal) return chessInteractionReply(interaction, 'That move is no longer legal. Refreshing the board.');
            return makeMove(interaction, game, key, destination.split(':')[0], destination.split(':')[1], null, player);
        }
        if (value === 'page') return sendPieceChoices(interaction, game, Number(extra) || 0);
        return chessInteractionReply(interaction, 'That chess control is no longer available.');
    },

    handleMessageDelete(message) {
        return handleMessageDelete(message);
    },
};

function botOptions(customId, placeholder) {
    return new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
            .setCustomId(customId)
            .setPlaceholder(placeholder)
            .addOptions(Object.entries(BOTS).map(([value, bot]) => ({
                label: `${bot.name} (${bot.elo} Elo)`,
                value,
            })))
    );
}

async function showBotPicker(context, key, variant, botBattle) {
    const pending = {
        creator: context.user?.id || context.author?.id,
        guildId: context.guildId || context.guild?.id || null,
        channelId: context.channelId || context.channel?.id || context.message?.channelId,
        channel: context.channel || context.message?.channel || null,
        variant,
        botBattle,
    };
    botPickers.set(key, pending);
    const rows = botBattle
        ? [botOptions(`chesspick|${key}|white`, 'Choose the White bot')]
        : [botOptions(`chesspick|${key}|black`, 'Choose your opponent bot')];
    const result = context.reply ? await context.reply({
        content: botBattle ? 'Choose the two bots for this battle.' : 'Choose the bot you want to play against.',
        components: rows,
        ephemeral: false,
    }) : await context.channel.send({ content: 'Choose the bot you want to play against.', components: rows });
    pending.message = context.fetchReply ? await context.fetchReply().catch(() => null) : result;
    pending.expiryTimer = setTimeout(() => {
        if (botPickers.get(key) !== pending) return;
        botPickers.delete(key);
        unlockPlayer(pending.creator, key);
    }, QUEUE_TTL_MS);
    pending.expiryTimer.unref?.();
    lockPlayer(pending.creator, key);
    return result;
}

async function handleBotPicker(interaction) {
    const [kind, key, side] = interaction.customId.split('|');
    if (kind !== 'chesspick') return false;
    const pending = botPickers.get(key);
    if (!pending) return chessInteractionReply(interaction, '♟️ This bot selection expired.');
    if (interaction.user.id !== pending.creator) return chessInteractionReply(interaction, 'Only the person who started this setup can choose the bots.');
    const selected = interaction.values[0];
    if (side === 'white' && pending.botBattle) {
        pending.white = selected;
        return interaction.update({
            content: 'White bot selected. Now choose the Black bot.',
            components: [botOptions(`chesspick|${key}|black`, 'Choose the Black bot')],
        });
    }
    pending.black = selected;
    botPickers.delete(key);
    if (pending.expiryTimer) clearTimeout(pending.expiryTimer);
    return startBotGame(interaction, key, pending, pending.botBattle ? pending.white : 'adonis', pending.black);
}

async function startBotGame(context, key, pending, whiteKey, blackKey) {
    const game = {
        chess: new Chess(),
        variant: pending.variant,
        creator: pending.creator,
        captureScore: { w: 0, b: 0 },
        moveCount: 0,
        white: pending.botBattle ? 'adonis-white' : pending.creator,
        black: pending.botBattle ? 'adonis-black' : 'adonis-bot',
        againstBot: !pending.botBattle,
        botBattle: pending.botBattle,
        botWhite: BOTS[whiteKey],
        botBlack: BOTS[blackKey],
        botWhiteName: BOTS[whiteKey].name,
        botBlackName: BOTS[blackKey].name,
        channelId: pending.channelId,
        guildId: pending.guildId,
        key,
        channel: pending.channel,
        lastMove: null,
        drawOffer: null,
        createdAt: Date.now(),
        expiresAt: Date.now() + GAME_TTL_MS,
    };
    games.set(key, game);
    lockPlayer(game.creator, key);
    scheduleExpiry(key, game);
    const result = await sendGame(context, game, true);
    if (pending.botBattle) return runBotBattle(game, key);
    return result;
}

async function resign(context, key) {
    const game = games.get(key);
    if (!game) return reply(context, '♟️ There is no active game in this channel.', true);
    const userId = context.user?.id || context.author?.id;
    if (userId !== game.creator && userId !== game.white && userId !== game.black) return reply(context, 'You are not one of the players in this game.', true);
    clearExpiry(game);
    game.ended = true;
    unlockGamePlayers(game, key);
    if (game.botBattle) return editEndedGame(context, game, `🛑 The ${battleLabel(game)} battle was stopped.\n${finalScore(game, 'draw')}`);
    const winner = userId === game.white ? 'black' : 'white';
    return editEndedGame(context, game, `🏳️ <@${userId}> resigned. The game is over.\n${finalScore(game, winner)}`);
}

async function joinQueue(context, key) {
    const game = games.get(key);
    if (!game) return reply(context, '♟️ There is no open chess queue in this channel.', true);
    if (game.black) return reply(context, 'Another player has already joined this game.', true);
    const userId = context.user?.id || context.author?.id;
    if (!userId || context.user?.bot || userId === game.white) return reply(context, 'Choose a different human player.', true);
    if (activePlayers.has(userId)) return reply(context, 'You already have an active chess game. Finish it before joining another.', true);
    game.black = userId;
    lockPlayer(game.black, key);
    refreshExpiry(key, game, GAME_TTL_MS);
    return sendGame(context, game, true, true);
}

async function rematch(context, key) {
    const game = games.get(key);
    if (!game || !game.ended) return reply(context, '♟️ This game is still active or has expired.', true);
    const userId = context.user?.id || context.author?.id;
    if (userId !== game.creator && (userId !== game.white && (!game.againstBot && userId !== game.black))) {
        return reply(context, 'You are not one of the players in this game.', true);
    }
    if (!game.black) return reply(context, '♟️ There is no opponent to rematch.', true);
    if (userId !== game.creator && userId !== game.white && userId !== game.black) {
        return reply(context, 'Only a player or the game creator can start a rematch.', true);
    }
    game.chess = new Chess();
    game.captureScore = { w: 0, b: 0 };
    game.moveCount = 0;
    game.lastMove = null;
    game.drawOffer = null;
    game.ended = false;
    game.expired = false;
    lockPlayer(game.creator, key);
    if (!game.botBattle && game.black) lockPlayer(game.black, key);
    refreshExpiry(key, game, GAME_TTL_MS);
    const result = await sendGame(context, game, true);
    if (game.botBattle) return runBotBattle(game, key);
    return result;
}

async function stopQueue(context, key) {
    const game = games.get(key);
    if (!game && context.isButton?.()) return updateStaleGameMessage(context, '⏰ This chess queue has expired or is no longer active.');
    if (!game) return reply(context, '♟️ This chess queue has expired or already ended.', true);
    const userId = context.user?.id || context.author?.id;
    if (game.black) return reply(context, 'A player has already joined this game. Use Resign to stop it.', true);
    if (userId !== game.white) return reply(context, 'Only the player who started the queue can stop it.', true);
    clearExpiry(game);
    games.delete(key);
    unlockGamePlayers(game, key);
    return editEndedGame(context, game, '🛑 The chess queue was stopped. No opponent joined.');
}

function chessKey(guildId, channelId) {
    return `${guildId || `dm:${channelId}`}:${channelId}`;
}

function updateStaleGameMessage(interaction, description) {
    if (!interaction.update) return chessInteractionReply(interaction, description);
    return interaction.update({
        content: description,
        embeds: [new EmbedBuilder().setTitle('♟️ Chess').setDescription(description).setColor(0x5865f2)],
        components: [],
    });
}

function chessInteractionReply(interaction, content) {
    return interaction.reply({ content, ephemeral: Boolean(interaction.guildId) });
}

function scheduleExpiry(key, game) {
    game.expiryTimer = setTimeout(() => expireGame(key, game), Math.max(0, game.expiresAt - Date.now()));
    game.expiryTimer.unref?.();
}

function refreshExpiry(key, game, duration) {
    clearExpiry(game);
    game.expiresAt = Date.now() + duration;
    scheduleExpiry(key, game);
}

async function expireGame(key, game) {
    if (games.get(key) !== game || game.expired) return;
    game.expired = true;
    clearExpiry(game);
    games.delete(key);
    unlockGamePlayers(game, key);
    const message = game.black
        ? '⏰ This chess game expired after 30 minutes of inactivity. Start a new game with `/chess`.'
        : '⏰ This chess queue expired after 1 minute because no opponent joined. Start a new game with `/chess`.';
    if (game.message?.edit) {
        await game.message.edit(chessPayload(game, [], message)).catch(error => {
            console.error('❌ Failed to update expired chess game:', error.message || error);
        });
    } else if (game.channel?.send) {
        await game.channel.send(message).catch(error => {
            console.error('❌ Failed to announce expired chess game:', error.message || error);
        });
    }
}

async function offerDraw(context, key) {
    const game = games.get(key);
    if (!game) return reply(context, '♟️ There is no active game in this channel.', true);
    const userId = context.user?.id || context.author?.id;
    if (userId !== game.white && userId !== game.black) return reply(context, 'You are not one of the players in this game.', true);
    if (!game.black) return reply(context, 'Waiting for Black to join first.', true);
    if (game.againstBot) return reply(context, '🤖 Adonis does not accept draw offers yet. You can resign or play until the game ends.', true);
    if (game.drawOffer) return reply(context, 'A draw offer is already waiting for a response.', true);
    game.drawOffer = { from: userId };
    return sendGame(context, game, true);
}

async function sendGame(context, game, fresh, joined = false, ending = null) {
    const key = game.key || chessKey(game.guildId, game.channelId);
    const rows = [];
    if (!ending && game.black && !game.botBattle) {
        rows.push(...pieceRows(game, 0));
    } else if (!ending && !game.botBattle) {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`chess|${key}|join`).setLabel('Join as Black').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId(`chess|${key}|stop-queue`).setLabel('Stop queue').setStyle(ButtonStyle.Danger)
        ));
    }
    if (!ending && game.black && !game.againstBot && !game.botBattle) {
        if (game.drawOffer) {
            rows.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`chess|${key}|draw-accept`).setLabel('Accept draw').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`chess|${key}|draw-decline`).setLabel('Decline draw').setStyle(ButtonStyle.Secondary)
            ));
        } else {
            rows.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`chess|${key}|draw`).setLabel('Offer draw').setStyle(ButtonStyle.Secondary),
                new ButtonBuilder().setCustomId(`chess|${key}|resign`).setLabel('Resign').setStyle(ButtonStyle.Danger)
            ));
        }
    } else if (!ending && game.black && game.againstBot && !game.botBattle) {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`chess|${key}|resign`).setLabel('Resign').setStyle(ButtonStyle.Danger)
        ));
    } else if (!ending && game.botBattle) {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`chess|${key}|resign`).setLabel('Stop battle').setStyle(ButtonStyle.Danger)
        ));
    }
    const variantText = `\n**${VARIANTS[game.variant]?.name || 'Classic'}:** ${VARIANTS[game.variant]?.description || VARIANTS.classic.description}`;
    const scoreText = game.variant === 'loot' ? `\nLoot: White **${game.captureScore.w}** — Black **${game.captureScore.b}** / 10` : '';
    const description = ending || (game.black
        ? `White: ${game.botBattle ? botLabel(game.botWhite, game.botWhiteName) : `<@${game.white}>`}  •  Black: ${game.botBattle ? botLabel(game.botBlack, game.botBlackName) : (game.againstBot ? botLabel(game.botBlack, game.botBlackName) : `<@${game.black}>`)}\nTurn: **${game.chess.turn() === 'w' ? 'White' : 'Black'}**${game.chess.inCheck() ? ' — check!' : ''}${game.lastMove ? `\nLast move: **${typeof game.lastMove === 'string' ? game.lastMove : game.lastMove.san}**` : ''}${game.drawOffer ? `\n🤝 <@${game.drawOffer.from}> offered a draw. The other player can accept or decline.` : ''}${scoreText}${variantText}`
        : `White: <@${game.white}>\nWaiting for an opponent to join.`);
    return respond(context, game, rows, description, fresh || joined);
}

function botLabel(bot, displayName) {
    return `🤖 ${displayName} (${bot.elo} Elo)`;
}

function battleLabel(game) {
    const white = game.botWhiteName || game.botWhite?.name || 'White bot';
    const black = game.botBlackName || game.botBlack?.name || 'Black bot';
    return `${white} vs ${black}`;
}



function pieceRows(game, page) {
    const moves = getLegalMoves(game);
    const origins = [...new Set(moves.map(move => move.from))];
    const pageSize = 10;
    const start = page * pageSize;
    const visible = origins.slice(start, start + pageSize);
    const rows = [];
    for (let index = 0; index < visible.length; index += 5) {
        rows.push(new ActionRowBuilder().addComponents(visible.slice(index, index + 5).map(square =>
            new ButtonBuilder()
                .setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|piece|${square}`)
                .setLabel(`${pieceLabel(game, square)} ${square}`)
                .setStyle(ButtonStyle.Primary)
        )));
    }
    if (origins.length > pageSize) {
        rows.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|page|${page ? page - 1 : 0}`).setLabel('Previous').setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
            new ButtonBuilder().setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|page|${page + 1}`).setLabel('More pieces').setStyle(ButtonStyle.Secondary).setDisabled(start + pageSize >= origins.length)
        ));
    }
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|back`).setLabel('Refresh pieces').setStyle(ButtonStyle.Secondary)));
    return rows.slice(0, 5);
}

function sendPieceChoices(context, game, page) {
    return respond(context, game, pieceRows(game, page), 'Tap the piece you want to move. The buttons show the piece name and square.', true);
}

function sendDestinations(context, game, from, page) {
    const moves = getLegalMoves(game).filter(move => move.from === from);
    const pageSize = 20;
    const visible = moves.slice(page * pageSize, page * pageSize + pageSize);
    const rows = [];
    for (let index = 0; index < visible.length; index += 5) {
        rows.push(new ActionRowBuilder().addComponents(visible.slice(index, index + 5).map(move =>
            new ButtonBuilder()
                .setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|dest|${from}:${move.to}`)
                .setLabel(`${move.to}${move.captured ? ' capture' : ''}`)
                .setStyle(move.captured ? ButtonStyle.Danger : ButtonStyle.Success)
        )));
    }
    rows.push(new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|back`).setLabel('Choose another piece').setStyle(ButtonStyle.Secondary)
    ));
    return respond(context, game, rows.slice(0, 5), `**${pieceLabel(game, from)} on ${from}** — tap a legal destination.`, true);
}

function pieceLabel(game, square) {
    const piece = game.chess.get(square);
    return ({ p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' }[piece?.type] || 'Piece');
}

async function respond(context, game, components, description, defer = false) {
    const payload = chessPayload(game, components, description);
    let result;
    if (context.isChatInputCommand?.() && !context.replied && !context.deferred) result = await context.reply(payload);
    else if (context.isButton?.() || context.isStringSelectMenu?.() || context.isModalSubmit?.()) result = await context.update(payload);
    else if (context.edit) result = await context.edit(payload);
    else result = await context.channel.send(payload);
    if (context.fetchReply) game.message = await context.fetchReply().catch(() => null);
    else if (result?.edit) game.message = result;
    else if (context.message?.edit) game.message = context.message;
    return result;
}

function chessPayload(game, components, description) {
    return { content: description, embeds: [new EmbedBuilder().setTitle('♟️ Chess').setDescription(description).setColor(0x5865f2)], components, files: [boardAttachment(game)] };
}

async function editEndedGame(context, game, description) {
    const components = game.black && !game.expired
        ? [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`chess|${game.key || chessKey(game.guildId, game.channelId)}|rematch`).setLabel('Rematch').setStyle(ButtonStyle.Primary)
        )]
        : [];
    const payload = chessPayload(game, components, description);
    if (context.isButton?.()) return context.update(payload);
    if (game.message?.edit) return game.message.edit(payload);
    if (context.editReply && (context.replied || context.deferred)) return context.editReply(payload);
    return context.reply?.({ content: description, ephemeral: Boolean(context.guildId) });
}

function reply(context, content, ephemeral) {
    if (context.reply) return context.reply({ content, ephemeral: Boolean(ephemeral && context.guildId) });
    return context.channel.send(content);
}

async function makeMove(context, game, key, from, to, promotion, player) {
    const legal = getLegalMoves(game).find(move => move.from === from && move.to === to);
    if (!legal) return chessInteractionReply(context, '❌ That move is not legal. Try again.');
    if (legal.promotion && !promotion) return chessInteractionReply(context, '❌ Choose a promotion piece: q, r, b, or n.');
    try {
        game.chess.move({ from, to, promotion: promotion || 'q' });
        applyVariantAfterMove(game, legal);
    } catch {
        return chessInteractionReply(context, '❌ That move is not legal. Try again.');
    }
    game.lastMove = { san: legal.san, from: legal.from, to: legal.to };
    const variantResult = getVariantResult(game);
    const normalGameOver = game.variant !== 'giveaway' && game.chess.isGameOver();
    if (normalGameOver || variantResult) {
        const result = variantResult || (game.chess.isCheckmate() ? `Checkmate — <@${player}> wins!` :
            game.chess.isStalemate() ? 'Stalemate — draw!' : 'Draw — no legal moves remain.');
        clearExpiry(game);
        game.ended = true;
        const winner = variantResult?.startsWith('White') ? 'white' : variantResult?.startsWith('Black') ? 'black' :
            game.chess.isCheckmate() ? (player === game.white ? 'white' : 'black') : 'draw';
        return editEndedGame(context, game, `${result}\n${finalScore(game, winner)}`);
    }
    if (game.againstBot) {
        await sendGame(context, game, true);
        return makeBotMove(context, game, key);
    }
    return sendGame(context, game, true);
}

async function makeBotMove(context, game, key) {
    if (games.get(key) !== game || isGameOverForVariant(game) || game.chess.turn() !== 'b') return;
    await new Promise(resolve => setTimeout(resolve, 700));
    if (games.get(key) !== game || isGameOverForVariant(game)) return;
    const move = chooseBotMove(game.chess, game, game.botBlack);
    if (!move) return;
    game.chess.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    applyVariantAfterMove(game, move);
    game.lastMove = { san: move.san, from: move.from, to: move.to };
    const variantResult = getVariantResult(game);
    if (isGameOverForVariant(game) || variantResult) {
        const result = variantResult || (game.chess.isCheckmate() ? 'Checkmate — 🤖 Adonis wins!' :
            game.chess.isStalemate() ? 'Stalemate — draw!' : 'Draw — no legal moves remain.');
        clearExpiry(game);
        game.ended = true;
        unlockGamePlayers(game, key);
        const winner = variantResult?.startsWith('White') ? 'white' : variantResult?.startsWith('Black') ? 'black' :
            game.chess.isCheckmate() ? 'black' : 'draw';
        return editEndedGame(game.message || context, game, `${result}\n${finalScore(game, winner)}`);
    }

    return sendGame(game.message || context, game, true);
}

async function runBotBattle(game, key) {
    if (games.get(key) !== game || game.ended || game.expired || isGameOverForVariant(game)) return;
    await new Promise(resolve => setTimeout(resolve, 900));
    if (games.get(key) !== game || game.ended || game.expired || isGameOverForVariant(game)) return;

    try {
        const profile = game.chess.turn() === 'w' ? game.botWhite : game.botBlack;
        const move = chooseBotMove(game.chess, game, profile);
        if (!move) return finishBotBattle(game, key, 'Draw — no legal moves remain.', 'draw');
        game.chess.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
        applyVariantAfterMove(game, move);
        game.lastMove = { san: move.san, from: move.from, to: move.to };
        const variantResult = getVariantResult(game);
        if (isGameOverForVariant(game) || variantResult) {
            const result = variantResult || (game.chess.isCheckmate()
                ? `Checkmate — ${game.chess.turn() === 'w' ? botLabel(game.botBlack, game.botBlackName) : botLabel(game.botWhite, game.botWhiteName)} wins!`
                : game.chess.isStalemate() ? 'Stalemate — draw!' : 'Draw — no legal moves remain.');
            const winner = variantResult?.startsWith('White') ? 'white' : variantResult?.startsWith('Black') ? 'black' :
                game.chess.isCheckmate() ? (game.chess.turn() === 'w' ? 'black' : 'white') : 'draw';
            return finishBotBattle(game, key, result, winner);
        }
        await updateBotBoard(game);
        game.botTimer = setTimeout(() => runBotBattle(game, key), 900);
        game.botTimer.unref?.();
        return game.botTimer;
    } catch (error) {
        console.error('❌ Chess bot battle stopped unexpectedly:', error.message || error);
        return finishBotBattle(game, key, '⚠️ The bot battle stopped because a move could not be completed.', 'draw');
    }
}

async function finishBotBattle(game, key, description, winner) {
    clearExpiry(game);
    if (game.botTimer) clearTimeout(game.botTimer);
    game.botTimer = null;
    game.ended = true;
    unlockGamePlayers(game, key);
    return editEndedGame(game.message || game.channel, game, `${description}\n${finalScore(game, winner)}`);
}

async function updateBotBoard(game) {
    if (game.message?.edit) {
        const result = await game.message.edit(chessPayload(game, botBattleRows(game), botBattleDescription(game)));
        game.message = result || game.message;
        return result;
    }
    if (game.channel?.send) {
        const result = await game.channel.send(chessPayload(game, botBattleRows(game), botBattleDescription(game)));
        if (result?.edit) game.message = result;
        return result;
    }
    throw new Error('The bot battle has no editable board message or channel.');
}

function botBattleRows(game) {
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`chess|${game.key}|resign`).setLabel('Stop battle').setStyle(ButtonStyle.Danger)
    )];
}

function botBattleDescription(game) {
    const variant = VARIANTS[game.variant] || VARIANTS.classic;
    return `White: ${botLabel(game.botWhite, game.botWhiteName)}  •  Black: ${botLabel(game.botBlack, game.botBlackName)}\nTurn: **${game.chess.turn() === 'w' ? 'White' : 'Black'}**${game.chess.inCheck() ? ' — check!' : ''}${game.lastMove ? `\nLast move: **${game.lastMove.san}**` : ''}\n**${variant.name}:** ${variant.description}`;
}

function clearExpiry(game) {
    if (game.expiryTimer) clearTimeout(game.expiryTimer);
    game.expiryTimer = null;
}

function lockPlayer(userId, key) {
    activePlayers.set(userId, key);
}

function unlockPlayer(userId, key) {
    if (activePlayers.get(userId) === key) activePlayers.delete(userId);
}

function unlockGamePlayers(game, key) {
    unlockPlayer(game.creator, key);
    unlockPlayer(game.white, key);
    unlockPlayer(game.black, key);
}

async function stopActiveGames(userId) {
    let stopped = 0;
    for (const [key, game] of games) {
        if (game.ended || ![game.creator, game.white, game.black].includes(userId)) continue;
        clearExpiry(game);
        game.ended = true;
        games.delete(key);
        unlockGamePlayers(game, key);
        stopped += 1;
        if (game.message?.edit) {
            await game.message.edit(chessPayload(game, [], `🛑 Chess game stopped by <@${userId}>. The game is over.`)).catch(error => {
                console.error('❌ Failed to update remotely stopped chess game:', error.message || error);
            });
        }
    }
    return stopped;
}

async function handleMessageDelete(message) {
    if (!message?.id) return false;

    for (const [key, pending] of botPickers) {
        if (pending.message?.id !== message.id) continue;
        if (pending.expiryTimer) clearTimeout(pending.expiryTimer);
        botPickers.delete(key);
        unlockPlayer(pending.creator, key);
        if (message.channel?.send) {
            await message.channel.send('⛔ The chess setup message was deleted, so the setup was cancelled.');
        }
        return true;
    }

    for (const [key, game] of games) {
        if (game.message?.id !== message.id) continue;
        if (game.ended) return false;
        clearExpiry(game);
        game.ended = true;
        games.delete(key);
        unlockGamePlayers(game, key);
        if (message.channel?.send) {
            await message.channel.send('⛔ The chess board was deleted, so the game has been stopped.');
        }
        return true;
    }
    return false;
}

function finalScore(game, winner) {
    if (winner === 'white') return 'Final score: White 1 — Black 0';
    if (winner === 'black') return 'Final score: White 0 — Black 1';
    return 'Final score: White ½ — Black ½';
}

function getLegalMoves(game) {
    return getVariantMoves(game.chess, game.variant);
}

function getVariantMoves(chess, variant) {
    const moves = chess.moves({ verbose: true });
    if (variant !== 'giveaway') return moves;
    const captures = moves.filter(move => move.captured);
    return captures.length ? captures : moves;
}

function isGameOverForVariant(game) {
    return game.variant !== 'giveaway' && game.chess.isGameOver();
}

function applyVariantAfterMove(game, move) {
    game.moveCount += 1;
    if (move.captured) {
        const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
        game.captureScore[move.color] += values[move.captured] || 0;
    }
    if (game.variant === 'portal') {
        const portals = { a1: 'h8', h8: 'a1', d1: 'e8', e8: 'd1' };
        const paired = portals[move.to];
        if (paired && !game.chess.get(paired)) {
            const piece = game.chess.remove(move.to);
            if (piece) game.chess.put(piece, paired);
        }
    }
    if (game.variant === 'chaos' && game.moveCount % 4 === 0) {
        const pieces = [];
        game.chess.board().forEach((row, rank) => row.forEach((piece, file) => {
            if (piece && piece.type !== 'k') pieces.push({ square: `${String.fromCharCode(97 + file)}${8 - rank}`, piece });
        }));
        const empty = [];
        game.chess.board().forEach((row, rank) => row.forEach((piece, file) => {
            if (!piece) empty.push(`${String.fromCharCode(97 + file)}${8 - rank}`);
        }));
        if (pieces.length && empty.length) {
            const source = pieces[Math.floor(Math.random() * pieces.length)];
            const target = empty[Math.floor(Math.random() * empty.length)];
            game.chess.remove(source.square);
            game.chess.put(source.piece, target);
        }
    }
}

function getVariantResult(game) {
    const turn = game.chess.turn();
    if (game.variant === 'hill') {
        const kingSquare = game.chess.board().flat().findIndex(piece => piece?.type === 'k' && piece.color === (turn === 'w' ? 'b' : 'w'));
        if (kingSquare >= 0) {
            const row = Math.floor(kingSquare / 8);
            const col = kingSquare % 8;
            const square = `${String.fromCharCode(97 + col)}${8 - row}`;
            if (['d4', 'e4', 'd5', 'e5'].includes(square)) return `${turn === 'w' ? 'Black' : 'White'} reached the hill and wins!`;
        }
    }
    if (game.variant === 'loot' && (game.captureScore.w >= 10 || game.captureScore.b >= 10)) {
        return `${game.captureScore.w >= 10 ? 'White' : 'Black'} won the capture rush!`;
    }
    if (game.variant === 'giveaway') {
        const pieces = game.chess.board().flat().filter(Boolean);
        if (!pieces.some(piece => piece.color === 'w' && piece.type !== 'k')) return 'White gave away all their pieces and wins!';
        if (!pieces.some(piece => piece.color === 'b' && piece.type !== 'k')) return 'Black gave away all their pieces and wins!';
        if (!getLegalMoves(game).length) return `${turn === 'w' ? 'Black' : 'White'} wins by having no legal moves in Giveaway!`;
    }
    return null;
}

function chooseBotMove(chess, game = { variant: 'classic' }, profile = BOTS.adonis) {
    const pieceCount = chess.board().flat().filter(Boolean).length;
    const depth = Math.min(profile.depth, pieceCount <= 10 ? 3 : 2);
    const moves = orderBotMoves(chess, getLegalMoves(game));
    if (!moves.length) return null;
    if (depth <= 1) return moves[Math.floor(Math.random() * Math.min(3, moves.length))];
    let bestMove = moves[0];
    let bestScore = -Infinity;
    let alpha = -Infinity;
    for (const move of moves) {
        const next = new Chess(chess.fen());
        next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
        const score = minimax(next, depth - 1, alpha, Infinity, game.variant);
        if (score > bestScore || (score === bestScore && Math.random() > 0.5)) {
            bestScore = score;
            bestMove = move;
        }
        alpha = Math.max(alpha, bestScore);
    }
    if (moves.length > 1 && Math.random() < profile.randomness) {
        return moves[Math.floor(Math.random() * Math.min(3, moves.length))];
    }
    return bestMove;
}

function minimax(chess, depth, alpha, beta, variant = 'classic') {
    if (variant !== 'giveaway' && chess.isCheckmate()) return chess.turn() === 'b' ? -1000000 - depth : 1000000 + depth;
    if (variant !== 'giveaway' && (chess.isDraw() || chess.isStalemate())) return 0;
    if (depth === 0) return evaluatePosition(chess);

    const maximizing = chess.turn() === 'b';
    const moves = orderBotMoves(chess, getVariantMoves(chess, variant));
    if (maximizing) {
        let score = -Infinity;
        for (const move of moves) {
            const next = new Chess(chess.fen());
            next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
            score = Math.max(score, minimax(next, depth - 1, alpha, beta, variant));
            alpha = Math.max(alpha, score);
            if (alpha >= beta) break;
        }
        return score;
    }

    let score = Infinity;
    for (const move of moves) {
        const next = new Chess(chess.fen());
        next.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
        score = Math.min(score, minimax(next, depth - 1, alpha, beta, variant));
        beta = Math.min(beta, score);
        if (alpha >= beta) break;
    }
    return score;
}

function orderBotMoves(chess, moves) {
    const values = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
    return moves.map(move => {
        let score = (move.captured ? values[move.captured] * 10 : 0) +
            (move.promotion ? values[move.promotion] * 10 : 0);
        const centerDistance = Math.abs(3.5 - (move.to.charCodeAt(0) - 97)) +
            Math.abs(3.5 - (Number(move.to[1]) - 1));
        score += 10 - centerDistance;
        if (move.san?.includes('+')) score += 500;
        if (move.san?.includes('#')) score += 100000;
        return { move, score };
    }).sort((a, b) => b.score - a.score).map(entry => entry.move);
}

function evaluatePosition(chess) {
    const values = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
    const board = chess.board();
    let score = 0;
    let whiteBishops = 0;
    let blackBishops = 0;
    for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 8; col += 1) {
            const piece = board[row][col];
            if (!piece) continue;
            const material = values[piece.type];
            const center = 14 - (Math.abs(3.5 - col) + Math.abs(3.5 - row)) * 2;
            const advancement = piece.type === 'p'
                ? (piece.color === 'b' ? row - 1 : 6 - row) * 8
                : 0;
            const positional = (piece.type === 'n' || piece.type === 'b' ? center : center / 3) + advancement;
            score += piece.color === 'b' ? material + positional : -(material + positional);
            if (piece.type === 'b') {
                if (piece.color === 'b') blackBishops += 1;
                else whiteBishops += 1;
            }
        }
    }
    if (blackBishops >= 2) score += 30;
    if (whiteBishops >= 2) score -= 30;
    score += (chess.moves().length * (chess.turn() === 'b' ? 2 : -2));
    if (chess.inCheck()) score += chess.turn() === 'w' ? 35 : -35;
    return score;
}

function boardAttachment(game) {
    const chess = game.chess;
    const board = chess.board();
    const margin = 32, size = 640, cell = 80, imageSize = size + margin * 2;
    const png = new PNG({ width: size, height: size });
    const colors = [[238, 238, 210], [118, 150, 86]];
    const setPixel = (x, y, color) => {
        if (x < 0 || y < 0 || x >= size || y >= size) return;
        const i = (y * size + x) * 4;
        png.data[i] = color[0]; png.data[i + 1] = color[1]; png.data[i + 2] = color[2]; png.data[i + 3] = 255;
    };
    const fillRect = (x, y, w, h, color) => {
        for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) setPixel(px, py, color);
    };
    const lastMoveSquares = new Set(game.lastMove && typeof game.lastMove !== 'string' ? [game.lastMove.from, game.lastMove.to] : []);
    let checkedKing = null;
    if (chess.inCheck()) {
        for (let row = 0; row < 8; row += 1) {
            for (let col = 0; col < 8; col += 1) {
                const piece = board[row][col];
                if (piece?.type === 'k' && piece.color === chess.turn()) {
                    checkedKing = `${String.fromCharCode(97 + col)}${8 - row}`;
                }
            }
        }
    }
    const moveHighlight = [224, 190, 55];
    const checkHighlight = [205, 55, 55];
    const flipped = chess.turn() === 'b';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const boardRow = flipped ? 7 - row : row;
        const boardCol = flipped ? 7 - col : col;
        const piece = board[boardRow][boardCol];
        const x = col * cell, y = row * cell;
        const square = `${String.fromCharCode(97 + boardCol)}${8 - boardRow}`;
        const highlight = square === checkedKing ? checkHighlight : lastMoveSquares.has(square) ? moveHighlight : null;
        fillRect(x, y, cell, cell, highlight || colors[(boardRow + boardCol) % 2]);
        if (piece) drawPiece(png, x + 40, y + 40, piece.type, piece.color, setPixel);
    }
    const output = new PNG({ width: imageSize, height: imageSize });
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const source = (y * size + x) * 4;
        const target = ((y + margin) * imageSize + x + margin) * 4;
        output.data[target] = png.data[source];
        output.data[target + 1] = png.data[source + 1];
        output.data[target + 2] = png.data[source + 2];
        output.data[target + 3] = 255;
    }
    const labelColor = [245, 245, 245];
    const files = flipped ? 'hgfedcba' : 'abcdefgh';
    files.split('').forEach((label, index) => drawTinyText(output, label, margin + index * cell + 34, margin + size + 8, labelColor));
    for (let index = 0; index < 8; index += 1) {
        const rank = flipped ? index + 1 : 8 - index;
        drawTinyText(output, String(rank), 12, margin + index * cell + 38, labelColor);
    }
    return new AttachmentBuilder(PNG.sync.write(output), { name: 'chess-board.png' });
}

function drawPiece(png, cx, cy, type, color, setPixel) {
    const glyphs = {
        k: ['    ###    ', '    ###    ', '  #######  ', '    ###    ', '  #######  ', '   #####   ', '  #######  ', '    ###    ', '   #####   ', '  #######  ', '  #######  ', ' ######### ', '###########'],
        q: ['   #####   ', '  ## # ##  ', '  #######  ', '   #####   ', '  #######  ', ' ######### ', '   #####   ', '  #######  ', '  #######  ', '  #######  ', ' ######### ', '###########', '###########'],
        r: [' #### #### ', ' ######### ', ' ######### ', '    ###    ', '    ###    ', '  #######  ', '  #######  ', '  #######  ', '  #######  ', '  #######  ', ' ######### ', '###########', '###########'],
        b: ['    ###    ', '   #####   ', '  #######  ', '    ###    ', '   #####   ', '  #######  ', '   #####   ', '  #######  ', ' #### #### ', '  #######  ', '  #######  ', ' ######### ', '###########'],
        n: ['  #######  ', ' ######### ', ' #######   ', ' ####      ', ' #######   ', ' ########  ', ' #######   ', ' #######   ', ' #######   ', '  #######  ', ' ######### ', '###########', '###########'],
        p: ['    ###    ', '   #####   ', '  #######  ', '   #####   ', '    ###    ', '   #####   ', '  #######  ', '   #####   ', '   #####   ', '  #######  ', ' ######### ', '###########', '###########'],
    }[type];
    const pixel = 4;
    const foreground = color === 'w' ? [248, 250, 255] : [34, 40, 52];
    const highlight = color === 'w' ? [255, 255, 255] : [92, 105, 128];
    const midtone = color === 'w' ? [190, 204, 224] : [55, 65, 84];
    const outline = color === 'w' ? [25, 35, 52] : [220, 230, 245];
    const shadow = [8, 12, 20];
    const startX = cx - (glyphs[0].length * pixel) / 2;
    const startY = cy - (glyphs.length * pixel) / 2;
    const isFilled = (row, col) => glyphs[row]?.[col] === '#';
    glyphs.forEach((line, row) => [...line].forEach((on, col) => {
        if (on !== '#') return;
        const x = startX + col * pixel;
        const y = startY + row * pixel;
        const edge = !isFilled(row - 1, col) || !isFilled(row + 1, col) ||
            !isFilled(row, col - 1) || !isFilled(row, col + 1);
        for (let dy = 0; dy < pixel; dy++) {
            for (let dx = 0; dx < pixel; dx++) {
                if (edge) setPixel(x + dx + 2, y + dy + 3, shadow);
                const topLight = row < 4 && col < line.length / 2;
                const lowerShadow = row > glyphs.length - 4 || col > line.length * 0.7;
                setPixel(x + dx, y + dy, edge ? outline : topLight ? highlight : lowerShadow ? midtone : foreground);
            }
        }
    }));
}

function drawTinyText(png, text, x, y, color) {
    const glyphs = {
        a: ['01110', '10001', '11111', '10001', '10001'],
        b: ['11110', '10001', '11110', '10001', '11110'],
        c: ['01111', '10000', '10000', '10000', '01111'],
        d: ['11110', '10001', '10001', '10001', '11110'],
        e: ['11111', '10000', '11110', '10000', '11111'],
        f: ['11111', '10000', '11110', '10000', '10000'],
        g: ['01111', '10000', '10111', '10001', '01111'],
        h: ['10001', '10001', '11111', '10001', '10001'],
        '1': ['00100', '01100', '00100', '00100', '01110'],
        '2': ['01110', '10001', '00010', '00100', '11111'],
        '3': ['11110', '00001', '00110', '00001', '11110'],
        '4': ['10010', '10010', '11111', '00010', '00010'],
        '5': ['11111', '10000', '11110', '00001', '11110'],
        '6': ['01110', '10000', '11110', '10001', '01110'],
        '7': ['11111', '00001', '00010', '00100', '00100'],
        '8': ['01110', '10001', '01110', '10001', '01110'],
    }[text.toLowerCase()];
    if (!glyphs) return;
    glyphs.forEach((line, row) => [...line].forEach((on, col) => {
        if (on === '1') {
            for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
                const i = ((y + row * 3 + dy) * png.width + x + col * 3 + dx) * 4;
                png.data[i] = color[0]; png.data[i + 1] = color[1]; png.data[i + 2] = color[2]; png.data[i + 3] = 255;
            }
        }
    }));
}

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const economy = require('../../services/economyStore');

const HOUSE_EDGE = 0.45; // 45% chance to win, 55% chance to lose

const GAME_VARIATIONS = [
    {
        id: 'coin',
        title: 'Coin Toss',
        description: 'Flip a coin. Pick Heads or Tails to win double your bet.',
        choices: [
            { id: 'heads', label: 'Heads', style: ButtonStyle.Primary, emoji: '🪙' },
            { id: 'tails', label: 'Tails', style: ButtonStyle.Secondary, emoji: '🪙' }
        ],
        formatChoice(choice) {
            return choice.charAt(0).toUpperCase() + choice.slice(1);
        },
        resolve(picked) {
            const actual = Math.random() < 0.5 ? 'heads' : 'tails';
            const won = picked === actual;
            return {
                won,
                multiplier: 2,
                pickedLabel: this.formatChoice(picked),
                outcomeDescription: `The coin landed on **${this.formatChoice(actual)}**.`,
                title: won ? '✅ Coin Toss Win' : '💀 Coin Toss Lose',
                footer: won ? 'A clean flip and a clean win.' : 'The coin had other plans.'
            };
        }
    },
    {
        id: 'card',
        title: 'Suit Seeker',
        description: 'Choose a suit. Draw one card from a full deck—match the suit and win 4x your bet.',
        choices: [
            { id: 'hearts', label: 'Hearts', style: ButtonStyle.Danger, emoji: '♥️' },
            { id: 'diamonds', label: 'Diamonds', style: ButtonStyle.Secondary, emoji: '♦️' },
            { id: 'clubs', label: 'Clubs', style: ButtonStyle.Success, emoji: '♣️' },
            { id: 'spades', label: 'Spades', style: ButtonStyle.Primary, emoji: '♠️' }
        ],
        formatChoice(choice) {
            return choice.charAt(0).toUpperCase() + choice.slice(1);
        },
        resolve(picked) {
            const suits = ['hearts', 'diamonds', 'clubs', 'spades'];
            const actual = suits[Math.floor(Math.random() * suits.length)];
            const suitEmoji = {
                hearts: '♥️', diamonds: '♦️', clubs: '♣️', spades: '♠️'
            };
            const won = picked === actual;
            return {
                won,
                multiplier: 4,
                pickedLabel: this.formatChoice(picked),
                outcomeDescription: `You drew **${suitEmoji[actual]} ${this.formatChoice(actual)}**.`,
                title: won ? '✅ Suit Seeker Success' : '💀 Suit Seeker Miss',
                footer: won ? 'The card matched your intuition.' : 'The deck was not on your side.'
            };
        }
    },
    {
        id: 'dice',
        title: 'Lucky Six',
        description: 'Pick the exact face of a six-sided die. Hit the number and win 5x your bet.',
        choices: [
            { id: '1', label: '1', style: ButtonStyle.Primary },
            { id: '2', label: '2', style: ButtonStyle.Secondary },
            { id: '3', label: '3', style: ButtonStyle.Success },
            { id: '4', label: '4', style: ButtonStyle.Primary },
            { id: '5', label: '5', style: ButtonStyle.Secondary },
            { id: '6', label: '6', style: ButtonStyle.Success }
        ],
        formatChoice(choice) {
            return choice;
        },
        resolve(picked) {
            const roll = Math.floor(Math.random() * 6) + 1;
            const won = String(roll) === picked;
            return {
                won,
                multiplier: 5,
                pickedLabel: picked,
                outcomeDescription: `The die rolled a **${roll}**.`,
                title: won ? '✅ Lucky Six Hit' : '💀 Lucky Six Miss',
                footer: won ? 'Exact prediction pays off!' : 'Close, but not exact.'
            };
        }
    },
    {
        id: 'roulette',
        title: 'Roulette Wheel',
        description: 'Choose Red, Black, or Green. Red/Black win 2x, Green wins 12x, and zero is rare.',
        choices: [
            { id: 'red', label: 'Red', style: ButtonStyle.Danger, emoji: '🔴' },
            { id: 'black', label: 'Black', style: ButtonStyle.Secondary, emoji: '⚫' },
            { id: 'green', label: 'Green', style: ButtonStyle.Success, emoji: '🟢' }
        ],
        formatChoice(choice) {
            return choice.charAt(0).toUpperCase() + choice.slice(1);
        },
        resolve(picked) {
            const number = Math.floor(Math.random() * 37);
            const color = number === 0 ? 'green' : (number % 2 === 0 ? 'black' : 'red');
            const won = color === picked;
            const multiplier = picked === 'green' ? 12 : 2;
            return {
                won,
                multiplier,
                pickedLabel: this.formatChoice(picked),
                outcomeDescription: number === 0
                    ? 'The wheel landed on **0 (green)**.'
                    : `The wheel landed on **${this.formatChoice(color)} ${number}**.`,
                title: won ? `✅ Roulette ${multiplier}x Win` : '💀 Roulette Lose',
                footer: won ? 'The wheel favored your choice.' : 'The wheel spun against you.'
            };
        }
    }
];

const pickRandomGame = () => GAME_VARIATIONS[Math.floor(Math.random() * GAME_VARIATIONS.length)];
const normalizeGameKey = (value) => {
    if (!value) return null;
    return value.toString().trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
};

const findGame = (value) => {
    const normalized = normalizeGameKey(value);
    if (!normalized) return null;
    return GAME_VARIATIONS.find(game => {
        const idKey = normalizeGameKey(game.id);
        const titleKey = normalizeGameKey(game.title);
        return normalized === idKey || normalized === titleKey;
    });
};
const getGameById = (id) => GAME_VARIATIONS.find(game => normalizeGameKey(game.id) === normalizeGameKey(id));
const resolveGameInput = (value) => {
    if (!value) return null;
    return GAME_VARIATIONS.find(game => {
        const normalized = normalizeGameKey(value);
        return normalizeGameKey(game.id) === normalized
            || normalizeGameKey(game.title) === normalized;
    });
};

module.exports = {
    name: 'gamble',
    description: 'Bet aura and choose a gambling game. Defaults to coin flip if no game is selected.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'amount',
            description: 'The amount of aura to bet (or "all" / "half").',
            type: 3, // STRING so we can accept "all"/"half" too
            required: true
        },
        {
            name: 'game',
            description: 'Optional game to play. Defaults to coin flip if not provided.',
            type: 3,
            required: false,
            choices: [
                { name: 'Coin Flip', value: 'coin' },
                { name: 'Card Draw', value: 'card' },
                { name: 'Dice Roll', value: 'dice' },
                { name: 'Roulette Spin', value: 'roulette' }
            ]
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const userId = isSlash ? context.user.id : context.author.id;
        const userTag = isSlash ? context.user.tag : context.author.tag;
        let deferred = false;
        if (isSlash) {
            await context.deferReply();
            deferred = true;
        }

        let betInput;
        if (isSlash) {
            betInput = context.options.getString('amount');
        } else {
            betInput = args[0] || '';
        }

        try {
            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load your economy profile: ${error}`;
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }

            // Resolve the bet amount
            let bet;
            const lower = betInput.toLowerCase();
            if (lower === 'all' || lower === 'max' || lower === 'everything') {
                bet = profile.aura;
            } else if (lower === 'half') {
                bet = Math.floor(profile.aura / 2);
            } else {
                bet = parseInt(betInput, 10);
            }

            if (!Number.isInteger(bet) || bet <= 0 || bet > profile.aura) {
                const msg = `❌ Invalid bet. You have **${profile.aura} aura**. Bet a positive amount, or use \`all\` / \`half\`.`;
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }

            const selectedGameValue = isSlash ? context.options.getString('game') : args.slice(1).join(' ');
            let chosenGame = null;
            if (selectedGameValue) {
                chosenGame = resolveGameInput(selectedGameValue);
            }

            if (selectedGameValue && !chosenGame) {
                const validNames = GAME_VARIATIONS.map(g => `${g.id} (${g.title})`).join(', ');
                const msg = `❌ Invalid game choice. Valid options are: ${validNames}.`;
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }

            const game = chosenGame || getGameById('coin');
            let lockHeld = false;
            let betReserved = false;

            // Acquire per-user action lock to prevent concurrent economy actions
            const lockRes = await economy.tryAcquireUserLock(userId, 'gamble', 60000);
            if (!lockRes.success) {
                const active = lockRes.current || lockRes.lock;
                const expires = active && active.expiresAt ? Math.max(0, active.expiresAt - Date.now()) : 0;
                const secs = Math.ceil(expires / 1000);
                const msg = `❌ You already have an active economy action (${(active && active.action) || 'unknown'}) — try again in ${secs}s.`;
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }
            lockHeld = true;

            // Reserve the bet immediately so users can't change their balance
            // between placing the bet and resolving the result.
            const reserveRes = await economy.removeAura(userId, bet, 'gamble:reserve', `Reserved ${bet} aura for ${game.title}`);
            if (!reserveRes.success) {
                const msg = `❌ Failed to reserve your bet: ${reserveRes.error || 'Insufficient funds.'}`;
                if (lockHeld) {
                    await economy.releaseUserLock(userId).catch(() => null);
                }
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }
            betReserved = true;

            // Use the up-to-date profile after reservation for display
            const reservedProfile = reserveRes.profile;

            const gameEmbed = new EmbedBuilder()
                .setTitle(`🎰 ${game.title}`)
                .setColor(0xff7b00)
                .setDescription(`${userTag} has **${bet} aura** at stake.\n${game.description}`)
                .addFields({ name: 'Current Balance', value: `**${reservedProfile.aura} aura** ⚡`, inline: false })
                .setFooter({ text: 'Lady Luck is watching...' })
                .setTimestamp();

            const rows = [];
            let currentRow = new ActionRowBuilder();

            for (const choice of game.choices) {
                const button = new ButtonBuilder()
                    .setCustomId(choice.id)
                    .setLabel(choice.label)
                    .setStyle(choice.style);

                if (choice.emoji) {
                    button.setEmoji(choice.emoji);
                }

                currentRow.addComponents(button);

                if (currentRow.components.length === 5) {
                    rows.push(currentRow);
                    currentRow = new ActionRowBuilder();
                }
            }

            if (currentRow.components.length > 0) {
                rows.push(currentRow);
            }

            let reply;
            if (isSlash) {
                reply = await context.editReply({ embeds: [gameEmbed], components: rows, fetchReply: true });
            } else {
                reply = await context.reply({ embeds: [gameEmbed], components: rows, fetchReply: true });
            }

            const collector = reply.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 30000
            });

            collector.on('collect', async (interaction) => {
                if (interaction.user.id !== userId) {
                    return interaction.reply({ content: '❌ This isn\'t your gamble.', ephemeral: true });
                }

                const picked = interaction.customId;
                const result = game.resolve(picked);

                // Refresh profile after user interactions so we show accurate balance
                let finalProfile = (await economy.getProfile(userId)).profile;

                const payoutMultiplier = result.won ? (result.multiplier || 2) : 0;
                const payoutAmount = result.won ? bet * payoutMultiplier : 0;
                const profitAmount = result.won ? bet * (payoutMultiplier - 1) : bet;

                if (result.won) {
                    // User already had bet removed; add back the full payout amount
                    const addRes = await economy.addAura(userId, payoutAmount, 'gamble', `Won ${game.title} bet of ${bet} aura with ${payoutMultiplier}x payout.`);
                    if (addRes.success) finalProfile = addRes.profile;
                } else {
                    // Loss: bet was already removed when reserved, so finalProfile is current
                    // ensure we have the latest snapshot
                    finalProfile = (await economy.getProfile(userId)).profile;
                }

                const resultEmbed = new EmbedBuilder()
                    .setTitle(result.title)
                    .setColor(result.won ? 0x2ecc71 : 0xe74c3c)
                    .setDescription(`${userTag} picked **${result.pickedLabel}**.\n${result.outcomeDescription}`)
                    .addFields(
                        { name: result.won ? 'Winnings' : 'Lost', value: result.won ? `**+${profitAmount} aura** ⚡` : `**-${profitAmount} aura** 💀`, inline: true },
                        { name: 'New Balance', value: `**${finalProfile.aura} aura**`, inline: true }
                    )
                    .setFooter({ text: result.footer })
                    .setTimestamp();

                await interaction.update({ embeds: [resultEmbed], components: [] });
                // release the user lock now that the action completed
                await economy.releaseUserLock(userId).catch(() => null);
                collector.stop();
            });

            collector.on('end', async (collected) => {
                if (collected.size === 0) {
                    const expired = new EmbedBuilder()
                        .setTitle('⏳ Gamble Expired')
                        .setColor(0xffaa00)
                        .setDescription('You took too long to flip the coin. The bet was never placed.')
                        .setTimestamp();
                    try {
                        // Refund the reserved bet since the user never made a choice
                        await economy.addAura(userId, bet, 'gamble:refund', 'Bet refunded due to timeout').catch(() => null);
                        await economy.releaseUserLock(userId).catch(() => null);
                        await reply.edit({ embeds: [expired], components: [] });
                    } catch (err) { /* message may be gone */ }
                }
            });

        } catch (err) {
            console.error('❌ [GAMBLE ERROR]:', err);
            const msg = '❌ An error occurred while processing the gamble.';
            if (betReserved) {
                await economy.addAura(userId, bet, 'gamble:refund', 'Bet refunded due to gamble error').catch(() => null);
            }
            if (lockHeld) {
                await economy.releaseUserLock(userId).catch(() => null);
            }
            if (isSlash) {
                if (context.replied || context.deferred) {
                    await context.editReply({ content: msg }).catch(() => null);
                } else {
                    await context.reply({ content: msg, ephemeral: true }).catch(() => null);
                }
            } else {
                context.reply(msg).catch(() => null);
            }
        }
    }
};

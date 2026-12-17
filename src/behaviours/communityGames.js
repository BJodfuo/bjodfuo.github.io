const games = require('../services/communityGameStore');
const economy = require('../services/economyStore');

module.exports = (client) => {
    client.on('messageCreate', async (message) => {
        if (message.author.bot || message.webhookId || !message.guild) return;

        const result = await games.getConfig(message.guild.id);
        if (!result.success) return;

        const config = result.config;
        if (config.oneWordStory?.channelId === message.channel.id) {
            await handleStory(message);
            return;
        }
        if (config.counting?.channelId === message.channel.id) {
            await handleCounting(message, config.counting);
        }
    });

    client.on('messageDelete', async (message) => {
        await handleCountingDeletion(message);
    });

    client.on('messageUpdate', async (oldMessage, message) => {
        await handleCountingEdit(oldMessage, message);
    });
};

async function handleStory(message) {
    const words = message.content.trim().split(/\s+/).filter(Boolean);
    if (words.length !== 1) {
        await message.delete().catch(() => {});
    }
}

async function handleCounting(message, config) {
    const stateResult = await games.getCountingState(message.guild.id);
    if (!stateResult.success) return;

    const state = stateResult.state;
    const expected = (Number(state.current) || 0) + 1;
    const submitted = parseCountingValue(message.content, config.allowMath !== false);

    // Normal conversation is allowed in the counting channel. Only messages
    // that start with a number or arithmetic expression participate.
    if (submitted === null) return;

    if (submitted !== expected || state.lastUserId === message.author.id) {
        const highestCount = Math.max(
            0,
            Number(state.highestCount) || 0,
            Number(state.current) || 0,
        );
        state.current = 0;
        state.highestCount = highestCount;
        state.lastUserId = null;
        state.reviveUntil = Date.now() + games.REVIVE_WINDOW_MS;
        state.lastMessageId = message.id;
        state.lastMessageValue = null;
        const savedBrokenState = await games.updateCountingState(message.guild.id, state);
        if (!savedBrokenState.success) {
            console.error(`❌ Failed to persist broken counting state for ${message.guild.id}:`, savedBrokenState.error);
            return;
        }
        await message.react('❌').catch(() => {});
        await message.channel.send({
            content: `⚠️ <@${message.author.id}> Count broken at **${highestCount}**. Expected **${expected}**. Counter reset to **1**. Use /revivecounting within 24 hours to restore **${highestCount}**.`,
            allowedMentions: { users: [message.author.id] },
        }).catch(() => {});
        return;
    }

    const previousHighest = Number(state.highestCount) || 0;
    state.current = expected;
    state.highestCount = Math.max(previousHighest, expected);
    state.lastUserId = message.author.id;
    state.lastMessageId = message.id;
    state.lastMessageValue = expected;
    state.reviveUntil = 0;
    const savedState = await games.updateCountingState(message.guild.id, state);
    if (!savedState.success) {
        console.error(`❌ Failed to persist counting state for ${message.guild.id}:`, savedState.error);
        return;
    }
    await economy.addAura(message.author.id, 1, 'counting', `Counted ${expected}.`);
    const reaction = expected > previousHighest
        ? '✅'
        : previousHighest - expected <= 10
            ? '☑️'
            : '✔️';
    await message.react(reaction).catch(() => {});
}

async function handleCountingDeletion(message) {
    if (!message.guild || !message.channel) return;

    const result = await games.getConfig(message.guild.id);
    if (!result.success || result.config.counting?.channelId !== message.channel.id) return;

    const stateResult = await games.getCountingState(message.guild.id);
    if (!stateResult.success) return;

    const state = stateResult.state;
    if (state.lastMessageId !== message.id || !Number.isSafeInteger(state.lastMessageValue)) return;

    state.lastMessageId = null;
    state.lastMessageValue = null;
    const savedState = await games.updateCountingState(message.guild.id, state);
    if (!savedState.success) return;

    await message.channel.send({
        content: `<@${state.lastUserId}> deleted his message. Current number is **${state.current}**!`,
        allowedMentions: { users: state.lastUserId ? [state.lastUserId] : [] },
    }).catch(() => {});
}

async function handleCountingEdit(oldMessage, message) {
    if (!message.guild || !message.channel || message.author?.bot || message.webhookId) return;

    const result = await games.getConfig(message.guild.id);
    if (!result.success || result.config.counting?.channelId !== message.channel.id) return;

    const stateResult = await games.getCountingState(message.guild.id);
    if (!stateResult.success) return;

    const state = stateResult.state;
    if (state.lastMessageId !== message.id || !Number.isSafeInteger(state.lastMessageValue)) return;

    const submitted = parseCountingValue(message.content, result.config.counting.allowMath !== false);
    if (submitted === state.lastMessageValue) return;

    state.lastMessageId = null;
    state.lastMessageValue = null;
    const savedState = await games.updateCountingState(message.guild.id, state);
    if (!savedState.success) return;

    await message.delete().catch(() => {});
    await message.channel.send({
        content: `<@${state.lastUserId}> edited his message. Current number is **${state.current}**!`,
        allowedMentions: { users: state.lastUserId ? [state.lastUserId] : [] },
    }).catch(() => {});
}

function parseCountingValue(content, allowMath) {
    const value = extractCountingExpression(content);
    if (!value) return null;
    if (/^\d+$/.test(value)) return Number(value);
    if (!allowMath || !/^[\d\s()+\-*/%]+$/.test(value)) return null;

    try {
        const tokens = value.match(/\d+|[()+\-*/%]/g) || [];
        if (tokens.join('') !== value.replace(/\s+/g, '')) return null;
        const values = [];
        const operators = [];
        const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2 };
        const apply = () => {
            const operator = operators.pop();
            const right = values.pop();
            const left = values.pop();
            if (operator === '/' && right === 0) throw new Error('division by zero');
            values.push(operator === '+' ? left + right : operator === '-' ? left - right : operator === '*' ? left * right : operator === '/' ? left / right : left % right);
        };

        for (const token of tokens) {
            if (/^\d+$/.test(token)) values.push(Number(token));
            else if (token === '(') operators.push(token);
            else if (token === ')') {
                while (operators.at(-1) !== '(') apply();
                operators.pop();
            } else {
                while (operators.length && operators.at(-1) !== '(' && precedence[operators.at(-1)] >= precedence[token]) apply();
                operators.push(token);
            }
        }
        while (operators.length) apply();
        return values.length === 1 && Number.isSafeInteger(values[0]) ? values[0] : null;
    } catch {
        return null;
    }
}

function extractCountingExpression(content) {
    const input = String(content || '').trim();
    const match = input.match(/^([0-9()+\-*/%]+(?:\s+[0-9()+\-*/%]+)*)(?:\s+|$)/);
    return match ? match[1].trim() : null;
}

module.exports.parseCountingValue = parseCountingValue;
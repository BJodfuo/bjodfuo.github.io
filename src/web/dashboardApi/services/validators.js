// ============================================================
// DOMAIN VALIDATORS (shared by PATCH routes and backup import)
// ============================================================
// Each builder takes untrusted JSON and returns a clean value or
// throws HttpError(400). Import uses the exact same rules, so a backup
// can never write something the normal UI could not.
// ============================================================

const { v, bad } = require('../lib/http');
const { assertGuildChannel } = require('./discord');

const MAX_INSTRUCTIONS = 1024; // matches serverConfig.MAX_INSTRUCTIONS_LENGTH
const MAX_PRICE = 1_000_000_000_000;

// ---------- guild config ----------
const GUILD_CONFIG_KEYS = ['aiAutoReply', 'autoReviewInstructions', 'autoReviewLogChannel', 'aiModerationLogChannel', 'applicationQuestions', 'counting', 'oneWordStory'];

function applicationQuestions(value) {
    if (!Array.isArray(value)) throw bad('applicationQuestions must be an array.');
    if (value.length < 1 || value.length > 25) throw bad('applicationQuestions must contain 1–25 questions.');
    const seen = new Set();
    return value.map((q, i) => {
        const f = `applicationQuestions[${i}]`;
        v.plainObject(q, f);
        v.onlyKeys(q, f, ['id', 'label', 'type', 'required', 'placeholder']);
        const id = v.string(q.id, `${f}.id`, { min: 1, max: 40, pattern: /^[a-z0-9_]+$/ });
        if (seen.has(id)) throw bad(`Duplicate question id "${id}".`);
        seen.add(id);
        return {
            id,
            label: v.string(q.label, `${f}.label`, { min: 1, max: 100 }),
            type: v.oneOf(q.type ?? 'text', `${f}.type`, ['text', 'textarea']),
            required: q.required === undefined ? false : v.bool(q.required, `${f}.required`),
            placeholder: q.placeholder === undefined ? '' : v.string(q.placeholder, `${f}.placeholder`, { max: 150 })
        };
    });
}

/**
 * Body → flat RTDB multi-path patch, e.g. { aiAutoReply: true, 'counting/allowMath': false }.
 * Channel IDs are checked against the live guild.
 */
function guildConfigPatch(guild, body) {
    v.plainObject(body, 'Config');
    v.onlyKeys(body, 'Config', GUILD_CONFIG_KEYS);
    const p = {};

    if ('aiAutoReply' in body) p.aiAutoReply = v.bool(body.aiAutoReply, 'aiAutoReply');
    if ('autoReviewInstructions' in body) {
        p.autoReviewInstructions = v.string(body.autoReviewInstructions, 'autoReviewInstructions', { max: MAX_INSTRUCTIONS, trim: false });
    }
    for (const key of ['autoReviewLogChannel', 'aiModerationLogChannel']) {
        if (key in body) p[key] = assertGuildChannel(guild, v.optionalSnowflake(body[key], key), key);
    }
    if ('applicationQuestions' in body) p.applicationQuestions = applicationQuestions(body.applicationQuestions);

    if ('counting' in body && body.counting !== null) {
        v.plainObject(body.counting, 'counting');
        v.onlyKeys(body.counting, 'counting', ['channelId', 'allowMath', 'current', 'highestCount']); // counters are read-only, ignored
        if ('channelId' in body.counting) p['counting/channelId'] = assertGuildChannel(guild, v.optionalSnowflake(body.counting.channelId, 'counting.channelId'), 'counting.channelId');
        if ('allowMath' in body.counting) p['counting/allowMath'] = v.bool(body.counting.allowMath, 'counting.allowMath');
    }
    if ('oneWordStory' in body && body.oneWordStory !== null) {
        v.plainObject(body.oneWordStory, 'oneWordStory');
        v.onlyKeys(body.oneWordStory, 'oneWordStory', ['channelId']);
        if ('channelId' in body.oneWordStory) p['oneWordStory/channelId'] = assertGuildChannel(guild, v.optionalSnowflake(body.oneWordStory.channelId, 'oneWordStory.channelId'), 'oneWordStory.channelId');
    }

    if (!Object.keys(p).length) throw bad('No changes provided.');
    return p;
}

// ---------- role shop ----------
function shopEntry(guild, roleId, body) {
    const id = v.snowflake(roleId, 'roleId');
    const role = guild.roles.cache.get(id);
    if (!role || role.id === guild.id) throw bad('That role does not exist in this server.');
    if (role.managed) throw bad('Managed (bot/integration) roles cannot be sold.');
    const price = v.int(body?.price, 'price', 0, MAX_PRICE);
    return { roleId: id, price, displayName: role.name, assignableByBot: role.editable };
}

// ---------- bot presence ----------
const ACTIVITY_TYPES = { none: null, playing: 0, streaming: 1, listening: 2, watching: 3, custom: 4, competing: 5 };

function presence(body) {
    v.plainObject(body, 'Presence');
    v.onlyKeys(body, 'Presence', ['status', 'activityType', 'text', 'url']);
    const out = {
        status: v.oneOf(body.status, 'status', ['online', 'idle', 'dnd', 'invisible']),
        activityType: v.oneOf(body.activityType ?? 'none', 'activityType', Object.keys(ACTIVITY_TYPES)),
        text: body.text === undefined ? '' : v.string(body.text, 'text', { max: 128 }),
        url: body.url === undefined ? '' : v.string(body.url, 'url', { max: 200 })
    };
    if (out.activityType !== 'none' && !out.text) throw bad('Activity text is required for this activity type.');
    if (out.activityType === 'streaming' && !/^https:\/\/(www\.)?(twitch\.tv|youtube\.com)\//i.test(out.url)) {
        throw bad('Streaming requires a https://twitch.tv/… or https://youtube.com/… URL.');
    }
    return out;
}

// ---------- AI settings ----------
function aiSettings(body) {
    v.plainObject(body, 'AI settings');
    v.onlyKeys(body, 'AI settings', ['globalActive', 'model']);
    const out = {};
    if ('globalActive' in body) out.globalActive = v.bool(body.globalActive, 'globalActive');
    if ('model' in body) out.model = v.string(body.model ?? '', 'model', { max: 64, pattern: /^[a-z0-9][a-z0-9.\-]*$/i });
    if (!Object.keys(out).length) throw bad('No changes provided.');
    return out;
}

function aiRules(rules) {
    v.plainObject(rules, 'rules');
    const size = Buffer.byteLength(JSON.stringify(rules));
    if (size > 256 * 1024) throw bad('Rules JSON must be 256 KB or smaller.');
    if (rules.bot_profile !== undefined) v.plainObject(rules.bot_profile, 'rules.bot_profile');
    if (rules.hierarchy !== undefined) v.plainObject(rules.hierarchy, 'rules.hierarchy');
    return rules;
}

// ---------- moderation ----------
const MOD_ACTIONS = ['timeout', 'untimeout', 'kick', 'ban', 'unban'];

function moderation(body) {
    v.plainObject(body, 'Moderation');
    v.onlyKeys(body, 'Moderation', ['action', 'userId', 'reason', 'durationMs', 'deleteMessageSeconds']);
    const action = v.oneOf(body.action, 'action', MOD_ACTIONS);
    return {
        action,
        userId: v.snowflake(body.userId, 'userId'),
        reason: body.reason === undefined ? '' : v.string(body.reason, 'reason', { max: 400 }),
        durationMs: action === 'timeout' ? v.int(body.durationMs, 'durationMs', 5_000, 28 * 24 * 3600 * 1000) : 0,
        deleteMessageSeconds: action === 'ban' && body.deleteMessageSeconds !== undefined
            ? v.int(body.deleteMessageSeconds, 'deleteMessageSeconds', 0, 604800) : 0
    };
}

module.exports = { guildConfigPatch, applicationQuestions, shopEntry, presence, ACTIVITY_TYPES, aiSettings, aiRules, moderation, GUILD_CONFIG_KEYS };

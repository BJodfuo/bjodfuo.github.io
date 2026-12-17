// ============================================================
// DASHBOARD DATA STORE (Firebase Realtime Database access)
// ============================================================
// Reuses the bot's existing secondary RTDB app ("adonisAuthSecondary",
// FIREBASE_SERVICE_ACCOUNT_AUTH) via economyStore.getDatabaseInstance(),
// so no extra Firebase app or credentials are created.
//
// Read/write optimisations vs. the existing services:
//  • Guild config is read field-by-field (never the whole servers/{id}
//    node, which also holds every confession message record).
//  • Writes use multi-path update(), never set() on a parent node, so
//    sibling data (counting, oneWordStory, confession) is never wiped.
//  • Results are cached in memory (lib/cache.js) and invalidated on write.
//  • The bot's own config cache (global.__adonisServerConfigCache) is
//    patched in place so the bot sees dashboard changes instantly
//    without re-reading Firebase.
//
// Dashboard-owned nodes (admin SDK bypasses security rules):
//   dashboard/settings  { aiAutomationActive, geminiModel, presence{...}, updatedAt, updatedBy }
//   dashboard/aiRules   { json: <string>, updatedAt, updatedBy }
// ============================================================

const fs = require('fs');
const path = require('path');
const economy = require('../../../services/economyStore');
const serverConfig = require('../../../services/serverConfig');
const cache = require('../lib/cache');
const { HttpError } = require('../lib/http');

const TTL = {
    guildConfig: 5 * 60 * 1000,
    shop: 5 * 60 * 1000,
    leaderboard: 60 * 1000,
    profile: 30 * 1000
};

function db() {
    const instance = economy.getDatabaseInstance();
    if (!instance) throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Firebase is not configured or failed to initialise.');
    return instance;
}

const val = async (ref) => (await ref.once('value')).val();

// ------------------------------------------------------------
// Dashboard settings (persisted runtime overrides)
// ------------------------------------------------------------
let settings = null;

async function getSettings() {
    if (settings) return settings;
    settings = (await val(db().ref('/dashboard/settings'))) || {};
    return settings;
}

async function saveSettings(patch, actor) {
    const updates = { ...patch, updatedAt: Date.now(), updatedBy: actor };
    await db().ref('/dashboard/settings').update(updates);
    settings = { ...(settings || {}), ...updates };
    // update() with a null value deletes the key in RTDB; mirror that locally.
    for (const [k, value] of Object.entries(patch)) if (value === null) delete settings[k];
    return settings;
}

// ------------------------------------------------------------
// AI rules (src/config/adonis_rules.jsonc)
// ------------------------------------------------------------
// aimessages.js loads that file and fs.watch()es it, so writing the file
// hot-reloads the personality with no change to aimessages.js. Render's
// disk resets on deploy, so the override lives in Firebase and is
// re-applied to the file at boot.
const RULES_PATH = path.join(__dirname, '../../../config/adonis_rules.jsonc');
const RULES_BACKUP_PATH = path.join(__dirname, '../../../config/.adonis_rules.repo.jsonc');

function readRepoRules() {
    const source = fs.existsSync(RULES_BACKUP_PATH) ? RULES_BACKUP_PATH : RULES_PATH;
    return JSON.parse(fs.readFileSync(source, 'utf8'));
}

function writeRulesFile(obj) {
    // Keep a pristine copy of the repo version the first time we overwrite it.
    if (!fs.existsSync(RULES_BACKUP_PATH) && fs.existsSync(RULES_PATH)) {
        fs.copyFileSync(RULES_PATH, RULES_BACKUP_PATH);
    }
    fs.writeFileSync(RULES_PATH, `${JSON.stringify(obj, null, 2)}\n`, 'utf8');
}

let rulesOverride; // undefined = not loaded yet, null = none

async function loadRulesOverride() {
    if (rulesOverride !== undefined) return rulesOverride;
    const raw = await val(db().ref('/dashboard/aiRules'));
    rulesOverride = raw && typeof raw.json === 'string' ? raw : null;
    return rulesOverride;
}

async function getRules() {
    const override = await loadRulesOverride();
    if (override) {
        return { rules: JSON.parse(override.json), source: 'dashboard', updatedAt: override.updatedAt || null, updatedBy: override.updatedBy || null };
    }
    return { rules: readRepoRules(), source: 'repo', updatedAt: null, updatedBy: null };
}

async function saveRules(rules, actor) {
    const record = { json: JSON.stringify(rules), updatedAt: Date.now(), updatedBy: actor };
    await db().ref('/dashboard/aiRules').set(record);
    rulesOverride = record;
    writeRulesFile(rules);
    return getRules();
}

async function resetRules() {
    await db().ref('/dashboard/aiRules').remove();
    rulesOverride = null;
    if (fs.existsSync(RULES_BACKUP_PATH)) {
        fs.copyFileSync(RULES_BACKUP_PATH, RULES_PATH); // triggers aimessages' fs.watch reload
        fs.unlinkSync(RULES_BACKUP_PATH);
    }
    return getRules();
}

/** Called once at boot: re-apply a persisted override to the (fresh) file. */
async function applyRulesOverrideAtBoot() {
    const override = await loadRulesOverride();
    if (override) {
        writeRulesFile(JSON.parse(override.json));
        console.log('🧠 [DASHBOARD]: Applied AI rules override from Firebase.');
    }
}

// ------------------------------------------------------------
// Guild config  (servers/{guildId})
// ------------------------------------------------------------
const CONFIG_FIELDS = [
    'aiAutoReply', 'autoReviewInstructions', 'autoReviewLogChannel', 'aiModerationLogChannel',
    'applicationQuestions', 'updatedAt',
    'confession/confessionChannel', 'confession/confessionLogChannel', 'confession/counter', 'confession/bannedUsers',
    'counting/channelId', 'counting/allowMath', 'counting/state/current', 'counting/state/highestCount',
    'oneWordStory/channelId'
];

async function getGuildConfig(guildId, { force = false } = {}) {
    return cache.wrap(`guildcfg:${guildId}`, TTL.guildConfig, async () => {
        const base = `/servers/${guildId}`;
        const values = await Promise.all(CONFIG_FIELDS.map(f => val(db().ref(`${base}/${f}`))));
        const raw = Object.fromEntries(CONFIG_FIELDS.map((f, i) => [f, values[i]]));
        const d = serverConfig.DEFAULT_CONFIG;
        const str = (x) => (typeof x === 'string' ? x : '');

        const bans = raw['confession/bannedUsers'] && typeof raw['confession/bannedUsers'] === 'object' ? raw['confession/bannedUsers'] : {};
        const hasCounting = raw['counting/channelId'] != null;
        const hasStory = raw['oneWordStory/channelId'] != null;

        return {
            aiAutoReply: typeof raw.aiAutoReply === 'boolean' ? raw.aiAutoReply : d.aiAutoReply,
            autoReviewInstructions: str(raw.autoReviewInstructions),
            autoReviewLogChannel: str(raw.autoReviewLogChannel),
            aiModerationLogChannel: str(raw.aiModerationLogChannel),
            applicationQuestions: Array.isArray(raw.applicationQuestions) && raw.applicationQuestions.length
                ? raw.applicationQuestions.filter(q => q && q.id && q.label)
                : d.applicationQuestions,
            confession: {
                confessionChannel: str(raw['confession/confessionChannel']),
                confessionLogChannel: str(raw['confession/confessionLogChannel']),
                counter: Number(raw['confession/counter']) || 0,
                bannedUsers: Object.entries(bans).map(([userId, b]) => ({ userId, bannedAt: b?.bannedAt || null, reason: b?.reason || '' }))
            },
            counting: hasCounting ? {
                channelId: str(raw['counting/channelId']),
                allowMath: raw['counting/allowMath'] !== false,
                current: Number(raw['counting/state/current']) || 0,
                highestCount: Number(raw['counting/state/highestCount']) || 0
            } : null,
            oneWordStory: hasStory ? { channelId: str(raw['oneWordStory/channelId']) } : null,
            updatedAt: raw.updatedAt || null
        };
    }, { force });
}

/**
 * Apply an already-validated flat patch, e.g.
 *   { aiAutoReply: false, 'counting/allowMath': true }
 */
async function patchGuildConfig(guildId, flatPatch) {
    const updates = { ...flatPatch, updatedAt: Date.now() };
    await db().ref(`/servers/${guildId}`).update(updates);

    // Keep the bot's own in-process cache coherent (top-level keys only).
    const botCache = global.__adonisServerConfigCache;
    if (botCache && botCache[guildId]) {
        const next = { ...botCache[guildId] };
        for (const [k, value] of Object.entries(flatPatch)) if (!k.includes('/')) next[k] = value;
        botCache[guildId] = next;
    }
    cache.del(`guildcfg:${guildId}`);
    return getGuildConfig(guildId);
}

async function setConfessionBan(guildId, userId, reason) {
    const ref = db().ref(`/servers/${guildId}/confession/bannedUsers/${userId}`);
    if (reason === null) await ref.remove();
    else await ref.set({ bannedAt: Date.now(), reason });
    cache.del(`guildcfg:${guildId}`);
}

// ------------------------------------------------------------
// Role shop (economyConfig/{guildId}/roles)
// ------------------------------------------------------------
async function getShop(guildId, { force = false } = {}) {
    return cache.wrap(`shop:${guildId}`, TTL.shop, async () => (await val(db().ref(`/economyConfig/${guildId}/roles`))) || {}, { force });
}

async function setShopRole(guildId, roleId, price, displayName) {
    await db().ref(`/economyConfig/${guildId}/roles/${roleId}`).set({ price, displayName, updatedAt: Date.now() });
    cache.del(`shop:${guildId}`);
}

async function removeShopRole(guildId, roleId) {
    await db().ref(`/economyConfig/${guildId}/roles/${roleId}`).remove();
    cache.del(`shop:${guildId}`);
}

// ------------------------------------------------------------
// Economy (economy/{userId})
// ------------------------------------------------------------
const STREAK_EXPIRY_MS = 2 * 24 * 60 * 60 * 1000;

function summarizeProfile(userId, p) {
    const raw = p && typeof p === 'object' ? p : {};
    const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    const lastDaily = num(raw.lastDaily);
    return {
        userId,
        aura: num(raw.aura),
        totalEarned: num(raw.totalEarned),
        totalSpent: num(raw.totalSpent),
        dailyStreak: lastDaily && Date.now() - lastDaily >= STREAK_EXPIRY_MS ? 0 : num(raw.dailyStreak),
        lastDaily,
        workCooldown: num(raw.workCooldown),
        crimeCooldown: num(raw.crimeCooldown),
        updatedAt: num(raw.updatedAt) || null
    };
}

/**
 * Top N by aura. Uses an ordered query; add this to your RTDB rules so
 * Firebase filters server-side instead of downloading the whole node:
 *   "economy": { ".indexOn": ["aura"] }
 */
async function getLeaderboard(limit, { force = false } = {}) {
    return cache.wrap(`lb:${limit}`, TTL.leaderboard, async () => {
        const data = (await val(db().ref('/economy').orderByChild('aura').limitToLast(limit))) || {};
        return Object.entries(data)
            .map(([id, p]) => summarizeProfile(id, p))
            .sort((a, b) => b.aura - a.aura);
    }, { force });
}

async function getProfile(userId, { force = false } = {}) {
    return cache.wrap(`profile:${userId}`, TTL.profile, async () => {
        const raw = await val(db().ref(`/economy/${userId}`));
        if (!raw) return null;
        const purchases = raw.purchases && typeof raw.purchases === 'object' ? raw.purchases : {};
        return {
            ...summarizeProfile(userId, raw),
            transactions: Array.isArray(raw.transactions) ? raw.transactions.slice(-50).reverse() : [],
            purchases: Object.entries(purchases).flatMap(([guildId, roles]) =>
                Object.entries(roles || {}).map(([roleId, at]) => ({ guildId, roleId, at })))
        };
    }, { force });
}

async function adjustAura(userId, amount, note, actor) {
    const label = `${note || 'Dashboard adjustment'} (by ${actor})`.slice(0, 200);
    const result = amount > 0
        ? await economy.addAura(userId, amount, 'admin', label)
        : await economy.removeAura(userId, -amount, 'admin', label);
    if (!result.success) throw new HttpError(400, 'ECONOMY_ERROR', result.error || 'Economy update failed.');
    cache.del(`profile:${userId}`);
    cache.del('lb:*');
    return getProfile(userId, { force: true });
}

async function resetCooldowns(userId) {
    const ref = db().ref(`/economy/${userId}`);
    // Cheap existence probe (one small field, not the whole profile).
    if (!(await ref.child('aura').once('value')).exists()) {
        throw new HttpError(404, 'NOT_FOUND', 'That user has no economy profile.');
    }
    await ref.update({ workCooldown: 0, crimeCooldown: 0, updatedAt: Date.now() });
    cache.del(`profile:${userId}`);
    return getProfile(userId, { force: true });
}

module.exports = {
    getSettings, saveSettings,
    getRules, saveRules, resetRules, applyRulesOverrideAtBoot,
    getGuildConfig, patchGuildConfig, setConfessionBan,
    getShop, setShopRole, removeShopRole,
    getLeaderboard, getProfile, adjustAura, resetCooldowns
};

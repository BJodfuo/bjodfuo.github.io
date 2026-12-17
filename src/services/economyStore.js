// ============================================================
// GLOBAL ECONOMY STORE
// ============================================================
// Stores the global "aura" economy in the project's DEDICATED
// Realtime Database (the AUTHORIZATION datastore), mirroring the
// applicationStore.js / serverConfig.js pattern. Uses
// FIREBASE_SERVICE_ACCOUNT_AUTH and the computed CLOUD databaseURL
// (https://{project_id}-default-rtdb.firebaseio.com/).
//
// Storage layout:
//   economy/{userId}
//     {
//       aura: <number (global, shared across all servers)>,
//       workCooldown: <timestamp>,
//       crimeCooldown: <timestamp>,
//       lastDaily: <timestamp>,
//       dailyStreak: <number>,
//       totalEarned: <number>,
//       totalSpent: <number>,
//       transactions: [ { type, amount, note, at } ],
//       updatedAt: <timestamp>
//     }
//
//   economyConfig/{guildId}
//     {
//       roles: {
//         {roleId}: { price: <number>, displayName: <string> }
//       },
//       updatedAt: <timestamp>
//     }
// ============================================================

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const appName = 'adonisAuthSecondary';
const DAILY_STREAK_EXPIRY_MS = 2 * 24 * 60 * 60 * 1000;

let db = null;

function getDatabaseInstance() {
    if (db) return db;

    try {
        const existingApp = getApps().find(app => app.name === appName);
        let app;
        if (existingApp) {
            app = existingApp;
        } else {
            const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_AUTH;
            if (!rawAccount) {
                console.warn('⚠️ [ECONOMY_STORE]: FIREBASE_SERVICE_ACCOUNT_AUTH is missing. Economy unavailable.');
                return null;
            }

            let serviceAccount;
            if (typeof rawAccount === 'string') {
                let clean = rawAccount.trim();
                if ((clean.startsWith("'") && clean.endsWith("'")) ||
                    (clean.startsWith('"') && clean.endsWith('"'))) {
                    clean = clean.slice(1, -1);
                }
                serviceAccount = JSON.parse(clean);
            } else {
                serviceAccount = rawAccount;
            }

            if (serviceAccount && serviceAccount.private_key) {
                serviceAccount.private_key = serviceAccount.private_key.split('\\n').join('\n');
            }

            const computedDbUrl = `https://${serviceAccount.project_id}-default-rtdb.firebaseio.com/`;

            app = initializeApp({
                credential: cert(serviceAccount),
                databaseURL: computedDbUrl
            }, appName);
        }

        db = getDatabase(app);
        console.log('✅ [ECONOMY_STORE]: Authorization RTDB initialized for global economy.');
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: RTDB initialization failed:', err.message);
        db = null;
    }

    return db;
}

/** Default economy profile for a user */
const DEFAULT_PROFILE = {
    aura: 0,
    workCooldown: 0,
    crimeCooldown: 0,
    lastDaily: 0,
    dailyStreak: 0,
    totalEarned: 0,
    totalSpent: 0,
    transactions: []
};

/** Normalize a raw profile into the full profile with defaults applied */
function normalizeProfile(raw) {
    const base = { ...DEFAULT_PROFILE };
    if (!raw || typeof raw !== 'object') return base;

    if (typeof raw.aura === 'number' && Number.isFinite(raw.aura)) base.aura = raw.aura;
    if (typeof raw.workCooldown === 'number') base.workCooldown = raw.workCooldown;
    if (typeof raw.crimeCooldown === 'number') base.crimeCooldown = raw.crimeCooldown;
    if (typeof raw.lastDaily === 'number') base.lastDaily = raw.lastDaily;
    if (typeof raw.dailyStreak === 'number') base.dailyStreak = raw.dailyStreak;
    if (typeof raw.totalEarned === 'number') base.totalEarned = raw.totalEarned;
    if (typeof raw.totalSpent === 'number') base.totalSpent = raw.totalSpent;
    if (Array.isArray(raw.transactions)) base.transactions = raw.transactions.slice(-50);

    return base;
}

function isDailyStreakExpired(profile, now) {
    return profile &&
        typeof profile.lastDaily === 'number' &&
        Number.isFinite(profile.lastDaily) &&
        profile.lastDaily > 0 &&
        typeof profile.dailyStreak === 'number' &&
        profile.dailyStreak > 0 &&
        now - profile.lastDaily >= DAILY_STREAK_EXPIRY_MS;
}

async function resetExpiredDailyStreak(profileRef, profile, now) {
    if (!isDailyStreakExpired(profile, now)) return profile;

    const result = await profileRef.transaction(current => {
        if (!isDailyStreakExpired(current, now)) return;
        return { ...current, dailyStreak: 0, updatedAt: now };
    });

    return result.snapshot.exists() ? result.snapshot.val() : null;
}

/**
 * Fetch a user's global economy profile.
 * @param {string} userId
 * @returns {Promise<{ success: boolean, profile?: object, error?: string }>}
 */
async function getProfile(userId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const profileRef = storeDb.ref(`/economy/${userId}`);
        const snapshot = await profileRef.once('value');
        const rawProfile = snapshot.exists() ? snapshot.val() : null;
        const currentProfile = await resetExpiredDailyStreak(profileRef, rawProfile, Date.now());
        const profile = normalizeProfile(currentProfile);
        return { success: true, profile };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to get profile:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Add aura to a user's global balance.
 * @param {string} userId
 * @param {number} amount positive amount to add
 * @param {string} [note] transaction note/type
 */
async function addAura(userId, amount, type = 'earn', note = '') {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const amountNum = Math.floor(Number(amount) || 0);
    if (amountNum <= 0) return { success: false, error: 'Amount must be positive.' };

    try {
        const ref = storeDb.ref(`/economy/${userId}`);
        const snapshot = await ref.once('value');
        const profile = normalizeProfile(snapshot.exists() ? snapshot.val() : null);

        profile.aura += amountNum;
        profile.totalEarned += amountNum;
        profile.updatedAt = Date.now();
        profile.transactions.push({ type, amount: amountNum, note, at: Date.now() });
        profile.transactions = profile.transactions.slice(-50);

        await ref.set(profile);
        return { success: true, profile };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to add aura:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Remove aura from a user's global balance (must have enough).
 * @param {string} userId
 * @param {number} amount positive amount to remove
 * @param {string} [note] transaction note/type
 */
async function removeAura(userId, amount, type = 'spend', note = '') {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const amountNum = Math.floor(Number(amount) || 0);
    if (amountNum <= 0) return { success: false, error: 'Amount must be positive.' };

    try {
        const ref = storeDb.ref(`/economy/${userId}`);
        const snapshot = await ref.once('value');
        const profile = normalizeProfile(snapshot.exists() ? snapshot.val() : null);

        if (profile.aura < amountNum) {
            return { success: false, error: 'Insufficient aura balance.' };
        }

        profile.aura -= amountNum;
        profile.totalSpent += amountNum;
        profile.updatedAt = Date.now();
        profile.transactions.push({ type, amount: -amountNum, note, at: Date.now() });
        profile.transactions = profile.transactions.slice(-50);

        await ref.set(profile);
        return { success: true, profile };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to remove aura:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Set a cooldown field on a profile.
 * @param {string} userId
 * @param {string} field one of workCooldown | crimeCooldown | lastDaily | dailyStreak
 * @param {number} value
 */
async function setProfileField(userId, field, value) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const allowed = ['workCooldown', 'crimeCooldown', 'lastDaily', 'dailyStreak'];
    if (!allowed.includes(field)) return { success: false, error: 'Invalid field.' };

    try {
        const ref = storeDb.ref(`/economy/${userId}`);
        const snapshot = await ref.once('value');
        const profile = normalizeProfile(snapshot.exists() ? snapshot.val() : null);

        profile[field] = value;
        profile.updatedAt = Date.now();

        await ref.set(profile);
        return { success: true, profile };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to set field:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Get the top N users by aura across the global economy.
 * @param {number} [limit=10]
 * @returns {Promise<{ success: boolean, entries?: object[], error?: string }>}
 */
async function getLeaderboard(limit = 10) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await storeDb.ref(`/economy`).once('value');
        const data = snapshot.val() || {};
        const now = Date.now();
        const entries = await Promise.all(
            Object.entries(data).map(async ([userId, raw]) => {
                const profileRef = storeDb.ref(`/economy/${userId}`);
                const currentProfile = await resetExpiredDailyStreak(profileRef, raw, now);
                const p = normalizeProfile(currentProfile);
                return { userId, aura: p.aura, totalEarned: p.totalEarned, dailyStreak: p.dailyStreak };
            })
        );
        const rankedEntries = entries
            .filter(e => e.aura > 0)
            .sort((a, b) => b.aura - a.aura)
            .slice(0, limit);

        return { success: true, entries: rankedEntries };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to get leaderboard:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Get a guild's role shop config.
 * @param {string} guildId
 * @returns {Promise<{ success: boolean, roles?: object, error?: string }>}
 */
async function getGuildConfig(guildId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await storeDb.ref(`/economyConfig/${guildId}/roles`).once('value');
        return { success: true, roles: snapshot.exists() ? snapshot.val() : {} };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to get guild config:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Set a role's price in a guild's shop.
 * @param {string} guildId
 * @param {string} roleId
 * @param {number} price
 * @param {string} displayName
 */
async function setRolePrice(guildId, roleId, price, displayName) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const priceNum = Math.floor(Number(price) || 0);
    if (priceNum < 0) return { success: false, error: 'Price cannot be negative.' };

    try {
        const ref = storeDb.ref(`/economyConfig/${guildId}/roles/${roleId}`);
        await ref.set({ price: priceNum, displayName: displayName || '', updatedAt: Date.now() });
        return { success: true };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to set role price:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Remove a role from a guild's shop.
 * @param {string} guildId
 * @param {string} roleId
 */
async function removeRolePrice(guildId, roleId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await storeDb.ref(`/economyConfig/${guildId}/roles/${roleId}`).remove();
        return { success: true };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to remove role price:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Track that a user purchased a role (dedupe token).
 * @param {string} userId
 * @param {string} guildId
 * @param {string} roleId
 * @returns {Promise<{ success: boolean, alreadyOwned?: boolean, error?: string }>}
 */
async function recordRolePurchase(userId, guildId, roleId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const ref = storeDb.ref(`/economy/${userId}/purchases/${guildId}/${roleId}`);
        const snap = await ref.once('value');
        if (snap.exists()) {
            return { success: false, alreadyOwned: true };
        }
        await ref.set(Date.now());
        return { success: true };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: Failed to record purchase:', err.message);
        return { success: false, error: err.message };
    }
}

module.exports = {
    getProfile,
    addAura,
    removeAura,
    setProfileField,
    getLeaderboard,
    getGuildConfig,
    setRolePrice,
    removeRolePrice,
    recordRolePurchase,
    getDatabaseInstance,
    DEFAULT_PROFILE
};

// ==========================
// User action lock helpers
// ==========================
/**
 * Attempt to acquire a per-user action lock stored at /locks/{userId}.
 * Uses a transaction so multiple processes won't race.
 * @param {string} userId
 * @param {string} action - e.g. 'gamble' or 'crime'
 * @param {number} ttlMs - lock time-to-live in milliseconds
 * @returns {Promise<{ success: boolean, lock?: { action:string, expiresAt:number }, current?: any, error?: string }>}
 */
async function tryAcquireUserLock(userId, action, ttlMs = 60000) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const ref = storeDb.ref(`/locks/${userId}`);
    try {
        const res = await ref.transaction((current) => {
            const now = Date.now();
            if (!current || typeof current !== 'object' || (current.expiresAt && current.expiresAt <= now)) {
                return { action, expiresAt: now + ttlMs };
            }
            // already locked and not expired: keep current
            return; // abort change
        }, undefined, false);

        if (res.committed) {
            return { success: true, lock: res.snapshot.val() };
        }
        // not committed -> existing lock
        const current = res.snapshot ? res.snapshot.val() : null;
        return { success: false, current };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: tryAcquireUserLock failed:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Release a user's lock (only if action matches, otherwise clears it).
 * @param {string} userId
 * @param {string} [action]
 */
async function releaseUserLock(userId, action) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };
    try {
        const ref = storeDb.ref(`/locks/${userId}`);
        // simple remove regardless of action
        await ref.remove();
        return { success: true };
    } catch (err) {
        console.error('❌ [ECONOMY_STORE]: releaseUserLock failed:', err.message);
        return { success: false, error: err.message };
    }
}

module.exports.tryAcquireUserLock = tryAcquireUserLock;
module.exports.releaseUserLock = releaseUserLock;

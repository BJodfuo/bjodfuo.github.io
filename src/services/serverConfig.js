// ============================================================
// PER-SERVER CONFIGURATION SERVICE
// ============================================================
// Stores per-server settings in the project's DEDICATED Realtime
// Database (the authorization datastore: `adonis-discord-bot-bdebb-default-rtdb`
// used for bot auth/configs), under the `servers/{guildId}` node, keyed by Guild ID.
//
// It initializes its OWN isolated RTDB instance from
// FIREBASE_SERVICE_ACCOUNT_AUTH (mirroring the authController pattern),
// pointing at the CLOUD-hosted Realtime Database (not device-local).
// It does NOT touch the Roblox economy DataStore (/PlayerSaves) or the
// `hex-wreck` datastore.
//
// Schema for servers/{guildId}:
//   {
//     aiAutoReply: <boolean, default true>,
//     autoReviewInstructions: <string, max 1024>,
//     autoReviewLogChannel: <string / channel ID, default "">,
//     aiModerationLogChannel: <string / channel ID, default "">,
//     confession: <object — anonymous confession settings (confessionStore.js)>,
//     updatedAt: <timestamp>
//   }
// ============================================================

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const DEFAULT_APPLICATION_QUESTIONS = [
    { id: 'discord_username', label: 'Discord Username', type: 'text', required: true, placeholder: 'e.g. yourusername' },
    { id: 'discord_id', label: 'Discord User ID', type: 'text', required: true, placeholder: 'e.g. 123456789012345678' },
    { id: 'age', label: 'Your Age', type: 'text', required: true, placeholder: 'e.g. 18' },
    { id: 'why_join', label: 'Why do you want to join?', type: 'textarea', required: true, placeholder: 'Tell us why...' },
    { id: 'experience', label: 'Experience / What can you bring?', type: 'textarea', required: true, placeholder: 'Share your skills...' },
    { id: 'referral', label: 'How did you hear about us?', type: 'text', required: false, placeholder: 'e.g. friend, YouTube, game' }
];

const DEFAULT_CONFIG = {
    aiAutoReply: true,
    autoReviewInstructions: '',
    autoReviewLogChannel: '',
    aiModerationLogChannel: '',
    applicationQuestions: DEFAULT_APPLICATION_QUESTIONS
};

const MAX_INSTRUCTIONS_LENGTH = 1024;

const appName = 'adonisAuthSecondary';

let db = null;

/**
 * Lazily initialize a DEDICATED RTDB instance from
 * FIREBASE_SERVICE_ACCOUNT_AUTH (mirrors authController.js).
 * The env value holds the full service-account JSON table.
 * The database URL is computed as https://{project_id}-default-rtdb.firebaseio.com/
 * (the same CLOUD-hosted authorization datastore used by the auth system).
 */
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
                console.warn('⚠️ [SERVER_CONFIG]: FIREBASE_SERVICE_ACCOUNT_AUTH is missing. Server configs unavailable.');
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
        console.log('✅ [SERVER_CONFIG]: Dedicated authorization RTDB initialized successfully.');
    } catch (err) {
        console.error('❌ [SERVER_CONFIG]: RTDB initialization failed:', err.message);
        db = null;
    }

    return db;
}

/** Normalize a raw RTDB doc into the full config with defaults applied */
function normalizeConfig(raw) {
    const config = { ...DEFAULT_CONFIG };
    if (!raw || typeof raw !== 'object') return config;

    if (typeof raw.aiAutoReply === 'boolean') {
        config.aiAutoReply = raw.aiAutoReply;
    }
    if (typeof raw.autoReviewInstructions === 'string') {
        config.autoReviewInstructions = raw.autoReviewInstructions;
    }
if (typeof raw.autoReviewLogChannel === 'string') {
        config.autoReviewLogChannel = raw.autoReviewLogChannel;
    }
if (typeof raw.aiModerationLogChannel === 'string') {
    config.aiModerationLogChannel = raw.aiModerationLogChannel;
}
    if (Array.isArray(raw.applicationQuestions) && raw.applicationQuestions.length > 0) {
        // Validate each question has at least id + label
        const valid = raw.applicationQuestions.filter(q =>
            q && typeof q === 'object' && q.id && q.label
        );
        if (valid.length > 0) {
            config.applicationQuestions = valid;
        }
    }

    // 🕊️ Preserve the anonymous-confession settings block managed by
    // confessionStore.js (this object must survive full-node set() writes).
    if (raw.confession && typeof raw.confession === 'object') {
        config.confession = raw.confession;
    }
    return config;
}

/** Validate instructions length (returns error string or null) */
function validateInstructions(instructions) {
    if (typeof instructions !== 'string') return null;
    if (instructions.length > MAX_INSTRUCTIONS_LENGTH) {
        return `Instructions must be ${MAX_INSTRUCTIONS_LENGTH} characters or fewer.`;
    }
    return null;
}

/**
 * Fetch a server config from the authorization RTDB (with in-memory cache).
 * @param {string} guildId
 * @param {boolean} [force] - bypass cache
 * @returns {Promise<object>} normalized config
 */
async function getServerConfig(guildId, force = false) {
    const configDb = getDatabaseInstance();
    if (!configDb) return { ...DEFAULT_CONFIG };

    if (!global.__adonisServerConfigCache) {
        global.__adonisServerConfigCache = {};
    }
    const cacheKey = String(guildId);

    if (!force && global.__adonisServerConfigCache[cacheKey]) {
        return global.__adonisServerConfigCache[cacheKey];
    }

    try {
        const snapshot = await configDb.ref(`/servers/${cacheKey}`).once('value');
        const config = normalizeConfig(snapshot.exists() ? snapshot.val() : null);
        global.__adonisServerConfigCache[cacheKey] = config;
        return config;
    } catch (err) {
        console.error(`❌ [SERVER_CONFIG]: Failed to fetch config for guild ${guildId}:`, err.message);
        return { ...DEFAULT_CONFIG };
    }
}

/**
 * Update a server config in the authorization RTDB (partial patch).
 * @param {string} guildId
 * @param {object} patch - fields to update
 * @returns {Promise<{ success: boolean, config?: object, error?: string }>}
 */
async function updateServerConfig(guildId, patch) {
    const configDb = getDatabaseInstance();
    if (!configDb) {
        return { success: false, error: 'Authorization RTDB is not available.' };
    }

    const cacheKey = String(guildId);

    // Validate instructions length if it's being updated
    if (patch && 'autoReviewInstructions' in patch) {
        const err = validateInstructions(patch.autoReviewInstructions);
        if (err) return { success: false, error: err };
    }

    try {
        const ref = configDb.ref(`/servers/${cacheKey}`);

        const currentSnapshot = await ref.once('value');
        const base = currentSnapshot.exists() ? normalizeConfig(currentSnapshot.val()) : { ...DEFAULT_CONFIG };

        if ('aiAutoReply' in patch && typeof patch.aiAutoReply === 'boolean') {
            base.aiAutoReply = patch.aiAutoReply;
        }
        if ('autoReviewInstructions' in patch && typeof patch.autoReviewInstructions === 'string') {
            base.autoReviewInstructions = patch.autoReviewInstructions;
        }
if ('autoReviewLogChannel' in patch && typeof patch.autoReviewLogChannel === 'string') {
            base.autoReviewLogChannel = patch.autoReviewLogChannel;
        }
if ('aiModerationLogChannel' in patch && typeof patch.aiModerationLogChannel === 'string') {
    base.aiModerationLogChannel = patch.aiModerationLogChannel;
}
        if ('applicationQuestions' in patch && Array.isArray(patch.applicationQuestions)) {
            const valid = patch.applicationQuestions.filter(q =>
                q && typeof q === 'object' && q.id && q.label
            );
            if (valid.length > 0) {
                base.applicationQuestions = valid;
            }
        }

        base.updatedAt = Date.now();

        // Targeted multi-path update: only the patched fields are written.
        // (A set() on servers/{guildId} would wipe sibling nodes that
        // normalizeConfig() doesn't know about, e.g. counting / oneWordStory.)
        const changes = { updatedAt: base.updatedAt };
        for (const key of ['aiAutoReply', 'autoReviewInstructions', 'autoReviewLogChannel', 'aiModerationLogChannel', 'applicationQuestions']) {
            if (key in patch) changes[key] = base[key];
        }
        await ref.update(changes);

        // Update cache
        const updated = normalizeConfig(base);
        global.__adonisServerConfigCache = global.__adonisServerConfigCache || {};
        global.__adonisServerConfigCache[cacheKey] = updated;

        return { success: true, config: updated };
    } catch (err) {
        console.error(`❌ [SERVER_CONFIG]: Failed to update config for guild ${guildId}:`, err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Erase a specific field from a server's RTDB config.
 * @param {string} guildId
 * @param {string} field
 */
async function deleteServerConfigField(guildId, field) {
    const configDb = getDatabaseInstance();
    if (!configDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const cacheKey = String(guildId);

    try {
        const ref = configDb.ref(`/servers/${cacheKey}`);

        const currentSnapshot = await ref.once('value');
        const base = currentSnapshot.exists() ? normalizeConfig(currentSnapshot.val()) : { ...DEFAULT_CONFIG };
        base[field] = '';
        base.updatedAt = Date.now();

        // Targeted update (see updateServerConfig) so sibling data survives.
        await ref.update({ [field]: '', updatedAt: base.updatedAt });

        // Update cache
        const updated = normalizeConfig(base);
        global.__adonisServerConfigCache = global.__adonisServerConfigCache || {};
        global.__adonisServerConfigCache[cacheKey] = updated;

        return { success: true };
    } catch (err) {
        console.error(`❌ [SERVER_CONFIG]: Failed to erase field ${field} for guild ${guildId}:`, err.message);
        return { success: false, error: err.message };
    }
}

module.exports = {
    getServerConfig,
    updateServerConfig,
    deleteServerConfigField,
    validateInstructions,
    normalizeConfig,
MAX_INSTRUCTIONS_LENGTH,
    DEFAULT_CONFIG,
    DEFAULT_APPLICATION_QUESTIONS
};

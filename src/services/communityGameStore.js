const economy = require('./economyStore');

const REVIVE_WINDOW_MS = 24 * 60 * 60 * 1000;
const DEFAULT_COUNTING_STATE = {
    current: 0,
    highestCount: 0,
    lastUserId: null,
    lastMessageId: null,
    lastMessageValue: null,
    reviveUntil: 0
};

function getDb() {
    return economy.getDatabaseInstance();
}

function serverPath(guildId, type = '') {
    return `/servers/${guildId}${type ? `/${type}` : ''}`;
}

async function getConfig(guildId) {
    const db = getDb();
    if (!db) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await db.ref(serverPath(guildId)).once('value');
        const config = snapshot.val() || {};
        if (config.oneWordStory || config.counting) return { success: true, config };

        const legacySnapshot = await db.ref(`/communityGames/${guildId}`).once('value');
        const legacy = legacySnapshot.val() || {};
        if (!legacy.story && !legacy.counting) return { success: true, config };

        const migrated = {
            ...(legacy.counting ? { counting: legacy.counting } : {}),
            ...(legacy.story ? { oneWordStory: legacy.story } : {}),
        };
        await db.ref(serverPath(guildId)).update(migrated);
        return { success: true, config: { ...config, ...migrated } };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

async function setConfig(guildId, type, config) {
    const db = getDb();
    if (!db) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const targetType = type === 'story' ? 'oneWordStory' : type;
        await db.ref(serverPath(guildId, targetType)).set({ ...config, updatedAt: Date.now() });
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

async function getCountingState(guildId) {
    const db = getDb();
    if (!db) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await db.ref(serverPath(guildId, 'counting/state')).once('value');
        const rawState = snapshot.val();
        return {
            success: true,
            state: {
                ...DEFAULT_COUNTING_STATE,
                ...(rawState && typeof rawState === 'object' ? rawState : {}),
                current: Number(rawState?.current) || 0,
                highestCount: Number(rawState?.highestCount) || 0,
                lastMessageValue: rawState?.lastMessageValue !== null
                    && Number.isSafeInteger(Number(rawState?.lastMessageValue))
                    ? Number(rawState.lastMessageValue)
                    : null,
                reviveUntil: Number(rawState?.reviveUntil) || 0
            }
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

async function updateCountingState(guildId, state) {
    const db = getDb();
    if (!db) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await db.ref(serverPath(guildId, 'counting/state')).transaction(current => ({
            ...DEFAULT_COUNTING_STATE,
            ...(current && typeof current === 'object' ? current : {}),
            ...(state && typeof state === 'object' ? state : {}),
            current: Number(state?.current) || 0,
            highestCount: Number(state?.highestCount) || 0,
            lastMessageValue: state?.lastMessageValue !== null
                && Number.isSafeInteger(Number(state?.lastMessageValue))
                ? Number(state.lastMessageValue)
                : null,
            reviveUntil: Number(state?.reviveUntil) || 0
        }));
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

async function reviveCounting(guildId, userId) {
    const result = await getCountingState(guildId);
    if (!result.success) return result;

    const state = result.state;
    if (!state.reviveUntil || state.reviveUntil < Date.now()) {
        return { success: false, error: 'This counting run is no longer available for revival.' };
    }

    const highestCount = Math.max(0, Number(state.highestCount ?? state.current) || 0);
    const cost = Math.max(1, highestCount);
    const charged = await economy.removeAura(userId, cost, 'counting-revive', `Revived counting at ${highestCount}.`);
    if (!charged.success) return { success: false, error: charged.error };

    state.current = highestCount;
    state.highestCount = highestCount;
    state.reviveUntil = 0;
    state.lastUserId = null;
    state.lastMessageId = null;
    state.lastMessageValue = null;
    await updateCountingState(guildId, state);
    return { success: true, cost, current: state.current };
}

module.exports = {
    REVIVE_WINDOW_MS,
    getConfig,
    setConfig,
    getCountingState,
    updateCountingState,
    reviveCounting,
};
// ============================================================
// BOT RUNTIME SETTINGS (presence + global AI switches)
// ============================================================
// Applies dashboard-controlled settings to the live client and
// re-applies the persisted ones after every restart:
//  • client.aiAutomationActive  — read by aimessages.js on each message
//  • process.env.GEMINI_MODEL    — read by aimessages.getGeminiModel()
//                                  on each AI request
//  • client.user presence        — status + activity
// None of this requires edits to aimessages.js or index.js.
// ============================================================

const { ActivityType } = require('discord.js');
const store = require('./store');
const { ACTIVITY_TYPES } = require('./validators');

const ENV_DEFAULT_MODEL = (process.env.GEMINI_MODEL || '').trim();
const BUILTIN_DEFAULT_MODEL = 'gemini-3.5-flash-lite'; // mirrors aimessages.getGeminiModel()

function currentModel() {
    return (process.env.GEMINI_MODEL || '').trim() || BUILTIN_DEFAULT_MODEL;
}

function applyModel(model) {
    if (model) process.env.GEMINI_MODEL = model;
    else if (ENV_DEFAULT_MODEL) process.env.GEMINI_MODEL = ENV_DEFAULT_MODEL;
    else delete process.env.GEMINI_MODEL;
}

function applyPresence(client, p) {
    if (!client?.user || !p) return;
    const type = ACTIVITY_TYPES[p.activityType];
    const activities = [];
    if (type === ActivityType.Custom) activities.push({ name: 'Custom Status', type, state: p.text });
    else if (type !== null && type !== undefined) activities.push({ name: p.text, type, ...(p.url ? { url: p.url } : {}) });
    client.user.setPresence({ status: p.status, activities });
}

function readPresence(client) {
    const presence = client?.user?.presence;
    const act = presence?.activities?.[0];
    const typeName = act ? Object.keys(ACTIVITY_TYPES).find(k => ACTIVITY_TYPES[k] === act.type) || 'custom' : 'none';
    return {
        status: presence?.status || 'offline',
        activityType: typeName,
        text: act ? (act.type === ActivityType.Custom ? act.state || '' : act.name || '') : '',
        url: act?.url || ''
    };
}

/** Load persisted settings and apply them (non-fatal on any error). */
async function bootstrap(client) {
    try {
        const s = await store.getSettings();
        if (typeof s.aiAutomationActive === 'boolean') client.aiAutomationActive = s.aiAutomationActive;
        if (typeof s.geminiModel === 'string' && s.geminiModel) applyModel(s.geminiModel);

        if (s.presence) {
            // index.js sets its own presence in its ready handler; apply ours just after it.
            const apply = () => setTimeout(() => applyPresence(client, s.presence), 2000);
            if (client.isReady()) apply();
            else client.once('ready', apply);
        }
        await store.applyRulesOverrideAtBoot();
        console.log('🛠️ [DASHBOARD]: Persisted dashboard settings applied.');
    } catch (err) {
        console.warn('⚠️ [DASHBOARD]: Could not load persisted dashboard settings:', err.message);
    }
}

module.exports = { bootstrap, applyModel, applyPresence, readPresence, currentModel, ENV_DEFAULT_MODEL, BUILTIN_DEFAULT_MODEL };

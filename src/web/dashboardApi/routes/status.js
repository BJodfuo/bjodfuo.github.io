// ============================================================
// STATUS, BOT CONTROL, AI SETTINGS, LOGS
// ============================================================
// GET  /ping            public, tiny — used by the frontend to detect
//                       a Render cold start and to wait for wake-up.
// GET  /status          bot telemetry (memory only, no Firebase).
// POST /bot/presence    set + persist status/activity.
// GET  /ai              AI switches + model.
// PATCH /ai             toggle AI globally / change Gemini model.
// GET  /ai/rules        personality rules JSON (repo or dashboard override).
// PUT  /ai/rules        save override (Firebase + hot-reloaded file).
// POST /ai/rules/reset  drop override, restore repo version.
// GET  /logs            incremental log tail (?after=<seq>&level=&limit=).
// ============================================================

const express = require('express');
const { ok, v } = require('../lib/http');
const logBuffer = require('../lib/logBuffer');
const store = require('../services/store');
const runtime = require('../services/botRuntime');
const validate = require('../services/validators');

module.exports = function statusRoutes(client) {
    const r = express.Router();
    const actor = (req) => `${req.admin.name} (${req.admin.id})`;

    // Mounted before requireAdmin by index.js via r.publicRoutes.
    const pub = express.Router();
    pub.get('/ping', (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        ok(res, {
            botReady: Boolean(client?.isReady?.()),
            startupState: client?.startupState || 'unknown',
            bootId: logBuffer.bootId,
            ts: Date.now()
        });
    });

    r.get('/status', (req, res) => {
        const ready = Boolean(client?.isReady?.());
        const mem = process.memoryUsage();
        const guilds = ready ? client.guilds.cache : null;
        ok(res, {
            botReady: ready,
            startupState: client?.startupState || 'unknown',
            bootId: logBuffer.bootId,
            tag: ready ? client.user.tag : null,
            avatar: ready ? client.user.displayAvatarURL({ size: 128, extension: 'png' }) : null,
            pingMs: ready ? Math.round(client.ws.ping) : null,
            guildCount: guilds ? guilds.size : 0,
            memberCount: guilds ? guilds.reduce((n, g) => n + (g.memberCount || 0), 0) : 0,
            commandsLoaded: client?.commands?.size || 0,
            botUptimeSec: ready && client.uptime ? Math.floor(client.uptime / 1000) : 0,
            processUptimeSec: Math.floor(process.uptime()),
            memoryMb: { rss: +(mem.rss / 1048576).toFixed(1), heapUsed: +(mem.heapUsed / 1048576).toFixed(1) },
            aiAutomationActive: client?.aiAutomationActive !== false,
            geminiModel: runtime.currentModel(),
            presence: runtime.readPresence(client),
            node: process.version,
            serverTime: Date.now()
        });
    });

    r.post('/bot/presence', async (req, res) => {
        const p = validate.presence(req.body);
        runtime.applyPresence(client, p);
        await store.saveSettings({ presence: p }, actor(req));
        logBuffer.audit(actor(req), 'PRESENCE', `${p.status} ${p.activityType} "${p.text}"`);
        ok(res, { presence: p });
    });

    async function aiState() {
        const s = await store.getSettings();
        return {
            globalActive: client?.aiAutomationActive !== false,
            model: runtime.currentModel(),
            modelOverride: s.geminiModel || '',
            envDefaultModel: runtime.ENV_DEFAULT_MODEL || runtime.BUILTIN_DEFAULT_MODEL,
            keysConfigured: ['GEMINI_API_KEY', 'GEMINI_API_KEY_FALLBACK_1', 'GEMINI_API_KEY_FALLBACK_2'].filter(k => (process.env[k] || '').trim()).length
        };
    }

    r.get('/ai', async (req, res) => ok(res, await aiState()));

    r.patch('/ai', async (req, res) => {
        const s = validate.aiSettings(req.body);
        const persist = {};
        if ('globalActive' in s) {
            client.aiAutomationActive = s.globalActive;
            persist.aiAutomationActive = s.globalActive;
        }
        if ('model' in s) {
            runtime.applyModel(s.model);
            persist.geminiModel = s.model || null; // null removes the override
        }
        await store.saveSettings(persist, actor(req));
        logBuffer.audit(actor(req), 'AI_SETTINGS', JSON.stringify(s));
        ok(res, await aiState());
    });

    r.get('/ai/rules', async (req, res) => ok(res, await store.getRules()));

    r.put('/ai/rules', async (req, res) => {
        const rules = validate.aiRules(req.body?.rules);
        const saved = await store.saveRules(rules, actor(req));
        logBuffer.audit(actor(req), 'AI_RULES_SAVE', `${Buffer.byteLength(JSON.stringify(rules))} bytes`);
        ok(res, saved);
    });

    r.post('/ai/rules/reset', async (req, res) => {
        const restored = await store.resetRules();
        logBuffer.audit(actor(req), 'AI_RULES_RESET');
        ok(res, restored);
    });

    r.get('/logs', (req, res) => {
        const after = req.query.after ? v.int(req.query.after, 'after', 0, Number.MAX_SAFE_INTEGER) : 0;
        const limit = req.query.limit ? v.int(req.query.limit, 'limit', 1, 1000) : 300;
        const level = req.query.level ? v.oneOf(req.query.level, 'level', ['info', 'warn', 'error']) : '';
        res.setHeader('Cache-Control', 'no-store');
        ok(res, logBuffer.read({ after, level, limit }));
    });

    r.publicRoutes = pub;
    return r;
};

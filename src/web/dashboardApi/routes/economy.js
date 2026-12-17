// ============================================================
// ECONOMY ROUTES (global aura economy)
// ============================================================
// GET  /economy/leaderboard?limit=50          top N by aura (cached 60s)
// GET  /economy/users/:userId                 profile + transactions (cached 30s)
// POST /economy/users/:userId/adjust          { amount: ±int, note? }
// POST /economy/users/:userId/reset-cooldowns
// ============================================================

const express = require('express');
const { ok, v, bad, notFound } = require('../lib/http');
const { audit } = require('../lib/logBuffer');
const store = require('../services/store');
const discord = require('../services/discord');

module.exports = function economyRoutes(client) {
    const r = express.Router();
    const actor = (req) => `${req.admin.name} (${req.admin.id})`;

    r.param('userId', (req, res, next, id) => {
        try {
            req.targetUserId = v.snowflake(id, 'userId');
            next();
        } catch (err) {
            next(err);
        }
    });

    r.get('/economy/leaderboard', async (req, res) => {
        const limit = req.query.limit ? v.int(req.query.limit, 'limit', 1, 200) : 50;
        const rows = await store.getLeaderboard(limit, { force: req.query.fresh === '1' });
        const users = await discord.resolveUsers(client, rows.map(r => r.userId));
        ok(res, rows.map((row, i) => ({ rank: i + 1, ...row, user: users[row.userId] || null })));
    });

    r.get('/economy/users/:userId', async (req, res) => {
        const profile = await store.getProfile(req.targetUserId, { force: req.query.fresh === '1' });
        if (!profile) throw notFound('That user has no economy profile yet.');
        const users = await discord.resolveUsers(client, [req.targetUserId]);
        ok(res, { ...profile, user: users[req.targetUserId] || null });
    });

    r.post('/economy/users/:userId/adjust', async (req, res) => {
        const amount = v.int(req.body?.amount, 'amount', -1_000_000_000, 1_000_000_000);
        if (amount === 0) throw bad('amount must not be zero.');
        const note = req.body?.note === undefined ? '' : v.string(req.body.note, 'note', { max: 120 });
        const profile = await store.adjustAura(req.targetUserId, amount, note, req.admin.name);
        audit(actor(req), 'AURA_ADJUST', `user=${req.targetUserId} amount=${amount} note="${note}"`);
        ok(res, profile);
    });

    r.post('/economy/users/:userId/reset-cooldowns', async (req, res) => {
        const profile = await store.resetCooldowns(req.targetUserId);
        audit(actor(req), 'COOLDOWN_RESET', `user=${req.targetUserId}`);
        ok(res, profile);
    });

    return r;
};

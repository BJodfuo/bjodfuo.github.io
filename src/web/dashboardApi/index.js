// ============================================================
// ADONIS DASHBOARD API  —  mounted at /api/v1
// ============================================================
// Plug-in for the existing web gateway (src/web/gateway.js):
//
//     app.use('/api/v1', require('./dashboardApi')(client));
//
// Serves the static dashboard at https://bjodfuo.github.io/adonis/dashboard/
// Everything lives under this folder; no new npm dependencies.
//
// Middleware order:
//   cors → global rate limit → json guard + parser → public routes
//   → requireAdmin → per-admin write limit → feature routes → 404 → error handler
//
// See DASHBOARD.md at the repo root for the full API contract and setup.
// ============================================================

const express = require('express');
const config = require('./config');
const cors = require('./middleware/cors');
const { rateLimit } = require('./middleware/rateLimit');
const { requireAdmin, requireJson } = require('./middleware/auth');
const { HttpError } = require('./lib/http');
const logBuffer = require('./lib/logBuffer');
const runtime = require('./services/botRuntime');

module.exports = function createDashboardApi(client) {
    logBuffer.install();
    for (const w of config.describe()) console.warn(`⚠️ [DASHBOARD]: ${w}`);
    console.log(`🧭 [DASHBOARD]: API mounted at /api/v1 — allowed origins: ${config.origins.join(', ')}`);

    // Re-apply persisted settings (presence, AI switches, rules) in the background.
    runtime.bootstrap(client);

    const api = express.Router();

    api.use(cors);
    api.use(rateLimit({ name: 'global', windowMs: 60 * 1000, max: 240 }));
    api.use(requireJson);
    // Own body parser so JSON errors are answered here (with CORS headers),
    // not by the gateway's generic error handler. Mount this router BEFORE the
    // gateway's express.json() so it is the one that runs.
    api.use(express.json({ limit: '1mb' }));
    api.use((req, res, next) => {
        // Responses are per-admin and change often: allow revalidation (ETag → 304), never shared caching.
        if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'private, no-cache');
        next();
    });

    // ---- public ----
    const status = require('./routes/status')(client);
    api.use(status.publicRoutes);
    api.use(require('./routes/auth')());

    // ---- admin only ----
    api.use(requireAdmin);
    const writeLimiter = rateLimit({ name: 'writes', windowMs: 60 * 1000, max: 60, key: (req) => req.admin.id });
    api.use((req, res, next) => (req.method === 'GET' ? next() : writeLimiter(req, res, next))); // only mutations count
    api.use(status);
    api.use(require('./routes/guilds')(client));
    api.use(require('./routes/economy')(client));
    api.use(require('./routes/backup')(client));

    api.use((req, res, next) => next(new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${req.baseUrl}${req.path}`)));

    // eslint-disable-next-line no-unused-vars
    api.use((err, req, res, next) => {
        // Malformed JSON from express.json() arrives as a 400 SyntaxError.
        if (err?.type === 'entity.parse.failed') err = new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON.');
        if (err?.type === 'entity.too.large') err = new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');

        const status = err instanceof HttpError ? err.status : 500;
        if (status >= 500) console.error(`❌ [DASHBOARD API] ${req.method} ${req.originalUrl}:`, err?.stack || err);
        if (res.headersSent) return;
        res.status(status).json({
            ok: false,
            error: {
                code: err instanceof HttpError ? err.code : 'INTERNAL_ERROR',
                message: err instanceof HttpError ? err.message : 'Internal server error.',
                ...(err?.details ? { details: err.details } : {})
            }
        });
    });

    return api;
};

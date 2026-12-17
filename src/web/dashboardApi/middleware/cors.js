// ============================================================
// STRICT CORS (no dependency)
// ============================================================
// • Only origins listed in DASHBOARD_ORIGINS (default
//   https://bjodfuo.github.io) receive CORS headers. Browsers on any
//   other origin cannot read responses or send preflighted requests.
// • Auth uses a Bearer header, not cookies, so credentials mode is off
//   (no Access-Control-Allow-Credentials) — that also sidesteps
//   third-party-cookie blocking between github.io and onrender.com.
// • Access-Control-Max-Age = 24h → the browser caches the preflight,
//   so most calls cost ONE request to Render instead of two.
// ============================================================

const config = require('../config');

const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Authorization, Content-Type, If-None-Match';

module.exports = function cors(req, res, next) {
    const origin = req.headers.origin;
    const allowed = origin && config.origins.includes(origin);

    res.vary('Origin');
    if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Expose-Headers', 'Retry-After, ETag');
    }

    if (req.method === 'OPTIONS') {
        if (!allowed) return res.status(403).end();
        res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS);
        res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS);
        res.setHeader('Access-Control-Max-Age', '86400');
        return res.status(204).end();
    }

    // A cross-origin browser request from an unknown site is refused outright.
    // Requests without an Origin header (curl, server-to-server, same-origin GET)
    // still need a valid admin token for anything non-public.
    if (origin && !allowed) {
        return res.status(403).json({ ok: false, error: { code: 'ORIGIN_FORBIDDEN', message: 'Origin not allowed.' } });
    }
    next();
};

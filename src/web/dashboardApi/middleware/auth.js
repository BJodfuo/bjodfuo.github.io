// ============================================================
// STATELESS ADMIN TOKENS + requireAdmin MIDDLEWARE
// ============================================================
// Token format:  v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256)>
// Payload:       { sub, name, avatar, m: 'discord'|'password', iat, exp }
//
// Why stateless: a Render restart (deploy, crash, free-tier sleep)
// would wipe an in-memory session map. Signed tokens survive restarts
// and need ZERO Firebase reads per request.
//
// Revocation:
//  • Discord admins are re-checked against DASHBOARD_ADMIN_IDS on every
//    request — removing an ID locks that person out immediately.
//  • Rotating DASHBOARD_TOKEN_SECRET invalidates every token.
// ============================================================

const crypto = require('crypto');
const config = require('../config');
const { HttpError } = require('../lib/http');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const hmac = (data) => crypto.createHmac('sha256', config.tokenSecret).update(data).digest();

/** Sign any small JSON payload (also used for OAuth `state`). */
function sign(payload) {
    const body = b64url(JSON.stringify(payload));
    return `v1.${body}.${b64url(hmac(`v1.${body}`))}`;
}

/** Verify signature + expiry; returns the payload or null. */
function verify(token) {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1') return null;
    const expected = hmac(`v1.${parts[1]}`);
    let given;
    try {
        given = Buffer.from(parts[2], 'base64url');
    } catch {
        return null;
    }
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        if (typeof payload.exp !== 'number' || payload.exp <= Date.now()) return null;
        return payload;
    } catch {
        return null;
    }
}

/** Issue an admin session token. */
function issueToken({ sub, name, avatar = null, method }) {
    const now = Date.now();
    const payload = { sub, name, avatar, m: method, iat: now, exp: now + config.tokenTtlMs };
    return { token: sign(payload), expiresAt: payload.exp, user: publicUser(payload) };
}

const publicUser = (p) => ({ id: p.sub, name: p.name, avatar: p.avatar, method: p.m });

function requireAdmin(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const payload = token && verify(token);

    if (!payload) return next(new HttpError(401, 'UNAUTHORIZED', 'Session missing or expired. Please sign in again.'));
    if (payload.m === 'discord' && !config.adminIds.has(payload.sub)) {
        return next(new HttpError(403, 'FORBIDDEN', 'Your Discord account is no longer an authorized admin.'));
    }
    if (payload.m === 'password' && !config.allowPasswordLogin) {
        return next(new HttpError(401, 'UNAUTHORIZED', 'Password sessions are disabled.'));
    }
    req.admin = publicUser(payload);
    next();
}

/** Mutating requests that carry a body must be JSON (blocks form-post CSRF-style payloads). */
function requireJson(req, res, next) {
    // Browsers send "Content-Length: 0" for a bodyless POST; that is not a body.
    const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] || 0) > 0;
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
        return next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.'));
    }
    next();
}

module.exports = { sign, verify, issueToken, requireAdmin, requireJson };

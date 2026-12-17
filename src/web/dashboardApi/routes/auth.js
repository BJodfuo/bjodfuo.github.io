// ============================================================
// AUTH ROUTES
// ============================================================
// Discord OAuth2 flow for a static frontend on a different origin:
//
//  1. Browser → GET /auth/discord/login?return=<dashboard url>&nonce=<random>
//  2. API     → 302 to Discord authorize, `state` = signed {ret, nonce, exp}
//  3. Discord → GET /auth/discord/callback?code&state
//  4. API     → exchanges code, checks DASHBOARD_ADMIN_IDS, stores a 60-second
//               one-time code, 302 → <dashboard>#auth=<otc>&nonce=<nonce>
//  5. Browser → checks nonce matches sessionStorage, POST /auth/exchange {code}
//  6. API     → { token, expiresAt, user }
//
// The real token never appears in a URL, browser history or Referer.
// Optional legacy login (DASHBOARD_ALLOW_PASSWORD_LOGIN=true) checks the
// existing /admins/{username} node (bcrypt `passwordHash` or plain `password`).
// ============================================================

const express = require('express');
const crypto = require('crypto');
const config = require('../config');
const { sign, verify, issueToken, requireAdmin } = require('../middleware/auth');
const { rateLimit, clientIp } = require('../middleware/rateLimit');
const { ok, v, HttpError } = require('../lib/http');
const { audit } = require('../lib/logBuffer');
const economy = require('../../../services/economyStore');

const DISCORD_API = 'https://discord.com/api/v10';
const OTC_TTL_MS = 60 * 1000;
const oneTimeCodes = new Map(); // code -> { session, expiresAt }

setInterval(() => {
    const now = Date.now();
    for (const [k, e] of oneTimeCodes) if (e.expiresAt <= now) oneTimeCodes.delete(k);
}, 60 * 1000).unref();

/** Only allow redirects back to a configured dashboard origin (no open redirect). */
function safeReturnUrl(raw) {
    try {
        const u = new URL(String(raw || ''));
        if (config.origins.includes(u.origin)) {
            u.hash = '';
            return u.toString();
        }
    } catch { /* fall through */ }
    return config.dashboardUrl;
}

const redirectWithHash = (res, base, params) => res.redirect(302, `${base}#${new URLSearchParams(params).toString()}`);

// Password lockout: 5 failures per IP → 15 min lock.
const failures = new Map();
function checkLockout(ip) {
    const f = failures.get(ip);
    if (f && f.lockUntil > Date.now()) {
        throw new HttpError(429, 'LOCKED_OUT', `Too many failed attempts. Try again in ${Math.ceil((f.lockUntil - Date.now()) / 60000)} minute(s).`);
    }
}
function recordFailure(ip) {
    const f = failures.get(ip) || { count: 0, lockUntil: 0 };
    f.count += 1;
    if (f.count >= 5) { f.count = 0; f.lockUntil = Date.now() + 15 * 60 * 1000; }
    failures.set(ip, f);
}

module.exports = function authRoutes() {
    const r = express.Router();
    const authLimiter = rateLimit({ name: 'auth', windowMs: 60 * 1000, max: 15 });

    r.get('/auth/config', (req, res) => ok(res, {
        discord: config.discordOAuthEnabled,
        password: config.allowPasswordLogin
    }));

    r.get('/auth/discord/login', authLimiter, (req, res) => {
        const ret = safeReturnUrl(req.query.return);
        if (!config.discordOAuthEnabled) return redirectWithHash(res, ret, { auth_error: 'Discord login is not configured on the server.' });

        const nonce = /^[A-Za-z0-9_-]{16,64}$/.test(String(req.query.nonce || '')) ? String(req.query.nonce) : '';
        const state = sign({ ret, nonce, exp: Date.now() + 10 * 60 * 1000 });
        const qs = new URLSearchParams({
            response_type: 'code',
            client_id: config.discord.clientId,
            redirect_uri: config.discord.redirectUri,
            scope: 'identify',
            state,
            prompt: 'none'
        });
        res.redirect(302, `${DISCORD_API}/oauth2/authorize?${qs}`);
    });

    r.get('/auth/discord/callback', authLimiter, async (req, res) => {
        const state = verify(String(req.query.state || ''));
        const ret = state?.ret ? safeReturnUrl(state.ret) : config.dashboardUrl;
        const fail = (msg) => redirectWithHash(res, ret, { auth_error: msg });

        if (!state) return fail('Login link expired. Please try again.');
        if (req.query.error) return fail(req.query.error === 'access_denied' ? 'Discord authorization was cancelled.' : 'Discord returned an error.');
        if (!req.query.code) return fail('Missing authorization code.');

        try {
            const tokenRes = await fetch(`${DISCORD_API}/oauth2/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    client_id: config.discord.clientId,
                    client_secret: config.discord.clientSecret,
                    grant_type: 'authorization_code',
                    code: String(req.query.code),
                    redirect_uri: config.discord.redirectUri
                })
            });
            if (!tokenRes.ok) throw new Error(`token exchange ${tokenRes.status}`);
            const { access_token: accessToken } = await tokenRes.json();

            const meRes = await fetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${accessToken}` } });
            if (!meRes.ok) throw new Error(`identity ${meRes.status}`);
            const me = await meRes.json();

            if (!config.adminIds.has(me.id)) {
                audit(`${me.username} (${me.id})`, 'LOGIN_DENIED', `ip=${clientIp(req)}`);
                return fail('This Discord account is not an authorized Adonis admin.');
            }

            const session = issueToken({
                sub: me.id,
                name: me.global_name || me.username,
                avatar: me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=64` : null,
                method: 'discord'
            });
            const code = crypto.randomBytes(32).toString('base64url');
            oneTimeCodes.set(code, { session, expiresAt: Date.now() + OTC_TTL_MS });
            audit(`${session.user.name} (${me.id})`, 'LOGIN', 'discord');
            redirectWithHash(res, ret, { auth: code, nonce: state.nonce || '' });
        } catch (err) {
            console.error('❌ [DASHBOARD OAUTH]:', err.message);
            fail('Discord login failed. Please try again.');
        }
    });

    r.post('/auth/exchange', authLimiter, (req, res) => {
        const code = v.string(req.body?.code, 'code', { min: 20, max: 100 });
        const entry = oneTimeCodes.get(code);
        oneTimeCodes.delete(code); // single use, even if expired
        if (!entry || entry.expiresAt <= Date.now()) throw new HttpError(400, 'INVALID_CODE', 'Login code expired. Please sign in again.');
        ok(res, entry.session);
    });

    r.post('/auth/password', authLimiter, async (req, res) => {
        if (!config.allowPasswordLogin) throw new HttpError(403, 'DISABLED', 'Password login is disabled.');
        const ip = clientIp(req);
        checkLockout(ip);
        const username = v.string(req.body?.username, 'username', { min: 1, max: 64 }).toLowerCase();
        const password = v.string(req.body?.password, 'password', { min: 1, max: 200, trim: false });
        if (!/^[a-z0-9_.-]+$/.test(username)) throw new HttpError(401, 'BAD_CREDENTIALS', 'Incorrect credentials.');

        const db = economy.getDatabaseInstance();
        if (!db) throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Firebase is not available.');
        const record = (await db.ref(`/admins/${username}`).once('value')).val();

        let valid = false;
        if (record?.passwordHash) {
            valid = await require('bcrypt').compare(password, String(record.passwordHash));
        } else if (record?.password) {
            // Legacy plaintext record: compare like authController.js does (trimmed),
            // but in constant time.
            const a = crypto.createHash('sha256').update(String(record.password).trim()).digest();
            const b = crypto.createHash('sha256').update(password.trim()).digest();
            valid = crypto.timingSafeEqual(a, b);
        }
        if (!valid) {
            recordFailure(ip);
            audit(username, 'LOGIN_FAILED', `password ip=${ip}`);
            throw new HttpError(401, 'BAD_CREDENTIALS', 'Incorrect credentials.');
        }
        failures.delete(ip);
        audit(username, 'LOGIN', 'password');
        ok(res, issueToken({ sub: `pw:${username}`, name: username, method: 'password' }));
    });

    r.get('/auth/me', requireAdmin, (req, res) => ok(res, { user: req.admin }));

    return r;
};

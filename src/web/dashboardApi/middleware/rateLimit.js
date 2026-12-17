// ============================================================
// FIXED-WINDOW RATE LIMITER (in memory, no dependency)
// ============================================================
// rateLimit({ name, windowMs, max, key }) returns middleware.
// Buckets are swept periodically so the Map cannot grow forever on
// Render's 512 MB instance. On limit: 429 + Retry-After header.
// ============================================================

const { HttpError } = require('../lib/http');

/** Best-effort client IP behind Render/Cloudflare. */
function clientIp(req) {
    const cf = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
    if (cf) return String(cf).trim();
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
    return req.socket?.remoteAddress || 'unknown';
}

const limiters = [];
setInterval(() => {
    const now = Date.now();
    for (const buckets of limiters) {
        for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
}, 60 * 1000).unref();

function rateLimit({ name, windowMs, max, key = (req) => clientIp(req) }) {
    const buckets = new Map();
    limiters.push(buckets);

    return function rateLimitMiddleware(req, res, next) {
        const now = Date.now();
        const k = `${name}:${key(req)}`;
        let b = buckets.get(k);
        if (!b || b.resetAt <= now) {
            b = { count: 0, resetAt: now + windowMs };
            buckets.set(k, b);
        }
        b.count += 1;
        if (b.count > max) {
            const retry = Math.ceil((b.resetAt - now) / 1000);
            res.setHeader('Retry-After', String(retry));
            return next(new HttpError(429, 'RATE_LIMITED', `Too many requests. Try again in ${retry}s.`));
        }
        next();
    };
}

module.exports = { rateLimit, clientIp };

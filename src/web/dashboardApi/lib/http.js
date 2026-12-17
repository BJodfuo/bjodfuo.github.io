// ============================================================
// HTTP HELPERS + INPUT VALIDATION
// ============================================================
// Every /api/v1 response uses one envelope so the frontend can
// tell a real API error apart from a Render proxy page:
//   success → { ok: true,  data: <any> }
//   failure → { ok: false, error: { code, message, details? } }
//
// Validators throw HttpError(400) so route handlers stay linear.
// Express 5 forwards rejected promises to the error handler, so
// async handlers need no try/catch wrapper.
// ============================================================

class HttpError extends Error {
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

const ok = (res, data, status = 200) => res.status(status).json({ ok: true, data });

const bad = (message, details) => new HttpError(400, 'VALIDATION_ERROR', message, details);
const notFound = (message = 'Not found.') => new HttpError(404, 'NOT_FOUND', message);

const SNOWFLAKE_RE = /^\d{17,20}$/;

const v = {
    /** Discord ID (17–20 digits). */
    snowflake(value, field) {
        const s = String(value ?? '').trim();
        if (!SNOWFLAKE_RE.test(s)) throw bad(`${field} must be a Discord ID (17–20 digits).`);
        return s;
    },
    /** Discord ID or '' (used to clear a channel setting). */
    optionalSnowflake(value, field) {
        if (value === '' || value === null || value === undefined) return '';
        return v.snowflake(value, field);
    },
    bool(value, field) {
        if (typeof value !== 'boolean') throw bad(`${field} must be true or false.`);
        return value;
    },
    int(value, field, min, max) {
        const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
        if (!Number.isSafeInteger(n)) throw bad(`${field} must be a whole number.`);
        if (n < min || n > max) throw bad(`${field} must be between ${min} and ${max}.`);
        return n;
    },
    string(value, field, { max = 1000, min = 0, trim = true, pattern = null } = {}) {
        if (typeof value !== 'string') throw bad(`${field} must be text.`);
        const s = trim ? value.trim() : value;
        if (s.length < min) throw bad(`${field} must be at least ${min} characters.`);
        if (s.length > max) throw bad(`${field} must be ${max} characters or fewer.`);
        if (pattern && s && !pattern.test(s)) throw bad(`${field} has an invalid format.`);
        return s;
    },
    oneOf(value, field, allowed) {
        if (!allowed.includes(value)) throw bad(`${field} must be one of: ${allowed.join(', ')}.`);
        return value;
    },
    plainObject(value, field) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad(`${field} must be a JSON object.`);
        return value;
    },
    /** Rejects keys that are not in the allow-list (catches typos in imports/patches). */
    onlyKeys(obj, field, allowed) {
        const unknown = Object.keys(obj).filter(k => !allowed.includes(k));
        if (unknown.length) throw bad(`${field} has unknown field(s): ${unknown.join(', ')}.`);
    }
};

module.exports = { HttpError, ok, bad, notFound, v, SNOWFLAKE_RE };

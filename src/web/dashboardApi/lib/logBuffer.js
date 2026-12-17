// ============================================================
// IN-MEMORY LOG RING BUFFER
// ============================================================
// Captures console.log/info/warn/error output (the bot already logs
// everything through console) into a bounded ring buffer with a
// monotonically increasing sequence number, so the dashboard can
// poll incrementally: GET /logs?after=<lastSeq> only returns new lines.
//
// • `bootId` changes on every process start so the client can detect a
//   Render restart and reset its cursor.
// • Known secret values from the environment are redacted before
//   anything is stored.
// • Nothing is written to Firebase (zero extra reads/writes).
// ============================================================

const util = require('util');
const crypto = require('crypto');

const MAX_ENTRIES = 1000;
const MAX_LINE = 2000;

const bootId = crypto.randomBytes(6).toString('hex');
const entries = [];
let seq = 0;
let installed = false;

// Secrets to scrub from log lines (only long values, to avoid mangling text).
const SECRET_ENV_KEYS = [
    'DISCORD_TOKEN', 'DISCORD_CLIENT_SECRET', 'GEMINI_API_KEY', 'GEMINI_API_KEY_FALLBACK_1',
    'GEMINI_API_KEY_FALLBACK_2', 'DASHBOARD_TOKEN_SECRET', 'PASSWORD'
];
const secrets = SECRET_ENV_KEYS.map(k => (process.env[k] || '').trim()).filter(s => s.length >= 12);
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}/g;

function redact(text) {
    let out = text;
    for (const s of secrets) out = out.split(s).join('[redacted]');
    return out.replace(BEARER_RE, '$1[redacted]');
}

function push(level, args) {
    let msg;
    try {
        msg = util.format(...args);
    } catch {
        msg = '[unformattable log message]';
    }
    if (msg.length > MAX_LINE) msg = `${msg.slice(0, MAX_LINE)}… (+${msg.length - MAX_LINE} chars)`;
    entries.push({ seq: ++seq, ts: Date.now(), level, msg: redact(msg) });
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
}

/** Patch console once. Original output to stdout/stderr is preserved for Render's log viewer. */
function install() {
    if (installed) return;
    installed = true;
    for (const level of ['log', 'info', 'warn', 'error']) {
        const original = console[level].bind(console);
        console[level] = (...args) => {
            original(...args);
            push(level === 'log' ? 'info' : level, args);
        };
    }
}

/**
 * @param {{ after?: number, level?: string, limit?: number }} opts
 */
function read({ after = 0, level = '', limit = 300 } = {}) {
    let list = after > 0 ? entries.filter(e => e.seq > after) : entries;
    if (level) list = list.filter(e => e.level === level);
    if (list.length > limit) list = list.slice(-limit);
    return { bootId, lastSeq: seq, entries: list };
}

/** Explicit audit line for dashboard actions (also goes to stdout). */
function audit(actor, action, detail = '') {
    console.log(`🛂 [DASHBOARD AUDIT] ${actor} → ${action}${detail ? ` | ${detail}` : ''}`);
}

module.exports = { install, read, audit, bootId };

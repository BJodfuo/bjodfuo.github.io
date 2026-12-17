// ============================================================
// API CLIENT
// ============================================================
// • Bearer-token auth (token kept in sessionStorage, or localStorage
//   when "keep me signed in" is ticked).
// • Render cold-start handling: a sleeping free instance either hangs,
//   times out, or answers with a proxy page that has no CORS headers
//   (fetch throws TypeError). All of those flip the client into the
//   "waking" phase; ensureAwake() then pings /ping with back-off until
//   the backend answers, and the UI shows a wake-up banner meanwhile.
// • GETs are retried after wake-up; mutations are NOT auto-retried (to
//   avoid duplicate writes) — they wait for wake-up *before* sending.
// • Identical in-flight GETs are de-duplicated.
// ============================================================

import { CONFIG } from './config.js';

export const events = new EventTarget();
const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));

export class ApiError extends Error {
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

// ---------- token storage ----------
const TOKEN_KEY = 'adonis.session';

export function getSession() {
    const raw = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    try {
        const s = JSON.parse(raw);
        if (!s.token || s.expiresAt <= Date.now()) { clearSession(); return null; }
        return s;
    } catch {
        clearSession();
        return null;
    }
}

export function saveSession(session, remember) {
    clearSession();
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, JSON.stringify(session));
}

export function clearSession() {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
}

// ---------- connectivity phase ----------
let phase = 'unknown'; // unknown | waking | online | offline
let wakePromise = null;

export const getPhase = () => phase;
function setPhase(next, extra = {}) {
    if (phase === next && next !== 'waking') return;
    phase = next;
    emit('phase', { phase: next, ...extra });
}

async function timedFetch(url, options, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-cache' });
    } finally {
        clearTimeout(timer);
    }
}

/** Resolves when /ping answers; shared by all callers. */
export function ensureAwake() {
    if (phase === 'online') return Promise.resolve();
    if (wakePromise) return wakePromise;

    wakePromise = (async () => {
        const started = Date.now();
        let delay = 1500;
        let attempt = 0;
        while (Date.now() - started < CONFIG.wakeTimeoutMs) {
            attempt++;
            try {
                const res = await timedFetch(`${CONFIG.apiBase}/api/v1/ping`, {}, 12_000);
                const json = await res.json().catch(() => null);
                if (res.ok && json?.ok) {
                    setPhase('online', { data: json.data });
                    return json.data;
                }
            } catch { /* still asleep / unreachable */ }
            setPhase('waking', { elapsedMs: Date.now() - started, attempt });
            await new Promise(r => setTimeout(r, delay));
            delay = Math.min(delay * 1.4, 5000);
        }
        setPhase('offline');
        throw new ApiError(0, 'BACKEND_UNAVAILABLE', 'The backend did not wake up. Check the Render service and try again.');
    })().finally(() => { wakePromise = null; });

    return wakePromise;
}

// ---------- core request ----------
const inflight = new Map();

export function request(path, { method = 'GET', body, timeoutMs = CONFIG.requestTimeoutMs, auth = true } = {}) {
    const key = method === 'GET' ? path : null;
    if (key && inflight.has(key)) return inflight.get(key);

    const p = doRequest(path, method, body, timeoutMs, auth).finally(() => key && inflight.delete(key));
    if (key) inflight.set(key, p);
    return p;
}

async function doRequest(path, method, body, timeoutMs, auth) {
    const isRead = method === 'GET';
    const maxAttempts = isRead ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (phase !== 'online') await ensureAwake();

        const headers = {};
        const session = auth ? getSession() : null;
        if (session) headers.Authorization = `Bearer ${session.token}`;
        if (body !== undefined) headers['Content-Type'] = 'application/json';

        let res;
        try {
            res = await timedFetch(`${CONFIG.apiBase}/api/v1${path}`, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body)
            }, timeoutMs);
        } catch (err) {
            // Network error, CORS-less proxy page, or timeout → probably asleep/restarting.
            setPhase('waking', { elapsedMs: 0, attempt: 0 });
            if (attempt < maxAttempts) continue;
            throw new ApiError(0, 'NETWORK', err.name === 'AbortError'
                ? 'The request timed out. The backend may be waking up — try again in a moment.'
                : 'Could not reach the backend. It may be waking up — try again in a moment.');
        }

        const json = await res.json().catch(() => null);
        if (json && typeof json.ok === 'boolean') {
            setPhase('online');
            if (json.ok) return json.data;
            const e = json.error || {};
            if (res.status === 401) emit('unauthorized', { message: e.message });
            throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status}).`, e.details);
        }

        // Non-JSON answer: Render's own 502/503 page while the service boots.
        if (res.status >= 500 && attempt < maxAttempts) {
            setPhase('waking', { elapsedMs: 0, attempt: 0 });
            continue;
        }
        throw new ApiError(res.status, 'BAD_RESPONSE', `Unexpected response from the backend (HTTP ${res.status}).`);
    }
    throw new ApiError(0, 'NETWORK', 'Could not reach the backend.');
}

// ---------- convenience ----------
export const api = {
    get: (p, o) => request(p, { ...o, method: 'GET' }),
    post: (p, body = {}, o) => request(p, { ...o, method: 'POST', body }),
    put: (p, body = {}, o) => request(p, { ...o, method: 'PUT', body }),
    patch: (p, body = {}, o) => request(p, { ...o, method: 'PATCH', body }),
    del: (p, o) => request(p, { ...o, method: 'DELETE' })
};

/** Full URL for top-level navigations (Discord OAuth start). */
export const apiUrl = (path) => `${CONFIG.apiBase}/api/v1${path}`;

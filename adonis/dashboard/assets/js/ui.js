// ============================================================
// UI HELPERS
// ============================================================
// html`...`  — tagged template that HTML-escapes every interpolated
//              value (XSS-safe by default). Wrap trusted markup in raw().
// toast()    — Bootstrap toasts for API results.
// confirmDialog() — promise-based Bootstrap modal.
// createPoller()  — interval that only runs while the tab is visible
//                   and the user is active (lets Render sleep when idle).
// ============================================================

import { CONFIG } from './config.js';

// ---------- safe templating ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));

export function esc(value) {
    return String(value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderValue(v) {
    if (v === null || v === undefined || v === false) return '';
    if (v instanceof Raw) return v.s;
    if (Array.isArray(v)) return v.map(renderValue).join('');
    return esc(v);
}

export function html(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += renderValue(values[i]) + strings[i + 1];
    return new Raw(out);
}

/** Replace an element's content with an html`` result. */
export function render(el, content) {
    el.innerHTML = content instanceof Raw ? content.s : esc(content ?? '');
    return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- formatting ----------
const nf = new Intl.NumberFormat();
export const fmtNum = (n) => (n === null || n === undefined || Number.isNaN(n) ? '—' : nf.format(n));

export function fmtDuration(sec) {
    if (!sec && sec !== 0) return '—';
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    if (d) return `${d}d ${h}h ${m}m`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
}

export function fmtDate(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function timeAgo(ts) {
    if (!ts) return 'never';
    const s = Math.round((Date.now() - ts) / 1000);
    if (s < 5) return 'just now';
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
}

/** "ready" / "in 3m" for an available-at timestamp. */
export function untilText(ts) {
    if (!ts || ts <= Date.now()) return 'ready';
    return `in ${fmtDuration(Math.ceil((ts - Date.now()) / 1000))}`;
}

export const debounce = (fn, ms = 200) => {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
};

// ---------- toasts ----------
const TOAST_ICONS = { success: 'check-circle-fill', danger: 'x-octagon-fill', warning: 'exclamation-triangle-fill', info: 'info-circle-fill' };

export function toast(message, type = 'info', { delay = 4500 } = {}) {
    const container = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 adn-toast adn-toast-${type}`;
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.setAttribute('aria-live', type === 'danger' ? 'assertive' : 'polite');
    render(el, html`<div class="d-flex"><div class="toast-body"><i class="bi bi-${TOAST_ICONS[type] || TOAST_ICONS.info} me-2"></i>${message}</div>
        <button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button></div>`);
    container.appendChild(el);
    const t = new window.bootstrap.Toast(el, { delay });
    el.addEventListener('hidden.bs.toast', () => el.remove());
    t.show();
}

/** Standard error toast for a failed API call. */
export function toastError(err, prefix = '') {
    toast(`${prefix ? `${prefix}: ` : ''}${err?.message || 'Something went wrong.'}`, 'danger', { delay: 7000 });
}

// ---------- confirm modal ----------
export function confirmDialog({ title = 'Are you sure?', body = '', confirmText = 'Confirm', danger = false } = {}) {
    const modalEl = $('#confirm-modal');
    render($('.modal-title', modalEl), title);
    render($('.modal-body', modalEl), body instanceof Raw ? body : html`<p class="mb-0">${body}</p>`);
    const btn = $('[data-confirm]', modalEl);
    btn.textContent = confirmText;
    btn.className = `btn ${danger ? 'btn-danger' : 'btn-adn'}`;

    const modal = window.bootstrap.Modal.getOrCreateInstance(modalEl);
    return new Promise((resolve) => {
        let result = false;
        const onConfirm = () => { result = true; modal.hide(); };
        btn.addEventListener('click', onConfirm, { once: true });
        modalEl.addEventListener('hidden.bs.modal', () => {
            btn.removeEventListener('click', onConfirm);
            resolve(result);
        }, { once: true });
        modal.show();
    });
}

// ---------- busy state ----------
/** Disable a button and show a spinner while `fn` runs. */
export async function withBusy(button, fn) {
    if (!button) return fn();
    const original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span>${esc(button.dataset.busyText || 'Working…')}`;
    try {
        return await fn();
    } finally {
        button.disabled = false;
        button.innerHTML = original;
    }
}

export const spinner = (text = 'Loading…') => html`<div class="adn-loading"><span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>${text}</div>`;

export const skeletonRows = (rows = 5, cols = 4) => html`${Array.from({ length: rows }, () => html`<tr>${Array.from({ length: cols }, () => raw('<td><span class="placeholder col-8 rounded"></span></td>'))}</tr>`)}`;

export const emptyState = (icon, text) => html`<div class="adn-empty"><i class="bi bi-${icon}"></i><div>${text}</div></div>`;

export const errorState = (err, retryId) => html`<div class="adn-empty text-danger-emphasis"><i class="bi bi-exclamation-octagon"></i>
    <div>${err?.message || 'Failed to load.'}</div>${retryId ? html`<button class="btn btn-sm btn-outline-secondary mt-2" id="${retryId}"><i class="bi bi-arrow-clockwise me-1"></i>Retry</button>` : ''}</div>`;

// ---------- files ----------
export function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    downloadBlob(filename, blob);
}

export function downloadBlob(filename, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

export function readJsonFile(file) {
    return new Promise((resolve, reject) => {
        if (file.size > 5 * 1024 * 1024) return reject(new Error('File is larger than 5 MB.'));
        const reader = new FileReader();
        reader.onload = () => {
            try { resolve(JSON.parse(reader.result)); } catch (e) { reject(new Error(`Not valid JSON: ${e.message}`)); }
        };
        reader.onerror = () => reject(new Error('Could not read the file.'));
        reader.readAsText(file);
    });
}

export const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

// ---------- activity / idle tracking ----------
let lastActivity = Date.now();
const markActive = () => {
    const wasIdle = isIdle();
    lastActivity = Date.now();
    if (wasIdle) document.dispatchEvent(new Event('adonis:active'));
};
['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach(ev =>
    window.addEventListener(ev, markActive, { passive: true }));
export const isIdle = () => Date.now() - lastActivity > CONFIG.idleAfterMs;

/**
 * Poll `fn` every `intervalMs` while the tab is visible and the user is active.
 * Returns { stop(), now(), setEnabled(bool), paused }.
 * onState(state) receives 'running' | 'hidden' | 'idle' | 'disabled'.
 */
export function createPoller(fn, intervalMs, { onState = () => {}, immediate = true } = {}) {
    let timer = null, running = false, enabled = true, stopped = false;

    const state = () => (!enabled ? 'disabled' : document.hidden ? 'hidden' : isIdle() ? 'idle' : 'running');

    async function tick() {
        timer = null;
        if (stopped) return;
        const s = state();
        onState(s);
        if (s === 'running' && !running) {
            running = true;
            try { await fn(); } catch { /* fn handles its own errors */ }
            running = false;
        }
        if (!stopped && s === 'running') timer = setTimeout(tick, intervalMs);
    }
    const resume = () => {
        if (stopped || timer || state() !== 'running') { onState(state()); return; }
        tick();
    };
    const onVisibility = () => resume();
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('adonis:active', onVisibility);
    // Re-check idleness periodically so the state label updates even without ticks.
    const idleCheck = setInterval(() => { if (!timer) onState(state()); else if (isIdle()) { clearTimeout(timer); timer = null; onState('idle'); } }, 15_000);

    if (immediate) tick(); else timer = setTimeout(tick, intervalMs);

    return {
        now: () => { if (timer) clearTimeout(timer); timer = null; return tick(); },
        setEnabled(v) { enabled = v; if (v) resume(); else { if (timer) clearTimeout(timer); timer = null; onState('disabled'); } },
        stop() {
            stopped = true;
            if (timer) clearTimeout(timer);
            clearInterval(idleCheck);
            document.removeEventListener('visibilitychange', onVisibility);
            document.removeEventListener('adonis:active', onVisibility);
        }
    };
}

// ---------- theme ----------
export function toggleTheme() {
    const next = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-bs-theme', next);
    try { localStorage.setItem('adonis.theme', next); } catch { /* ignore */ }
    return next;
}

/** Live client-side filter for table rows: every row whose text doesn't include the query is hidden. */
export function bindTableFilter(input, tbody, { countEl } = {}) {
    const apply = () => {
        const q = input.value.trim().toLowerCase();
        let shown = 0;
        for (const tr of tbody.rows) {
            const match = !q || tr.textContent.toLowerCase().includes(q);
            tr.hidden = !match;
            if (match) shown++;
        }
        if (countEl) countEl.textContent = q ? `${shown} match${shown === 1 ? '' : 'es'}` : '';
    };
    input.addEventListener('input', debounce(apply, 120));
    return apply;
}

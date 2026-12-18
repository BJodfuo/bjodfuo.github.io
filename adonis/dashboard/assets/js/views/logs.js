// ============================================================
// LOGS — live tail of the bot's console output
// ============================================================
// Incremental polling: GET /logs?after=<lastSeq> returns only new lines,
// so each poll is tiny. Detects backend restarts via bootId. Polling
// pauses when the tab is hidden or you've been idle.
// ============================================================

import { CONFIG } from '../config.js';
import { api } from '../api.js';
import { $, html, raw, esc, render, createPoller, debounce, downloadBlob, stamp, toastError } from '../ui.js';

const MAX_LINES = 3000;

/** Escape text and wrap case-insensitive matches of `needle` in <mark> (matches raw text, not entities). */
function highlight(text, needle) {
    if (!needle) return esc(text);
    const lower = text.toLowerCase();
    let out = '', i = 0, j;
    while ((j = lower.indexOf(needle, i)) !== -1) {
        out += `${esc(text.slice(i, j))}<mark>${esc(text.slice(j, j + needle.length))}</mark>`;
        i = j + needle.length;
    }
    return out + esc(text.slice(i));
}

export default {
    title: 'Logs',
    async mount(el) {
        render(el, html`
            <div class="adn-page-head">
                <div><h1>Logs</h1><div class="adn-sub">Live console output from the bot process (last ${MAX_LINES} lines kept here; the server keeps 1000).</div></div>
                <div class="adn-actions"><span class="adn-poll-state" id="lg-poll"></span></div>
            </div>
            <div class="adn-card">
                <div class="adn-card-head">
                    <div class="adn-search"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="lg-q" placeholder="Search logs" aria-label="Search logs"></div>
                    <select class="form-select form-select-sm w-auto" id="lg-level" aria-label="Level">
                        <option value="">All levels</option><option value="info">Info</option><option value="warn">Warnings</option><option value="error">Errors</option>
                    </select>
                    <span class="small text-body-secondary" id="lg-count"></span>
                    <div class="ms-auto d-flex flex-wrap gap-2 align-items-center">
                        <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="lg-follow" checked><label class="form-check-label small" for="lg-follow">Follow</label></div>
                        <button class="btn btn-sm btn-outline-secondary" id="lg-pause" aria-pressed="false"><i class="bi bi-pause-fill me-1"></i>Pause</button>
                        <button class="btn btn-sm btn-outline-secondary" id="lg-clear" title="Clear view"><i class="bi bi-eraser"></i></button>
                        <button class="btn btn-sm btn-outline-secondary" id="lg-download" title="Download .txt"><i class="bi bi-download"></i></button>
                    </div>
                </div>
                <div class="adn-card-body p-2">
                    <div class="adn-logs" id="lg-box" role="log" aria-live="off" tabindex="0"></div>
                </div>
            </div>`);

        const box = $('#lg-box', el);
        let lines = [];         // { seq, ts, level, msg } or { sep: text }
        let lastSeq = 0;
        let bootId = null;
        let paused = false;

        const q = () => $('#lg-q', el).value.trim().toLowerCase();
        const level = () => $('#lg-level', el).value;
        const visible = (l) => l.sep || ((!level() || l.level === level()) && (!q() || l.msg.toLowerCase().includes(q())));

        function lineHtml(l) {
            if (l.sep) return `<div class="adn-log-sep">— ${esc(l.sep)} —</div>`;
            const msg = highlight(l.msg, q());
            const t = new Date(l.ts).toLocaleTimeString(undefined, { hour12: false });
            const lvl = esc(l.level || '');
            return `<div class="adn-log-line ${lvl}"><span class="t">${esc(t)}</span><span class="l">${lvl}</span><span class="m">${msg}</span></div>`;
        }

        function redraw() {
            const shown = lines.filter(visible);
            render(box, raw(shown.map(lineHtml).join('') || '<div class="adn-empty">No log lines match.</div>'));
            $('#lg-count', el).textContent = q() || level() ? `${shown.filter(l => !l.sep).length} of ${lines.filter(l => !l.sep).length}` : `${lines.filter(l => !l.sep).length} lines`;
            if ($('#lg-follow', el).checked) box.scrollTop = box.scrollHeight;
        }

        function append(newLines) {
            if (!newLines.length) return;
            const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
            lines.push(...newLines);
            if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
            if (q() || level() || lines.length === newLines.length) return redraw();
            box.querySelector('.adn-empty')?.remove();
            box.insertAdjacentHTML('beforeend', newLines.filter(visible).map(lineHtml).join(''));
            while (box.childElementCount > MAX_LINES) box.firstElementChild.remove();
            $('#lg-count', el).textContent = `${lines.filter(l => !l.sep).length} lines`;
            if ($('#lg-follow', el).checked && atBottom) box.scrollTop = box.scrollHeight;
        }

        async function load() {
            if (paused) return;
            try {
                const d = await api.get(`/logs?after=${lastSeq}&limit=1000`);
                if (bootId && d.bootId !== bootId) {
                    lines.push({ sep: `backend restarted at ${new Date().toLocaleTimeString()}` });
                    lastSeq = 0;
                    bootId = d.bootId;
                    const fresh = await api.get('/logs?limit=1000');
                    lastSeq = fresh.lastSeq;
                    append(fresh.entries);
                    redraw();
                    return;
                }
                bootId = d.bootId;
                lastSeq = d.lastSeq;
                append(d.entries);
            } catch (err) {
                if (!lines.length) toastError(err, 'Could not load logs');
            }
        }

        render(box, raw('<div class="adn-loading">Loading…</div>'));
        const pollLabels = { running: ['broadcast', `Live · every ${CONFIG.pollLogsMs / 1000}s`], hidden: ['pause-circle', 'Paused (tab hidden)'], idle: ['moon', 'Paused (idle)'], disabled: ['pause-circle', 'Paused'] };
        const poller = createPoller(async () => { await load(); if (!lines.length) render(box, raw('<div class="adn-empty">No log lines yet.</div>')); }, CONFIG.pollLogsMs, {
            onState: (s) => { const [i, t] = pollLabels[s]; render($('#lg-poll', el), html`<i class="bi bi-${i}"></i>${t}`); }
        });

        $('#lg-q', el).addEventListener('input', debounce(redraw, 150));
        $('#lg-level', el).addEventListener('change', redraw);
        $('#lg-follow', el).addEventListener('change', (e) => { if (e.target.checked) box.scrollTop = box.scrollHeight; });
        $('#lg-pause', el).addEventListener('click', (e) => {
            paused = !paused;
            poller.setEnabled(!paused);
            e.currentTarget.setAttribute('aria-pressed', String(paused));
            render(e.currentTarget, paused ? html`<i class="bi bi-play-fill me-1"></i>Resume` : html`<i class="bi bi-pause-fill me-1"></i>Pause`);
        });
        $('#lg-clear', el).addEventListener('click', () => { lines = []; redraw(); });
        $('#lg-download', el).addEventListener('click', () => {
            const text = lines.map(l => (l.sep ? `--- ${l.sep} ---` : `${new Date(l.ts).toISOString()} [${l.level.toUpperCase()}] ${l.msg}`)).join('\n');
            downloadBlob(`adonis-logs-${stamp()}.txt`, new Blob([text], { type: 'text/plain' }));
        });

        return { destroy: () => poller.stop(), isDirty: () => false };
    }
};

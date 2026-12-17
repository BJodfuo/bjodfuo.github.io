// ============================================================
// OVERVIEW — live status cards, smart polling, quick controls
// ============================================================
// Polls GET /status every CONFIG.pollStatusMs, but only while the tab is
// visible and the user is active (so the dashboard alone never keeps the
// Render instance awake). Manual refresh is always available.
// ============================================================

import { CONFIG } from '../config.js';
import { api } from '../api.js';
import { $, html, render, fmtNum, fmtDuration, timeAgo, toast, toastError, withBusy, createPoller } from '../ui.js';

const PRESENCE_TYPES = [['none', 'No activity'], ['custom', 'Custom status'], ['playing', 'Playing'], ['watching', 'Watching'], ['listening', 'Listening to'], ['competing', 'Competing in'], ['streaming', 'Streaming']];
const STATUS_LABELS = { online: 'Online', idle: 'Idle', dnd: 'Do not disturb', invisible: 'Invisible', offline: 'Offline' };

const stat = (id, icon, label) => html`<div class="col-6 col-md-4 col-xl-3"><div class="adn-card adn-stat">
    <div class="adn-stat-label"><i class="bi bi-${icon}"></i>${label}</div>
    <div class="adn-stat-value" id="st-${id}"><span class="placeholder col-6 rounded"></span></div>
    <div class="adn-stat-meta" id="st-${id}-meta">&nbsp;</div></div></div>`;

export default {
    title: 'Overview',
    async mount(el) {
        render(el, html`
            <div class="adn-page-head">
                <div><h1>Overview</h1><div class="adn-sub"><span id="ov-updated">Loading…</span></div></div>
                <div class="adn-actions">
                    <span class="adn-poll-state" id="ov-poll"></span>
                    <div class="form-check form-switch mb-0">
                        <input class="form-check-input" type="checkbox" role="switch" id="ov-auto" checked>
                        <label class="form-check-label small" for="ov-auto">Auto-refresh</label>
                    </div>
                    <button class="btn btn-sm btn-outline-secondary" id="ov-refresh" data-busy-text="Refreshing…"><i class="bi bi-arrow-clockwise me-1"></i>Refresh</button>
                </div>
            </div>

            <div class="row g-3 mb-4">
                ${stat('status', 'broadcast', 'Status')}
                ${stat('ping', 'activity', 'Gateway ping')}
                ${stat('guilds', 'hdd-stack', 'Servers')}
                ${stat('members', 'people', 'Members')}
                ${stat('uptime', 'clock-history', 'Bot uptime')}
                ${stat('memory', 'memory', 'Memory (RSS)')}
                ${stat('commands', 'command', 'Commands')}
                ${stat('ai', 'stars', 'AI chat')}
            </div>

            <div class="row g-3">
                <div class="col-lg-5">
                    <div class="adn-card h-100">
                        <div class="adn-card-head"><h2>Bot profile</h2></div>
                        <div class="adn-card-body" id="ov-profile"><span class="placeholder col-8 rounded"></span></div>
                    </div>
                </div>
                <div class="col-lg-7">
                    <div class="adn-card h-100">
                        <div class="adn-card-head"><h2>Quick controls</h2></div>
                        <div class="adn-card-body">
                            <div class="d-flex align-items-center justify-content-between gap-3 pb-3 mb-3 border-bottom">
                                <div>
                                    <div class="fw-semibold">AI replies (all servers)</div>
                                    <div class="small text-body-secondary">Global kill-switch for Gemini chat. Per-server toggles live under Servers.</div>
                                </div>
                                <div class="form-check form-switch fs-5 mb-0">
                                    <input class="form-check-input" type="checkbox" role="switch" id="ov-ai" aria-label="AI replies enabled globally" disabled>
                                </div>
                            </div>
                            <form id="ov-presence" class="row g-2 align-items-end" novalidate>
                                <div class="col-12 fw-semibold">Presence</div>
                                <div class="col-sm-4">
                                    <label class="form-label small" for="pr-status">Status</label>
                                    <select class="form-select form-select-sm" id="pr-status">
                                        ${Object.entries(STATUS_LABELS).filter(([k]) => k !== 'offline').map(([k, v]) => html`<option value="${k}">${v}</option>`)}
                                    </select>
                                </div>
                                <div class="col-sm-8">
                                    <label class="form-label small" for="pr-type">Activity</label>
                                    <select class="form-select form-select-sm" id="pr-type">
                                        ${PRESENCE_TYPES.map(([k, v]) => html`<option value="${k}">${v}</option>`)}
                                    </select>
                                </div>
                                <div class="col-12">
                                    <label class="form-label small" for="pr-text">Text</label>
                                    <input class="form-control form-control-sm" id="pr-text" maxlength="128" placeholder="⛈️ BECOME ADONIS! ⛈️">
                                </div>
                                <div class="col-12" id="pr-url-wrap" hidden>
                                    <label class="form-label small" for="pr-url">Stream URL (Twitch / YouTube)</label>
                                    <input class="form-control form-control-sm" id="pr-url" maxlength="200" placeholder="https://twitch.tv/…">
                                </div>
                                <div class="col-12 d-flex justify-content-end">
                                    <button class="btn btn-adn btn-sm" type="submit" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Apply presence</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            </div>`);

        let lastData = null;
        let lastOk = 0;
        let presenceTouched = false;

        const set = (id, value, meta = '\u00a0', cls = '') => {
            const v = $(`#st-${id}`, el);
            render(v, value);
            v.className = `adn-stat-value ${cls}`;
            $(`#st-${id}-meta`, el).textContent = meta;
        };

        function paint(d) {
            set('status', d.botReady ? html`<span class="adn-badge is-ok fs-6"><i class="bi bi-circle-fill"></i>Online</span>` : html`<span class="adn-badge is-warn fs-6"><i class="bi bi-hourglass-split"></i>Connecting</span>`,
                d.botReady ? `as ${d.tag}` : `state: ${d.startupState}`);
            const pingCls = d.pingMs === null ? '' : d.pingMs < 150 ? 'text-success' : d.pingMs < 400 ? 'text-warning' : 'text-danger';
            set('ping', d.pingMs === null ? '—' : `${d.pingMs} ms`, 'Discord WebSocket heartbeat', pingCls);
            set('guilds', fmtNum(d.guildCount));
            set('members', fmtNum(d.memberCount), 'across all servers');
            set('uptime', fmtDuration(d.botUptimeSec), `process up ${fmtDuration(d.processUptimeSec)}`);
            set('memory', `${d.memoryMb.rss} MB`, `heap ${d.memoryMb.heapUsed} MB · Node ${d.node}`);
            set('commands', fmtNum(d.commandsLoaded), 'loaded');
            set('ai', d.aiAutomationActive ? 'Enabled' : 'Disabled', d.geminiModel, d.aiAutomationActive ? 'text-success' : 'text-danger');

            const p = d.presence;
            render($('#ov-profile', el), html`
                <div class="d-flex align-items-center gap-3 mb-3">
                    ${d.avatar ? html`<img src="${d.avatar}" class="rounded-circle" width="64" height="64" alt="">` : html`<div class="adn-guild-icon lg">A</div>`}
                    <div>
                        <div class="fw-bold fs-5">${d.tag || 'Not connected'}</div>
                        <div class="small text-body-secondary">${STATUS_LABELS[p.status] || p.status}${p.activityType !== 'none' ? ` · ${(PRESENCE_TYPES.find(t => t[0] === p.activityType) || [, p.activityType])[1]} ${p.text}` : ''}</div>
                    </div>
                </div>
                <dl class="row small mb-0">
                    <dt class="col-5 text-body-secondary fw-normal">Gemini model</dt><dd class="col-7 adn-mono">${d.geminiModel}</dd>
                    <dt class="col-5 text-body-secondary fw-normal">Startup state</dt><dd class="col-7 adn-mono">${d.startupState}</dd>
                    <dt class="col-5 text-body-secondary fw-normal">Backend boot</dt><dd class="col-7 adn-mono">${d.bootId}</dd>
                    <dt class="col-5 text-body-secondary fw-normal">Server clock</dt><dd class="col-7">${new Date(d.serverTime).toLocaleTimeString()}</dd>
                </dl>`);

            const aiSwitch = $('#ov-ai', el);
            aiSwitch.disabled = false;
            aiSwitch.checked = d.aiAutomationActive;

            if (!presenceTouched) {
                $('#pr-status', el).value = ['online', 'idle', 'dnd', 'invisible'].includes(p.status) ? p.status : 'online';
                $('#pr-type', el).value = p.activityType;
                $('#pr-text', el).value = p.text;
                $('#pr-url', el).value = p.url;
                $('#pr-url-wrap', el).hidden = p.activityType !== 'streaming';
            }
        }

        async function load() {
            try {
                const d = await api.get('/status');
                const prevBoot = sessionStorage.getItem('adonis.bootId');
                if (prevBoot && prevBoot !== d.bootId) toast('The backend restarted since your last refresh.', 'info');
                sessionStorage.setItem('adonis.bootId', d.bootId);
                lastData = d;
                lastOk = Date.now();
                paint(d);
            } catch (err) {
                if (!lastData) toastError(err, 'Could not load status');
            }
            updateStamp();
        }

        const updateStamp = () => {
            $('#ov-updated', el).textContent = lastOk ? `Updated ${timeAgo(lastOk)}` : 'Not loaded yet';
        };
        const stampTimer = setInterval(updateStamp, 5000);

        const pollLabels = { running: ['broadcast', `Live · every ${CONFIG.pollStatusMs / 1000}s`], hidden: ['pause-circle', 'Paused (tab hidden)'], idle: ['moon', 'Paused (idle)'], disabled: ['pause-circle', 'Auto-refresh off'] };
        const poller = createPoller(load, CONFIG.pollStatusMs, {
            onState: (s) => { const [i, t] = pollLabels[s]; render($('#ov-poll', el), html`<i class="bi bi-${i}"></i>${t}`); }
        });

        $('#ov-auto', el).addEventListener('change', (e) => poller.setEnabled(e.target.checked));
        $('#ov-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, load));

        $('#ov-ai', el).addEventListener('change', async (e) => {
            const sw = e.target;
            const want = sw.checked;
            sw.disabled = true;
            try {
                await api.patch('/ai', { globalActive: want });
                toast(`AI replies ${want ? 'enabled' : 'disabled'} globally.`, want ? 'success' : 'warning');
                if (lastData) { lastData.aiAutomationActive = want; paint(lastData); }
            } catch (err) {
                sw.checked = !want;
                toastError(err, 'Could not change AI setting');
            } finally {
                sw.disabled = false;
            }
        });

        const form = $('#ov-presence', el);
        form.addEventListener('input', () => { presenceTouched = true; });
        $('#pr-type', el).addEventListener('change', (e) => { $('#pr-url-wrap', el).hidden = e.target.value !== 'streaming'; });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const body = { status: $('#pr-status', el).value, activityType: $('#pr-type', el).value, text: $('#pr-text', el).value.trim() };
            if (body.activityType === 'streaming') body.url = $('#pr-url', el).value.trim();
            await withBusy(e.submitter, async () => {
                try {
                    await api.post('/bot/presence', body);
                    toast('Presence updated (and saved for restarts).', 'success');
                    presenceTouched = false;
                    await load();
                } catch (err) {
                    toastError(err, 'Presence not updated');
                }
            });
        });

        return {
            destroy() { poller.stop(); clearInterval(stampTimer); },
            isDirty: () => false
        };
    }
};

// ============================================================
// SERVER TAB: AI MODERATION  (#/guilds/<id>/automod)
// ============================================================
// Dashboard twin of /aimod. Gemini reads new messages (in batches) and
// flags harassment, hate, sexual content, threats, self-harm and spam;
// the server picks how strict it is and what happens. Off by default.
// Settings are saved together from a save bar (only changes are sent);
// the on/off switch saves at once. "Try it" classifies a sample message
// without acting on anything.
// ============================================================

import { api } from '../api.js';
import { $, html, raw, render, fmtNum, timeAgo, toast, toastError, withBusy, spinner, emptyState, errorState } from '../ui.js';
import { channelOptions, mountChannelList, mountRoleList, sameIds } from './pickers.js';
import { featureCard, wireFeatureSwitch, postableChannels, chatChannels, channelName } from './autokit.js';

const SENSITIVITY_TEXT = {
    low: ['Relaxed', 'Only clear, serious violations.'],
    medium: ['Balanced', 'Clear violations of medium or high severity. Recommended.'],
    high: ['Strict', 'Anything flagged, even mild. Expect more false alarms.']
};
const ACTION_TEXT = {
    log: ['Log only', 'Tell staff in the log channel; the message stays.'],
    delete: ['Delete', 'Delete the message and log it.'],
    timeout: ['Delete & timeout', 'Delete it and time the member out. Mild cases are only deleted.']
};
const SEVERITY_BADGE = { low: '', medium: 'is-warn', high: 'is-bad' };

export async function mountAutomod(el, guildId, { detail }) {
    render(el, spinner('Loading AI moderation…'));
    let data;
    let lists = {};
    let lastTest = null;

    try {
        data = await api.get(`/guilds/${guildId}/aimod`);
    } catch (err) {
        render(el, errorState(err, 'am-retry'));
        $('#am-retry', el)?.addEventListener('click', () => mountAutomod(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    const roleIds = new Set(detail.roles.map(r => r.id));
    const channelIds = new Set(chatChannels(detail).map(c => c.id));

    function draw() {
        const s = data.settings;
        render(el, html`
            ${featureCard({
                id: 'am', icon: 'robot', title: 'AI moderation', enabled: s.enabled, command: '/aimod',
                text: 'Adonis reads new messages with AI and acts on harassment, hate speech, sexual content, threats and scams. Self-harm is never punished: staff get a quiet alert instead.',
                disabledReason: data.available ? '' : data.unavailableReason
            })}
            <form id="am-form" novalidate>
            <div class="row g-3">
                <div class="col-xl-7">
                    <section class="adn-card mb-3" aria-labelledby="am-strict-h">
                        <div class="adn-card-head"><h2 id="am-strict-h"><i class="bi bi-sliders me-1"></i>How strict</h2></div>
                        <div class="adn-card-body">
                            <fieldset class="mb-3"><legend class="form-label small mb-1">Sensitivity</legend>
                                <div class="row g-2">${data.sensitivities.map(k => html`<div class="col-md-4">
                                    <input class="btn-check" type="radio" name="sensitivity" id="am-sens-${k}" value="${k}" ${s.sensitivity === k ? raw('checked') : ''}>
                                    <label class="btn btn-outline-secondary w-100 h-100 text-start small" for="am-sens-${k}"><span class="fw-semibold d-block">${SENSITIVITY_TEXT[k]?.[0] || k}</span><span class="text-body-secondary">${SENSITIVITY_TEXT[k]?.[1] || ''}</span></label>
                                </div>`)}</div>
                            </fieldset>
                            <fieldset class="mb-2"><legend class="form-label small mb-1">When a message is flagged</legend>
                                ${data.actions.map(k => html`<div class="form-check">
                                    <input class="form-check-input" type="radio" name="action" id="am-act-${k}" value="${k}" ${s.action === k ? raw('checked') : ''}>
                                    <label class="form-check-label" for="am-act-${k}"><span class="fw-semibold">${ACTION_TEXT[k]?.[0] || k}</span> <span class="small text-body-secondary">${ACTION_TEXT[k]?.[1] || ''}</span></label>
                                </div>`)}
                            </fieldset>
                            <div id="am-timeout-wrap" class="d-flex align-items-center gap-2 mb-3 ms-4" ${s.action === 'timeout' ? '' : raw('hidden')}>
                                <label class="small" for="am-timeout">Timeout for</label>
                                <input class="form-control form-control-sm adn-w-110" type="number" id="am-timeout" name="timeoutMinutes" min="1" max="${data.limits.timeoutMax}" step="1" value="${s.timeoutMinutes}">
                                <span class="small">minutes</span>
                            </div>
                            <div class="form-check form-switch mb-3">
                                <input class="form-check-input" type="checkbox" role="switch" id="am-notify" name="notifyUser" ${s.notifyUser ? raw('checked') : ''}>
                                <label class="form-check-label" for="am-notify">DM the member why their message was removed</label>
                            </div>
                            <label class="form-label small" for="am-log">Log channel</label>
                            <select class="form-select form-select-sm" id="am-log" name="logChannelId">${channelOptions(postableChannels(detail), s.logChannelId, { none: '— Use the moderation log channel from Settings —' })}</select>
                        </div>
                    </section>
                    <section class="adn-card mb-3" aria-labelledby="am-cat-h">
                        <div class="adn-card-head"><h2 id="am-cat-h"><i class="bi bi-list-check me-1"></i>What to look for</h2></div>
                        <div class="adn-card-body">
                            <div class="row g-2 mb-3">${data.categories.map(c => html`<div class="col-md-6"><div class="form-check form-switch mb-0">
                                <input class="form-check-input" type="checkbox" role="switch" id="am-cat-${c.id}" name="cat.${c.id}" ${s.categories[c.id] ? raw('checked') : ''}>
                                <label class="form-check-label" for="am-cat-${c.id}">${c.label}</label></div></div>`)}</div>
                            <label class="form-label small d-flex" for="am-rules">Extra rules for this server <span class="ms-auto text-body-secondary" id="am-rules-count"></span></label>
                            <textarea class="form-control form-control-sm" id="am-rules" name="customRules" rows="3" maxlength="${data.limits.customRulesMax}" placeholder="e.g. No advertising other Discord servers. No spoilers outside #spoilers.">${s.customRules}</textarea>
                            <div class="form-text">Plain language. Breaking these counts as its own category.</div>
                        </div>
                    </section>
                    <section class="adn-card" aria-labelledby="am-skip-h">
                        <div class="adn-card-head"><h2 id="am-skip-h"><i class="bi bi-person-check me-1"></i>Who and what is skipped</h2></div>
                        <div class="adn-card-body">
                            <div class="form-check form-switch mb-2"><input class="form-check-input" type="checkbox" role="switch" id="am-staff" name="ignoreStaff" ${s.ignoreStaff ? raw('checked') : ''}><label class="form-check-label" for="am-staff">Skip staff (Manage Messages or Administrator)</label></div>
                            <div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" role="switch" id="am-edits" name="checkEdits" ${s.checkEdits ? raw('checked') : ''}><label class="form-check-label" for="am-edits">Also check edited messages</label></div>
                            <div class="row g-3">
                                <div class="col-md-6"><div class="small fw-semibold mb-1">Skip members with these roles</div><div data-list="roles"></div></div>
                                <div class="col-md-6"><div class="small fw-semibold mb-1">Skip these channels</div><div data-list="channels"></div></div>
                            </div>
                            <div class="form-text mt-2">Bots, the server owner and messages with no text are always skipped.</div>
                        </div>
                    </section>
                </div>
                <div class="col-xl-5">
                    <section class="adn-card mb-3" aria-labelledby="am-test-h">
                        <div class="adn-card-head"><h2 id="am-test-h"><i class="bi bi-flask me-1"></i>Try a message</h2></div>
                        <div class="adn-card-body">
                            <textarea class="form-control form-control-sm mb-2" id="am-test-text" rows="3" maxlength="1000" aria-label="Message to test" placeholder="Type a message to see what the AI thinks"></textarea>
                            <button type="button" class="btn btn-sm btn-outline-secondary" id="am-test" data-busy-text="Checking…" ${data.available ? '' : raw('disabled')}><i class="bi bi-search me-1"></i>Check</button>
                            <span class="small text-body-secondary ms-2">Uses your saved settings. Nothing is done.</span>
                            <div id="am-test-result" class="mt-3"></div>
                        </div>
                    </section>
                    <section class="adn-card mb-3" aria-labelledby="am-stats-h">
                        <div class="adn-card-head"><h2 id="am-stats-h"><i class="bi bi-activity me-1"></i>Activity</h2><span class="small text-body-secondary ms-auto">Since Adonis last restarted</span></div>
                        <div class="adn-card-body">${statsBlock()}</div>
                    </section>
                    <section class="adn-card" aria-labelledby="am-recent-h">
                        <div class="adn-card-head"><h2 id="am-recent-h"><i class="bi bi-shield-exclamation me-1"></i>Recent flags</h2></div>
                        ${data.recent.length ? html`<ul class="list-group list-group-flush">${data.recent.map(r => html`<li class="list-group-item small">
                            <div class="d-flex flex-wrap gap-2 align-items-center">
                                <span class="adn-badge ${SEVERITY_BADGE[r.severity] || ''}">${r.category} · ${r.severity}</span>
                                <span class="adn-id">${r.userId}</span><span class="text-body-secondary">in ${channelName(detail, r.channelId)}</span>
                                <span class="ms-auto text-body-secondary">${timeAgo(r.at)}</span>
                            </div>
                            ${r.reason ? html`<div class="mt-1">${r.reason}</div>` : ''}
                            ${r.actions?.length ? html`<div class="text-body-secondary">${r.actions.join(' · ')}</div>` : ''}
                        </li>`)}</ul>` : emptyState('shield-check', 'Nothing flagged yet.')}
                    </section>
                </div>
            </div>
            <div class="adn-card mt-3 p-3 d-flex align-items-center gap-2 position-sticky bottom-0 shadow" id="am-savebar" hidden>
                <i class="bi bi-pencil-square text-warning"></i><span class="small">You have unsaved changes.</span>
                <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="am-discard">Discard</button>
                <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save changes</button>
            </div>
            </form>`);

        const form = $('#am-form', el);
        lists = {
            roles: mountRoleList($('[data-list="roles"]', form), { roles: detail.roles, value: s.exemptRoleIds, onChange: sync }),
            channels: mountChannelList($('[data-list="channels"]', form), { channels: chatChannels(detail), value: s.exemptChannelIds, onChange: sync })
        };
        wireFeatureSwitch(el, 'am', {
            label: 'AI moderation',
            save: async (on) => {
                data = await api.patch(`/guilds/${guildId}/aimod`, { enabled: on });
                const state = $('#am-state', el);
                state.textContent = on ? 'On' : 'Off';
                state.classList.toggle('is-ok', on);
            }
        });
        form.addEventListener('input', sync);
        form.addEventListener('change', sync);
        $('#am-discard', el).addEventListener('click', () => { draw(); });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            let patch;
            try { patch = diff(); } catch (err) { return toast(err.message, 'warning'); }
            if (!Object.keys(patch).length) return;
            await withBusy(e.submitter, async () => {
                try {
                    data = await api.patch(`/guilds/${guildId}/aimod`, patch);
                    toast('AI moderation settings saved.', 'success');
                    draw();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
        $('#am-test', el).addEventListener('click', runTest);
        drawTestResult();
        sync();
    }

    function statsBlock() {
        const st = data.stats;
        if (!st) return html`<div class="small text-body-secondary">No numbers yet.</div>`;
        const tile = (label, n) => html`<div class="col-6"><div class="small text-body-secondary">${label}</div><div class="fs-5 fw-semibold">${fmtNum(n)}</div></div>`;
        return html`<div class="row g-2">
            ${tile('Messages checked', st.checked)}${tile('Flagged', st.flagged)}
            ${tile('Skipped (rate limit)', st.skippedRateLimit)}${tile('AI errors', st.errors)}
        </div>${st.lastError ? html`<div class="small text-danger-emphasis mt-2"><i class="bi bi-exclamation-octagon me-1"></i>Last error: ${st.lastError}</div>` : ''}`;
    }

    /** Form → PATCH body with only what changed. */
    function diff() {
        const f = $('#am-form', el).elements;
        const s = data.settings;
        const p = {};
        const radio = (name) => $(`input[name="${name}"]:checked`, el)?.value;
        if (f.logChannelId.value !== (s.logChannelId || '')) p.logChannelId = f.logChannelId.value;
        if (radio('sensitivity') !== s.sensitivity) p.sensitivity = radio('sensitivity');
        if (radio('action') !== s.action) p.action = radio('action');
        const minutes = Number(f.timeoutMinutes.value);
        if (minutes !== s.timeoutMinutes) {
            if (!Number.isInteger(minutes) || minutes < 1 || minutes > data.limits.timeoutMax) throw new Error(`The timeout must be 1–${data.limits.timeoutMax} minutes.`);
            p.timeoutMinutes = minutes;
        }
        for (const k of ['notifyUser', 'ignoreStaff', 'checkEdits']) if (f[k].checked !== s[k]) p[k] = f[k].checked;
        const categories = {};
        for (const c of data.categories) if (f[`cat.${c.id}`].checked !== Boolean(s.categories[c.id])) categories[c.id] = f[`cat.${c.id}`].checked;
        if (Object.keys(categories).length) p.categories = categories;
        if (f.customRules.value.trim() !== (s.customRules || '').trim()) p.customRules = f.customRules.value.trim();
        const roles = lists.roles.known();
        if (!sameIds(roles, s.exemptRoleIds.filter(id => roleIds.has(id)))) p.exemptRoleIds = roles;
        const channels = lists.channels.known();
        if (!sameIds(channels, s.exemptChannelIds.filter(id => channelIds.has(id)))) p.exemptChannelIds = channels;
        return p;
    }

    function sync() {
        const form = $('#am-form', el);
        if (!form || !lists.roles) return;
        let dirty;
        try { dirty = Object.keys(diff()).length > 0; } catch { dirty = true; }
        $('#am-savebar', el).hidden = !dirty;
        $('#am-timeout-wrap', el).hidden = $('input[name="action"]:checked', el)?.value !== 'timeout';
        $('#am-rules-count', el).textContent = `${form.elements.customRules.value.length}/${data.limits.customRulesMax}`;
    }

    async function runTest(e) {
        const text = $('#am-test-text', el).value.trim();
        if (!text) return toast('Type a message to check.', 'warning');
        await withBusy(e.currentTarget, async () => {
            try {
                lastTest = await api.post(`/guilds/${guildId}/aimod/test`, { text });
                drawTestResult();
            } catch (err) { toastError(err, 'Check failed'); }
        });
    }

    function drawTestResult() {
        const host = $('#am-test-result', el);
        if (!host) return;
        if (!lastTest) { render(host, ''); return; }
        const { verdict, decision } = lastTest;
        if (!verdict.flagged) {
            render(host, html`<div class="alert alert-success small mb-0"><i class="bi bi-check-circle me-1"></i>Not flagged. Nothing would happen.</div>`);
            return;
        }
        const label = data.categories.find(c => c.id === verdict.category)?.label || verdict.category;
        const outcome = !decision
            ? 'Below your sensitivity (or the category is off), so nothing would happen.'
            : decision.alertOnly ? 'Staff would get a quiet alert; the member is not punished.'
                : `Adonis would: ${ACTION_TEXT[decision.action]?.[0] || decision.action}.`;
        render(host, html`<div class="alert ${decision ? 'alert-warning' : 'alert-secondary'} small mb-0">
            <div class="fw-semibold mb-1">${label} <span class="adn-badge ${SEVERITY_BADGE[verdict.severity] || ''} ms-1">${verdict.severity}</span></div>
            ${verdict.reason ? html`<div class="mb-1">${verdict.reason}</div>` : ''}
            <div>${outcome}</div></div>`);
    }

    draw();
    return { isDirty: () => Boolean($('#am-savebar', el) && !$('#am-savebar', el).hidden) };
}

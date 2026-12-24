// ============================================================
// SERVER TAB: STRICT MODERATION  (#/guilds/<id>/strictmod)
// ============================================================
// Word lists and regex patterns, off until a server turns them on.
//   • The main switch, "use my rules" and the rules themselves are saved at
//     once. Everything else is saved together from the save bar (only
//     changes are sent).
//   • Patterns are checked while typing: the browser tells syntax errors
//     apart, the bot decides whether a pattern is safe to run and tests it
//     on the sample text. The browser never runs a pattern itself.
//   • The built-in words are only loaded when a list is opened.
//   • "Try it" shows what would happen, without doing any of it.
// ============================================================

import { api } from '../api.js';
import { $, $$, html, raw, render, fmtNum, timeAgo, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState, debounce } from '../ui.js';
import { channelOptions, mountChannelList, mountRoleList, sameIds } from './pickers.js';
import { featureCard, wireFeatureSwitch, postableChannels, chatChannels, channelName } from './autokit.js';

const ACTION_LABEL = {
    inherit: 'By severity', log: 'Log only', delete: 'Delete', warn: 'Delete + warn',
    timeout: 'Delete + timeout', kick: 'Delete + kick', ban: 'Delete + ban'
};
const SEVERITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High' };
const SEVERITY_BADGE = { low: '', medium: 'is-warn', high: 'is-bad' };
const SOURCE_LABEL = {
    message: 'message', edit: 'edited message', thread_title: 'thread title', confession: 'confession', confession_edit: 'edited confession',
    confession_reply: 'confession reply', confession_restore: 'restored confession', command: 'command text', form: 'form text', ticket: 'ticket message'
};
const AMBIGUOUS = [
    ['ignore', 'Ignore them'], ['log', 'Log them for staff (recommended)'], ['act', 'Treat them like the other words']
];

/** One entry per line; commas work too. */
const splitWords = (text) => [...new Set(String(text || '').split(/[\n,]/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean))];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function mountStrictmod(el, guildId, { detail }) {
    const base = `/guilds/${guildId}/strictmod`;
    render(el, spinner('Loading strict moderation…'));
    let data;
    let lists = {};
    let steps = [];        // draft of the repeat-offender steps
    let editor = null;     // { id|null, rule, lists } while a rule is open
    let lastTest = null;
    const words = new Map(); // preset id → { terms, contextual }

    try {
        data = await api.get(base);
    } catch (err) {
        render(el, errorState(err, 'sm-retry'));
        $('#sm-retry', el)?.addEventListener('click', () => mountStrictmod(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    const roleIds = new Set(detail.roles.map(r => r.id));
    const channelIds = new Set(chatChannels(detail).map(c => c.id));
    const knownRoles = (ids) => ids.filter(id => roleIds.has(id));
    const knownChannels = (ids) => ids.filter(id => channelIds.has(id));

    // ---------- small pieces ----------

    const options = (entries, selected) => entries.map(([id, label]) => html`<option value="${id}" ${id === selected ? raw('selected') : ''}>${label}</option>`);
    const severityOptions = (selected) => options(data.severities.map(s => [s, SEVERITY_LABEL[s]]), selected);
    /** Action select + minutes, which only show for a timeout. */
    const punishment = (name, value, { inherit = false, label, only = null }) => html`<div class="d-flex flex-wrap gap-2">
        <select class="form-select form-select-sm w-auto" name="${name}.action" data-action="${name}" aria-label="${label}">
            ${options([...(inherit ? ['inherit'] : []), ...(only || data.actions)].map(a => [a, ACTION_LABEL[a]]), value.action)}</select>
        <div class="input-group input-group-sm adn-w-150" data-minutes="${name}">
            <input type="number" class="form-control" name="${name}.timeoutMinutes" min="1" max="${data.limits.timeoutMax}" step="1" value="${value.timeoutMinutes}" aria-label="${label}: timeout in minutes">
            <span class="input-group-text">min</span></div>
    </div>`;
    const syncMinutes = (root) => $$('[data-action]', root).forEach(s => {
        const minutes = $(`[data-minutes="${CSS.escape(s.dataset.action)}"]`, root);
        if (minutes) minutes.hidden = s.value !== 'timeout';
    });
    const toggle = (id, name, checked, label, help = '') => html`<div class="form-check form-switch mb-2">
        <input class="form-check-input" type="checkbox" role="switch" id="${id}" name="${name}" ${checked ? raw('checked') : ''}>
        <label class="form-check-label" for="${id}">${label}${help ? html`<span class="d-block small text-body-secondary">${help}</span>` : ''}</label></div>`;
    const minutesOf = (input) => {
        const n = Number(input.value);
        if (!Number.isInteger(n) || n < 1 || n > data.limits.timeoutMax) throw new Error(`Timeouts must be 1 to ${fmtNum(data.limits.timeoutMax)} minutes (28 days).`);
        return n;
    };

    // ---------- page ----------

    function draw() {
        const s = data.settings;
        steps = s.escalation.steps.map(x => ({ ...x }));
        render(el, html`
            ${featureCard({
                id: 'sm', icon: 'shield-exclamation', title: 'Strict moderation', enabled: s.enabled,
                text: 'Adonis checks text against blocked words and patterns, and acts by itself. It covers chat, edits, threads, tickets, anonymous confessions and text typed into Adonis’ commands.'
            })}
            <section class="adn-card mb-3" aria-labelledby="sm-rules-h" id="sm-rules"></section>
            <div class="row g-3">
                <div class="col-xl-8">
                    <form id="sm-form" novalidate>
                        ${presetsCard(s)}
                        ${punishCard(s)}
                        ${reviewCard(s)}
                        ${scopeCard(s)}
                        <div class="adn-card mt-3 p-3 d-flex align-items-center gap-2 position-sticky bottom-0 shadow" id="sm-savebar" hidden>
                            <i class="bi bi-pencil-square text-warning"></i><span class="small">You have unsaved changes.</span>
                            <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="sm-discard">Discard</button>
                            <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save changes</button>
                        </div>
                    </form>
                </div>
                <div class="col-xl-4">
                    <section class="adn-card mb-3" aria-labelledby="sm-test-h">
                        <div class="adn-card-head"><h2 id="sm-test-h"><i class="bi bi-search me-1"></i>Try it</h2></div>
                        <div class="adn-card-body">
                            <textarea class="form-control form-control-sm mb-2" id="sm-test-text" rows="3" maxlength="${data.limits.textMax}" aria-label="Text to test" placeholder="Type a message to see what would happen"></textarea>
                            <div class="form-check mb-2"><input class="form-check-input" type="checkbox" id="sm-test-ai" ${data.aiAvailable && s.aiReview.enabled ? '' : raw('disabled')}><label class="form-check-label small" for="sm-test-ai">Also ask the AI reviewer</label></div>
                            <button type="button" class="btn btn-sm btn-outline-secondary" id="sm-test" data-busy-text="Checking…">Check</button>
                            <span class="small text-body-secondary ms-2">Uses your saved settings. Nothing is done.</span>
                            <div id="sm-test-result" class="mt-3" aria-live="polite"></div>
                        </div>
                    </section>
                    <section class="adn-card" aria-labelledby="sm-recent-h">
                        <div class="adn-card-head"><h2 id="sm-recent-h"><i class="bi bi-activity me-1"></i>Recent actions</h2><span class="small text-body-secondary ms-auto">Since Adonis last restarted</span></div>
                        <div class="adn-card-body pb-2"><div class="adn-stat-inline">${[['Checked', data.stats.checked], ['Matched', data.stats.matched], ['Blocked', data.stats.blocked], ['Cleared by AI', data.stats.aiCleared]]
                            .map(([k, n]) => html`<div><div class="k">${k}</div><div class="v">${fmtNum(n)}</div></div>`)}</div></div>
                        ${data.recent.length ? html`<ul class="list-group list-group-flush">${data.recent.map(recentRow)}</ul>` : emptyState('shield-check', 'Nothing matched yet.')}
                    </section>
                </div>
            </div>`);

        drawRules();
        wire();
    }

    const recentRow = (r) => html`<li class="list-group-item small">
        <div class="d-flex flex-wrap gap-2 align-items-center">
            <span class="adn-badge ${SEVERITY_BADGE[r.severity] || ''}">${r.label}</span>
            <span class="ms-auto text-body-secondary">${timeAgo(r.at)}</span>
        </div>
        <div class="mt-1">${r.userId ? data.users[r.userId]?.name || r.userId : html`<i class="bi bi-incognito me-1"></i>Anonymous`}
            <span class="text-body-secondary">· ${SOURCE_LABEL[r.source] || r.source}${r.channelId ? html` in ${channelName(detail, r.channelId)}` : ''}</span></div>
        <div class="text-body-secondary">${r.actions.join(' · ')}</div>
        ${r.userId && r.action !== 'log' ? html`<button type="button" class="btn btn-sm btn-link p-0" data-reset-offences="${r.userId}" title="Forget this member’s earlier offences, so repeat-offender steps start over">Reset offences</button>` : ''}
    </li>`;

    const presetsCard = (s) => html`<section class="adn-card mb-3" aria-labelledby="sm-presets-h">
        <div class="adn-card-head"><h2 id="sm-presets-h"><i class="bi bi-list-check me-1"></i>Built-in word lists</h2></div>
        <div class="adn-card-body">
            ${toggle('sm-use-presets', 'usePresets', s.usePresets, 'Use the built-in lists', 'Slurs and hateful phrases, grouped by kind. Whole words only.')}
            <div data-presets>
                <div class="table-responsive"><table class="table table-sm adn-table align-middle mb-2">
                    <thead><tr><th>List</th><th>Severity</th><th>What happens</th><th></th></tr></thead>
                    <tbody>${data.presets.map(p => {
                        const own = s.presets[p.id];
                        return html`<tr>
                            <td><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="sm-p-${p.id}" name="presets.${p.id}.enabled" ${own.enabled ? raw('checked') : ''}>
                                <label class="form-check-label" for="sm-p-${p.id}">${p.label}<span class="d-block small text-body-secondary">${p.terms} words${p.contextual ? `, ${p.contextual} depend on context` : ''}</span></label></div></td>
                            <td><select class="form-select form-select-sm w-auto" name="presets.${p.id}.severity" aria-label="Severity of ${p.label}">${severityOptions(own.severity)}</select></td>
                            <td>${punishment(`presets.${p.id}`, own, { inherit: true, label: `Action for ${p.label}` })}</td>
                            <td class="text-end"><button type="button" class="btn btn-sm btn-link text-nowrap p-0" data-words="${p.id}" aria-expanded="false">Show words</button></td>
                        </tr><tr hidden data-words-row="${p.id}"><td colspan="4"></td></tr>`;
                    })}</tbody>
                </table></div>
                <div class="row g-2 align-items-end">
                    <div class="col-md-7"><label class="form-label small" for="sm-amb">Words that also have an everyday meaning, such as “cracker”</label>
                        <select class="form-select form-select-sm" id="sm-amb" name="ambiguous">${options(AMBIGUOUS, s.ambiguous)}</select></div>
                </div>
                <div class="form-text">Used while AI review is off. With AI review on, the AI reads these in context first.</div>
            </div>
            <hr>
            ${toggle('sm-evasion', 'detectEvasion', s.detectEvasion, 'Catch disguised spellings', 'Such as b4d, b.a.d, b a d, baaad and look-alike letters. Applies to the built-in lists and your word rules.')}
            <label class="form-label small mt-2" for="sm-allowed">Always allowed words and phrases</label>
            <textarea class="form-control form-control-sm" id="sm-allowed" name="allowedPhrases" rows="2" placeholder="One per line, for example: cracker barrel">${s.allowedPhrases.join('\n')}</textarea>
            <div class="form-text">These win over the built-in lists and your word rules. Regex rules are not affected.</div>
        </div>
    </section>`;

    const punishCard = (s) => html`<section class="adn-card mb-3" aria-labelledby="sm-punish-h">
        <div class="adn-card-head"><h2 id="sm-punish-h"><i class="bi bi-hammer me-1"></i>Punishments</h2></div>
        <div class="adn-card-body">
            <div class="small text-body-secondary mb-2">What each severity means. A list or rule with its own action ignores this.</div>
            ${data.severities.map(k => html`<div class="d-flex flex-wrap align-items-center gap-2 mb-2">
                <span class="adn-badge ${SEVERITY_BADGE[k]} adn-w-110">${SEVERITY_LABEL[k]}</span>${punishment(`severityActions.${k}`, s.severityActions[k], { label: `Action for ${SEVERITY_LABEL[k]} severity` })}</div>`)}
            <hr>
            ${toggle('sm-esc', 'escalation.enabled', s.escalation.enabled, 'Punish repeat offenders harder')}
            <div data-escalation>
                <div class="d-flex flex-wrap align-items-center gap-2 small mb-2"><label for="sm-window">Count offences from the last</label>
                    <div class="input-group input-group-sm adn-w-150"><input type="number" class="form-control" id="sm-window" name="escalation.windowHours" min="1" max="${data.limits.windowHoursMax}" value="${s.escalation.windowHours}"><span class="input-group-text">hours</span></div></div>
                <div id="sm-steps"></div>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="sm-step-add"><i class="bi bi-plus-lg me-1"></i>Add step</button>
            </div>
            <hr>
            ${toggle('sm-notify', 'notifyUser', s.notifyUser, 'Tell members by DM when Adonis removes something', 'They see the name of the rule or list, not the word. Warnings are always sent.')}
            <div class="form-text">Adonis never punishes the server owner, administrators, or members whose role is above its own.</div>
        </div>
    </section>`;

    const reviewCard = (s) => html`<section class="adn-card mb-3" aria-labelledby="sm-ai-h">
        <div class="adn-card-head"><h2 id="sm-ai-h"><i class="bi bi-stars me-1"></i>AI review</h2></div>
        <div class="adn-card-body">
            <div class="form-check form-switch mb-2">
                <input class="form-check-input" type="checkbox" role="switch" id="sm-ai" name="aiReview.enabled" ${s.aiReview.enabled ? raw('checked') : ''} ${!data.aiAvailable && !s.aiReview.enabled ? raw('disabled') : ''}>
                <label class="form-check-label" for="sm-ai">Let AI review<span class="d-block small text-body-secondary">Before punishing, the AI reads the message in context and can clear false alarms.</span></label></div>
            ${data.aiAvailable ? '' : html`<div class="small text-warning-emphasis mb-2"><i class="bi bi-exclamation-triangle me-1"></i>${data.aiUnavailableReason}</div>`}
            <div class="row g-3" data-review>
                <fieldset class="col-md-6"><legend class="form-label small mb-1">What it reviews</legend>
                    ${[['borderline', 'Borderline matches only', 'Words that depend on context, and rules marked “Let AI review”.'], ['all', 'Every match', 'Slower, and even clear slurs wait for the AI.']].map(([id, label, help]) => html`<div class="form-check mb-1">
                        <input class="form-check-input" type="radio" name="aiReview.mode" id="sm-mode-${id}" value="${id}" ${s.aiReview.mode === id ? raw('checked') : ''}>
                        <label class="form-check-label small" for="sm-mode-${id}"><span class="fw-semibold">${label}</span><span class="d-block text-body-secondary">${help}</span></label></div>`)}</fieldset>
                <fieldset class="col-md-6"><legend class="form-label small mb-1">If the AI can’t answer</legend>
                    ${[['log', 'Log it and leave the message', 'Staff can decide.'], ['act', 'Punish anyway', 'Nothing slips through, but false alarms count.']].map(([id, label, help]) => html`<div class="form-check mb-1">
                        <input class="form-check-input" type="radio" name="aiReview.fallback" id="sm-fb-${id}" value="${id}" ${s.aiReview.fallback === id ? raw('checked') : ''}>
                        <label class="form-check-label small" for="sm-fb-${id}"><span class="fw-semibold">${label}</span><span class="d-block text-body-secondary">${help}</span></label></div>`)}</fieldset>
                <div class="col-12 form-text mt-0">The flagged message and up to four messages before it are sent to Google Gemini. Confessions are sent without their author.</div>
            </div>
        </div>
    </section>`;

    const scopeCard = (s) => html`<section class="adn-card" aria-labelledby="sm-scope-h">
        <div class="adn-card-head"><h2 id="sm-scope-h"><i class="bi bi-funnel me-1"></i>Where and for whom</h2></div>
        <div class="adn-card-body">
            <div class="fw-semibold small mb-2">What is checked</div>
            <div class="row g-2 mb-3">${data.scopes.map(x => html`<div class="col-md-6"><div class="form-check form-switch mb-0">
                <input class="form-check-input" type="checkbox" role="switch" id="sm-s-${x.id}" name="scopes.${x.id}" ${s.scopes[x.id] ? raw('checked') : ''}><label class="form-check-label" for="sm-s-${x.id}">${x.label}</label></div></div>`)}</div>
            ${toggle('sm-pconf', 'punishConfessions', s.punishConfessions, 'Also punish the author of a blocked confession', 'Off: a bad confession is only blocked. On: the author gets the punishment too. The log never names them, but a visible timeout or ban can still give them away.')}
            ${toggle('sm-staff', 'ignoreStaff', s.ignoreStaff, 'Skip staff', 'Members who can manage messages or the server, time out, kick or ban.')}
            <div class="row g-3 mt-0">
                <div class="col-md-6"><div class="small fw-semibold mb-1">Skip members with these roles</div><div data-list="roles"></div></div>
                <div class="col-md-6"><div class="small fw-semibold mb-1">Skip these channels</div><div data-list="channels"></div></div>
            </div>
            <div class="form-text">Role and staff exceptions do not apply to confessions, because a skipped check would hint at who wrote one.</div>
            <hr>
            <div class="fw-semibold small mb-2">New accounts</div>
            <div class="d-flex flex-wrap align-items-center gap-2 small">
                <label for="sm-age">Discord accounts younger than</label>
                <div class="input-group input-group-sm adn-w-150"><input type="number" class="form-control" id="sm-age" name="accountAge.days" min="0" max="${data.limits.accountAgeMax}" value="${s.accountAge.days}"><span class="input-group-text">days</span></div>
                <select class="form-select form-select-sm w-auto" name="accountAge.mode" aria-label="What to do with new accounts">${options([['raise', 'count one severity higher'], ['only', 'are the only ones checked']], s.accountAge.mode)}</select>
            </div>
            <div class="form-text">0 turns this off.</div>
            <hr>
            <label class="form-label small" for="sm-log">Log channel</label>
            <select class="form-select form-select-sm" id="sm-log" name="logChannelId">${channelOptions(postableChannels(detail), s.logChannelId, { none: 'Moderation log channel from Settings' })}</select>
            <div class="form-text">Every match is logged there with the text hidden behind a spoiler. Make sure only staff can see it.</div>
        </div>
    </section>`;

    // ---------- settings form ----------

    function drawSteps() {
        const host = $('#sm-steps', el);
        render(host, html`${steps.map((s, i) => html`<div class="d-flex flex-wrap align-items-center gap-2 mb-2 small" data-step="${i}">
            <span>From offence</span><input type="number" class="form-control form-control-sm adn-w-80" data-step-count min="2" max="${data.limits.offencesMax}" value="${s.count}" aria-label="Step ${i + 1}: number of offences">
            ${punishment(`step${i}`, s, { label: `Step ${i + 1}: action`, only: ['timeout', 'kick', 'ban'] })}
            ${steps.length > 1 ? html`<button type="button" class="btn-close btn-close-sm" data-step-remove="${i}" aria-label="Remove step ${i + 1}"></button>` : ''}
        </div>`)}`);
        syncMinutes(host);
        $('#sm-step-add', el).disabled = steps.length >= data.limits.stepsMax;
    }
    /** Inputs → steps, so a redraw keeps what was typed. */
    function readSteps() {
        steps = $$('[data-step]', el).map(row => ({
            count: Number($('[data-step-count]', row).value),
            action: $('[data-action]', row).value,
            timeoutMinutes: Number($('[data-minutes] input', row).value)
        }));
        return steps;
    }

    function wire() {
        const form = $('#sm-form', el);
        const s = data.settings;
        lists = {
            roles: mountRoleList($('[data-list="roles"]', form), { roles: detail.roles, value: s.exemptRoleIds, max: data.limits.rolesMax, onChange: sync }),
            channels: mountChannelList($('[data-list="channels"]', form), { channels: chatChannels(detail), value: s.exemptChannelIds, onChange: sync })
        };
        drawSteps();
        wireFeatureSwitch(el, 'sm', {
            label: 'Strict moderation',
            save: async (on) => {
                data = await api.patch(base, { enabled: on });
                const state = $('#sm-state', el);
                state.textContent = on ? 'On' : 'Off';
                state.classList.toggle('is-ok', on);
            }
        });
        form.addEventListener('input', sync);
        form.addEventListener('change', sync);
        $('#sm-discard', form).addEventListener('click', () => leaveEditor(draw));
        $('#sm-step-add', form).addEventListener('click', () => {
            readSteps();
            steps.push({ count: Math.min(data.limits.offencesMax, Math.max(2, ...steps.map(x => x.count || 0)) + 2), action: 'ban', timeoutMinutes: 60 });
            drawSteps();
            sync();
        });
        $('#sm-steps', form).addEventListener('click', (e) => {
            const b = e.target.closest('[data-step-remove]');
            if (!b) return;
            readSteps();
            steps.splice(Number(b.dataset.stepRemove), 1);
            drawSteps();
            sync();
        });
        $$('[data-words]', form).forEach(b => b.addEventListener('click', () => toggleWords(b)));
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            let patch;
            try { patch = diff(); } catch (err) { return toast(err.message, 'warning'); }
            if (!Object.keys(patch).length) return;
            await withBusy(e.submitter, async () => {
                try {
                    data = await api.patch(base, patch);
                    toast('Strict moderation settings saved.', 'success');
                    keepEditor(draw);
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
        $('#sm-test', el).addEventListener('click', runTest);
        $$('[data-reset-offences]', el).forEach(b => b.addEventListener('click', async () => {
            const name = data.users[b.dataset.resetOffences]?.name || b.dataset.resetOffences;
            if (!(await confirmDialog({ title: 'Reset offences?', body: `${name} starts again at zero offences. Timeouts and bans stay as they are.`, confirmText: 'Reset' }))) return;
            await withBusy(b, async () => {
                try { await api.del(`${base}/offences/${b.dataset.resetOffences}`); toast('Offences reset.', 'success'); } catch (err) { toastError(err); }
            });
        }));
        drawTestResult();
        sync();
    }

    async function toggleWords(button) {
        const id = button.dataset.words;
        const row = $(`[data-words-row="${id}"]`, el);
        const open = row.hidden;
        row.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? 'Hide words' : 'Show words';
        if (!open) return;
        const cell = $('td', row);
        render(cell, spinner('Loading words…'));
        try {
            if (!words.has(id)) words.set(id, await api.get(`${base}/presets/${id}`));
            const { terms, contextual } = words.get(id);
            const chips = (list) => html`<div class="adn-chips adn-max-h-260 overflow-auto">${list.map(w => html`<span class="adn-chip pe-2">${w}</span>`)}</div>`;
            render(cell, html`<div class="small text-warning-emphasis mb-2"><i class="bi bi-exclamation-triangle me-1"></i>These are offensive words.</div>
                ${chips(terms)}${contextual.length ? html`<div class="small fw-semibold mt-2 mb-1">Depend on context</div>${chips(contextual)}` : ''}`);
        } catch (err) { render(cell, html`<span class="small text-danger">${err.message}</span>`); }
    }

    /** Form → PATCH body with only what changed. Throws an Error with a message for the user. */
    function diff() {
        const f = $('#sm-form', el).elements;
        const s = data.settings;
        const p = {};
        const radio = (name) => $(`#sm-form input[name="${name}"]:checked`, el)?.value;
        const put = (path, value, current) => {
            if (same(value, current)) return;
            const keys = path.split('.');
            const last = keys.pop();
            keys.reduce((o, k) => (o[k] ||= {}), p)[last] = value;
        };
        const number = (name, label, min, max) => {
            const n = Number(f[name].value);
            if (f[name].value.trim() === '' || !Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
            return n;
        };
        /** Minutes are only read (and sent) while they matter. */
        const punish = (path, current) => {
            put(`${path}.action`, f[`${path}.action`].value, current.action);
            if (f[`${path}.action`].value === 'timeout') put(`${path}.timeoutMinutes`, minutesOf(f[`${path}.timeoutMinutes`]), current.timeoutMinutes);
        };
        for (const k of ['usePresets', 'detectEvasion', 'notifyUser', 'punishConfessions', 'ignoreStaff']) put(k, f[k].checked, s[k]);
        put('ambiguous', f.ambiguous.value, s.ambiguous);
        put('logChannelId', f.logChannelId.value, s.logChannelId || '');
        const allowed = splitWords(f.allowedPhrases.value);
        if (allowed.length > data.limits.allowedMax) throw new Error(`At most ${data.limits.allowedMax} allowed phrases.`);
        put('allowedPhrases', allowed, s.allowedPhrases);
        for (const x of data.scopes) put(`scopes.${x.id}`, f[`scopes.${x.id}`].checked, s.scopes[x.id]);
        for (const x of data.presets) {
            put(`presets.${x.id}.enabled`, f[`presets.${x.id}.enabled`].checked, s.presets[x.id].enabled);
            put(`presets.${x.id}.severity`, f[`presets.${x.id}.severity`].value, s.presets[x.id].severity);
            punish(`presets.${x.id}`, s.presets[x.id]);
        }
        for (const k of data.severities) punish(`severityActions.${k}`, s.severityActions[k]);

        put('escalation.enabled', f['escalation.enabled'].checked, s.escalation.enabled);
        if (f['escalation.enabled'].checked) {
            put('escalation.windowHours', number('escalation.windowHours', 'The offence window', 1, data.limits.windowHoursMax), s.escalation.windowHours);
            const next = readSteps().map(x => {
                if (!Number.isInteger(x.count) || x.count < 2 || x.count > data.limits.offencesMax) throw new Error(`Repeat-offender steps start at offence 2 to ${data.limits.offencesMax}.`);
                if (x.action !== 'timeout') return { ...x, timeoutMinutes: 60 };
                if (!Number.isInteger(x.timeoutMinutes) || x.timeoutMinutes < 1 || x.timeoutMinutes > data.limits.timeoutMax) throw new Error(`Timeouts must be 1 to ${fmtNum(data.limits.timeoutMax)} minutes (28 days).`);
                return x;
            }).sort((a, b) => a.count - b.count);
            const key = (list) => list.map(x => `${x.count}:${x.action}:${x.action === 'timeout' ? x.timeoutMinutes : ''}`).join();
            if (key(next) !== key(s.escalation.steps)) put('escalation.steps', next, null);
        }

        put('accountAge.days', number('accountAge.days', 'The account age', 0, data.limits.accountAgeMax), s.accountAge.days);
        put('accountAge.mode', f['accountAge.mode'].value, s.accountAge.mode);
        put('aiReview.enabled', f['aiReview.enabled'].checked, s.aiReview.enabled);
        put('aiReview.mode', radio('aiReview.mode'), s.aiReview.mode);
        put('aiReview.fallback', radio('aiReview.fallback'), s.aiReview.fallback);
        const roles = lists.roles.known();
        if (!sameIds(roles, knownRoles(s.exemptRoleIds))) p.exemptRoleIds = roles;
        const channels = lists.channels.known();
        if (!sameIds(channels, knownChannels(s.exemptChannelIds))) p.exemptChannelIds = channels;
        return p;
    }

    function sync() {
        const form = $('#sm-form', el);
        if (!form || !lists.roles) return;
        syncMinutes(form);
        const f = form.elements;
        $('[data-presets]', form).hidden = !f.usePresets.checked;
        $('[data-escalation]', form).hidden = !f['escalation.enabled'].checked;
        $('[data-review]', form).hidden = !f['aiReview.enabled'].checked;
        let dirty;
        try { dirty = Object.keys(diff()).length > 0; } catch { dirty = true; }
        $('#sm-savebar', el).hidden = !dirty;
    }

    // ---------- rules ----------

    const ruleSummary = (r) => (r.type === 'regex'
        ? html`<code class="text-break">/${r.pattern}/${r.flags}</code>`
        : html`<span class="text-break">${r.words.slice(0, 8).join(', ')}${r.words.length > 8 ? ` and ${r.words.length - 8} more` : ''}</span>`);

    function drawRules() {
        const s = data.settings;
        const host = $('#sm-rules', el);
        render(host, html`
            <div class="adn-card-head"><h2 id="sm-rules-h"><i class="bi bi-braces-asterisk me-1"></i>Your rules</h2>
                <span class="small text-body-secondary">${data.rules.length} of ${data.limits.rulesMax}</span>
                <div class="form-check form-switch mb-0 ms-auto small"><input class="form-check-input" type="checkbox" role="switch" id="sm-use-rules" ${s.useCustomRules ? raw('checked') : ''}><label class="form-check-label" for="sm-use-rules">Use my rules</label></div>
                <button type="button" class="btn btn-sm btn-adn" id="sm-rule-new" ${data.rules.length >= data.limits.rulesMax ? raw('disabled') : ''}><i class="bi bi-plus-lg me-1"></i>New rule</button></div>
            <div class="adn-card-body" id="sm-editor" ${editor ? '' : raw('hidden')}></div>
            ${data.rules.length ? html`<div class="table-responsive"><table class="table adn-table align-middle mb-0">
                <thead><tr><th>On</th><th>Rule</th><th>Blocks</th><th>What happens</th><th></th></tr></thead>
                <tbody>${data.rules.map(r => html`<tr>
                    <td class="adn-w-40"><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" data-rule-on="${r.id}" aria-label="Use the rule ${r.name}" ${r.enabled ? raw('checked') : ''}></div></td>
                    <td><div class="fw-semibold">${r.name}</div>${r.paused ? html`<span class="adn-badge is-warn" title="It took too long on recent messages. Save it again, simplified, to restart it.">Paused: too slow</span>` : ''}</td>
                    <td class="small adn-trunc">${ruleSummary(r)}</td>
                    <td class="small text-nowrap"><span class="adn-badge ${SEVERITY_BADGE[r.severity]}">${SEVERITY_LABEL[r.severity]}</span>
                        ${r.action === 'inherit' ? ACTION_LABEL[s.severityActions[r.severity].action] : ACTION_LABEL[r.action]}${r.aiReview ? html` <i class="bi bi-stars" title="AI review first"></i><span class="visually-hidden">AI review first</span>` : ''}</td>
                    <td class="text-end text-nowrap">
                        <button type="button" class="btn btn-sm btn-outline-secondary" data-rule-edit="${r.id}" aria-label="Edit ${r.name}"><i class="bi bi-pencil"></i></button>
                        <button type="button" class="btn btn-sm btn-outline-danger" data-rule-delete="${r.id}" aria-label="Delete ${r.name}"><i class="bi bi-trash"></i></button></td>
                </tr>`)}</tbody></table></div>`
                : editor ? '' : emptyState('braces-asterisk', 'No rules yet. Add blocked words, or a regex pattern.')}`);
        if (editor) drawEditor();

        $('#sm-use-rules', host).addEventListener('change', (e) => saveSwitch(e.target, () => api.patch(base, { useCustomRules: e.target.checked }), `Your rules are ${e.target.checked ? 'on' : 'off'}.`));
        $('#sm-rule-new', host).addEventListener('click', () => leaveEditor(() => openEditor(null)));
        $$('[data-rule-edit]', host).forEach(b => b.addEventListener('click', () => leaveEditor(() => openEditor(b.dataset.ruleEdit))));
        $$('[data-rule-on]', host).forEach(x => x.addEventListener('change', () => saveSwitch(x, () => api.patch(`${base}/rules/${x.dataset.ruleOn}`, { enabled: x.checked }), `Rule ${x.checked ? 'on' : 'off'}.`)));
        $$('[data-rule-delete]', host).forEach(b => b.addEventListener('click', async () => {
            const rule = data.rules.find(r => r.id === b.dataset.ruleDelete);
            if (!(await confirmDialog({ title: 'Delete this rule?', body: `“${rule.name}” stops working right away. This can’t be undone.`, confirmText: 'Delete', danger: true }))) return;
            await withBusy(b, async () => {
                try {
                    data = await api.del(`${base}/rules/${rule.id}`);
                    if (editor?.id === rule.id) editor = null;
                    toast('Rule deleted.', 'success');
                    keepEditor(drawRules);
                } catch (err) { toastError(err); }
            });
        }));
    }

    /** A switch in the rules card that saves at once. */
    async function saveSwitch(input, save, message) {
        input.disabled = true;
        try {
            data = await save();
            toast(message, 'success');
        } catch (err) {
            input.checked = !input.checked;
            toastError(err, 'Not saved');
        } finally { input.disabled = false; }
    }

    function openEditor(id) {
        const rule = id ? data.rules.find(r => r.id === id) : null;
        editor = { id, rule: rule || { name: '', enabled: true, type: 'words', words: [], match: 'whole', pattern: '', flags: 'i', severity: 'medium', action: 'inherit', timeoutMinutes: 60, aiReview: false, exemptRoleIds: [], exemptChannelIds: [] } };
        editor.saved = null;
        drawRules();
        $('#sm-r-name', el).focus();
        $('#sm-editor', el).scrollIntoView({ block: 'nearest' });
    }

    const editorDirty = () => Boolean(editor?.saved && $('#sm-r-name', el) && JSON.stringify(readEditor()) !== editor.saved);
    async function leaveEditor(next) {
        if (editorDirty() && !(await confirmDialog({ title: 'Discard this rule?', body: 'The rule you are editing has not been saved.', confirmText: 'Discard', danger: true }))) return;
        editor = null;
        next();
    }
    /** Redraw something else without losing the rule being typed. */
    function keepEditor(redraw) {
        if (editor && $('#sm-r-name', el)) editor.rule = { ...editor.rule, ...readEditor() };
        redraw();
    }

    function drawEditor() {
        const r = editor.rule;
        const box = $('#sm-editor', el);
        box.hidden = false;
        render(box, html`<div class="adn-rule-editor">
            <div class="row g-3">
                <div class="col-md-6"><label class="form-label small" for="sm-r-name">Name</label>
                    <input class="form-control form-control-sm" id="sm-r-name" maxlength="${data.limits.ruleNameMax}" value="${r.name}" placeholder="For example: Server invites">
                    <div class="form-text">Members see this name when the rule blocks them.</div></div>
                <fieldset class="col-md-6"><legend class="form-label small mb-1">Kind</legend>
                    <div class="btn-group btn-group-sm" role="group">
                        ${[['words', 'Words and phrases'], ['regex', 'Regex pattern']].map(([id, label]) => html`<input type="radio" class="btn-check" name="sm-r-type" id="sm-r-type-${id}" value="${id}" ${r.type === id ? raw('checked') : ''}><label class="btn btn-outline-secondary" for="sm-r-type-${id}">${label}</label>`)}
                    </div></fieldset>
                <div class="col-12" data-kind="words"><label class="form-label small d-flex" for="sm-r-words">Blocked words and phrases <span class="ms-auto text-body-secondary" id="sm-r-count"></span></label>
                    <textarea class="form-control form-control-sm" id="sm-r-words" rows="4" placeholder="One per line">${(r.words || []).join('\n')}</textarea>
                    <div class="d-flex flex-wrap gap-3 mt-2 small">${[['whole', 'Whole words only'], ['contains', 'Also inside longer words']].map(([id, label]) => html`<div class="form-check mb-0"><input class="form-check-input" type="radio" name="sm-r-match" id="sm-r-match-${id}" value="${id}" ${(r.match || 'whole') === id ? raw('checked') : ''}><label class="form-check-label" for="sm-r-match-${id}">${label}</label></div>`)}</div></div>
                <div class="col-12" data-kind="regex">
                    <label class="form-label small" for="sm-r-pattern">Pattern (JavaScript regex, without the slashes)</label>
                    <input class="form-control form-control-sm adn-mono" id="sm-r-pattern" maxlength="${data.limits.patternMax}" value="${r.pattern || ''}" placeholder="discord\\.gg/\\w+" autocomplete="off" spellcheck="false" aria-describedby="sm-r-status">
                    <div class="small mt-1" id="sm-r-status" role="status"></div>
                    <div class="d-flex flex-wrap gap-3 mt-2 small">${data.regexFlags.map(x => html`<div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="sm-r-flag-${x.id}" data-flag="${x.id}" ${(r.flags || '').includes(x.id) ? raw('checked') : ''}><label class="form-check-label" for="sm-r-flag-${x.id}"><code>${x.id}</code> ${x.label}</label></div>`)}</div>
                    <label class="form-label small mt-2" for="sm-r-sample">Test text (optional)</label>
                    <input class="form-control form-control-sm" id="sm-r-sample" maxlength="500" placeholder="Type something the pattern should catch" autocomplete="off">
                </div>
                <div class="col-sm-4"><label class="form-label small" for="sm-r-sev">Severity</label><select class="form-select form-select-sm" id="sm-r-sev">${severityOptions(r.severity)}</select></div>
                <div class="col-sm-8"><div class="form-label small">What happens</div>${punishment('rule', r, { inherit: true, label: 'Action for this rule' })}</div>
                <div class="col-12"><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="sm-r-ai" ${r.aiReview ? raw('checked') : ''}>
                    <label class="form-check-label" for="sm-r-ai">Let AI review matches first<span class="d-block small text-body-secondary">For borderline rules.${data.settings.aiReview.enabled ? '' : ' AI review is off below, so until you turn it on this rule acts straight away.'}</span></label></div></div>
                <div class="col-12"><details class="small" ${r.exemptRoleIds.length || r.exemptChannelIds.length ? raw('open') : ''}><summary class="text-body-secondary">Exceptions for this rule</summary>
                    <div class="row g-3 mt-0"><div class="col-md-6"><div class="fw-semibold mb-1">Skip these roles</div><div data-rule-list="roles"></div></div>
                        <div class="col-md-6"><div class="fw-semibold mb-1">Skip these channels</div><div data-rule-list="channels"></div></div></div></details></div>
            </div>
            <div class="d-flex gap-2 mt-3"><button type="button" class="btn btn-sm btn-adn" id="sm-r-save" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>${editor.id ? 'Save rule' : 'Add rule'}</button>
                <button type="button" class="btn btn-sm btn-outline-secondary" id="sm-r-cancel">Cancel</button></div>
        </div>`);

        editor.lists = {
            roles: mountRoleList($('[data-rule-list="roles"]', box), { roles: detail.roles, value: r.exemptRoleIds, max: data.limits.rolesMax }),
            channels: mountChannelList($('[data-rule-list="channels"]', box), { channels: chatChannels(detail), value: r.exemptChannelIds })
        };
        const refresh = () => {
            const type = $('input[name="sm-r-type"]:checked', box).value;
            $$('[data-kind]', box).forEach(x => { x.hidden = x.dataset.kind !== type; });
            syncMinutes(box);
            $('#sm-r-count', box).textContent = `${splitWords($('#sm-r-words', box).value).length}/${data.limits.wordsPerRule}`;
        };
        box.oninput = (e) => {
            refresh();
            if (e.target.matches('#sm-r-pattern, #sm-r-sample, [data-flag], [name="sm-r-type"]')) validateSoon();
        };
        box.onchange = refresh;
        $('#sm-r-cancel', box).addEventListener('click', () => leaveEditor(drawRules));
        $('#sm-r-save', box).addEventListener('click', saveRule);
        refresh();
        if (r.type === 'regex' && r.pattern) validateNow();
        editor.saved ||= JSON.stringify(readEditor());
    }

    /** Editor → rule fields (only those of the chosen kind). */
    function readEditor() {
        const box = $('#sm-editor', el);
        const type = $('input[name="sm-r-type"]:checked', box).value;
        const action = $('[name="rule.action"]', box).value;
        return {
            name: $('#sm-r-name', box).value.trim(),
            type,
            ...(type === 'words'
                ? { words: splitWords($('#sm-r-words', box).value), match: $('input[name="sm-r-match"]:checked', box).value }
                : { pattern: $('#sm-r-pattern', box).value, flags: $$('[data-flag]:checked', box).map(x => x.dataset.flag).join('') }),
            severity: $('#sm-r-sev', box).value,
            action,
            timeoutMinutes: action === 'timeout' ? Number($('[name="rule.timeoutMinutes"]', box).value) : editor.rule.timeoutMinutes,
            aiReview: $('#sm-r-ai', box).checked,
            exemptRoleIds: editor.lists.roles.known(),
            exemptChannelIds: editor.lists.channels.known()
        };
    }

    async function saveRule(e) {
        const body = readEditor();
        if (!body.name) return toast('Give the rule a name.', 'warning');
        if (body.type === 'words' && !body.words.length) return toast('Add at least one word or phrase.', 'warning');
        if (body.type === 'regex' && !body.pattern.trim()) return toast('Write a pattern first.', 'warning');
        try { if (body.action === 'timeout') minutesOf($('#sm-editor [name="rule.timeoutMinutes"]', el)); } catch (err) { return toast(err.message, 'warning'); }
        await withBusy(e.currentTarget, async () => {
            try {
                data = editor.id ? await api.patch(`${base}/rules/${editor.id}`, body) : await api.post(`${base}/rules`, body);
                toast(editor.id ? 'Rule saved.' : 'Rule added.', 'success');
                editor = null;
                drawRules();
            } catch (err) { toastError(err, 'Not saved'); }
        });
    }

    // ---------- live pattern check ----------

    let checkSeq = 0;
    function status(kind, text) {
        const out = $('#sm-r-status', el);
        if (!out) return;
        const icon = { ok: 'check-circle', bad: 'x-circle', busy: 'hourglass-split' }[kind];
        out.className = `small mt-1 ${kind === 'ok' ? 'text-success-emphasis' : kind === 'bad' ? 'text-danger-emphasis' : 'text-body-secondary'}`;
        render(out, text ? html`${icon ? html`<i class="bi bi-${icon} me-1"></i>` : ''}${text}` : '');
        $('#sm-r-pattern', el).classList.toggle('is-invalid', kind === 'bad');
    }
    async function validateNow() {
        const input = $('#sm-r-pattern', el);
        if (!input || $('input[name="sm-r-type"]:checked', el)?.value !== 'regex') return;
        const seq = ++checkSeq;
        const pattern = input.value;
        const flags = $$('#sm-editor [data-flag]:checked', el).map(x => x.dataset.flag).join('');
        const sample = $('#sm-r-sample', el).value;
        if (!pattern) return status('', '');
        try { new RegExp(pattern, flags); } catch (err) { return status('bad', String(err.message).replace(/^Invalid regular expression:\s*/, 'Not a valid pattern: ')); }
        status('busy', 'Checking…');
        try {
            const r = await api.post(`${base}/validate-regex`, { pattern, flags, ...(sample ? { sample } : {}) });
            if (seq !== checkSeq) return; // typed on meanwhile
            if (!r.valid) return status('bad', r.error);
            status('ok', !sample ? 'Valid and safe to run.' : r.match !== null ? `Valid. It matches “${r.match}” in the test text.` : 'Valid, but it does not match the test text.');
        } catch (err) { if (seq === checkSeq) status('', `Could not check the pattern right now: ${err.message}`); }
    }
    const debounced = debounce(validateNow, 450);
    /** The old answer is about the old pattern, so it goes away while the new check is on its way. */
    function validateSoon() {
        checkSeq += 1;
        if ($('#sm-r-pattern', el)?.value) status('busy', 'Checking…');
        debounced();
    }

    // ---------- try it ----------

    async function runTest(e) {
        const text = $('#sm-test-text', el).value.trim();
        if (!text) return toast('Type some text to check.', 'warning');
        await withBusy(e.currentTarget, async () => {
            try {
                lastTest = await api.post(`${base}/test`, { text, ai: $('#sm-test-ai', el).checked });
                drawTestResult();
            } catch (err) { toastError(err, 'Check failed'); }
        });
    }

    function drawTestResult() {
        const host = $('#sm-test-result', el);
        if (!host) return;
        if (!lastTest) { render(host, ''); return; }
        const { matches, direct, review, ai } = lastTest;
        if (!matches.length) { render(host, html`<div class="alert alert-success small mb-0"><i class="bi bi-check-circle me-1"></i>No match. Nothing would happen.</div>`); return; }
        const does = (x) => (x ? `${ACTION_LABEL[x.action]}${x.action === 'timeout' ? ` for ${x.timeoutMinutes} min` : ''} (${x.label})` : '');
        const lines = [];
        if (review && ai?.violation) lines.push(`The AI confirmed it${ai.reason ? ` (${ai.reason})` : ''}: ${does(review)}.`);
        else if (review && ai && !ai.failed) lines.push(`The AI cleared it${ai.reason ? ` (${ai.reason})` : ''}. ${direct ? `Still: ${does(direct)}.` : 'Nothing would happen.'}`);
        else if (review) lines.push(`${ai?.failed ? `No AI answer: ${ai.failed}. ` : ''}The AI would review it first. If it agrees: ${does(review)}.`, ...(direct ? [`In any case: ${does(direct)}.`] : []));
        else lines.push(direct ? `Adonis would: ${does(direct)}.` : 'Your settings ignore this match, so nothing would happen.');
        if (!data.settings.enabled) lines.push('Strict moderation is off, so right now nothing is checked.');
        render(host, html`<div class="alert ${direct || review ? 'alert-warning' : 'alert-secondary'} small mb-0">
            ${lines.map(l => html`<div>${l}</div>`)}
            <ul class="mb-0 mt-2 ps-3">${matches.map(m => html`<li>${m.label}: “${m.matched}” <span class="adn-badge ${SEVERITY_BADGE[m.severity]}">${SEVERITY_LABEL[m.severity]}</span>${m.borderline ? (m.source === 'rule' ? ' set to AI review' : ' depends on context') : ''}</li>`)}</ul></div>`);
    }

    draw();
    return { isDirty: () => Boolean($('#sm-savebar', el) && !$('#sm-savebar', el).hidden) || editorDirty() };
}

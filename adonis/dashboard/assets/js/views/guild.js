// ============================================================
// SERVER DETAIL — settings, role shop, moderation, raw JSON
// ============================================================
// Route: #/guilds/<id>/<settings|shop|moderation|json>
// Only changed fields are sent (PATCH diff), so each save is a small,
// targeted Firebase write on the backend.
// ============================================================

import { api } from '../api.js';
import {
    $, $$, html, raw, render, fmtNum, fmtDate, toast, toastError, withBusy, confirmDialog,
    spinner, emptyState, errorState, bindTableFilter, downloadJson, stamp
} from '../ui.js';
import { guildIcon } from './guilds.js';

const TABS = [['settings', 'gear', 'Settings'], ['shop', 'bag', 'Role shop'], ['moderation', 'shield-check', 'Moderation'], ['json', 'braces', 'Raw JSON']];
const EDITABLE_KEYS = ['aiAutoReply', 'autoReviewInstructions', 'autoReviewLogChannel', 'aiModerationLogChannel', 'applicationQuestions', 'counting', 'oneWordStory'];
const MAX_INSTRUCTIONS = 1024;

// Short-lived per-guild cache so switching tabs doesn't refetch.
const memo = new Map(); // guildId -> { detail, config, at }
const MEMO_TTL = 30_000;

async function loadGuild(guildId, force = false) {
    const hit = memo.get(guildId);
    if (!force && hit && Date.now() - hit.at < MEMO_TTL) return hit;
    const [detail, config] = await Promise.all([api.get(`/guilds/${guildId}`), api.get(`/guilds/${guildId}/config${force ? '?fresh=1' : ''}`)]);
    const entry = { detail, config, at: Date.now() };
    memo.set(guildId, entry);
    return entry;
}
const updateMemoConfig = (guildId, config) => { const e = memo.get(guildId); if (e) e.config = config; };

/** The editable subset of a config, as shown in the JSON editor / sent in a full save. */
function editableConfig(c) {
    return {
        aiAutoReply: c.aiAutoReply,
        autoReviewInstructions: c.autoReviewInstructions,
        autoReviewLogChannel: c.autoReviewLogChannel,
        aiModerationLogChannel: c.aiModerationLogChannel,
        applicationQuestions: c.applicationQuestions,
        counting: c.counting ? { channelId: c.counting.channelId, allowMath: c.counting.allowMath } : null,
        oneWordStory: c.oneWordStory ? { channelId: c.oneWordStory.channelId } : null
    };
}

function channelOptions(channels, selected) {
    const groups = new Map();
    for (const c of channels) {
        const key = c.category || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const known = channels.some(c => c.id === selected);
    const opt = (c) => html`<option value="${c.id}" ${c.id === selected ? raw('selected') : ''}>#${c.name}${c.botCanSend ? '' : ' (bot can’t send)'}</option>`;
    return html`<option value="">— None —</option>
        ${selected && !known ? html`<option value="${selected}" selected>Unknown / deleted channel (${selected})</option>` : ''}
        ${[...groups].map(([cat, list]) => (cat ? html`<optgroup label="${cat}">${list.map(opt)}</optgroup>` : list.map(opt)))}`;
}

export default {
    title: 'Server',
    async mount(el, { guildId, tab }) {
        tab = tab || 'settings';
        render(el, spinner('Loading server…'));

        let data;
        try {
            data = await loadGuild(guildId);
        } catch (err) {
            render(el, html`<a href="#/guilds" class="small text-decoration-none"><i class="bi bi-arrow-left"></i> Servers</a>${errorState(err, 'gd-retry')}`);
            $('#gd-retry', el)?.addEventListener('click', () => { memo.delete(guildId); this.mount(el, { guildId, tab }); });
            return null;
        }
        const { detail } = data;
        document.title = `${detail.name} · Adonis`;
        const p = detail.botPermissions;
        const permBadge = (okay, label) => html`<span class="adn-badge ${okay ? 'is-ok' : 'is-bad'}"><i class="bi bi-${okay ? 'check' : 'x'}"></i>${label}</span>`;

        render(el, html`
            <a href="#/guilds" class="small text-decoration-none d-inline-block mb-2"><i class="bi bi-arrow-left"></i> Servers</a>
            <div class="adn-page-head">
                <div class="d-flex align-items-center gap-3">
                    ${guildIcon(detail, 'lg')}
                    <div>
                        <h1>${detail.name}</h1>
                        <div class="adn-sub"><span class="adn-id">${detail.id}</span> · ${fmtNum(detail.memberCount)} members · joined ${fmtDate(detail.joinedAt)}</div>
                    </div>
                </div>
                <div class="adn-actions flex-wrap">
                    ${p.administrator ? permBadge(true, 'Administrator') : [permBadge(p.manageRoles, 'Manage Roles'), permBadge(p.moderateMembers, 'Timeout'), permBadge(p.kickMembers, 'Kick'), permBadge(p.banMembers, 'Ban')]}
                    <button class="btn btn-sm btn-outline-secondary" id="gd-reload" title="Reload from database" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
                </div>
            </div>
            <ul class="nav adn-tabs" role="tablist">
                ${TABS.map(([id, icon, label]) => html`<li class="nav-item"><a class="nav-link ${id === tab ? 'active' : ''}" ${id === tab ? raw('aria-current="page"') : ''} href="#/guilds/${guildId}/${id}"><i class="bi bi-${icon} me-1"></i>${label}</a></li>`)}
            </ul>
            <div id="gd-tab"></div>`);

        let view = null;
        $('#gd-reload', el).addEventListener('click', async (e) => {
            if (view?.isDirty?.() && !(await confirmDialog({ title: 'Reload and discard edits?', body: 'Unsaved changes on this tab will be lost.', confirmText: 'Reload', danger: true }))) return;
            await withBusy(e.currentTarget, async () => {
                try {
                    data = await loadGuild(guildId, true);
                    view.destroy?.();
                    view = await TAB_MOUNTERS[tab]($('#gd-tab', el), guildId, data);
                    toast('Reloaded from the database.', 'info');
                } catch (err) { toastError(err); }
            });
        });

        view = await TAB_MOUNTERS[tab]($('#gd-tab', el), guildId, data);
        return {
            destroy: () => view?.destroy?.(),
            isDirty: () => Boolean(view?.isDirty?.())
        };
    }
};

// ============================================================
// TAB: SETTINGS
// ============================================================
async function mountSettings(el, guildId, { detail, config }) {
    let cfg = config;
    const ch = detail.channels;

    const draw = () => render(el, html`
        <form id="st-form" novalidate>
        <div class="row g-3">
            <div class="col-xl-6">
                <div class="adn-card h-100">
                    <div class="adn-card-head"><h2><i class="bi bi-stars me-1"></i>AI chat</h2></div>
                    <div class="adn-card-body">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <div><div class="fw-semibold">AI auto-reply</div><div class="small text-body-secondary">Reply when mentioned or replied to in this server.</div></div>
                            <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" name="aiAutoReply" aria-label="AI auto-reply" ${cfg.aiAutoReply ? raw('checked') : ''}></div>
                        </div>
                        <label class="form-label small" for="st-modlog">AI moderation log channel</label>
                        <select class="form-select form-select-sm" id="st-modlog" name="aiModerationLogChannel">${channelOptions(ch, cfg.aiModerationLogChannel)}</select>
                        <div class="form-text">Automated moderation and dashboard moderation actions are logged here.</div>
                    </div>
                </div>
            </div>
            <div class="col-xl-6">
                <div class="adn-card h-100">
                    <div class="adn-card-head"><h2><i class="bi bi-ui-checks me-1"></i>Application auto-review</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="st-revlog">Review log channel</label>
                        <select class="form-select form-select-sm mb-3" id="st-revlog" name="autoReviewLogChannel">${channelOptions(ch, cfg.autoReviewLogChannel)}</select>
                        <label class="form-label small d-flex" for="st-instr">AI review instructions <span class="ms-auto text-body-secondary" id="st-instr-count"></span></label>
                        <textarea class="form-control form-control-sm" id="st-instr" name="autoReviewInstructions" rows="5" maxlength="${MAX_INSTRUCTIONS}" placeholder="e.g. Accept applicants 13+ who wrote at least two sentences…">${cfg.autoReviewInstructions}</textarea>
                    </div>
                </div>
            </div>
            <div class="col-xl-6">
                <div class="adn-card h-100">
                    <div class="adn-card-head"><h2><i class="bi bi-123 me-1"></i>Community games</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="st-count">Counting channel</label>
                        <select class="form-select form-select-sm" id="st-count" name="counting.channelId">${channelOptions(ch, cfg.counting?.channelId || '')}</select>
                        <div class="d-flex flex-wrap align-items-center gap-3 mt-2 mb-3">
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="st-math" name="counting.allowMath" ${cfg.counting?.allowMath !== false ? raw('checked') : ''}><label class="form-check-label small" for="st-math">Allow math expressions</label></div>
                            ${cfg.counting ? html`<span class="adn-badge">Current ${fmtNum(cfg.counting.current)}</span><span class="adn-badge is-accent">High score ${fmtNum(cfg.counting.highestCount)}</span>` : html`<span class="small text-body-secondary">Not set up yet.</span>`}
                        </div>
                        <label class="form-label small" for="st-story">One-word story channel</label>
                        <select class="form-select form-select-sm" id="st-story" name="oneWordStory.channelId">${channelOptions(ch, cfg.oneWordStory?.channelId || '')}</select>
                    </div>
                </div>
            </div>
            <div class="col-xl-6">
                <div class="adn-card h-100">
                    <div class="adn-card-head"><h2><i class="bi bi-incognito me-1"></i>Confessions</h2><span class="small text-body-secondary ms-auto">Channels are set with /initconfession</span></div>
                    <div class="adn-card-body">
                        <dl class="row small mb-3">
                            <dt class="col-5 fw-normal text-body-secondary">Confession channel</dt><dd class="col-7">${channelName(ch, cfg.confession.confessionChannel)}</dd>
                            <dt class="col-5 fw-normal text-body-secondary">Staff log channel</dt><dd class="col-7">${channelName(ch, cfg.confession.confessionLogChannel)}</dd>
                            <dt class="col-5 fw-normal text-body-secondary">Confessions posted</dt><dd class="col-7">${fmtNum(cfg.confession.counter)}</dd>
                        </dl>
                        <div class="fw-semibold small mb-2">Banned from confessing (${cfg.confession.bannedUsers.length})</div>
                        <div class="table-responsive mb-2"><table class="table table-sm adn-table"><tbody>
                            ${cfg.confession.bannedUsers.length ? cfg.confession.bannedUsers.map(b => html`<tr>
                                <td class="adn-id">${b.userId}</td><td class="small">${b.reason}</td><td class="small text-body-secondary">${fmtDate(b.bannedAt)}</td>
                                <td class="text-end"><button type="button" class="btn btn-sm btn-link text-danger p-0" data-unban-confess="${b.userId}">Unban</button></td></tr>`)
                            : html`<tr><td class="small text-body-secondary">Nobody is banned.</td></tr>`}
                        </tbody></table></div>
                        <div class="input-group input-group-sm">
                            <input class="form-control" id="cf-user" placeholder="User ID" inputmode="numeric" maxlength="20" aria-label="User ID to ban from confessions">
                            <input class="form-control" id="cf-reason" placeholder="Reason (optional)" maxlength="300" aria-label="Reason">
                            <button type="button" class="btn btn-outline-danger" id="cf-ban" data-busy-text="…">Ban</button>
                        </div>
                    </div>
                </div>
            </div>
            <div class="col-12">
                <div class="adn-card">
                    <div class="adn-card-head"><h2><i class="bi bi-list-ol me-1"></i>Application questions</h2>
                        <span class="small text-body-secondary ms-auto">JSON array · fields: id, label, type (text|textarea), required, placeholder</span></div>
                    <div class="adn-card-body">
                        <textarea class="form-control adn-editor" id="st-questions" spellcheck="false" rows="12" aria-label="Application questions JSON">${JSON.stringify(cfg.applicationQuestions, null, 2)}</textarea>
                        <div class="invalid-feedback d-block" id="st-questions-err"></div>
                    </div>
                </div>
            </div>
        </div>
        <div class="adn-card mt-3 p-3 d-flex align-items-center gap-2 position-sticky bottom-0 shadow" id="st-savebar" hidden>
            <i class="bi bi-pencil-square text-warning"></i><span class="small">You have unsaved changes.</span>
            <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="st-discard">Discard</button>
            <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save changes</button>
        </div>
        </form>`);

    function channelName(list, id) {
        if (!id) return html`<span class="text-body-secondary">Not set</span>`;
        const c = list.find(x => x.id === id);
        return c ? `#${c.name}` : html`<span class="adn-id">${id}</span>`;
    }

    /** Current form → PATCH body containing only what changed. Throws on invalid questions JSON. */
    function diff() {
        const f = $('#st-form', el);
        const patch = {};
        const v = (name) => f.elements[name];
        if (v('aiAutoReply').checked !== cfg.aiAutoReply) patch.aiAutoReply = v('aiAutoReply').checked;
        for (const k of ['aiModerationLogChannel', 'autoReviewLogChannel', 'autoReviewInstructions']) {
            if (v(k).value !== (cfg[k] || '')) patch[k] = v(k).value;
        }
        const countCh = v('counting.channelId').value, math = v('counting.allowMath').checked;
        const counting = {};
        if (countCh !== (cfg.counting?.channelId || '')) counting.channelId = countCh;
        if ((cfg.counting || countCh) && math !== (cfg.counting?.allowMath !== false)) counting.allowMath = math;
        if (Object.keys(counting).length) patch.counting = counting;
        const storyCh = v('oneWordStory.channelId').value;
        if (storyCh !== (cfg.oneWordStory?.channelId || '')) patch.oneWordStory = { channelId: storyCh };

        const qText = $('#st-questions', el).value;
        let questions;
        try { questions = JSON.parse(qText); } catch (e) { throw new Error(`Application questions: ${e.message}`); }
        if (JSON.stringify(questions) !== JSON.stringify(cfg.applicationQuestions)) patch.applicationQuestions = questions;
        return patch;
    }

    function refreshDirty() {
        let dirty = false;
        let qErr = '';
        try { dirty = Object.keys(diff()).length > 0; } catch (e) { dirty = true; qErr = e.message; }
        $('#st-savebar', el).hidden = !dirty;
        $('#st-questions-err', el).textContent = qErr;
        $('#st-questions', el).classList.toggle('is-invalid', Boolean(qErr));
        const n = $('#st-instr', el).value.length;
        $('#st-instr-count', el).textContent = `${n}/${MAX_INSTRUCTIONS}`;
        return dirty;
    }

    function wire() {
        const form = $('#st-form', el);
        form.addEventListener('input', refreshDirty);
        form.addEventListener('change', refreshDirty);
        $('#st-discard', el).addEventListener('click', () => { draw(); wire(); });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            let patch;
            try { patch = diff(); } catch (err) { toastError(err); return; }
            if (!Object.keys(patch).length) return;
            await withBusy(e.submitter, async () => {
                try {
                    cfg = await api.patch(`/guilds/${guildId}/config`, patch);
                    updateMemoConfig(guildId, cfg);
                    toast('Server settings saved.', 'success');
                    draw(); wire();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });

        $('#cf-ban', el).addEventListener('click', async (e) => {
            const userId = $('#cf-user', el).value.trim();
            if (!/^\d{17,20}$/.test(userId)) return toast('Enter a valid Discord user ID.', 'warning');
            await withBusy(e.currentTarget, async () => {
                try {
                    const next = await api.post(`/guilds/${guildId}/confession/bans`, { userId, reason: $('#cf-reason', el).value.trim() || undefined });
                    cfg = { ...cfg, confession: next.confession };
                    updateMemoConfig(guildId, next);
                    toast('User banned from confessions.', 'success');
                    redrawKeepingEdits();
                } catch (err) { toastError(err); }
            });
        });
        $$('[data-unban-confess]', el).forEach(btn => btn.addEventListener('click', async () => {
            if (!(await confirmDialog({ title: 'Remove confession ban?', body: `User ${btn.dataset.unbanConfess} will be able to confess again.`, confirmText: 'Unban' }))) return;
            try {
                const next = await api.del(`/guilds/${guildId}/confession/bans/${btn.dataset.unbanConfess}`);
                cfg = { ...cfg, confession: next.confession };
                updateMemoConfig(guildId, next);
                toast('Confession ban removed.', 'success');
                redrawKeepingEdits();
            } catch (err) { toastError(err); }
        }));
        refreshDirty();
    }

    /** Confession ban changes are saved instantly; keep any pending form edits across the redraw. */
    function redrawKeepingEdits() {
        const f = $('#st-form', el);
        const saved = Object.fromEntries([...f.elements].filter(x => x.name).map(x => [x.name, x.type === 'checkbox' ? x.checked : x.value]));
        const questions = $('#st-questions', el).value;
        draw();
        const f2 = $('#st-form', el);
        for (const [k, val] of Object.entries(saved)) { const x = f2.elements[k]; if (x) { if (x.type === 'checkbox') x.checked = val; else x.value = val; } }
        $('#st-questions', el).value = questions;
        wire();
    }

    draw();
    wire();
    return { isDirty: () => !$('#st-savebar', el)?.hidden };
}

// ============================================================
// TAB: ROLE SHOP
// ============================================================
async function mountShop(el, guildId, { detail }) {
    render(el, spinner('Loading shop…'));
    let shop;

    const sellable = () => detail.roles.filter(r => !r.managed && !shop.some(s => s.roleId === r.id));

    function draw() {
        render(el, html`
            <div class="row g-3">
                <div class="col-xl-8">
                    <div class="adn-card">
                        <div class="adn-card-head"><h2>Roles for sale</h2>
                            <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="sh-filter" placeholder="Filter roles" aria-label="Filter roles"></div></div>
                        <div class="table-responsive"><table class="table adn-table">
                            <thead><tr><th>Role</th><th class="num">Price (aura)</th><th></th></tr></thead>
                            <tbody id="sh-body">${shop.map(s => html`<tr data-role="${s.roleId}">
                                <td><span class="adn-role-dot" style="background:${s.color}"></span>${s.name}
                                    ${!s.exists ? html` <span class="adn-badge is-bad">deleted</span>` : !s.assignableByBot ? html` <span class="adn-badge is-warn" title="This role is above the bot's highest role, so purchases will fail.">bot can’t assign</span>` : ''}
                                    <div class="adn-id">${s.roleId}</div></td>
                                <td class="num" style="width:180px"><input type="number" class="form-control form-control-sm text-end" min="0" step="1" value="${s.price}" aria-label="Price for ${s.name}" data-price></td>
                                <td class="text-end text-nowrap">
                                    <button class="btn btn-sm btn-outline-secondary" data-save data-busy-text="…" title="Save price"><i class="bi bi-check2"></i></button>
                                    <button class="btn btn-sm btn-outline-danger" data-remove title="Remove from shop"><i class="bi bi-trash"></i></button>
                                </td></tr>`)}</tbody>
                        </table></div>
                        ${shop.length ? '' : emptyState('bag', 'No roles are for sale yet.')}
                    </div>
                </div>
                <div class="col-xl-4">
                    <form class="adn-card" id="sh-add">
                        <div class="adn-card-head"><h2>Add a role</h2></div>
                        <div class="adn-card-body">
                            <label class="form-label small" for="sh-role">Role</label>
                            <select class="form-select form-select-sm mb-2" id="sh-role" required>
                                <option value="">Choose a role…</option>
                                ${sellable().map(r => html`<option value="${r.id}">${r.name}${r.assignableByBot ? '' : ' (above bot)'}</option>`)}
                            </select>
                            <label class="form-label small" for="sh-price">Price (aura)</label>
                            <input type="number" class="form-control form-control-sm mb-3" id="sh-price" min="0" step="1" required placeholder="1000">
                            <button class="btn btn-adn btn-sm w-100" type="submit" data-busy-text="Adding…"><i class="bi bi-plus-lg me-1"></i>Add to shop</button>
                            <div class="form-text">Members buy roles with <code>/shop</code>. The bot's role must be above the role it sells.</div>
                        </div>
                    </form>
                </div>
            </div>`);

        bindTableFilter($('#sh-filter', el), $('#sh-body', el));

        $('#sh-body', el).addEventListener('click', async (e) => {
            const tr = e.target.closest('tr');
            const roleId = tr?.dataset.role;
            if (!roleId) return;
            const saveBtn = e.target.closest('[data-save]');
            if (saveBtn) {
                const price = Number($('[data-price]', tr).value);
                if (!Number.isSafeInteger(price) || price < 0) return toast('Price must be a whole number ≥ 0.', 'warning');
                await withBusy(saveBtn, async () => {
                    try { shop = await api.put(`/guilds/${guildId}/shop/${roleId}`, { price }); toast('Price saved.', 'success'); draw(); } catch (err) { toastError(err); }
                });
            }
            if (e.target.closest('[data-remove]')) {
                const name = shop.find(s => s.roleId === roleId)?.name || roleId;
                if (!(await confirmDialog({ title: 'Remove from shop?', body: `“${name}” will no longer be purchasable. Members who already own it keep it.`, confirmText: 'Remove', danger: true }))) return;
                try { shop = await api.del(`/guilds/${guildId}/shop/${roleId}`); toast('Role removed from shop.', 'success'); draw(); } catch (err) { toastError(err); }
            }
        });

        $('#sh-add', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const roleId = $('#sh-role', el).value, price = Number($('#sh-price', el).value);
            if (!roleId) return toast('Choose a role.', 'warning');
            if (!Number.isSafeInteger(price) || price < 0) return toast('Price must be a whole number ≥ 0.', 'warning');
            await withBusy(e.submitter, async () => {
                try { shop = await api.put(`/guilds/${guildId}/shop/${roleId}`, { price }); toast('Role added to the shop.', 'success'); draw(); } catch (err) { toastError(err); }
            });
        });
    }

    try {
        shop = await api.get(`/guilds/${guildId}/shop`);
        draw();
    } catch (err) {
        render(el, errorState(err));
    }
    return { isDirty: () => false };
}

// ============================================================
// TAB: MODERATION
// ============================================================
const DURATIONS = [['60000', '1 minute'], ['300000', '5 minutes'], ['600000', '10 minutes'], ['3600000', '1 hour'], ['21600000', '6 hours'], ['86400000', '1 day'], ['604800000', '1 week'], ['2419200000', '28 days']];
const DELETE_WINDOWS = [['0', "Don't delete messages"], ['3600', 'Last hour'], ['86400', 'Last 24 hours'], ['604800', 'Last 7 days']];

async function mountModeration(el, guildId, { detail }) {
    render(el, html`
        <div class="row g-3">
            <div class="col-xl-5">
                <form class="adn-card" id="md-form" novalidate>
                    <div class="adn-card-head"><h2><i class="bi bi-hammer me-1"></i>Moderation action</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="md-action">Action</label>
                        <select class="form-select form-select-sm mb-2" id="md-action">
                            <option value="timeout">Timeout</option><option value="untimeout">Remove timeout</option>
                            <option value="kick">Kick</option><option value="ban">Ban</option><option value="unban">Unban</option>
                        </select>
                        <label class="form-label small" for="md-user">User ID</label>
                        <input class="form-control form-control-sm mb-2" id="md-user" inputmode="numeric" maxlength="20" placeholder="123456789012345678" required>
                        <div id="md-duration-wrap">
                            <label class="form-label small" for="md-duration">Duration</label>
                            <select class="form-select form-select-sm mb-2" id="md-duration">${DURATIONS.map(([v, l]) => html`<option value="${v}" ${v === '600000' ? raw('selected') : ''}>${l}</option>`)}</select>
                        </div>
                        <div id="md-delete-wrap" hidden>
                            <label class="form-label small" for="md-delete">Delete recent messages</label>
                            <select class="form-select form-select-sm mb-2" id="md-delete">${DELETE_WINDOWS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>
                        </div>
                        <label class="form-label small" for="md-reason">Reason</label>
                        <input class="form-control form-control-sm mb-3" id="md-reason" maxlength="400" placeholder="Shown in the audit log">
                        <button class="btn btn-danger btn-sm w-100" type="submit" data-busy-text="Executing…"><i class="bi bi-lightning-charge me-1"></i>Execute</button>
                        <div class="form-text">Checked against the bot's permissions and role hierarchy. Logged to the server's AI moderation log channel when one is set.</div>
                    </div>
                </form>
            </div>
            <div class="col-xl-7">
                <div class="adn-card">
                    <div class="adn-card-head"><h2><i class="bi bi-slash-circle me-1"></i>Bans</h2>
                        <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="bn-filter" placeholder="Filter bans" aria-label="Filter bans" disabled></div>
                        <button class="btn btn-sm btn-outline-secondary" id="bn-load" data-busy-text="Loading…"><i class="bi bi-download me-1"></i>Load bans</button></div>
                    <div class="table-responsive"><table class="table adn-table"><tbody id="bn-body"></tbody></table></div>
                    <div id="bn-empty">${emptyState('slash-circle', raw('Bans are fetched from Discord on demand.<br>Press “Load bans”.'))}</div>
                </div>
            </div>
        </div>`);

    const action = $('#md-action', el);
    const syncFields = () => {
        $('#md-duration-wrap', el).hidden = action.value !== 'timeout';
        $('#md-delete-wrap', el).hidden = action.value !== 'ban';
    };
    action.addEventListener('change', syncFields);
    syncFields();

    const LABELS = { timeout: 'Timeout', untimeout: 'Remove timeout for', kick: 'Kick', ban: 'Ban', unban: 'Unban' };

    async function moderate(body, button) {
        const danger = ['kick', 'ban'].includes(body.action);
        const ok = await confirmDialog({
            title: `${LABELS[body.action]} ${body.userId}?`,
            body: html`<p class="mb-1">Server: <strong>${detail.name}</strong></p><p class="mb-0 small text-body-secondary">Reason: ${body.reason || 'No reason provided'}</p>`,
            confirmText: LABELS[body.action].split(' ')[0],
            danger
        });
        if (!ok) return false;
        return withBusy(button, async () => {
            try {
                await api.post(`/guilds/${guildId}/moderation`, body);
                toast(`${LABELS[body.action]} ${body.userId}: done.`, 'success');
                return true;
            } catch (err) { toastError(err, 'Action failed'); return false; }
        });
    }

    $('#md-form', el).addEventListener('submit', async (e) => {
        e.preventDefault();
        const userId = $('#md-user', el).value.trim();
        if (!/^\d{17,20}$/.test(userId)) return toast('Enter a valid Discord user ID (17–20 digits).', 'warning');
        const body = { action: action.value, userId, reason: $('#md-reason', el).value.trim() };
        if (body.action === 'timeout') body.durationMs = Number($('#md-duration', el).value);
        if (body.action === 'ban') body.deleteMessageSeconds = Number($('#md-delete', el).value);
        if (await moderate(body, e.submitter)) {
            $('#md-reason', el).value = '';
            if (['ban', 'unban'].includes(body.action) && bansLoaded) loadBans(true);
        }
    });

    let bansLoaded = false;
    const bnBody = $('#bn-body', el);
    const applyFilter = bindTableFilter($('#bn-filter', el), bnBody);

    async function loadBans(fresh = false) {
        try {
            const bans = await api.get(`/guilds/${guildId}/bans${fresh ? '?fresh=1' : ''}`);
            bansLoaded = true;
            $('#bn-filter', el).disabled = false;
            render(bnBody, html`${bans.map(b => html`<tr data-user="${b.userId}">
                <td><div class="fw-semibold">${b.username}</div><div class="adn-id">${b.userId}</div></td>
                <td class="small">${b.reason || html`<span class="text-body-secondary">No reason</span>`}</td>
                <td class="text-end"><button class="btn btn-sm btn-outline-secondary" data-unban data-busy-text="…">Unban</button></td></tr>`)}`);
            render($('#bn-empty', el), bans.length ? '' : emptyState('emoji-smile', 'No bans in this server.'));
            applyFilter();
        } catch (err) {
            render($('#bn-empty', el), errorState(err));
        }
    }

    $('#bn-load', el).addEventListener('click', (e) => withBusy(e.currentTarget, () => loadBans(bansLoaded)));
    bnBody.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-unban]');
        if (!btn) return;
        const userId = btn.closest('tr').dataset.user;
        if (await moderate({ action: 'unban', userId, reason: 'Unbanned via dashboard' }, btn)) loadBans(true);
    });

    return { isDirty: () => false };
}

// ============================================================
// TAB: RAW JSON
// ============================================================
async function mountJson(el, guildId, { config }) {
    let original = JSON.stringify(editableConfig(config), null, 2);

    render(el, html`
        <div class="adn-card">
            <div class="adn-card-head"><h2>Editable configuration</h2>
                <span class="small text-body-secondary">Read-only data (counters, confession records) is not included.</span>
                <div class="ms-auto d-flex flex-wrap gap-2">
                    <button class="btn btn-sm btn-outline-secondary" id="js-format"><i class="bi bi-text-indent-left me-1"></i>Format</button>
                    <button class="btn btn-sm btn-outline-secondary" id="js-download"><i class="bi bi-download me-1"></i>Download</button>
                    <button class="btn btn-sm btn-outline-secondary" id="js-revert">Revert</button>
                    <button class="btn btn-sm btn-adn" id="js-save" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Validate &amp; save</button>
                </div>
            </div>
            <div class="adn-card-body">
                <textarea class="form-control adn-editor" id="js-editor" spellcheck="false" aria-label="Server configuration JSON">${original}</textarea>
                <div class="small mt-2" id="js-status"></div>
            </div>
        </div>`);

    const editor = $('#js-editor', el);
    const status = $('#js-status', el);

    function parse() {
        try {
            const obj = JSON.parse(editor.value);
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Top level must be an object.');
            const unknown = Object.keys(obj).filter(k => !EDITABLE_KEYS.includes(k));
            if (unknown.length) throw new Error(`Unknown key(s): ${unknown.join(', ')}`);
            editor.classList.remove('is-invalid');
            status.className = 'small mt-2 text-success';
            status.textContent = editor.value === original ? 'Valid JSON · no changes' : 'Valid JSON · unsaved changes';
            return obj;
        } catch (e) {
            editor.classList.add('is-invalid');
            status.className = 'small mt-2 text-danger';
            status.textContent = e.message;
            return null;
        }
    }
    editor.addEventListener('input', parse);
    editor.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') { e.preventDefault(); editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end'); }
    });
    parse();

    $('#js-format', el).addEventListener('click', () => { const o = parse(); if (o) { editor.value = JSON.stringify(o, null, 2); parse(); } });
    $('#js-revert', el).addEventListener('click', () => { editor.value = original; parse(); });
    $('#js-download', el).addEventListener('click', () => { const o = parse(); if (o) downloadJson(`adonis-server-${guildId}-${stamp()}.json`, o); });
    $('#js-save', el).addEventListener('click', async (e) => {
        const obj = parse();
        if (!obj) return toast('Fix the JSON errors first.', 'warning');
        // Send only keys that changed, and never null sections (they mean "not configured").
        const before = JSON.parse(original);
        const patch = {};
        for (const [k, v] of Object.entries(obj)) {
            if (v === null) continue;
            if (JSON.stringify(v) !== JSON.stringify(before[k])) patch[k] = v;
        }
        if (!Object.keys(patch).length) return toast('Nothing to save.', 'info');
        await withBusy(e.currentTarget, async () => {
            try {
                const cfg = await api.patch(`/guilds/${guildId}/config`, patch);
                updateMemoConfig(guildId, cfg);
                original = JSON.stringify(editableConfig(cfg), null, 2);
                editor.value = original;
                parse();
                toast('Configuration saved.', 'success');
            } catch (err) {
                status.className = 'small mt-2 text-danger';
                status.textContent = err.message;
                toastError(err, 'Not saved');
            }
        });
    });

    return { isDirty: () => editor.value !== original };
}

const TAB_MOUNTERS = { settings: mountSettings, shop: mountShop, moderation: mountModeration, json: mountJson };

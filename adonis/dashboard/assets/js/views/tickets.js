// ============================================================
// SERVER TAB: TICKETS  (#/guilds/<id>/tickets)
// ============================================================
// Dashboard twin of /ticket config, /ticket category and /ticket panel,
// plus the server's open tickets (with Close) and recent history.
// Every write returns the full ticket overview; each section re-renders
// on its own, so saving one never discards unsaved edits in another.
// ============================================================

import { api } from '../api.js';
import {
    $, $$, html, raw, render, fmtNum, fmtDate, timeAgo, toast, toastError, withBusy, confirmDialog,
    spinner, emptyState, errorState
} from '../ui.js';
import { channelOptions, sameIds, applyDataStyles, userCell } from './pickers.js';

const DEFAULT_PANEL_TITLE = '🎫 Support Tickets';
const DEFAULT_PANEL_TEXT = 'Need help? Pick a category below and a private ticket channel will be opened for you and our staff.';
const DEFAULT_COLOR = '#5865f2';
const HEX = /^#[0-9a-f]{6}$/i;
const PLACEHOLDERS = '{user} {username} {category} {server} {ticket}';

/** Native colour picker + text field ('' = default colour). */
const colorField = (id, value, label) => html`<div class="input-group input-group-sm">
    <input type="color" class="form-control form-control-color" data-color-pick="${id}" value="${HEX.test(value) ? value : DEFAULT_COLOR}" aria-label="${label} picker">
    <input type="text" class="form-control" id="${id}" value="${value || ''}" placeholder="Default" maxlength="7" aria-label="${label} (hex, empty for default)">
</div>`;

function wireColorFields(root) {
    $$('[data-color-pick]', root).forEach(pick => {
        const text = $(`#${pick.dataset.colorPick}`, root);
        pick.addEventListener('input', () => { text.value = pick.value; text.dispatchEvent(new Event('input', { bubbles: true })); });
        text.addEventListener('input', () => { if (HEX.test(text.value.trim())) pick.value = text.value.trim(); });
    });
}

function checkColor(value, label) {
    if (value && !HEX.test(value)) throw new Error(`${label} must be a hex colour like #5865f2, or empty for the default.`);
}

export async function mountTickets(el, guildId, { detail }) {
    render(el, spinner('Loading tickets…'));

    const postable = detail.channels.filter(c => c.type !== 'forum');
    const discordCategories = detail.categories || [];
    let data;
    let editing = null;      // null | 'new' | categoryId
    let history = null;      // array once loaded
    let destroyed = false;
    const timers = new Set();

    try {
        data = await api.get(`/guilds/${guildId}/tickets`);
    } catch (err) {
        render(el, errorState(err, 'tk-retry'));
        $('#tk-retry', el)?.addEventListener('click', () => mountTickets(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    render(el, html`
        <div id="tk-warn"></div>
        <div class="row g-3">
            <div class="col-xl-5"><div id="tk-settings" class="h-100"></div></div>
            <div class="col-xl-7"><div id="tk-panel" class="h-100"></div></div>
        </div>
        <div id="tk-cats" class="mt-3"></div>
        <div id="tk-open" class="mt-3"></div>
        <div id="tk-history" class="mt-3"></div>`);

    // ============================================================
    // WARNINGS
    // ============================================================
    function drawWarn() {
        const notes = [];
        if (data.missingPermissions.length) notes.push(html`Adonis can’t create ticket channels until it has <strong>${data.missingPermissions.join(', ')}</strong> in this server (and on the Discord categories tickets are created in).`);
        if (data.config.dmRelay && !data.categories.length) notes.push('DM tickets are on, but there are no categories yet, so members aren’t offered a ticket.');
        if (!data.config.logChannelExists) notes.push('The log channel was deleted. Transcripts only go to members until you pick a new one.');
        render($('#tk-warn', el), notes.length ? html`<div class="alert alert-warning d-flex gap-2 align-items-start" role="status">
            <i class="bi bi-exclamation-triangle-fill mt-1"></i><div>${notes.map((n, i) => html`${i ? raw('<br>') : ''}${n}`)}</div></div>` : '');
    }

    // ============================================================
    // SETTINGS
    // ============================================================
    function drawSettings() {
        const c = data.config;
        const host = $('#tk-settings', el);
        render(host, html`
            <form class="adn-card h-100" id="tk-set-form" novalidate aria-labelledby="tk-set-h">
                <div class="adn-card-head"><h2 id="tk-set-h"><i class="bi bi-gear me-1"></i>Ticket settings</h2><span class="small text-body-secondary ms-auto">Same as <code>/ticket config</code></span></div>
                <div class="adn-card-body">
                    <label class="form-label small" for="tk-log">Log channel</label>
                    <select class="form-select form-select-sm" id="tk-log">${channelOptions(postable, c.logChannelId, { none: '— No log channel —' })}</select>
                    <div class="form-text mb-3">Transcripts and close summaries go here. Adonis needs View Channel, Send Messages, Embed Links and Attach Files.</div>
                    <label class="form-label small" for="tk-max">Open tickets per member</label>
                    <input type="number" class="form-control form-control-sm adn-w-110 mb-3" id="tk-max" min="1" max="${data.limits.maxOpenPerUser}" step="1" value="${c.maxOpenPerUser}">
                    <div class="form-check form-switch mb-3">
                        <input class="form-check-input" type="checkbox" role="switch" id="tk-dm" ${c.dmRelay ? raw('checked') : ''}>
                        <label class="form-check-label" for="tk-dm">DM tickets<span class="d-block small text-body-secondary">Members can open a ticket by messaging Adonis. Their DMs are forwarded to a staff-only channel and staff replies go back by DM. Start a staff message with <code>//</code> to keep it internal.</span></label>
                    </div>
                    <button type="submit" class="btn btn-adn btn-sm" id="tk-set-save" data-busy-text="Saving…" disabled><i class="bi bi-check2 me-1"></i>Save settings</button>
                </div>
            </form>`);

        const form = $('#tk-set-form', el);
        const sync = () => { $('#tk-set-save', el).disabled = !Object.keys(settingsDiff()).length; };
        form.addEventListener('input', sync);
        form.addEventListener('change', sync);
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const patch = settingsDiff();
            if (!Object.keys(patch).length) return;
            if (!Number.isInteger(patch.maxOpenPerUser ?? 1) || (patch.maxOpenPerUser ?? 1) < 1 || (patch.maxOpenPerUser ?? 1) > data.limits.maxOpenPerUser) {
                return toast(`Open tickets per member must be 1–${data.limits.maxOpenPerUser}.`, 'warning');
            }
            await withBusy(e.submitter, async () => {
                try {
                    data = await api.patch(`/guilds/${guildId}/tickets/config`, patch);
                    toast('Ticket settings saved.', 'success');
                    drawSettings();
                    drawWarn();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
    }

    function settingsDiff() {
        if (!$('#tk-set-form', el)) return {};
        const c = data.config;
        const p = {};
        const log = $('#tk-log', el).value;
        if (log !== c.logChannelId) p.logChannelId = log;
        const max = Number($('#tk-max', el).value);
        if (max !== c.maxOpenPerUser) p.maxOpenPerUser = max;
        const dm = $('#tk-dm', el).checked;
        if (dm !== c.dmRelay) p.dmRelay = dm;
        return p;
    }

    // ============================================================
    // PANEL
    // ============================================================
    function drawPanel() {
        const p = data.panel;
        const none = !data.categories.length;
        const host = $('#tk-panel', el);
        render(host, html`
            <form class="adn-card h-100" id="tk-panel-form" novalidate aria-labelledby="tk-pn-h">
                <div class="adn-card-head"><h2 id="tk-pn-h"><i class="bi bi-window-stack me-1"></i>Ticket panel</h2>
                    ${p.live
                        ? html`<span class="adn-badge is-ok ms-auto"><i class="bi bi-broadcast"></i>Live in #${p.channelName || 'deleted-channel'}</span>${p.url ? html`<a class="btn btn-sm btn-outline-secondary" href="${p.url}" target="_blank" rel="noopener"><i class="bi bi-box-arrow-up-right me-1"></i>Open</a>` : ''}`
                        : html`<span class="adn-badge ms-auto">Not sent</span>`}
                </div>
                <div class="adn-card-body">
                    <div class="row g-2">
                        <div class="col-md-6">
                            <label class="form-label small" for="tk-pn-ch">Channel</label>
                            <select class="form-select form-select-sm" id="tk-pn-ch">${channelOptions(postable, p.channelId, { none: 'Choose a channel…' })}</select>
                        </div>
                        <div class="col-md-6">
                            <label class="form-label small" for="tk-pn-color">Colour</label>
                            ${colorField('tk-pn-color', p.color, 'Panel colour')}
                        </div>
                        <div class="col-12">
                            <label class="form-label small" for="tk-pn-title">Title</label>
                            <input class="form-control form-control-sm" id="tk-pn-title" maxlength="${data.limits.panelTitleMax}" value="${p.title}" placeholder="${DEFAULT_PANEL_TITLE}">
                        </div>
                        <div class="col-12">
                            <label class="form-label small" for="tk-pn-desc">Text</label>
                            <textarea class="form-control form-control-sm" id="tk-pn-desc" rows="3" maxlength="${data.limits.panelDescriptionMax}" placeholder="${DEFAULT_PANEL_TEXT}">${p.description}</textarea>
                        </div>
                        <div class="col-12">
                            <fieldset class="d-flex flex-wrap gap-3">
                                <legend class="form-label small mb-1 w-100">Members pick a category with</legend>
                                <div class="form-check mb-0"><input class="form-check-input" type="radio" name="tk-pn-style" id="tk-pn-select" value="select" ${p.style !== 'buttons' ? raw('checked') : ''}><label class="form-check-label" for="tk-pn-select">A select menu</label></div>
                                <div class="form-check mb-0"><input class="form-check-input" type="radio" name="tk-pn-style" id="tk-pn-buttons" value="buttons" ${p.style === 'buttons' ? raw('checked') : ''}><label class="form-check-label" for="tk-pn-buttons">One button per category</label></div>
                            </fieldset>
                        </div>
                    </div>
                    <div class="d-flex flex-wrap gap-2 mt-3">
                        <button type="submit" class="btn btn-adn btn-sm" id="tk-pn-send" data-busy-text="Sending…" ${none ? raw('disabled') : ''}><i class="bi bi-send-fill me-1"></i><span id="tk-pn-send-label">Send panel</span></button>
                        ${p.live ? html`<button type="button" class="btn btn-outline-danger btn-sm" id="tk-pn-remove" data-busy-text="Removing…"><i class="bi bi-trash me-1"></i>Remove panel</button>` : ''}
                    </div>
                    <div class="form-text">${none ? 'Add at least one category below before sending the panel.' : 'Sending to the panel’s current channel updates it in place. Sending to another channel moves it. The panel also refreshes by itself when categories change.'}</div>
                </div>
            </form>`);
        wireColorFields(host);

        const sendLabel = () => {
            const ch = $('#tk-pn-ch', el).value;
            $('#tk-pn-send-label', el).textContent = p.live && ch === p.channelId ? 'Update panel' : p.live && ch ? 'Move panel here' : 'Send panel';
        };
        $('#tk-pn-ch', el).addEventListener('change', sendLabel);
        sendLabel();

        $('#tk-panel-form', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const body = {
                channelId: $('#tk-pn-ch', el).value,
                title: $('#tk-pn-title', el).value.trim(),
                description: $('#tk-pn-desc', el).value.trim(),
                color: $('#tk-pn-color', el).value.trim(),
                style: $('input[name="tk-pn-style"]:checked', el)?.value || 'select'
            };
            if (!body.channelId) return toast('Choose a channel for the panel.', 'warning');
            try { checkColor(body.color, 'Colour'); } catch (err) { return toast(err.message, 'warning'); }
            await withBusy(e.submitter, async () => {
                try {
                    const res = await api.post(`/guilds/${guildId}/tickets/panel`, body);
                    data = res;
                    toast(res.updated ? 'Panel updated.' : 'Panel sent.', 'success');
                    drawPanel();
                } catch (err) { toastError(err, 'Panel not sent'); }
            });
        });

        $('#tk-pn-remove', el)?.addEventListener('click', async (e) => {
            if (!(await confirmDialog({ title: 'Remove the ticket panel?', body: 'The panel message is deleted, so members can no longer open tickets from it. Open tickets are not affected.', confirmText: 'Remove', danger: true }))) return;
            await withBusy(e.currentTarget, async () => {
                try {
                    data = await api.del(`/guilds/${guildId}/tickets/panel`);
                    toast('Panel removed.', 'success');
                    drawPanel();
                } catch (err) { toastError(err); }
            });
        });
    }

    // ============================================================
    // CATEGORIES
    // ============================================================
    /** 🎫 as text; <:name:id> as its CDN image. */
    function emojiView(emoji) {
        const custom = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(emoji || '');
        if (custom) return html`<img class="adn-emoji" src="https://cdn.discordapp.com/emojis/${custom[3]}.${custom[1] ? 'gif' : 'png'}?size=32" alt=":${custom[2]}:" title=":${custom[2]}:"> `;
        return emoji ? `${emoji} ` : '';
    }

    function categoryTile(c) {
        return html`<div class="col-lg-6"><div class="adn-ticket-cat h-100 ${editing === c.id ? 'is-editing' : ''}" data-cat-color="${c.color || DEFAULT_COLOR}" data-cat="${c.id}">
            <div class="d-flex align-items-start gap-2">
                <div class="flex-grow-1">
                    <div class="fw-semibold">${emojiView(c.emoji)}${c.name}</div>
                    <div class="small text-body-secondary">${c.description || 'No description'}</div>
                </div>
                <button type="button" class="btn btn-sm btn-outline-secondary" data-cat-edit title="Edit" aria-label="Edit ${c.name}"><i class="bi bi-pencil"></i></button>
                <button type="button" class="btn btn-sm btn-outline-danger" data-cat-remove title="Delete" aria-label="Delete ${c.name}"><i class="bi bi-trash"></i></button>
            </div>
            <div class="small mt-2"><i class="bi bi-folder2 me-1 text-body-secondary"></i>${c.target ? (c.target.exists ? c.target.name : html`<span class="text-danger">deleted category</span>`) : 'Top level (no category)'}</div>
            <div class="small mt-1"><i class="bi bi-people me-1 text-body-secondary"></i>${c.staffRoles.length
                ? c.staffRoles.map(r => html`<span class="me-2 text-nowrap"><span class="adn-role-dot" data-bg="${r.color}"></span>${r.name || html`<span class="text-danger">deleted role</span>`}</span>`)
                : 'Server managers only'}${c.staffRoles.length && !c.pingStaff ? html` <span class="adn-badge">no ping</span>` : ''}</div>
            ${c.welcomeMessage ? html`<div class="small text-body-secondary mt-1 text-truncate" title="${c.welcomeMessage}"><i class="bi bi-chat-left-text me-1"></i>${c.welcomeMessage}</div>` : ''}
        </div></div>`;
    }

    function categoryEditor(c) {
        const L = data.limits;
        const v = c || { name: '', emoji: '', description: '', targetCategoryId: '', staffRoleIds: [], welcomeTitle: '', welcomeMessage: '', color: '', pingStaff: true };
        return html`<form class="adn-card mb-3" id="tk-cat-form" novalidate aria-labelledby="tk-cat-form-h">
            <div class="adn-card-head"><h2 id="tk-cat-form-h">${c ? html`Edit “${c.name}”` : 'New category'}</h2></div>
            <div class="adn-card-body">
                <div class="row g-2">
                    <div class="col-md-5">
                        <label class="form-label small" for="tk-c-name">Name <span class="text-danger">*</span></label>
                        <input class="form-control form-control-sm" id="tk-c-name" maxlength="${L.nameMax}" value="${v.name}" required placeholder="Support">
                    </div>
                    <div class="col-md-2">
                        <label class="form-label small" for="tk-c-emoji">Emoji</label>
                        <input class="form-control form-control-sm" id="tk-c-emoji" maxlength="64" value="${v.emoji}" placeholder="🎫">
                    </div>
                    <div class="col-md-5">
                        <label class="form-label small" for="tk-c-color">Colour</label>
                        ${colorField('tk-c-color', v.color, 'Category colour')}
                    </div>
                    <div class="col-12">
                        <label class="form-label small" for="tk-c-desc">Description</label>
                        <input class="form-control form-control-sm" id="tk-c-desc" maxlength="${L.descriptionMax}" value="${v.description}" placeholder="Questions, help and anything else">
                    </div>
                    <div class="col-md-6">
                        <label class="form-label small" for="tk-c-target">Create ticket channels in</label>
                        <select class="form-select form-select-sm" id="tk-c-target">
                            <option value="">Top level (no category)</option>
                            ${v.targetCategoryId && !discordCategories.some(x => x.id === v.targetCategoryId) ? html`<option value="${v.targetCategoryId}" selected>Deleted category (${v.targetCategoryId})</option>` : ''}
                            ${discordCategories.map(x => html`<option value="${x.id}" ${x.id === v.targetCategoryId ? raw('selected') : ''}>📁 ${x.name} (${x.childCount}/50)</option>`)}
                        </select>
                        <div class="form-text">If the category is full or deleted, the channel is created at the top level.</div>
                    </div>
                    <div class="col-md-6">
                        <div class="form-label small mb-1" id="tk-c-staff-l">Staff roles <span class="text-body-secondary">(up to ${L.maxStaffRoles})</span></div>
                        <div class="border rounded p-2 adn-max-h-260 overflow-auto" role="group" aria-labelledby="tk-c-staff-l">
                            ${detail.roles.map(r => html`<div class="form-check mb-0">
                                <input class="form-check-input" type="checkbox" name="tk-c-staff" id="tk-c-staff-${r.id}" value="${r.id}" ${v.staffRoleIds.includes(r.id) ? raw('checked') : ''}>
                                <label class="form-check-label small" for="tk-c-staff-${r.id}"><span class="adn-role-dot" data-bg="${r.color}"></span>${r.name}</label>
                            </div>`)}
                        </div>
                        <div class="form-check form-switch mt-2">
                            <input class="form-check-input" type="checkbox" role="switch" id="tk-c-ping" ${v.pingStaff ? raw('checked') : ''}>
                            <label class="form-check-label small" for="tk-c-ping">Ping staff roles when a ticket opens</label>
                        </div>
                    </div>
                    <div class="col-12">
                        <label class="form-label small" for="tk-c-wtitle">Welcome title</label>
                        <input class="form-control form-control-sm" id="tk-c-wtitle" maxlength="${L.welcomeTitleMax}" value="${v.welcomeTitle}" placeholder="Ticket #{ticket}: {category}">
                    </div>
                    <div class="col-12">
                        <label class="form-label small" for="tk-c-wmsg">Welcome message</label>
                        <textarea class="form-control form-control-sm" id="tk-c-wmsg" rows="3" maxlength="${L.welcomeMax}" placeholder="Hi {user}, thanks for opening a {category} ticket. Describe what you need and a staff member will be with you shortly.">${v.welcomeMessage}</textarea>
                        <div class="form-text">Placeholders: <code>${PLACEHOLDERS}</code>. Leave empty for the default text.</div>
                    </div>
                </div>
                <div class="d-flex gap-2 mt-3">
                    <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="tk-c-cancel">Cancel</button>
                    <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>${c ? 'Save category' : 'Add category'}</button>
                </div>
            </div>
        </form>`;
    }

    function readCategoryForm() {
        return {
            name: $('#tk-c-name', el).value.trim(),
            emoji: $('#tk-c-emoji', el).value.trim(),
            description: $('#tk-c-desc', el).value.trim(),
            targetCategoryId: $('#tk-c-target', el).value,
            staffRoleIds: $$('input[name="tk-c-staff"]:checked', el).map(x => x.value),
            welcomeTitle: $('#tk-c-wtitle', el).value.trim(),
            welcomeMessage: $('#tk-c-wmsg', el).value.trim(),
            color: $('#tk-c-color', el).value.trim().toLowerCase(),
            pingStaff: $('#tk-c-ping', el).checked
        };
    }

    /** New category: every filled field. Existing one: only what changed. */
    function categoryBody(original) {
        const cur = readCategoryForm();
        const TEXT = ['name', 'emoji', 'description', 'targetCategoryId', 'welcomeTitle', 'welcomeMessage', 'color'];
        if (!original) {
            const body = { name: cur.name, pingStaff: cur.pingStaff };
            for (const k of TEXT) if (k !== 'name' && cur[k]) body[k] = cur[k];
            if (cur.staffRoleIds.length) body.staffRoleIds = cur.staffRoleIds;
            return body;
        }
        const p = {};
        for (const k of TEXT) if (cur[k] !== (original[k] || '')) p[k] = cur[k];
        if (!sameIds(cur.staffRoleIds, original.staffRoleIds)) p.staffRoleIds = cur.staffRoleIds;
        if (cur.pingStaff !== original.pingStaff) p.pingStaff = cur.pingStaff;
        return p;
    }

    const editingCategory = () => (editing && editing !== 'new' ? data.categories.find(c => c.id === editing) : null);

    function editorDirty() {
        if (!editing || !$('#tk-cat-form', el)) return false;
        const original = editingCategory();
        const body = categoryBody(original);
        return original ? Object.keys(body).length > 0 : Boolean(body.name || Object.keys(body).length > 2);
    }

    function drawCats() {
        const max = data.limits.maxCategories;
        const full = data.categories.length >= max;
        const original = editingCategory();
        if (editing && editing !== 'new' && !original) editing = null; // deleted meanwhile
        const host = $('#tk-cats', el);
        render(host, html`
            <section class="adn-card" aria-labelledby="tk-cats-h">
                <div class="adn-card-head"><h2 id="tk-cats-h"><i class="bi bi-tags me-1"></i>Categories</h2>
                    <span class="adn-badge">${data.categories.length}/${max}</span>
                    <span class="small text-body-secondary">Same as <code>/ticket category</code></span>
                    <button type="button" class="btn btn-sm btn-adn ms-auto" id="tk-cat-new" ${full || editing ? raw('disabled') : ''} title="${full ? `A server can have at most ${max} categories` : ''}"><i class="bi bi-plus-lg me-1"></i>Add category</button>
                </div>
                <div class="adn-card-body">
                    ${editing ? categoryEditor(original) : ''}
                    ${data.categories.length
                        ? html`<div class="row g-2" id="tk-cat-list">${data.categories.map(categoryTile)}</div>`
                        : editing ? '' : emptyState('tags', 'No categories yet. Each category is a button or menu option on the panel, with its own staff roles.')}
                </div>
            </section>`);
        applyDataStyles(host);
        wireColorFields(host);

        $('#tk-cat-new', el).addEventListener('click', () => { editing = 'new'; drawCats(); $('#tk-c-name', el)?.focus(); });
        $('#tk-cat-list', el)?.addEventListener('click', async (e) => {
            const tile = e.target.closest('[data-cat]');
            if (!tile) return;
            const cat = data.categories.find(c => c.id === tile.dataset.cat);
            if (e.target.closest('[data-cat-edit]')) {
                if (editorDirty() && !(await confirmDialog({ title: 'Discard category edits?', body: 'You have unsaved changes in the open editor.', confirmText: 'Discard', danger: true }))) return;
                editing = cat.id;
                drawCats();
                $('#tk-cat-form', el)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            if (e.target.closest('[data-cat-remove]')) {
                const open = data.open.filter(t => t.categoryId === cat.id).length;
                if (!(await confirmDialog({
                    title: `Delete “${cat.name}”?`,
                    body: html`<p class="mb-1">It disappears from the panel. This can’t be undone.</p>${open ? html`<p class="mb-0 small text-body-secondary">${open} open ticket(s) from it stay open; afterwards only server managers and their owners can close them.</p>` : ''}`,
                    confirmText: 'Delete', danger: true
                }))) return;
                try {
                    const before = panelState();
                    data = await api.del(`/guilds/${guildId}/tickets/categories/${cat.id}`);
                    if (editing === cat.id) editing = null;
                    toast(`Deleted “${cat.name}”.${data.panelRefreshed ? ' The panel was refreshed.' : ''}`, 'success');
                    afterCategoryChange(before);
                } catch (err) { toastError(err); }
            }
        });

        const form = $('#tk-cat-form', el);
        if (!form) return;
        $('#tk-c-cancel', el).addEventListener('click', async () => {
            if (editorDirty() && !(await confirmDialog({ title: 'Discard category edits?', body: 'Your changes to this category are not saved.', confirmText: 'Discard', danger: true }))) return;
            editing = null;
            drawCats();
        });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const body = categoryBody(original);
            if (!original && !body.name) return toast('Give the category a name.', 'warning');
            if (original && 'name' in body && !body.name) return toast('The name can’t be empty.', 'warning');
            if ((body.staffRoleIds?.length || 0) > data.limits.maxStaffRoles) return toast(`At most ${data.limits.maxStaffRoles} staff roles per category.`, 'warning');
            try { checkColor(body.color, 'Colour'); } catch (err) { return toast(err.message, 'warning'); }
            if (original && !Object.keys(body).length) { editing = null; drawCats(); return; }
            await withBusy(e.submitter, async () => {
                try {
                    const before = panelState();
                    data = original
                        ? await api.patch(`/guilds/${guildId}/tickets/categories/${original.id}`, body)
                        : await api.post(`/guilds/${guildId}/tickets/categories`, body);
                    toast(`${original ? 'Saved' : 'Added'} “${body.name || original.name}”.${data.panelRefreshed ? ' The panel was refreshed.' : ''}`, 'success');
                    editing = null;
                    afterCategoryChange(before);
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
    }

    const panelState = () => ({ hasCategories: data.categories.length > 0, live: data.panel.live });

    /**
     * Categories changed: redraw them. The panel card is redrawn (losing unsaved panel edits)
     * only when it must be: categories went from none to some or back, or the panel stopped being live.
     */
    function afterCategoryChange(before) {
        drawCats();
        drawWarn();
        const after = panelState();
        if (before.hasCategories !== after.hasCategories || before.live !== after.live) drawPanel();
    }

    // ============================================================
    // OPEN TICKETS
    // ============================================================
    function drawOpen() {
        const host = $('#tk-open', el);
        render(host, html`
            <section class="adn-card" aria-labelledby="tk-open-h">
                <div class="adn-card-head"><h2 id="tk-open-h"><i class="bi bi-ticket-perforated me-1"></i>Open tickets</h2><span class="adn-badge">${data.open.length}</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="tk-open-refresh" aria-label="Refresh open tickets" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                ${data.open.length ? html`<div class="table-responsive"><table class="table adn-table">
                    <thead><tr><th class="num">#</th><th>Member</th><th>Category</th><th>Claimed by</th><th>Opened</th><th></th></tr></thead>
                    <tbody id="tk-open-body">${data.open.map(t => html`<tr data-channel="${t.channelId}">
                        <td class="num fw-semibold">${t.number}</td>
                        <td>${userCell(t.userId, t.user)}</td>
                        <td>${t.categoryName} <span class="adn-badge ${t.source === 'dm' ? 'is-accent' : ''}">${t.source === 'dm' ? 'DM' : 'Panel'}</span>
                            <div class="adn-id">#${t.channelName || 'deleted-channel'}</div></td>
                        <td class="small">${t.claimedBy ? (t.claimer?.name || t.claimedBy) : html`<span class="text-body-secondary">Unclaimed</span>`}</td>
                        <td class="small text-nowrap" title="${fmtDate(t.createdAt)}">${timeAgo(t.createdAt)}</td>
                        <td class="text-end text-nowrap">
                            <a class="btn btn-sm btn-outline-secondary" href="${t.url}" target="_blank" rel="noopener" title="Open in Discord" aria-label="Open ticket ${t.number} in Discord"><i class="bi bi-box-arrow-up-right"></i></a>
                            ${t.status === 'closing'
                                ? html`<span class="adn-badge is-warn">Closing…</span>`
                                : html`<button type="button" class="btn btn-sm btn-outline-danger" data-close data-busy-text="…"><i class="bi bi-lock me-1"></i>Close</button>`}
                        </td></tr>`)}</tbody></table></div>`
                    : emptyState('ticket-perforated', 'No open tickets right now.')}
            </section>`);

        $('#tk-open-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, reloadOverview));
        $('#tk-open-body', el)?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-close]');
            if (!btn) return;
            const ticket = data.open.find(t => t.channelId === btn.closest('tr').dataset.channel);
            const ok = await confirmDialog({
                title: `Close ticket #${ticket.number}?`,
                body: html`<p class="small">Adonis posts the transcript to the log channel, sends the member a copy, then deletes <strong>#${ticket.channelName || 'the channel'}</strong>.</p>
                    <label class="form-label small" for="tk-close-reason">Reason (optional, shown in the transcript summary)</label>
                    <textarea class="form-control form-control-sm" id="tk-close-reason" rows="2" maxlength="${data.limits.reasonMax}"></textarea>`,
                confirmText: 'Close ticket', danger: true
            });
            if (!ok) return;
            const reason = (document.getElementById('tk-close-reason')?.value || '').trim();
            await withBusy(btn, async () => {
                try {
                    await api.post(`/guilds/${guildId}/tickets/open/${ticket.channelId}/close`, reason ? { reason } : {});
                    ticket.status = 'closing';
                    toast(`Closing ticket #${ticket.number}. The transcript is being saved.`, 'success');
                    drawOpen();
                    // The close finishes a few seconds later (transcript, then the channel is deleted).
                    const t = setTimeout(() => { timers.delete(t); if (!destroyed) { reloadOverview(); loadHistory(); } }, 9000);
                    timers.add(t);
                } catch (err) { toastError(err, 'Not closed'); }
            });
        });
    }

    async function reloadOverview() {
        try {
            data = await api.get(`/guilds/${guildId}/tickets`);
            if (destroyed) return;
            drawOpen();
            drawWarn();
        } catch (err) { toastError(err); }
    }

    // ============================================================
    // HISTORY
    // ============================================================
    function drawHistory(state) {
        const host = $('#tk-history', el);
        render(host, html`
            <section class="adn-card" aria-labelledby="tk-hist-h">
                <div class="adn-card-head"><h2 id="tk-hist-h"><i class="bi bi-clock-history me-1"></i>Recently closed</h2><span class="small text-body-secondary">Last 25, without message content</span>
                    <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="tk-hist-refresh" aria-label="Refresh history" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                ${state === 'loading' ? spinner('Loading history…')
                    : state instanceof Error ? errorState(state)
                    : !history.length ? emptyState('clock-history', 'No closed tickets yet.')
                    : html`<div class="table-responsive"><table class="table adn-table align-top">
                        <thead><tr><th class="num">#</th><th>Member</th><th>Category</th><th>Closed by</th><th>Reason</th><th class="num">Messages</th><th>Closed</th></tr></thead>
                        <tbody>${history.map(h => html`<tr>
                            <td class="num fw-semibold">${h.number}</td>
                            <td>${userCell(h.userId, h.user)}</td>
                            <td>${h.categoryName} <span class="adn-badge ${h.source === 'dm' ? 'is-accent' : ''}">${h.source === 'dm' ? 'DM' : 'Panel'}</span>
                                ${h.outcome === 'channel_deleted' ? html`<div><span class="adn-badge is-warn">channel deleted</span></div>` : ''}</td>
                            <td class="small">${h.closedBy ? (h.closer?.name || h.closedBy) : html`<span class="text-body-secondary">—</span>`}</td>
                            <td class="small">${h.reason || html`<span class="text-body-secondary">—</span>`}</td>
                            <td class="num">${h.messageCount === null ? '—' : fmtNum(h.messageCount)}</td>
                            <td class="small text-nowrap" title="${fmtDate(h.closedAt)}">${timeAgo(h.closedAt)}</td>
                        </tr>`)}</tbody></table></div>`}
            </section>`);
        $('#tk-hist-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, loadHistory));
    }

    async function loadHistory() {
        if (!history) drawHistory('loading');
        try {
            const next = await api.get(`/guilds/${guildId}/tickets/history?limit=25`);
            if (destroyed) return;
            history = next;
            drawHistory();
        } catch (err) {
            if (!destroyed) drawHistory(err);
        }
    }

    drawWarn();
    drawSettings();
    drawPanel();
    drawCats();
    drawOpen();
    loadHistory();

    return {
        isDirty: () => Object.keys(settingsDiff()).length > 0 || editorDirty(),
        destroy: () => { destroyed = true; timers.forEach(clearTimeout); }
    };
}

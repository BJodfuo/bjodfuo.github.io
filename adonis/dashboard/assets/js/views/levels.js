// ============================================================
// SERVER TAB: LEVELS  (#/guilds/<id>/levels)
// ============================================================
// Dashboard twin of /levelconfig, /levels and /rank:
//   • settings: on/off, level-up messages and their look, role stacking, no-XP channels
//     (one PATCH with only what changed, behind a save bar)
//   • reward roles and member XP, saved instantly
//   • the server leaderboard (top 100)
// Each section renders into its own host, so saving a reward never
// throws away unsaved edits in the settings form.
// ============================================================

import { api } from '../api.js';
import {
    $, html, raw, render, fmtNum, toast, toastError, withBusy, confirmDialog,
    spinner, emptyState, errorState, bindTableFilter
} from '../ui.js';
import { channelOptions, roleOptions, mountChannelList, sameIds, applyDataStyles, userCell, colorField, wireColorFields, checkColor } from './pickers.js';

const ANNOUNCE = [
    ['current', 'Where they level up', 'Posted in the channel the member was chatting in.'],
    ['channel', 'In one channel', 'Every level-up goes to the channel you pick.'],
    ['off', 'Don’t announce', 'Levels and rewards still work, silently.']
];
const THUMBNAILS = [['avatar', 'The member’s avatar'], ['server', 'The server icon'], ['none', 'No picture'], ['url', 'Another image…']];
const EMBED_FIELDS = ['title', 'description', 'color', 'footer', 'thumbnail'];
const hexColor = (n) => (Number.isInteger(n) ? `#${n.toString(16).padStart(6, '0')}` : '');
/** The saved embed as the form shows it ('' = default). */
const embedForm = (e) => ({
    title: e?.title || '', description: e?.description || '', color: hexColor(e?.color), footer: e?.footer || '', thumbnail: e?.thumbnail || 'avatar'
});
const isId = (s) => /^\d{17,20}$/.test(s);
const pct = (m) => (m.needed ? Math.floor((m.intoLevel / m.needed) * 100) : 0);

export async function mountLevels(el, guildId, { detail }) {
    render(el, spinner('Loading levels…'));

    const postable = detail.channels.filter(c => c.type !== 'forum');
    const switchable = [...detail.channels, ...(detail.voiceChannels || [])];
    const switchableIds = new Set(switchable.map(c => c.id));
    const botTop = detail.botHighestRolePosition;

    let cfg;            // config view from the API
    let rules;          // XP rules (per message, cooldown, aura)
    let ignored = [];   // draft of the no-XP channel list
    let ignoredList = null;
    let destroyed = false;

    try {
        ({ config: cfg, rules } = await api.get(`/guilds/${guildId}/levels`));
    } catch (err) {
        render(el, errorState(err, 'lv-retry'));
        $('#lv-retry', el)?.addEventListener('click', () => mountLevels(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    render(el, html`
        <div id="lv-settings"></div>
        <div class="row g-3 mt-0">
            <div class="col-xl-6"><div id="lv-rewards" class="h-100"></div></div>
            <div class="col-xl-6"><div id="lv-member" class="h-100"></div></div>
        </div>
        <div id="lv-board" class="mt-3"></div>`);

    // ============================================================
    // SETTINGS (save bar)
    // ============================================================
    function drawSettings() {
        ignored = [...cfg.ignored];
        const host = $('#lv-settings', el);
        render(host, html`
            <form id="lv-form" novalidate>
            <div class="row g-3">
                <div class="col-xl-6">
                    <section class="adn-card h-100" aria-labelledby="lv-set-h">
                        <div class="adn-card-head"><h2 id="lv-set-h"><i class="bi bi-trophy me-1"></i>Levels</h2><span class="small text-body-secondary ms-auto">Same as <code>/levelconfig</code></span></div>
                        <div class="adn-card-body">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <div><div class="fw-semibold">XP and levels</div>
                                    <div class="small text-body-secondary">Members earn ${rules.xpPerMessage.min}–${rules.xpPerMessage.max} XP for a message, at most once every ${rules.cooldownSeconds} seconds. Reaching a level pays ${rules.auraAtLevel1}–${rules.auraMax} aura.</div></div>
                                <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" name="enabled" aria-label="XP and levels" ${cfg.enabled ? raw('checked') : ''}></div>
                            </div>
                            <fieldset class="mb-3">
                                <legend class="fs-6 fw-semibold mb-2">Level-up messages</legend>
                                ${ANNOUNCE.map(([id, label, help]) => html`<div class="form-check mb-1">
                                    <input class="form-check-input" type="radio" name="announce.mode" id="lv-ann-${id}" value="${id}" ${cfg.announce.mode === id ? raw('checked') : ''}>
                                    <label class="form-check-label" for="lv-ann-${id}"><span class="fw-semibold">${label}</span><span class="d-block small text-body-secondary">${help}</span></label>
                                    ${id === 'channel' ? html`<div id="lv-ann-ch-wrap" class="mt-1 mb-2" ${cfg.announce.mode === 'channel' ? '' : raw('hidden')}>
                                        <label class="visually-hidden" for="lv-ann-ch">Level-up channel</label>
                                        <select class="form-select form-select-sm" id="lv-ann-ch" name="announce.channelId">${channelOptions(postable, cfg.announce.channelId, { none: 'Choose a channel…' })}</select>
                                    </div>` : ''}
                                </div>`)}
                            </fieldset>
                            <div class="form-check form-switch">
                                <input class="form-check-input" type="checkbox" role="switch" id="lv-stack" name="stackRoles" ${cfg.stackRoles ? raw('checked') : ''}>
                                <label class="form-check-label" for="lv-stack">Keep earlier reward roles<span class="d-block small text-body-secondary">Off: members keep only their highest reward role, and lower ones are removed when they level up.</span></label>
                            </div>
                        </div>
                    </section>
                </div>
                <div class="col-xl-6">
                    <section class="adn-card h-100" aria-labelledby="lv-ign-h">
                        <div class="adn-card-head"><h2 id="lv-ign-h"><i class="bi bi-slash-circle me-1"></i>No-XP channels</h2></div>
                        <div class="adn-card-body">
                            <p class="small text-body-secondary">Messages sent in these channels earn no XP, for example spam, bot or counting channels. Threads inside them still earn XP.</p>
                            <div id="lv-ignored"></div>
                        </div>
                    </section>
                </div>
            </div>
            ${embedCard()}
            <div class="adn-card mt-3 p-3 d-flex align-items-center gap-2 position-sticky bottom-0 shadow" id="lv-savebar" hidden>
                <i class="bi bi-pencil-square text-warning"></i><span class="small">You have unsaved level settings.</span>
                <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="lv-discard">Discard</button>
                <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save changes</button>
            </div>
            </form>`);

        const form = $('#lv-form', el);
        ignoredList = mountChannelList($('#lv-ignored', el), {
            channels: switchable, value: ignored,
            onChange: () => { ignored = ignoredList.all(); refreshDirty(); }
        });
        wireColorFields(form);
        $('#lv-em-default', el).addEventListener('click', () => {
            for (const field of ['title', 'description', 'color', 'footer', 'url']) $(`#lv-em-${field}`, el).value = '';
            $('#lv-em-thumbnail', el).value = 'avatar';
            refreshDirty();
        });
        form.addEventListener('input', refreshDirty);
        form.addEventListener('change', refreshDirty);
        $('#lv-discard', el).addEventListener('click', drawSettings);
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            let patch;
            try { patch = diff(); } catch (err) { toastError(err); return; }
            if (!Object.keys(patch).length) return;
            await withBusy(e.submitter, async () => {
                try {
                    ({ config: cfg } = await api.patch(`/guilds/${guildId}/levels`, patch));
                    toast('Level settings saved.', 'success');
                    drawSettings();
                    drawRewards();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
        refreshDirty();
    }

    /** The look of the level-up message. Empty fields use the default, shown as placeholder text. */
    function embedCard() {
        const e = embedForm(cfg.embed);
        const { limits, defaults, placeholders } = rules.embed;
        const ownImage = !THUMBNAILS.some(([id]) => id === e.thumbnail);
        return html`<section class="adn-card mt-3" aria-labelledby="lv-em-h">
            <div class="adn-card-head"><h2 id="lv-em-h"><i class="bi bi-card-text me-1"></i>Level-up embed</h2>
                <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="lv-em-default"><i class="bi bi-arrow-counterclockwise me-1"></i>Use the default</button></div>
            <div class="adn-card-body">
                <p class="small text-body-secondary">Leave a field empty to keep the default. In the title, description and footer you can use ${placeholders.map(p => html`<code>${p}</code> `)}. <code>{user}</code> is the username; level-ups never ping anyone. Preview it in Discord with <code>/levelconfig embed</code>.</p>
                <div class="row g-3">
                    <div class="col-lg-7">
                        <label class="form-label small" for="lv-em-title">Title</label>
                        <input class="form-control form-control-sm mb-3" id="lv-em-title" maxlength="${limits.title}" placeholder="${defaults.title}" value="${e.title}">
                        <label class="form-label small" for="lv-em-description">Description</label>
                        <textarea class="form-control form-control-sm" id="lv-em-description" rows="4" maxlength="${limits.description}" placeholder="${defaults.description}">${e.description}</textarea>
                        <div class="form-text">With your own description, the progress and total XP fields are left out. Use <code>{xp}</code> to show the XP.</div>
                    </div>
                    <div class="col-lg-5">
                        <label class="form-label small" for="lv-em-color">Colour</label>
                        <div class="mb-3">${colorField('lv-em-color', e.color, 'Embed colour', hexColor(defaults.color))}</div>
                        <label class="form-label small" for="lv-em-thumbnail">Thumbnail</label>
                        <select class="form-select form-select-sm" id="lv-em-thumbnail">${THUMBNAILS.map(([id, label]) => html`<option value="${id}" ${id === (ownImage ? 'url' : e.thumbnail) ? raw('selected') : ''}>${label}</option>`)}</select>
                        <div class="mt-2" id="lv-em-url-wrap" ${ownImage ? '' : raw('hidden')}>
                            <label class="visually-hidden" for="lv-em-url">Image address</label>
                            <input type="url" class="form-control form-control-sm" id="lv-em-url" maxlength="${limits.thumbnail}" placeholder="https://…" value="${ownImage ? e.thumbnail : ''}">
                        </div>
                        <label class="form-label small mt-3" for="lv-em-footer">Footer</label>
                        <input class="form-control form-control-sm" id="lv-em-footer" maxlength="${limits.footer}" placeholder="None" value="${e.footer}">
                    </div>
                </div>
            </div>
        </section>`;
    }

    /** The embed form's values, in the shape of embedForm(). */
    function embedDraft() {
        const value = (field) => $(`#lv-em-${field}`, el).value.trim();
        const thumbnail = value('thumbnail') === 'url' ? value('url') : value('thumbnail');
        if (!thumbnail) throw new Error('Enter the image address for the thumbnail.');
        const draft = { title: value('title'), description: value('description'), color: value('color').toLowerCase(), footer: value('footer'), thumbnail };
        checkColor(draft.color, 'The embed colour');
        return draft;
    }

    /** Settings form → PATCH body with only what changed. */
    function diff() {
        const f = $('#lv-form', el);
        const p = {};
        if (f.elements.enabled.checked !== cfg.enabled) p.enabled = f.elements.enabled.checked;
        if (f.elements.stackRoles.checked !== cfg.stackRoles) p.stackRoles = f.elements.stackRoles.checked;
        const mode = f.querySelector('input[name="announce.mode"]:checked')?.value || 'current';
        const channelId = mode === 'channel' ? f.elements['announce.channelId'].value : '';
        if (mode === 'channel' && !channelId) throw new Error('Pick the channel for level-up messages.');
        const savedChannel = cfg.announce.mode === 'channel' ? cfg.announce.channelId : '';
        if (mode !== cfg.announce.mode || channelId !== savedChannel) p.announce = mode === 'channel' ? { mode, channelId } : { mode };
        const next = ignored.filter(id => switchableIds.has(id));
        if (!sameIds(next, cfg.ignored.filter(id => switchableIds.has(id)))) p.ignored = next;
        const embed = embedDraft();
        const saved = embedForm(cfg.embed);
        if (EMBED_FIELDS.some(field => embed[field] !== saved[field])) p.embed = embed; // all defaults = no custom embed
        return p;
    }

    function refreshDirty() {
        const f = $('#lv-form', el);
        if (!f) return false;
        let dirty = false;
        try { dirty = Object.keys(diff()).length > 0; } catch { dirty = true; }
        $('#lv-savebar', el).hidden = !dirty;
        $('#lv-em-url-wrap', el).hidden = $('#lv-em-thumbnail', el).value !== 'url';
        $('#lv-ann-ch-wrap', el).hidden = f.querySelector('input[name="announce.mode"]:checked')?.value !== 'channel';
        return dirty;
    }

    // ============================================================
    // REWARD ROLES (instant)
    // ============================================================
    function drawRewards() {
        const host = $('#lv-rewards', el);
        const full = cfg.rewards.length >= rules.maxRewards;
        const roleProblem = (r) => (r.managed ? 'managed' : botTop !== undefined && r.position >= botTop ? 'above Adonis' : '');
        render(host, html`
            <section class="adn-card h-100" aria-labelledby="lv-rw-h">
                <div class="adn-card-head"><h2 id="lv-rw-h"><i class="bi bi-award me-1"></i>Reward roles</h2><span class="adn-badge ms-auto">${cfg.rewards.length}/${rules.maxRewards}</span></div>
                ${cfg.rewards.length ? html`<div class="table-responsive"><table class="table adn-table">
                    <thead><tr><th class="num">Level</th><th>Role</th><th></th></tr></thead>
                    <tbody id="lv-rw-body">${cfg.rewards.map(rw => html`<tr data-level="${rw.level}">
                        <td class="num fw-semibold">${rw.level}</td>
                        <td><span class="adn-role-dot" data-bg="${rw.color}"></span>${rw.name || 'Deleted role'}
                            ${!rw.exists ? html` <span class="adn-badge is-bad">deleted</span>` : !rw.assignableByBot ? html` <span class="adn-badge is-warn" title="This role is above Adonis' highest role (or managed), so it can't be given.">Adonis can’t give it</span>` : ''}
                            <div class="adn-id">${rw.roleId}</div></td>
                        <td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger" data-rw-remove title="Remove reward" aria-label="Remove the level ${rw.level} reward"><i class="bi bi-trash"></i></button></td>
                    </tr>`)}</tbody></table></div>` : emptyState('award', 'No reward roles yet.')}
                <form class="adn-card-body border-top" id="lv-rw-add" novalidate>
                    <div class="row g-2 align-items-end">
                        <div class="col-sm-3">
                            <label class="form-label small" for="lv-rw-level">Level</label>
                            <input type="number" class="form-control form-control-sm" id="lv-rw-level" min="1" max="${rules.maxLevel}" step="1" placeholder="10" required ${full ? raw('disabled') : ''}>
                        </div>
                        <div class="col-sm-6">
                            <label class="form-label small" for="lv-rw-role">Role</label>
                            <select class="form-select form-select-sm" id="lv-rw-role" required ${full ? raw('disabled') : ''}>${roleOptions(detail.roles, '', { disabledIf: roleProblem })}</select>
                        </div>
                        <div class="col-sm-3"><button class="btn btn-adn btn-sm w-100" type="submit" data-busy-text="…" ${full ? raw('disabled') : ''}><i class="bi bi-plus-lg me-1"></i>Add</button></div>
                    </div>
                    <div class="form-text">${full ? `A server can have at most ${rules.maxRewards} rewards. Remove one to add another.` : 'Given on a member’s next level-up. Adonis needs Manage Roles, and the role must be below Adonis’ highest role and your own.'}</div>
                </form>
            </section>`);
        applyDataStyles(host);

        $('#lv-rw-body', el)?.addEventListener('click', async (e) => {
            const btn = e.target.closest('[data-rw-remove]');
            if (!btn) return;
            const level = btn.closest('tr').dataset.level;
            const reward = cfg.rewards.find(r => String(r.level) === level);
            if (!(await confirmDialog({ title: `Remove the level ${level} reward?`, body: `Members stop getting “${reward?.name || 'this role'}” at level ${level}. Members who already have it keep it.`, confirmText: 'Remove', danger: true }))) return;
            try {
                ({ config: cfg } = await api.del(`/guilds/${guildId}/levels/rewards/${level}`));
                toast('Reward removed.', 'success');
                drawRewards();
            } catch (err) { toastError(err); }
        });

        $('#lv-rw-add', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const level = Number($('#lv-rw-level', el).value);
            const roleId = $('#lv-rw-role', el).value;
            if (!Number.isInteger(level) || level < 1 || level > rules.maxLevel) return toast(`Level must be a whole number from 1 to ${rules.maxLevel}.`, 'warning');
            if (!roleId) return toast('Choose a role.', 'warning');
            const existing = cfg.rewards.find(r => r.level === level);
            if (existing && !(await confirmDialog({ title: `Replace the level ${level} reward?`, body: `Level ${level} currently gives “${existing.name || existing.roleId}”.`, confirmText: 'Replace' }))) return;
            await withBusy(e.submitter, async () => {
                try {
                    ({ config: cfg } = await api.put(`/guilds/${guildId}/levels/rewards/${level}`, { roleId }));
                    toast(`Level ${level} reward saved.`, 'success');
                    drawRewards();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
    }

    // ============================================================
    // MEMBER XP (look up + set)
    // ============================================================
    let member = null;

    function drawMember() {
        const host = $('#lv-member', el);
        render(host, html`
            <section class="adn-card h-100" aria-labelledby="lv-mb-h">
                <div class="adn-card-head"><h2 id="lv-mb-h"><i class="bi bi-person-badge me-1"></i>Member XP</h2><span class="small text-body-secondary ms-auto">Like <code>/rank</code> and <code>/levelconfig set-xp</code></span></div>
                <div class="adn-card-body">
                    <form class="input-group input-group-sm mb-3" id="lv-mb-find" novalidate>
                        <input class="form-control" id="lv-mb-user" placeholder="User ID" inputmode="numeric" maxlength="20" aria-label="User ID" value="${member?.userId || ''}">
                        <button class="btn btn-outline-secondary" type="submit" data-busy-text="…"><i class="bi bi-search me-1"></i>Look up</button>
                    </form>
                    ${member ? html`
                        <div class="mb-3">${userCell(member.userId, member)}</div>
                        <div class="adn-stat-inline mb-2">
                            <div><div class="k">Level</div><div class="v">${fmtNum(member.level)}</div></div>
                            <div><div class="k">Total XP</div><div class="v">${fmtNum(member.xp)}</div></div>
                            <div><div class="k">Rank</div><div class="v">${member.rank ? `#${fmtNum(member.rank)}` : '—'}</div></div>
                            <div><div class="k">Messages</div><div class="v">${fmtNum(member.msgs)}</div></div>
                        </div>
                        <div class="d-flex align-items-center gap-2 small text-body-secondary mb-3">
                            <div class="adn-xp-bar flex-grow-1"><span data-pct="${pct(member)}"></span></div>
                            <span class="text-nowrap">${fmtNum(member.intoLevel)} / ${fmtNum(member.needed)} XP to level ${fmtNum(member.level + 1)}</span>
                        </div>
                        <form class="input-group input-group-sm" id="lv-mb-set" novalidate>
                            <span class="input-group-text">Set total XP</span>
                            <input type="number" class="form-control" id="lv-mb-xp" min="0" max="100000000" step="1" value="${member.xp}" aria-label="New total XP">
                            <button class="btn btn-adn" type="submit" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save</button>
                        </form>
                        <div class="form-text">Reward roles and aura are not changed now. Roles catch up on the member’s next level-up.</div>`
                    : html`<div class="small text-body-secondary">Enter a member’s ID, or press <i class="bi bi-pencil"></i> on the leaderboard.</div>`}
                </div>
            </section>`);
        applyDataStyles(host);

        $('#lv-mb-find', el).addEventListener('submit', (e) => {
            e.preventDefault();
            lookUp($('#lv-mb-user', el).value.trim(), e.submitter);
        });
        $('#lv-mb-set', el)?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const xp = Number($('#lv-mb-xp', el).value);
            if (!Number.isSafeInteger(xp) || xp < 0 || xp > 100_000_000) return toast('XP must be a whole number from 0 to 100,000,000.', 'warning');
            if (xp === member.xp) return toast('That is already their XP.', 'info');
            if (!(await confirmDialog({ title: `Set ${member.name || member.userId}'s XP?`, body: `From ${fmtNum(member.xp)} to ${fmtNum(xp)} XP. This is logged in the server's audit log.`, confirmText: 'Set XP' }))) return;
            await withBusy(e.submitter, async () => {
                try {
                    member = await api.put(`/guilds/${guildId}/levels/members/${member.userId}`, { xp });
                    toast(`XP set to ${fmtNum(xp)} (level ${member.level}).`, 'success');
                    drawMember();
                    loadBoard(true);
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
    }

    async function lookUp(userId, button) {
        if (!isId(userId)) return toast('Enter a valid Discord user ID (17–20 digits).', 'warning');
        await withBusy(button, async () => {
            try {
                member = await api.get(`/guilds/${guildId}/levels/members/${userId}`);
                drawMember();
            } catch (err) { toastError(err); }
        });
    }

    // ============================================================
    // LEADERBOARD
    // ============================================================
    let board = null;

    function drawBoard(state) {
        const host = $('#lv-board', el);
        render(host, html`
            <section class="adn-card" aria-labelledby="lv-lb-h">
                <div class="adn-card-head">
                    <h2 id="lv-lb-h"><i class="bi bi-bar-chart-line me-1"></i>Leaderboard</h2>
                    <span class="small text-body-secondary">Top 100, like <code>/levels</code></span>
                    <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="lv-lb-filter" placeholder="Filter members" aria-label="Filter members" ${board?.length ? '' : raw('disabled')}></div>
                    <button class="btn btn-sm btn-outline-secondary" id="lv-lb-refresh" aria-label="Refresh leaderboard" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
                </div>
                ${state === 'loading' ? spinner('Loading leaderboard…')
                    : state instanceof Error ? errorState(state)
                    : !board.length ? emptyState('bar-chart-line', 'Nobody has earned XP in this server yet.')
                    : html`<div class="table-responsive"><table class="table adn-table">
                        <thead><tr><th>#</th><th>Member</th><th class="num">Level</th><th>Progress</th><th class="num">Total XP</th><th class="num">Messages</th><th></th></tr></thead>
                        <tbody id="lv-lb-body">${board.map(m => html`<tr data-user="${m.userId}">
                            <td><span class="adn-rank ${m.rank <= 3 ? `is-${m.rank}` : ''}">${m.rank}</span></td>
                            <td>${userCell(m.userId, m)}</td>
                            <td class="num fw-semibold">${fmtNum(m.level)}</td>
                            <td><div class="adn-xp-bar" title="${fmtNum(m.intoLevel)} / ${fmtNum(m.needed)} XP"><span data-pct="${pct(m)}"></span></div></td>
                            <td class="num">${fmtNum(m.xp)}</td>
                            <td class="num">${fmtNum(m.msgs)}</td>
                            <td class="text-end"><button type="button" class="btn btn-sm btn-outline-secondary" data-lb-edit title="Edit XP" aria-label="Edit XP of ${m.name || m.userId}"><i class="bi bi-pencil"></i></button></td>
                        </tr>`)}</tbody></table></div>`}
            </section>`);
        applyDataStyles(host);
        $('#lv-lb-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, () => loadBoard(true)));
        const body = $('#lv-lb-body', el);
        if (!body) return;
        bindTableFilter($('#lv-lb-filter', el), body);
        body.addEventListener('click', (e) => {
            if (!e.target.closest('[data-lb-edit]')) return;
            const userId = e.target.closest('tr').dataset.user;
            $('#lv-mb-user', el).value = userId;
            lookUp(userId, $('#lv-mb-find button', el));
            $('#lv-member', el).scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    }

    async function loadBoard(fresh = false) {
        if (!board) drawBoard('loading');
        try {
            const next = await api.get(`/guilds/${guildId}/levels/leaderboard${fresh ? '?fresh=1' : ''}`);
            if (destroyed) return;
            board = next;
            drawBoard();
        } catch (err) {
            if (!destroyed) drawBoard(err);
        }
    }

    drawSettings();
    drawRewards();
    drawMember();
    loadBoard();

    return {
        isDirty: () => Boolean($('#lv-savebar', el) && !$('#lv-savebar', el).hidden),
        destroy: () => { destroyed = true; }
    };
}

// ============================================================
// SHARED SERVER-VIEW PICKERS
// ============================================================
// Channel / role <option> lists, a removable channel-list editor and a colour field,
// used by the Settings, Levels and Tickets tabs. The dashboard CSP allows
// no inline style attributes, so colours and widths are applied through
// the CSSOM by applyDataStyles() after each render.
// ============================================================

import { $, $$, html, raw, render } from '../ui.js';
import { emojiView } from './autokit.js';

const HEX = /^#[0-9a-f]{6}$/i;

/** <option>s for a channel <select>, grouped by category. Unknown ids stay visible. */
export function channelOptions(channels, selected, { none = '— None —' } = {}) {
    const groups = new Map();
    for (const c of channels) {
        const key = c.category || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const known = channels.some(c => c.id === selected);
    const opt = (c) => html`<option value="${c.id}" ${c.id === selected ? raw('selected') : ''}>${c.type === 'voice' ? '🔊 ' : '#'}${c.name}${c.botCanSend === false ? ' (Adonis can’t send)' : ''}</option>`;
    return html`${none === null ? '' : html`<option value="">${none}</option>`}
        ${selected && !known ? html`<option value="${selected}" selected>Unknown / deleted channel (${selected})</option>` : ''}
        ${[...groups].map(([cat, list]) => (cat ? html`<optgroup label="${cat}">${list.map(opt)}</optgroup>` : list.map(opt)))}`;
}

/** <option>s for a role <select>; `disabledIf(role)` returns a reason to grey a role out. */
export function roleOptions(roles, selected, { placeholder = 'Choose a role…', disabledIf = () => '' } = {}) {
    return html`<option value="">${placeholder}</option>
        ${roles.map(r => {
            const reason = disabledIf(r);
            return html`<option value="${r.id}" ${r.id === selected ? raw('selected') : ''} ${reason ? raw('disabled') : ''}>${r.name}${reason ? ` (${reason})` : ''}</option>`;
        })}`;
}

/** What makes two emoji tokens the same emoji: the id of a custom one, else the character. */
const emojiKey = (token) => /:(\d{17,20})>$/.exec(token)?.[1] || String(token).replace(/\uFE0F/g, '');

/** Same emojis in two lists, ignoring order. */
export const sameEmojis = (a, b) => sameIds(a.map(emojiKey), b.map(emojiKey));

/**
 * Removable chips for a list of emoji tokens ("🔥" or "<:name:id>"). Emojis are
 * added with add(token), usually from an emoji picker. Returns { add(token), all() }.
 */
export function mountEmojiList(el, { value = [], max = 60, empty = 'None', onChange = () => {} }) {
    let list = [...value];
    const draw = () => render(el, html`<div class="adn-chips">
        ${list.length ? list.map((token, i) => html`<span class="adn-chip">${emojiView(token)}
            <button type="button" class="btn-close" data-emoji-remove="${i}" aria-label="Remove ${token}"></button></span>`)
            : html`<span class="small text-body-secondary">${empty}</span>`}
    </div>`);
    el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-emoji-remove]');
        if (!b) return;
        list = list.filter((_, i) => i !== Number(b.dataset.emojiRemove));
        draw();
        onChange();
    });
    draw();
    return {
        /** Returns an error text, or '' when the emoji was added (or was already listed). */
        add(token) {
            if (list.some(t => emojiKey(t) === emojiKey(token))) return '';
            if (list.length >= max) return `You can list at most ${max} emojis.`;
            list = [...list, token];
            draw();
            onChange();
            return '';
        },
        all: () => [...list]
    };
}

/** Same members of two id lists, ignoring order. */
export const sameIds = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * Removable chips for a list of channel ids plus an "add" select.
 * Ids of deleted channels are shown (marked) but never returned by known(),
 * so saving quietly drops them. Returns { known(), all() }.
 */
export function mountChannelList(el, { channels, value = [], label = 'channel', onChange = () => {} }) {
    const byId = new Map(channels.map(c => [c.id, c]));
    let ids = [...new Set(value)];

    const draw = () => {
        const available = channels.filter(c => !ids.includes(c.id));
        render(el, html`
            <div class="adn-chips mb-2">
                ${ids.length ? ids.map(id => {
                    const c = byId.get(id);
                    return html`<span class="adn-chip ${c ? '' : 'is-missing'}" ${c ? '' : raw('title="This channel no longer exists. It is removed when you save."')}>
                        ${c ? `${c.type === 'voice' ? '🔊 ' : '#'}${c.name}` : `deleted channel ${id}`}
                        <button type="button" class="btn-close" data-chip-remove="${id}" aria-label="Remove ${c ? c.name : id}"></button></span>`;
                }) : html`<span class="small text-body-secondary">None</span>`}
            </div>
            <div class="input-group input-group-sm">
                <select class="form-select" data-chip-pick aria-label="Add a ${label}">${channelOptions(available, '', { none: `Add a ${label}…` })}</select>
                <button type="button" class="btn btn-outline-secondary" data-chip-add><i class="bi bi-plus-lg me-1"></i>Add</button>
            </div>`);
    };

    el.addEventListener('click', (e) => {
        const remove = e.target.closest('[data-chip-remove]');
        if (remove) {
            ids = ids.filter(id => id !== remove.dataset.chipRemove);
            draw();
            onChange();
            return;
        }
        if (e.target.closest('[data-chip-add]')) {
            const pick = $('[data-chip-pick]', el).value;
            if (!pick || ids.includes(pick)) return;
            ids.push(pick);
            draw();
            onChange();
            $('[data-chip-pick]', el)?.focus();
        }
    });

    draw();
    return {
        known: () => ids.filter(id => byId.has(id)),
        all: () => [...ids]
    };
}

/**
 * Removable chips for a list of role ids plus an "add" select: the role
 * twin of mountChannelList. `disabledIf(role)` greys a role out in the
 * picker with its reason (e.g. above Adonis). Deleted roles are shown
 * marked and are never returned by known(). Returns { known(), all() }.
 */
export function mountRoleList(el, { roles, value = [], label = 'role', max = Infinity, disabledIf = () => '', onChange = () => {} }) {
    const byId = new Map(roles.map(r => [r.id, r]));
    let ids = [...new Set(value)];

    const draw = () => {
        const available = roles.filter(r => !ids.includes(r.id));
        render(el, html`
            <div class="adn-chips mb-2">
                ${ids.length ? ids.map(id => {
                    const r = byId.get(id);
                    return html`<span class="adn-chip ${r ? '' : 'is-missing'}" ${r ? '' : raw('title="This role no longer exists. It is removed when you save."')}>
                        ${r ? html`<span class="adn-role-dot" data-bg="${r.color}"></span>${r.name}` : `deleted role ${id}`}
                        <button type="button" class="btn-close" data-chip-remove="${id}" aria-label="Remove ${r ? r.name : id}"></button></span>`;
                }) : html`<span class="small text-body-secondary">None</span>`}
            </div>
            <div class="input-group input-group-sm">
                <select class="form-select" data-chip-pick aria-label="Add a ${label}" ${ids.length >= max ? raw('disabled') : ''}>${roleOptions(available, '', { placeholder: ids.length >= max ? `Up to ${max}` : `Add a ${label}…`, disabledIf })}</select>
                <button type="button" class="btn btn-outline-secondary" data-chip-add ${ids.length >= max ? raw('disabled') : ''}><i class="bi bi-plus-lg me-1"></i>Add</button>
            </div>`);
        applyDataStyles(el);
    };

    el.addEventListener('click', (e) => {
        const remove = e.target.closest('[data-chip-remove]');
        if (remove) {
            ids = ids.filter(id => id !== remove.dataset.chipRemove);
            draw();
            onChange();
            return;
        }
        if (e.target.closest('[data-chip-add]')) {
            const pick = $('[data-chip-pick]', el).value;
            if (!pick || ids.includes(pick) || ids.length >= max) return;
            ids.push(pick);
            draw();
            onChange();
            $('[data-chip-pick]', el)?.focus();
        }
    });

    draw();
    return {
        known: () => ids.filter(id => byId.has(id)),
        all: () => [...ids]
    };
}

/**
 * Apply colours and widths kept in data attributes (CSP blocks style="…"):
 *   data-bg="#rrggbb"        background colour
 *   data-cat-color="#rrggbb" ticket category accent (CSS variable)
 *   data-pct="42"            width in percent (progress bars)
 */
export function applyDataStyles(root) {
    root.querySelectorAll('[data-bg]').forEach(n => { if (HEX.test(n.dataset.bg)) n.style.background = n.dataset.bg; });
    root.querySelectorAll('[data-cat-color]').forEach(n => { if (HEX.test(n.dataset.catColor)) n.style.setProperty('--adn-cat-color', n.dataset.catColor); });
    root.querySelectorAll('[data-pct]').forEach(n => {
        const pct = Math.max(0, Math.min(100, Number(n.dataset.pct) || 0));
        n.style.width = `${pct}%`;
    });
}

/** Small avatar + name + id cell content for a resolved user. */
export function userCell(userId, user) {
    const avatar = user?.avatar && /^https:\/\/cdn\.discordapp\.com\//.test(user.avatar) ? user.avatar : '';
    return html`<div class="d-flex align-items-center gap-2">
        ${avatar ? html`<img class="adn-avatar" src="${avatar}" alt="" loading="lazy">` : html`<span class="adn-avatar d-inline-flex align-items-center justify-content-center"><i class="bi bi-person"></i></span>`}
        <div class="lh-sm"><div class="fw-semibold">${user?.name || 'Unknown user'}${user && !user.inServer ? html` <span class="adn-badge" title="Not in this server any more">left</span>` : ''}</div><div class="adn-id">${userId}</div></div>
    </div>`;
}

/** Native colour picker + text field ('' = the default colour, which the picker shows). */
export const colorField = (id, value, label, fallback = '#5865f2') => html`<div class="input-group input-group-sm">
    <input type="color" class="form-control form-control-color" data-color-pick="${id}" value="${HEX.test(value) ? value : fallback}" aria-label="${label} picker">
    <input type="text" class="form-control" id="${id}" value="${value || ''}" placeholder="Default" maxlength="7" aria-label="${label} (hex, empty for default)">
</div>`;

export function wireColorFields(root) {
    $$('[data-color-pick]', root).forEach(pick => {
        const text = $(`#${pick.dataset.colorPick}`, root);
        pick.addEventListener('input', () => { text.value = pick.value; text.dispatchEvent(new Event('input', { bubbles: true })); });
        text.addEventListener('input', () => { if (HEX.test(text.value.trim())) pick.value = text.value.trim(); });
    });
}

export function checkColor(value, label) {
    if (value && !HEX.test(value)) throw new Error(`${label} must be a hex colour like #5865f2, or empty for the default.`);
}

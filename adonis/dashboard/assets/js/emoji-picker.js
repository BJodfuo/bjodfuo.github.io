// ============================================================
// EMOJI PICKER (Discord-style)
// ============================================================
// Sections, in order: Recently used · Adonis (its application emojis) ·
// this server · every other server Adonis is in · the standard Unicode
// categories. A search box filters everything; the category bar jumps to
// a section. Used by the composer (insert into text / poll answers) and by
// "React as Adonis" in the chat history.
//
// Library format (GET /guilds/:id/expressions, GET /dm/expressions):
//   { groups: [{ id, name, kind: 'app'|'local'|'external', icon }],
//     emojis: [{ id, name, animated, group, usable }] }
//
// onPick receives { type: 'unicode', char, token, name }
//              or { type: 'custom', id, name, animated, token }.
// token is what Discord understands: the character, or <a:name:id>.
// ============================================================

import { $, html, raw, render } from './ui.js';
import { UNICODE_CATEGORIES } from './emoji-data.js';

const RECENT_KEY = 'adonis.emoji.recent';
const MAX_RECENT = 27;
const MAX_SEARCH = 400;

export const customEmojiUrl = (id, animated, size = 48) => `https://cdn.discordapp.com/emojis/${id}.${animated ? 'gif' : 'webp'}?size=${size}`;
export const customToken = (e) => `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`;

/** Inline HTML for an emoji object { id, name, animated } (custom) or { name } (Unicode). */
export function emojiInline(e, cls = 'adn-emoji') {
    if (!e) return '';
    if (e.id) return html`<img class="${cls}" src="${customEmojiUrl(e.id, e.animated)}" alt=":${e.name}:" title=":${e.name}:" loading="lazy">`;
    return html`<span class="${cls} is-unicode">${e.name}</span>`;
}

function loadRecent() {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
        return Array.isArray(list) ? list.filter(x => typeof x === 'string').slice(0, MAX_RECENT) : [];
    } catch { return []; }
}

function saveRecent(token) {
    const list = [token, ...loadRecent().filter(t => t !== token)].slice(0, MAX_RECENT);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* private mode */ }
}

const unicodeIndex = new Map(UNICODE_CATEGORIES.flatMap(c => c.items.map(i => [i.char, i])));

/** Markup for a picker panel. id prefixes every element id. fullCaption: never cut the caption off (short ones only). */
export function emojiPickerHtml(id, { caption = '', fullCaption = false } = {}) {
    return html`<div class="adn-picker adn-emoji-picker" id="${id}" hidden role="dialog" aria-label="Emoji picker">
        <div class="d-flex gap-2 align-items-center mb-2">
            ${caption ? html`<span class="small fw-semibold ${fullCaption ? 'text-nowrap' : 'text-truncate'}" id="${id}-caption">${caption}</span>` : html`<span id="${id}-caption" hidden></span>`}
            <input type="search" class="form-control form-control-sm" id="${id}-q" placeholder="Search emojis" aria-label="Search emojis" autocomplete="off">
            <button type="button" class="btn-close btn-close-sm" id="${id}-close" aria-label="Close emoji picker"></button>
        </div>
        <nav class="adn-picker-cats" id="${id}-cats" aria-label="Emoji categories"></nav>
        <div class="adn-picker-scroll" id="${id}-scroll" tabindex="-1"></div>
        <div class="adn-picker-foot" id="${id}-foot" aria-live="polite">&nbsp;</div>
    </div>`;
}

/**
 * Wire a panel rendered with emojiPickerHtml().
 * @returns {{ setLibrary(lib), open(caption?), close(), toggle(), isOpen(), panel }}
 */
export function createEmojiPicker(root, id, { onPick = () => {}, onClose = () => {}, keepOpen = false } = {}) {
    const q = (suffix) => $(`#${id}${suffix ? `-${suffix}` : ''}`, root);
    const panel = q('');
    const search = q('q');
    const scroll = q('scroll');
    const cats = q('cats');
    const foot = q('foot');
    let lib = { groups: [], emojis: [] };
    let byId = new Map();
    let groupsById = new Map();
    let drawn = false;

    const customBtn = (e) => {
        const g = groupsById.get(e.group);
        const why = e.usable ? '' : ' (cannot be used in this channel: external emojis are off or Adonis lacks Use External Emojis)';
        return html`<button type="button" class="adn-pick" data-c="${e.id}" ${e.usable ? '' : raw('disabled')}
            title=":${e.name}:${g ? ` · ${g.name}` : ''}${why}" data-label=":${e.name}:${g ? ` · ${g.name}` : ''}"><img src="${customEmojiUrl(e.id, e.animated)}" alt=":${e.name}:" loading="lazy"></button>`;
    };
    const unicodeBtn = (u) => html`<button type="button" class="adn-pick is-unicode" data-u="${u.char}" title=":${u.name}:" data-label=":${u.words.replace(/ /g, '_')}:">${u.char}</button>`;
    const section = (key, title, buttons) => html`<section class="adn-picker-sec" data-sec="${key}"><h3 class="adn-picker-h">${title}</h3><div class="adn-picker-grid">${buttons}</div></section>`;

    function recentButtons() {
        return loadRecent().map(t => {
            if (unicodeIndex.has(t)) return unicodeBtn(unicodeIndex.get(t));
            const m = t.match(/^<a?:\w+:(\d+)>$/);
            const e = m && byId.get(m[1]);
            return e ? customBtn(e) : '';
        }).filter(Boolean);
    }

    function customSections() {
        const perGroup = new Map();
        for (const e of lib.emojis) {
            if (!perGroup.has(e.group)) perGroup.set(e.group, []);
            perGroup.get(e.group).push(e);
        }
        return lib.groups.filter(g => perGroup.get(g.id)?.length).map(g => ({ g, list: perGroup.get(g.id) }));
    }

    function drawAll() {
        const recent = recentButtons();
        const custom = customSections();
        render(cats, html`
            ${recent.length ? html`<button type="button" class="adn-cat" data-jump="recent" title="Recently used" aria-label="Recently used"><i class="bi bi-clock-history"></i></button>` : ''}
            ${custom.map(({ g }) => html`<button type="button" class="adn-cat" data-jump="g-${g.id}" title="${g.name}" aria-label="${g.name}">
                ${g.icon ? html`<img src="${g.icon}" alt="" loading="lazy">` : html`<span class="adn-cat-initial">${g.kind === 'app' ? raw('<i class="bi bi-stars"></i>') : (g.name || '?').slice(0, 1)}</span>`}</button>`)}
            ${UNICODE_CATEGORIES.map(c => html`<button type="button" class="adn-cat" data-jump="u-${c.id}" title="${c.label}" aria-label="${c.label}"><i class="bi bi-${c.icon}"></i></button>`)}`);
        render(scroll, html`
            ${recent.length ? section('recent', 'Recently used', recent) : ''}
            ${custom.map(({ g, list }) => section(`g-${g.id}`, g.kind === 'app' ? `${g.name} · app emojis` : g.kind === 'local' ? `${g.name} · this server` : g.name, list.map(customBtn)))}
            ${UNICODE_CATEGORIES.map(c => section(`u-${c.id}`, c.label, c.items.map(unicodeBtn)))}`);
        drawn = true;
    }

    function drawSearch(term) {
        const t = term.toLowerCase().replace(/^:+|:+$/g, '');
        const custom = lib.emojis.filter(e => e.name.toLowerCase().includes(t));
        const unicode = [...unicodeIndex.values()].filter(u => u.words.includes(t) || u.char === term);
        // Usable first, then shorter (closer) names.
        custom.sort((a, b) => Number(b.usable) - Number(a.usable) || a.name.length - b.name.length);
        const results = [...unicode.map(unicodeBtn), ...custom.map(customBtn)].slice(0, MAX_SEARCH);
        render(scroll, results.length ? section('search', `Results for “${term}”`, results) : html`<div class="small text-body-secondary p-2">No emoji matches “${term}”.</div>`);
        scroll.scrollTop = 0;
    }

    function redraw() {
        const term = search.value.trim();
        cats.hidden = Boolean(term);
        if (term) drawSearch(term); else drawAll();
    }

    search.addEventListener('input', redraw);
    search.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            scroll.querySelector('.adn-pick:not(:disabled)')?.click();
        }
    });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } });
    q('close').addEventListener('click', () => api.close());

    cats.addEventListener('click', (e) => {
        const b = e.target.closest('[data-jump]');
        const sec = b && scroll.querySelector(`[data-sec="${CSS.escape(b.dataset.jump)}"]`);
        if (sec) scroll.scrollTop = sec.offsetTop;
    });

    scroll.addEventListener('mouseover', (e) => {
        const b = e.target.closest('.adn-pick');
        if (b) foot.textContent = b.dataset.label || b.title;
    });

    scroll.addEventListener('click', (e) => {
        const b = e.target.closest('.adn-pick');
        if (!b || b.disabled) return;
        let pick;
        if (b.dataset.u) {
            const u = unicodeIndex.get(b.dataset.u);
            pick = { type: 'unicode', char: b.dataset.u, name: b.dataset.u, token: b.dataset.u, label: u ? `:${u.name}:` : b.dataset.u };
        } else {
            const em = byId.get(b.dataset.c);
            if (!em) return;
            pick = { type: 'custom', id: em.id, name: em.name, animated: em.animated, token: customToken(em), label: `:${em.name}:` };
        }
        saveRecent(pick.token);
        drawn = false; // "Recently used" is rebuilt on the next open
        onPick(pick);
        if (!keepOpen) api.close();
    });

    const api = {
        panel,
        setLibrary(data) {
            lib = { groups: data?.groups || [], emojis: data?.emojis || [] };
            byId = new Map(lib.emojis.map(e => [e.id, e]));
            groupsById = new Map(lib.groups.map(g => [g.id, g]));
            drawn = false;
            if (!panel.hidden) redraw();
        },
        open(caption) {
            const cap = q('caption');
            if (caption !== undefined && cap) { cap.textContent = caption; cap.hidden = !caption; }
            panel.hidden = false;
            if (!drawn || search.value) { search.value = ''; redraw(); }
            search.focus({ preventScroll: true });
        },
        close() {
            if (panel.hidden) return;
            panel.hidden = true;
            onClose();
        },
        toggle(caption) { if (panel.hidden) api.open(caption); else api.close(); },
        isOpen: () => !panel.hidden
    };
    return api;
}

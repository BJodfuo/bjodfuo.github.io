// ============================================================
// MESSAGE COMPOSER + MESSAGE RENDERING
// ============================================================
// Shared by Chat as Adonis, DMs and Announcements.
// The limits mirror src/web/dashboardApi/services/messageComposer.js. The
// backend re-validates everything; these checks only give faster feedback.
//
// All message content is escaped. Media from Discord's CDN is shown inline;
// anything else is shown as a link (the CSP blocks other image origins).
// ============================================================

import { $, $$, html, raw, render, esc, fmtDate } from './ui.js';

export const LIMITS = Object.freeze({ content: 2000, files: 4, totalBytes: 8 * 1024 * 1024, title: 256, description: 4096, footer: 2048 });
const BLOCKED_EXTS = new Set(['exe', 'scr', 'bat', 'cmd', 'com', 'msi', 'js', 'mjs', 'vbs', 'vbe', 'ps1', 'jar', 'apk', 'dll', 'lnk', 'hta', 'sh', 'app', 'dmg', 'iso', 'reg', 'wsf', 'cpl', 'html', 'htm', 'svg']);
const DISCORD_MEDIA = /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//;
const LOTTIE = 3; // StickerFormatType.Lottie

const safeHref = (url) => (/^https:\/\//i.test(url || '') ? url : '#');

export const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

// ---------- rendering ----------

/** Escaped message text with custom emojis shown as images and mentions highlighted. */
export function richText(text) {
    const escaped = esc(text || '')
        .replace(/&lt;(a?):(\w{2,32}):(\d{17,20})&gt;/g, (_, a, name, id) =>
            `<img class="adn-emoji" src="https://cdn.discordapp.com/emojis/${id}.${a ? 'gif' : 'webp'}?size=48" alt=":${name}:" title=":${name}:" loading="lazy">`)
        .replace(/&lt;@[!&]?(\d{17,20})&gt;/g, '<span class="adn-mention">@$1</span>')
        .replace(/&lt;#(\d{17,20})&gt;/g, '<span class="adn-mention">#$1</span>');
    return raw(escaped);
}

function attachmentHtml(a) {
    const isImage = (a.contentType || '').startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(a.name || '');
    if (isImage && DISCORD_MEDIA.test(a.url)) {
        return html`<a href="${safeHref(a.url)}" target="_blank" rel="noopener noreferrer" class="adn-msg-media"><img src="${a.url}" alt="${a.name}" loading="lazy"></a>`;
    }
    const icon = (a.contentType || '').startsWith('video/') ? 'film' : (a.contentType || '').startsWith('audio/') ? 'music-note-beamed' : 'paperclip';
    return html`<a href="${safeHref(a.url)}" target="_blank" rel="noopener noreferrer" class="adn-file-chip"><i class="bi bi-${icon}"></i>${a.name}<span>${fmtBytes(a.size || 0)}</span></a>`;
}

function embedHtml(e) {
    const color = Number.isInteger(e.color) ? `#${e.color.toString(16).padStart(6, '0')}` : '';
    return html`<div class="adn-embed" ${color ? raw(`data-color="${esc(color)}"`) : ''}>
        ${e.title ? (/^https:\/\//.test(e.url) ? html`<a class="fw-semibold d-block" href="${e.url}" target="_blank" rel="noopener noreferrer">${e.title}</a>` : html`<div class="fw-semibold">${e.title}</div>`) : ''}
        ${e.description ? html`<div class="adn-msg-text">${richText(e.description)}</div>` : ''}
        ${e.image ? (DISCORD_MEDIA.test(e.image)
            ? html`<img class="adn-embed-img" src="${e.image}" alt="" loading="lazy">`
            : html`<a class="small" href="${safeHref(e.image)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-image me-1"></i>Embedded image</a>`) : ''}
    </div>`;
}

function stickerHtml(s) {
    if (s.format !== LOTTIE && DISCORD_MEDIA.test(s.url)) return html`<img class="adn-sticker" src="${s.url}" alt="Sticker: ${s.name}" title="${s.name}" loading="lazy">`;
    return html`<span class="adn-badge"><i class="bi bi-sticky"></i>Sticker: ${s.name}</span>`;
}

/**
 * One message row. actions: { reply: bool, delete: bool } — buttons carry
 * data-reply / data-delete with the message id; the caller handles clicks.
 */
export function messageHtml(m, { reply = false, del = false } = {}) {
    const a = m.author || { name: 'Unknown', avatar: '' };
    return html`<article class="adn-msg ${m.isAdonis ? 'is-adonis' : ''}" data-id="${m.id}">
        ${a.avatar && DISCORD_MEDIA.test(a.avatar) ? html`<img class="adn-msg-avatar" src="${a.avatar}" alt="" loading="lazy">` : html`<span class="adn-msg-avatar" aria-hidden="true"></span>`}
        <div class="adn-msg-body">
            <div class="adn-msg-meta"><span class="fw-semibold">${a.name}</span>${a.bot ? html`<span class="adn-badge is-accent">BOT</span>` : ''}
                <time datetime="${new Date(m.createdAt).toISOString()}">${fmtDate(m.createdAt)}</time>${m.editedAt ? html`<span class="text-body-secondary">(edited)</span>` : ''}
                ${m.replyTo ? html`<span class="text-body-secondary"><i class="bi bi-reply"></i> reply</span>` : ''}
                <span class="adn-msg-actions">
                    ${reply ? html`<button type="button" class="btn btn-sm btn-link p-0" data-reply="${m.id}" title="Reply" aria-label="Reply to this message"><i class="bi bi-reply"></i></button>` : ''}
                    ${del && m.isAdonis ? html`<button type="button" class="btn btn-sm btn-link text-danger p-0" data-delete="${m.id}" title="Delete" aria-label="Delete this message"><i class="bi bi-trash"></i></button>` : ''}
                </span>
            </div>
            ${m.content ? html`<div class="adn-msg-text">${richText(m.content)}</div>` : ''}
            ${m.attachments?.length ? html`<div class="adn-msg-files">${m.attachments.map(attachmentHtml)}</div>` : ''}
            ${(m.embeds || []).map(embedHtml)}
            ${m.stickers?.length ? html`<div>${m.stickers.map(stickerHtml)}</div>` : ''}
        </div>
    </article>`;
}

/** Apply embed accent colours (CSSOM, so the CSP needs no inline styles). */
export function paintEmbeds(root) {
    $$('[data-color]', root).forEach(el => {
        if (/^#[0-9a-f]{6}$/i.test(el.dataset.color)) el.style.borderLeftColor = el.dataset.color;
    });
}

// ---------- composer ----------

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    r.readAsDataURL(file);
});

/**
 * Markup for a composer. id prefixes every element id.
 * opts: { emojis, stickers, mentions, reply, embed, files, placeholder }
 */
export function composerHtml(id, { emojis = false, stickers = false, mentions = false, reply = false, embed = true, files = true, placeholder = 'Message' } = {}) {
    return html`
    <div class="adn-composer" id="${id}">
        ${reply ? html`<div class="adn-reply-chip" id="${id}-reply" hidden><i class="bi bi-reply"></i><span class="text-truncate" id="${id}-reply-text"></span>
            <button type="button" class="btn-close btn-close-sm ms-auto" id="${id}-reply-clear" aria-label="Cancel reply"></button></div>` : ''}
        <label class="visually-hidden" for="${id}-content">Message text</label>
        <textarea class="form-control" id="${id}-content" rows="4" maxlength="${LIMITS.content}" placeholder="${placeholder}"></textarea>
        <div class="d-flex flex-wrap align-items-center gap-1 mt-2">
            ${emojis ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-emoji-btn" aria-expanded="false" aria-controls="${id}-emoji-panel"><i class="bi bi-emoji-smile me-1"></i>Emoji</button>` : ''}
            ${stickers ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-sticker-btn" aria-expanded="false" aria-controls="${id}-sticker-panel"><i class="bi bi-sticky me-1"></i>Sticker</button>` : ''}
            ${embed ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-embed-btn" aria-expanded="false" aria-controls="${id}-embed"><i class="bi bi-card-text me-1"></i>Embed</button>` : ''}
            ${files ? html`<label class="btn btn-sm btn-outline-secondary mb-0" for="${id}-files"><i class="bi bi-paperclip me-1"></i>Attach</label>
                <input type="file" id="${id}-files" class="visually-hidden" multiple>` : ''}
            ${mentions ? html`<label class="visually-hidden" for="${id}-mentions">Mentions</label>
                <select class="form-select form-select-sm w-auto" id="${id}-mentions" title="Which mentions may ping">
                    <option value="none">Pings: none</option><option value="users">Pings: users</option><option value="all">Pings: users, roles, @everyone</option>
                </select>` : ''}
            <span class="small text-body-secondary ms-auto" id="${id}-count">0/${LIMITS.content}</span>
        </div>
        ${emojis ? html`<div class="adn-picker" id="${id}-emoji-panel" hidden>
            <input type="search" class="form-control form-control-sm mb-2" id="${id}-emoji-q" placeholder="Search emojis" aria-label="Search emojis">
            <div class="adn-picker-grid" id="${id}-emoji-grid"></div></div>` : ''}
        ${stickers ? html`<div class="adn-picker" id="${id}-sticker-panel" hidden>
            <input type="search" class="form-control form-control-sm mb-2" id="${id}-sticker-q" placeholder="Search stickers" aria-label="Search stickers">
            <div class="adn-picker-grid is-stickers" id="${id}-sticker-grid"></div></div>
            <div class="adn-reply-chip mt-2" id="${id}-sticker-chip" hidden></div>` : ''}
        ${embed ? html`<fieldset class="adn-embed-form mt-2" id="${id}-embed" hidden>
            <legend class="small fw-semibold">Embed</legend>
            <div class="row g-2">
                <div class="col-sm-8"><label class="form-label small" for="${id}-e-title">Title</label><input class="form-control form-control-sm" id="${id}-e-title" maxlength="${LIMITS.title}"></div>
                <div class="col-sm-4"><label class="form-label small" for="${id}-e-color">Colour</label><input type="color" class="form-control form-control-sm form-control-color w-100" id="${id}-e-color" value="#c0392b"></div>
                <div class="col-12"><label class="form-label small" for="${id}-e-desc">Description</label><textarea class="form-control form-control-sm" id="${id}-e-desc" rows="3" maxlength="${LIMITS.description}"></textarea></div>
                <div class="col-sm-6"><label class="form-label small" for="${id}-e-url">Title link (https)</label><input type="url" class="form-control form-control-sm" id="${id}-e-url" placeholder="https://"></div>
                <div class="col-sm-6"><label class="form-label small" for="${id}-e-img">Image URL (https)</label><input type="url" class="form-control form-control-sm" id="${id}-e-img" placeholder="https://"></div>
                <div class="col-sm-8"><label class="form-label small" for="${id}-e-footer">Footer</label><input class="form-control form-control-sm" id="${id}-e-footer" maxlength="${LIMITS.footer}"></div>
                <div class="col-sm-4 d-flex align-items-end"><div class="form-check mb-1"><input class="form-check-input" type="checkbox" id="${id}-e-ts"><label class="form-check-label small" for="${id}-e-ts">Timestamp</label></div></div>
            </div>
        </fieldset>` : ''}
        ${files ? html`<div class="adn-file-list mt-2" id="${id}-file-list" aria-live="polite"></div>` : ''}
    </div>`;
}

/**
 * Wire a composer rendered with composerHtml(). Returns a controller:
 * setExpressions(data), setReply(msg), body() → API body (throws on invalid),
 * reset(), isDirty(), destroy().
 */
export function createComposer(root, id, { onChange = () => {} } = {}) {
    const q = (suffix) => $(`#${id}-${suffix}`, root);
    const content = q('content');
    let attachments = []; // { file, url }
    let replyTo = null;
    let stickerId = null;
    let expr = { emojis: [], stickers: [] };

    const updateCount = () => {
        const n = content.value.length;
        q('count').textContent = `${n}/${LIMITS.content}`;
        q('count').classList.toggle('text-danger', n > LIMITS.content - 100);
    };
    content.addEventListener('input', () => { updateCount(); onChange(); });

    // Emoji picker: inserts the Discord token at the cursor.
    const emojiBtn = q('emoji-btn');
    if (emojiBtn) {
        const panel = q('emoji-panel');
        emojiBtn.addEventListener('click', () => {
            panel.hidden = !panel.hidden;
            emojiBtn.setAttribute('aria-expanded', String(!panel.hidden));
            if (!panel.hidden) q('emoji-q').focus();
        });
        q('emoji-q').addEventListener('input', () => drawEmojis());
        q('emoji-grid').addEventListener('click', (e) => {
            const b = e.target.closest('[data-emoji]');
            if (!b || b.disabled) return;
            const em = expr.emojis.find(x => x.id === b.dataset.emoji);
            if (!em) return;
            const token = `<${em.animated ? 'a' : ''}:${em.name}:${em.id}>`;
            content.setRangeText(token, content.selectionStart, content.selectionEnd, 'end');
            content.focus();
            updateCount(); onChange();
        });
    }

    const stickerBtn = q('sticker-btn');
    if (stickerBtn) {
        const panel = q('sticker-panel');
        stickerBtn.addEventListener('click', () => {
            panel.hidden = !panel.hidden;
            stickerBtn.setAttribute('aria-expanded', String(!panel.hidden));
            if (!panel.hidden) q('sticker-q').focus();
        });
        q('sticker-q').addEventListener('input', () => drawStickers());
        q('sticker-grid').addEventListener('click', (e) => {
            const b = e.target.closest('[data-sticker]');
            if (!b || b.disabled) return;
            stickerId = b.dataset.sticker;
            panel.hidden = true;
            stickerBtn.setAttribute('aria-expanded', 'false');
            drawStickerChip(); onChange();
        });
        q('sticker-chip').addEventListener('click', (e) => {
            if (e.target.closest('[data-clear-sticker]')) { stickerId = null; drawStickerChip(); onChange(); }
        });
    }

    function drawEmojis() {
        const grid = q('emoji-grid');
        if (!grid) return;
        const term = q('emoji-q').value.trim().toLowerCase();
        const list = expr.emojis.filter(e => !term || e.name.toLowerCase().includes(term)).slice(0, 300);
        render(grid, list.length ? html`${list.map(e => html`<button type="button" class="adn-pick" data-emoji="${e.id}" ${e.usable ? '' : raw('disabled')}
            title="${e.usable ? `:${e.name}: · ${e.guildName}` : `:${e.name}: (external emojis are off in this server)`}"><img src="${e.url}" alt=":${e.name}:" loading="lazy"></button>`)}`
            : html`<div class="small text-body-secondary p-2">No custom emojis available.</div>`);
    }

    function drawStickers() {
        const grid = q('sticker-grid');
        if (!grid) return;
        const term = q('sticker-q').value.trim().toLowerCase();
        const list = expr.stickers.filter(s => !term || s.name.toLowerCase().includes(term)).slice(0, 200);
        render(grid, list.length ? html`${list.map(s => {
            const usable = s.usable && s.sendsAs !== 'unavailable';
            const note = !s.usable ? 'external stickers are off in this server' : s.sendsAs === 'image' ? 'will be sent as an image' : s.sendsAs === 'unavailable' ? 'animated sticker Adonis cannot send here' : s.guildName;
            return html`<button type="button" class="adn-pick" data-sticker="${s.id}" ${usable ? '' : raw('disabled')} title="${s.name} · ${note}">
                ${s.format !== LOTTIE ? html`<img src="${s.url}" alt="${s.name}" loading="lazy">` : html`<span class="small">${s.name}</span>`}</button>`;
        })}` : html`<div class="small text-body-secondary p-2">No stickers available.</div>`);
    }

    function drawStickerChip() {
        const chip = q('sticker-chip');
        if (!chip) return;
        const s = expr.stickers.find(x => x.id === stickerId);
        chip.hidden = !s;
        render(chip, s ? html`<i class="bi bi-sticky"></i><span>Sticker: <strong>${s.name}</strong>${s.sendsAs === 'image' ? ' (sent as an image)' : ''}</span>
            <button type="button" class="btn-close btn-close-sm ms-auto" data-clear-sticker aria-label="Remove sticker"></button>` : '');
    }

    // Embed builder
    const embedBtn = q('embed-btn');
    if (embedBtn) {
        embedBtn.addEventListener('click', () => {
            const box = q('embed');
            box.hidden = !box.hidden;
            embedBtn.setAttribute('aria-expanded', String(!box.hidden));
            embedBtn.classList.toggle('active', !box.hidden);
            onChange();
        });
        q('embed').addEventListener('input', onChange);
    }

    // Attachments
    const fileInput = q('files');
    function drawFiles() {
        const list = q('file-list');
        if (!list) return;
        const total = attachments.reduce((n, a) => n + a.file.size, 0);
        render(list, attachments.length ? html`${attachments.map((a, i) => html`<div class="adn-file-preview">
                ${a.url ? html`<img src="${a.url}" alt="">` : html`<i class="bi bi-file-earmark"></i>`}
                <div class="text-truncate small" title="${a.file.name}">${a.file.name}<div class="text-body-secondary">${fmtBytes(a.file.size)}</div></div>
                <button type="button" class="btn-close btn-close-sm" data-remove-file="${i}" aria-label="Remove ${a.file.name}"></button></div>`)}
            <div class="small ${total > LIMITS.totalBytes ? 'text-danger' : 'text-body-secondary'} w-100">${attachments.length}/${LIMITS.files} files · ${fmtBytes(total)} of ${fmtBytes(LIMITS.totalBytes)}</div>` : '');
    }
    if (fileInput) {
        fileInput.addEventListener('change', () => {
            const errors = [];
            for (const file of fileInput.files) {
                const ext = (file.name.match(/\.([a-z0-9]{1,8})$/i) || [])[1]?.toLowerCase() || '';
                if (BLOCKED_EXTS.has(ext)) { errors.push(`${file.name}: .${ext} files are not allowed.`); continue; }
                if (attachments.length >= LIMITS.files) { errors.push(`At most ${LIMITS.files} files.`); break; }
                const total = attachments.reduce((n, a) => n + a.file.size, 0) + file.size;
                if (total > LIMITS.totalBytes) { errors.push(`${file.name}: files can total at most ${fmtBytes(LIMITS.totalBytes)}.`); continue; }
                const isImage = /^image\/(png|jpeg|gif|webp)$/.test(file.type);
                attachments.push({ file, url: isImage ? URL.createObjectURL(file) : null });
            }
            fileInput.value = '';
            drawFiles(); onChange();
            if (errors.length) root.dispatchEvent(new CustomEvent('composer:error', { detail: errors.join(' ') }));
        });
        q('file-list').addEventListener('click', (e) => {
            const b = e.target.closest('[data-remove-file]');
            if (!b) return;
            const [removed] = attachments.splice(Number(b.dataset.removeFile), 1);
            if (removed?.url) URL.revokeObjectURL(removed.url);
            drawFiles(); onChange();
        });
    }

    q('reply-clear')?.addEventListener('click', () => api.setReply(null));

    function embedValue() {
        const box = q('embed');
        if (!box || box.hidden) return null;
        const val = (s) => q(s).value.trim();
        const e = {};
        if (val('e-title')) e.title = val('e-title');
        if (val('e-desc')) e.description = val('e-desc');
        if (val('e-url')) e.url = val('e-url');
        if (val('e-img')) e.imageUrl = val('e-img');
        if (val('e-footer')) e.footer = val('e-footer');
        if (q('e-ts').checked) e.timestamp = true;
        if (!Object.keys(e).length) return null;
        e.color = q('e-color').value;
        for (const k of ['url', 'imageUrl']) if (e[k] && !/^https:\/\/\S+$/i.test(e[k])) throw new Error(`Embed ${k === 'url' ? 'title link' : 'image URL'} must start with https://`);
        return e;
    }

    const api = {
        setExpressions(data) {
            expr = { emojis: data?.emojis || [], stickers: data?.stickers || [] };
            if (stickerId && !expr.stickers.some(s => s.id === stickerId && s.usable)) stickerId = null;
            drawEmojis(); drawStickers(); drawStickerChip();
        },
        setReply(msg) {
            replyTo = msg ? msg.id : null;
            const chip = q('reply');
            if (!chip) return;
            chip.hidden = !msg;
            q('reply-text').textContent = msg ? `Replying to ${msg.author?.name || 'message'}: ${(msg.content || '[attachment]').slice(0, 120)}` : '';
            if (msg) content.focus();
        },
        /** Build the API body. Throws an Error with a user-facing message when invalid. */
        async body() {
            const body = {};
            const text = content.value;
            if (text.length > LIMITS.content) throw new Error(`Messages can be at most ${LIMITS.content} characters.`);
            if (text.trim()) body.content = text;
            const embed = embedValue();
            if (embed) body.embed = embed;
            if (attachments.length) {
                const total = attachments.reduce((n, a) => n + a.file.size, 0);
                if (total > LIMITS.totalBytes) throw new Error(`Attachments can total at most ${fmtBytes(LIMITS.totalBytes)}.`);
                body.attachments = await Promise.all(attachments.map(async (a) => ({ name: a.file.name, contentType: a.file.type || undefined, data: await readAsDataUrl(a.file) })));
            }
            if (q('mentions')) body.mentions = q('mentions').value;
            if (stickerId) body.stickerId = stickerId;
            if (replyTo) body.replyToMessageId = replyTo;
            if (!body.content && !body.embed && !body.attachments && !body.stickerId) throw new Error('Write a message, add an embed, attach a file or pick a sticker.');
            return body;
        },
        reset() {
            content.value = '';
            attachments.forEach(a => a.url && URL.revokeObjectURL(a.url));
            attachments = [];
            stickerId = null;
            const box = q('embed');
            if (box) {
                $$('input:not([type=color]):not([type=checkbox]), textarea', box).forEach(x => { x.value = ''; });
                q('e-ts').checked = false;
            }
            api.setReply(null);
            drawFiles(); drawStickerChip(); updateCount(); onChange();
        },
        isDirty: () => Boolean(content.value.trim() || attachments.length || stickerId || (q('embed') && !q('embed').hidden)),
        destroy() { attachments.forEach(a => a.url && URL.revokeObjectURL(a.url)); }
    };
    updateCount();
    return api;
}

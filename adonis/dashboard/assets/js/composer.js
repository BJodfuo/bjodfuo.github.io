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
import { emojiPickerHtml, createEmojiPicker, emojiInline, customToken } from './emoji-picker.js';

export const LIMITS = Object.freeze({ content: 2000, files: 4, totalBytes: 8 * 1024 * 1024, title: 256, description: 4096, footer: 2048, pollQuestion: 300, pollAnswer: 55, pollAnswers: 10 });
const POLL_DURATIONS = [[1, '1 hour'], [4, '4 hours'], [8, '8 hours'], [24, '24 hours'], [72, '3 days'], [168, '1 week'], [336, '2 weeks']];
const BLOCKED_EXTS = new Set(['exe', 'scr', 'bat', 'cmd', 'com', 'msi', 'js', 'mjs', 'vbs', 'vbe', 'ps1', 'jar', 'apk', 'dll', 'lnk', 'hta', 'sh', 'app', 'dmg', 'iso', 'reg', 'wsf', 'cpl', 'html', 'htm', 'svg']);
const DISCORD_MEDIA = /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//;
const LOTTIE = 3; // StickerFormatType.Lottie
const CUSTOM_EMOJI = /<a?:\w{2,32}:\d{17,20}>/;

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

/** Discord token for a reaction/poll emoji object: <a:name:id> or the Unicode text. */
export const emojiToken = (e) => (e?.id ? customToken(e) : e?.name || '');

function reactionsHtml(m, interactive) {
    if (!m.reactions?.length) return '';
    return html`<div class="adn-reactions">${m.reactions.map(r => html`<button type="button" class="adn-reaction ${r.me ? 'is-me' : ''}" data-reaction="${emojiToken(r)}" ${interactive ? '' : raw('disabled')}
        title="${r.id ? `:${r.name}:` : r.name} · ${r.count}${r.me ? ' · Adonis reacted (click to remove)' : interactive ? " · click to add Adonis' reaction" : ''}"
        aria-pressed="${r.me ? 'true' : 'false'}">${emojiInline(r)}<span>${r.count}</span></button>`)}</div>`;
}

function pollHtml(m, canEnd) {
    const p = m.poll;
    if (!p) return '';
    const total = p.answers.reduce((n, a) => n + a.votes, 0);
    const closed = p.finalized || (p.expiresAt && p.expiresAt < Date.now());
    const top = Math.max(0, ...p.answers.map(a => a.votes));
    return html`<div class="adn-poll">
        <div class="fw-semibold">${richText(p.question)}</div>
        <div class="small text-body-secondary mb-2">${p.allowMultiselect ? 'Select one or more answers' : 'Select one answer'}</div>
        ${p.answers.map(a => {
            const pct = total ? Math.round((a.votes / total) * 100) : 0;
            return html`<div class="adn-poll-answer ${closed && a.votes === top && top > 0 ? 'is-winner' : ''}">
                <span class="adn-poll-bar" data-pct="${pct}"></span>
                <span class="adn-poll-label">${a.emoji ? emojiInline(a.emoji) : ''}${a.text}</span>
                <span class="adn-poll-count">${a.votes} · ${pct}%</span></div>`;
        })}
        <div class="small text-body-secondary mt-1 d-flex align-items-center gap-2">
            <span>${total} vote${total === 1 ? '' : 's'} · ${closed ? 'Poll closed' : p.expiresAt ? `ends ${fmtDate(p.expiresAt)}` : 'open'}</span>
            ${canEnd && m.isAdonis && !closed ? html`<button type="button" class="btn btn-sm btn-link p-0 ms-auto" data-end-poll="${m.id}">End poll now</button>` : ''}
        </div>
    </div>`;
}

/**
 * One message row. actions: { reply, del, react, pollEnd } — buttons carry
 * data-reply / data-delete / data-react / data-end-poll with the message id,
 * reaction chips carry data-reaction (token); the caller handles clicks.
 */
export function messageHtml(m, { reply = false, del = false, react = false, pollEnd = false } = {}) {
    const a = m.author || { name: 'Unknown', avatar: '' };
    return html`<article class="adn-msg ${m.isAdonis ? 'is-adonis' : ''}" data-id="${m.id}">
        ${a.avatar && DISCORD_MEDIA.test(a.avatar) ? html`<img class="adn-msg-avatar" src="${a.avatar}" alt="" loading="lazy">` : html`<span class="adn-msg-avatar" aria-hidden="true"></span>`}
        <div class="adn-msg-body">
            <div class="adn-msg-meta"><span class="fw-semibold">${a.name}</span>${a.bot ? html`<span class="adn-badge is-accent">BOT</span>` : ''}
                <time datetime="${new Date(m.createdAt).toISOString()}">${fmtDate(m.createdAt)}</time>${m.editedAt ? html`<span class="text-body-secondary">(edited)</span>` : ''}
                ${m.replyTo ? html`<span class="text-body-secondary"><i class="bi bi-reply"></i> reply</span>` : ''}
                <span class="adn-msg-actions">
                    ${react ? html`<button type="button" class="btn btn-sm btn-link p-0" data-react="${m.id}" title="React as Adonis" aria-label="React to this message as Adonis"><i class="bi bi-emoji-smile"></i></button>` : ''}
                    ${reply ? html`<button type="button" class="btn btn-sm btn-link p-0" data-reply="${m.id}" title="Reply" aria-label="Reply to this message"><i class="bi bi-reply"></i></button>` : ''}
                    ${del && m.isAdonis ? html`<button type="button" class="btn btn-sm btn-link text-danger p-0" data-delete="${m.id}" title="Delete" aria-label="Delete this message"><i class="bi bi-trash"></i></button>` : ''}
                </span>
            </div>
            ${m.content ? html`<div class="adn-msg-text">${richText(m.content)}</div>` : ''}
            ${m.attachments?.length ? html`<div class="adn-msg-files">${m.attachments.map(attachmentHtml)}</div>` : ''}
            ${(m.embeds || []).map(embedHtml)}
            ${m.stickers?.length ? html`<div>${m.stickers.map(stickerHtml)}</div>` : ''}
            ${pollHtml(m, pollEnd)}
            ${reactionsHtml(m, react)}
        </div>
    </article>`;
}

/** Apply embed accent colours and poll bar widths (CSSOM, so the CSP needs no inline styles). */
export function paintEmbeds(root) {
    $$('[data-color]', root).forEach(el => {
        if (/^#[0-9a-f]{6}$/i.test(el.dataset.color)) el.style.borderLeftColor = el.dataset.color;
    });
    $$('[data-pct]', root).forEach(el => {
        const pct = Number(el.dataset.pct);
        if (Number.isFinite(pct)) el.style.width = `${Math.min(Math.max(pct, 0), 100)}%`;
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
 * opts: { emojis, stickers, polls, mentions, reply, embed, files, placeholder }
 */
export function composerHtml(id, { emojis = false, stickers = false, polls = false, mentions = false, reply = false, embed = true, files = true, placeholder = 'Message' } = {}) {
    return html`
    <div class="adn-composer" id="${id}">
        ${reply ? html`<div class="adn-reply-chip" id="${id}-reply" hidden><i class="bi bi-reply"></i><span class="text-truncate" id="${id}-reply-text"></span>
            <button type="button" class="btn-close btn-close-sm ms-auto" id="${id}-reply-clear" aria-label="Cancel reply"></button></div>` : ''}
        <label class="visually-hidden" for="${id}-content">Message text</label>
        <textarea class="form-control" id="${id}-content" rows="4" maxlength="${LIMITS.content}" placeholder="${placeholder}"></textarea>
        <div class="d-flex flex-wrap align-items-center gap-1 mt-2">
            ${emojis ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-emoji-btn" aria-expanded="false" aria-controls="${id}-emoji-panel"><i class="bi bi-emoji-smile me-1"></i>Emoji</button>` : ''}
            ${stickers ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-sticker-btn" aria-expanded="false" aria-controls="${id}-sticker-panel"><i class="bi bi-sticky me-1"></i>Sticker</button>` : ''}
            ${polls ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-poll-btn" aria-expanded="false" aria-controls="${id}-poll"><i class="bi bi-bar-chart-line me-1"></i>Poll</button>` : ''}
            ${embed ? html`<button type="button" class="btn btn-sm btn-outline-secondary" id="${id}-embed-btn" aria-expanded="false" aria-controls="${id}-embed"><i class="bi bi-card-text me-1"></i>Embed</button>` : ''}
            ${files ? html`<label class="btn btn-sm btn-outline-secondary mb-0" for="${id}-files"><i class="bi bi-paperclip me-1"></i>Attach</label>
                <input type="file" id="${id}-files" class="visually-hidden" multiple>` : ''}
            ${mentions ? html`<label class="visually-hidden" for="${id}-mentions">Mentions</label>
                <select class="form-select form-select-sm w-auto" id="${id}-mentions" title="Which mentions may ping">
                    <option value="none">Pings: none</option><option value="users">Pings: users</option><option value="all">Pings: users, roles, @everyone</option>
                </select>` : ''}
            <span class="small text-body-secondary ms-auto" id="${id}-count">0/${LIMITS.content}</span>
        </div>
        ${emojis ? html`<div class="adn-composer-preview" id="${id}-preview" hidden></div>` : ''}
        ${emojis || polls ? emojiPickerHtml(`${id}-emoji-panel`) : ''}
        ${stickers ? html`<div class="adn-picker" id="${id}-sticker-panel" hidden>
            <input type="search" class="form-control form-control-sm mb-2" id="${id}-sticker-q" placeholder="Search stickers" aria-label="Search stickers">
            <div class="adn-picker-scroll is-stickers" id="${id}-sticker-grid"></div></div>
            <div class="adn-reply-chip mt-2" id="${id}-sticker-chip" hidden></div>` : ''}
        ${polls ? html`<fieldset class="adn-embed-form mt-2" id="${id}-poll" hidden>
            <legend class="small fw-semibold">Poll</legend>
            <label class="form-label small" for="${id}-p-q">Question</label>
            <input class="form-control form-control-sm" id="${id}-p-q" maxlength="${LIMITS.pollQuestion}" placeholder="What do you want to ask?">
            <div class="small fw-semibold mt-2 mb-1">Answers</div>
            <div class="adn-poll-edit" id="${id}-p-answers"></div>
            <button type="button" class="btn btn-sm btn-link px-0" id="${id}-p-add"><i class="bi bi-plus-lg me-1"></i>Add answer</button>
            <div class="row g-2 align-items-end mt-1">
                <div class="col-sm-6"><label class="form-label small" for="${id}-p-dur">Duration</label>
                    <select class="form-select form-select-sm" id="${id}-p-dur">${POLL_DURATIONS.map(([h, label]) => html`<option value="${h}" ${h === 24 ? raw('selected') : ''}>${label}</option>`)}</select></div>
                <div class="col-sm-6"><div class="form-check mb-1"><input class="form-check-input" type="checkbox" id="${id}-p-multi"><label class="form-check-label small" for="${id}-p-multi">Allow multiple answers</label></div></div>
            </div>
            <div class="small text-body-secondary mt-1">A poll is sent with your text only (no embed, files or sticker).</div>
        </fieldset>` : ''}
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
    let expr = { groups: [], emojis: [], stickers: [] };
    let groupNames = new Map();
    let pollAnswers = [{ text: '', emoji: null }, { text: '', emoji: null }]; // emoji: { token, id?, name, animated? }
    let emojiTarget = null; // null = message text, number = poll answer index

    const updateCount = () => {
        const n = content.value.length;
        q('count').textContent = `${n}/${LIMITS.content}`;
        q('count').classList.toggle('text-danger', n > LIMITS.content - 100);
        // A custom emoji is typed as <:name:id>; show what it will look like on Discord.
        const preview = q('preview');
        if (preview) {
            preview.hidden = !CUSTOM_EMOJI.test(content.value);
            render(preview, preview.hidden ? '' : html`<span class="adn-preview-label">Preview</span>${richText(content.value)}`);
        }
    };
    content.addEventListener('input', () => { updateCount(); onChange(); });

    // Emoji picker: inserts the Discord token at the cursor (or sets a poll answer's emoji).
    const emojiBtn = q('emoji-btn');
    const picker = q('emoji-panel') ? createEmojiPicker(root, `${id}-emoji-panel`, {
        onPick(pick) {
            if (emojiTarget !== null) {
                if (pollAnswers[emojiTarget]) pollAnswers[emojiTarget].emoji = pick.type === 'custom'
                    ? { token: pick.token, id: pick.id, name: pick.name, animated: pick.animated }
                    : { token: pick.char, name: pick.char };
                emojiTarget = null;
                drawPollAnswers(); onChange();
                return;
            }
            content.setRangeText(pick.token, content.selectionStart, content.selectionEnd, 'end');
            content.focus();
            updateCount(); onChange();
        },
        onClose() {
            emojiTarget = null;
            emojiBtn?.setAttribute('aria-expanded', 'false');
        }
    }) : null;
    if (emojiBtn && picker) {
        emojiBtn.addEventListener('click', () => {
            if (picker.isOpen() && emojiTarget === null) return picker.close();
            emojiTarget = null;
            picker.open('');
            emojiBtn.setAttribute('aria-expanded', 'true');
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

    function drawStickers() {
        const grid = q('sticker-grid');
        if (!grid) return;
        const term = q('sticker-q').value.trim().toLowerCase();
        const list = expr.stickers.filter(s => !term || s.name.toLowerCase().includes(term));
        const button = (s) => {
            const usable = s.usable && s.sendsAs !== 'unavailable';
            const where = groupNames.get(s.group) || '';
            const note = !s.usable ? 'external stickers are off in this server' : s.sendsAs === 'image' ? 'will be sent as an image' : s.sendsAs === 'unavailable' ? 'animated sticker Adonis cannot send here' : where;
            return html`<button type="button" class="adn-pick" data-sticker="${s.id}" ${usable ? '' : raw('disabled')} title="${s.name} · ${note}">
                ${s.format !== LOTTIE ? html`<img src="${s.url}" alt="${s.name}" loading="lazy">` : html`<span class="small">${s.name}</span>`}</button>`;
        };
        if (!list.length) return render(grid, html`<div class="small text-body-secondary p-2">${term ? 'No sticker matches.' : 'No stickers available.'}</div>`);
        // One section per server, in the order the API sent the servers (this server first).
        const order = [...new Set([...expr.groups.map(g => g.id), ...list.map(s => s.group)])];
        render(grid, html`${order.map(gid => {
            const items = list.filter(s => s.group === gid);
            return items.length ? html`<section class="adn-picker-sec"><h3 class="adn-picker-h">${groupNames.get(gid) || 'Other'}</h3>
                <div class="adn-picker-grid is-stickers">${items.map(button)}</div></section>` : '';
        })}`);
    }

    // Poll builder
    const pollBtn = q('poll-btn');
    function drawPollAnswers() {
        const box = q('p-answers');
        if (!box) return;
        render(box, html`${pollAnswers.map((a, i) => html`<div class="adn-poll-edit-row">
            <button type="button" class="btn btn-sm btn-outline-secondary adn-poll-emoji" data-poll-emoji="${i}" title="${a.emoji ? 'Change emoji' : 'Add an emoji'}" aria-label="Emoji for answer ${i + 1}">
                ${a.emoji ? emojiInline(a.emoji.id ? a.emoji : { name: a.emoji.token }) : raw('<i class="bi bi-emoji-smile"></i>')}</button>
            ${a.emoji ? html`<button type="button" class="btn-close btn-close-sm" data-poll-emoji-clear="${i}" aria-label="Remove the emoji from answer ${i + 1}"></button>` : ''}
            <label class="visually-hidden" for="${id}-p-a${i}">Answer ${i + 1}</label>
            <input class="form-control form-control-sm" id="${id}-p-a${i}" data-poll-answer="${i}" maxlength="${LIMITS.pollAnswer}" placeholder="Answer ${i + 1}" value="${a.text}">
            ${pollAnswers.length > 2 ? html`<button type="button" class="btn btn-sm btn-link text-danger p-0" data-poll-remove="${i}" aria-label="Remove answer ${i + 1}"><i class="bi bi-x-lg"></i></button>` : ''}
        </div>`)}`);
        q('p-add').disabled = pollAnswers.length >= LIMITS.pollAnswers;
    }
    if (pollBtn) {
        pollBtn.addEventListener('click', () => {
            const box = q('poll');
            box.hidden = !box.hidden;
            pollBtn.setAttribute('aria-expanded', String(!box.hidden));
            pollBtn.classList.toggle('active', !box.hidden);
            if (!box.hidden) { drawPollAnswers(); q('p-q').focus(); }
            onChange();
        });
        q('p-add').addEventListener('click', () => {
            if (pollAnswers.length >= LIMITS.pollAnswers) return;
            pollAnswers.push({ text: '', emoji: null });
            drawPollAnswers();
            q(`p-a${pollAnswers.length - 1}`)?.focus();
        });
        q('p-answers').addEventListener('input', (e) => {
            const i = e.target.dataset.pollAnswer;
            if (i !== undefined && pollAnswers[i]) { pollAnswers[i].text = e.target.value; onChange(); }
        });
        q('p-answers').addEventListener('click', (e) => {
            const pick = e.target.closest('[data-poll-emoji]');
            if (pick && picker) {
                emojiTarget = Number(pick.dataset.pollEmoji);
                picker.open(`Emoji for answer ${emojiTarget + 1}`);
                return;
            }
            const clear = e.target.closest('[data-poll-emoji-clear]');
            if (clear) { pollAnswers[Number(clear.dataset.pollEmojiClear)].emoji = null; drawPollAnswers(); onChange(); return; }
            const remove = e.target.closest('[data-poll-remove]');
            if (remove && pollAnswers.length > 2) { pollAnswers.splice(Number(remove.dataset.pollRemove), 1); drawPollAnswers(); onChange(); }
        });
        q('poll').addEventListener('input', onChange);
    }

    function pollValue() {
        const box = q('poll');
        if (!box || box.hidden) return null;
        const question = q('p-q').value.trim();
        const answers = pollAnswers.map(a => ({ text: a.text.trim(), emoji: a.emoji?.token })).filter(a => a.text);
        if (!question && !answers.length) return null;
        if (!question) throw new Error('Give the poll a question.');
        if (answers.length < 2) throw new Error('A poll needs at least 2 answers.');
        const seen = new Set();
        for (const a of answers) {
            if (seen.has(a.text.toLowerCase())) throw new Error(`The poll answer "${a.text}" is listed twice.`);
            seen.add(a.text.toLowerCase());
        }
        return {
            question,
            answers: answers.map(a => (a.emoji ? a : { text: a.text })),
            durationHours: Number(q('p-dur').value) || 24,
            allowMultiselect: q('p-multi').checked
        };
    }

    function drawStickerChip() {
        const chip = q('sticker-chip');
        if (!chip) return;
        const s = expr.stickers.find(x => x.id === stickerId);
        chip.hidden = !s;
        render(chip, s ? html`${s.format !== LOTTIE && DISCORD_MEDIA.test(s.url) ? html`<img class="adn-sticker-thumb" src="${s.url}" alt="">` : html`<i class="bi bi-sticky"></i>`}<span>Sticker: <strong>${s.name}</strong>${s.sendsAs === 'image' ? ' (sent as an image)' : ''}</span>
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
            expr = { groups: data?.groups || [], emojis: data?.emojis || [], stickers: data?.stickers || [] };
            groupNames = new Map(expr.groups.map(g => [g.id, g.name]));
            if (stickerId && !expr.stickers.some(s => s.id === stickerId && s.usable)) stickerId = null;
            picker?.setLibrary(expr);
            drawStickers(); drawStickerChip();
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
            const poll = pollValue();
            if (poll) {
                if (body.embed || body.attachments || body.stickerId) throw new Error('A poll can only be sent with text: remove the embed, attachments and sticker.');
                body.poll = poll;
            }
            if (!body.content && !body.embed && !body.attachments && !body.stickerId && !body.poll) throw new Error('Write a message, add an embed, attach a file, pick a sticker or make a poll.');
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
            const pollBox = q('poll');
            if (pollBox) {
                q('p-q').value = '';
                q('p-multi').checked = false;
                q('p-dur').value = '24';
                pollAnswers = [{ text: '', emoji: null }, { text: '', emoji: null }];
                drawPollAnswers();
            }
            picker?.close();
            api.setReply(null);
            drawFiles(); drawStickerChip(); updateCount(); onChange();
        },
        isDirty: () => Boolean(content.value.trim() || attachments.length || stickerId || (q('embed') && !q('embed').hidden) || (q('poll') && !q('poll').hidden)),
        destroy() { attachments.forEach(a => a.url && URL.revokeObjectURL(a.url)); }
    };
    updateCount();
    return api;
}

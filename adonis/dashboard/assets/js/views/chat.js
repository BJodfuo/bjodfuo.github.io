// ============================================================
// CHAT AS ADONIS — tab of the server page (#/guilds/<id>/chat)
// ============================================================
// Pick a channel, read its recent history (attachments, embeds, stickers,
// reactions, polls), post as Adonis with text, an embed, files, emojis, a
// sticker or a poll, react to any message as Adonis, and end Adonis' polls.
// The API enforces who may post, the server's emoji/sticker toggles,
// Adonis' channel permissions, mentions and rate limits on every send.
// ============================================================

import { api } from '../api.js';
import { $, html, raw, render, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState, createPoller, fmtDate } from '../ui.js';
import { composerHtml, createComposer, messageHtml, paintEmbeds } from '../composer.js';
import { emojiPickerHtml, createEmojiPicker } from '../emoji-picker.js';

const PAGE = 50;

function channelOptions(channels, selected) {
    const groups = new Map();
    for (const c of channels) {
        const key = c.parent || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    const icon = { text: '#', announcement: '📢 ', voice: '🔊 ', thread: '↳ ' };
    const opt = (c) => html`<option value="${c.id}" ${c.id === selected ? raw('selected') : ''}>${icon[c.type] || '#'}${c.name}${c.botCanSend ? '' : ' (Adonis can’t post)'}</option>`;
    return html`<option value="">Choose a channel…</option>${[...groups].map(([cat, list]) => (cat ? html`<optgroup label="${cat}">${list.map(opt)}</optgroup>` : list.map(opt)))}`;
}

/** What the poller compares to spot changes: edits, reactions and poll votes. */
const messageSig = (m) => JSON.stringify([m.editedAt, m.reactions, m.poll?.answers?.map(a => a.votes), m.poll?.finalized]);

function policyNote(expr) {
    if (!expr) return '';
    const emoji = !expr.settings.allowExternalEmojis ? 'off in Settings' : expr.botCan.externalEmojis ? 'allowed' : 'Adonis lacks Use External Emojis here';
    const sticker = !expr.settings.allowExternalStickers ? 'off in Settings' : expr.botCan.externalStickers ? 'allowed' : 'sent as images (Adonis lacks Use External Stickers here)';
    return html`<div class="small text-body-secondary mt-2"><i class="bi bi-info-circle me-1"></i>External emojis: <strong>${emoji}</strong> · External stickers: <strong>${sticker}</strong></div>`;
}

export async function mountChat(el, guildId) {
    const storeKey = `adonis.chat.${guildId}`;
    let channels = [];
    let channelId = sessionStorage.getItem(storeKey) || '';
    let messages = new Map(); // id -> message
    let expr = null;
    let hasOlder = true;
    let poller = null;
    let destroyed = false;

    render(el, html`
        <div class="row g-3">
            <div class="col-xl-7">
                <section class="adn-card" aria-labelledby="ch-h">
                    <div class="adn-card-head flex-wrap">
                        <h2 id="ch-h" class="me-2"><i class="bi bi-chat-dots me-1"></i>Channel</h2>
                        <label class="visually-hidden" for="ch-channel">Channel</label>
                        <select class="form-select form-select-sm w-auto flex-grow-1" id="ch-channel" disabled><option>Loading…</option></select>
                        <div class="form-check form-switch mb-0 small"><input class="form-check-input" type="checkbox" role="switch" id="ch-adonis-only"><label class="form-check-label" for="ch-adonis-only">Adonis only</label></div>
                        <button class="btn btn-sm btn-outline-secondary" id="ch-refresh" title="Refresh history" aria-label="Refresh history" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
                    </div>
                    ${emojiPickerHtml('ch-react', { caption: 'React as Adonis' })}
                    <div class="adn-chat-log" id="ch-log" aria-live="polite" aria-label="Message history">${emptyState('chat-dots', 'Pick a channel to see its recent messages.')}</div>
                </section>
            </div>
            <div class="col-xl-5">
                <section class="adn-card" aria-labelledby="cm-h">
                    <div class="adn-card-head"><h2 id="cm-h"><i class="bi bi-send me-1"></i>Send as Adonis</h2></div>
                    <form class="adn-card-body" id="cm-form" novalidate>
                        ${composerHtml('cm', { emojis: true, stickers: true, polls: true, mentions: true, reply: true, placeholder: 'Message as Adonis…' })}
                        <div id="cm-policy"></div>
                        <div class="d-flex align-items-center gap-2 mt-3">
                            <span class="small text-body-secondary">Logged in this server’s audit log.</span>
                            <button type="submit" class="btn btn-adn btn-sm ms-auto" id="cm-send" data-busy-text="Sending…" disabled><i class="bi bi-send me-1"></i>Send</button>
                        </div>
                    </form>
                </section>
                <section class="adn-card mt-3" aria-labelledby="cl-h">
                    <div class="adn-card-head"><h2 id="cl-h"><i class="bi bi-clock-history me-1"></i>Recently sent from the dashboard</h2>
                        <button class="btn btn-sm btn-outline-secondary ms-auto" id="cl-refresh" aria-label="Refresh send log" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                    <div class="adn-card-body p-0"><ul class="list-group list-group-flush small" id="cl-list"></ul></div>
                </section>
            </div>
        </div>`);

    const log = $('#ch-log', el);
    const select = $('#ch-channel', el);
    const sendBtn = $('#cm-send', el);
    const composer = createComposer(el, 'cm');
    let reactTo = null; // message id the reaction picker is open for
    const reactPicker = createEmojiPicker(el, 'ch-react', {
        onPick: (pick) => { if (reactTo) addReaction(reactTo, pick.token); },
        onClose: () => { reactTo = null; }
    });
    el.addEventListener('composer:error', (e) => toast(e.detail, 'warning', { delay: 7000 }));

    const current = () => channels.find(c => c.id === channelId);

    /** scroll: 'bottom' (jump to newest), 'prepend' (older page added above), 'auto' (stick to bottom only if already there). */
    function drawLog({ scroll = 'bottom' } = {}) {
        const list = [...messages.values()].sort((a, b) => a.createdAt - b.createdAt);
        const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
        const prevHeight = log.scrollHeight, prevTop = log.scrollTop;
        render(log, list.length
            ? html`${hasOlder ? html`<div class="text-center py-2"><button type="button" class="btn btn-sm btn-outline-secondary" id="ch-older" data-busy-text="Loading…">Load older messages</button></div>` : ''}
                ${list.map(m => messageHtml(m, { reply: true, del: true, react: true, pollEnd: true }))}`
            : emptyState('chat', 'No messages to show in this channel.'));
        paintEmbeds(log);
        if (scroll === 'prepend') log.scrollTop = prevTop + (log.scrollHeight - prevHeight);
        else if (scroll === 'bottom' || nearBottom) log.scrollTop = log.scrollHeight;
        else log.scrollTop = prevTop;
    }

    async function fetchPage(before) {
        const params = new URLSearchParams({ limit: String(PAGE) });
        if (before) params.set('before', before);
        if ($('#ch-adonis-only', el).checked) params.set('adonisOnly', '1');
        return api.get(`/guilds/${guildId}/channels/${channelId}/messages?${params}`);
    }

    async function loadHistory() {
        if (!channelId) return;
        const ch = current();
        if (ch && !ch.botCanRead) { render(log, emptyState('eye-slash', 'Adonis cannot read the history of this channel (needs View Channel and Read Message History).')); return; }
        render(log, spinner('Loading messages…'));
        try {
            const page = await fetchPage();
            messages = new Map(page.map(m => [m.id, m]));
            hasOlder = page.length >= PAGE && !$('#ch-adonis-only', el).checked;
            drawLog();
        } catch (err) {
            render(log, errorState(err, 'ch-retry'));
            $('#ch-retry', el)?.addEventListener('click', loadHistory);
        }
    }

    /** Poll: merge the newest page, dropping messages in that window that were deleted. */
    async function refreshLatest() {
        if (!channelId || destroyed || current()?.botCanRead === false) return;
        try {
            const page = await fetchPage();
            if (!page.length) return;
            const oldest = page[0].createdAt;
            const ids = new Set(page.map(m => m.id));
            let changed = false;
            for (const [id, m] of messages) if (m.createdAt >= oldest && !ids.has(id)) { messages.delete(id); changed = true; }
            for (const m of page) {
                const prev = messages.get(m.id);
                if (!prev || messageSig(prev) !== messageSig(m)) { messages.set(m.id, m); changed = true; }
            }
            if (changed) drawLog({ scroll: 'auto' });
        } catch { /* banner/connection state already shows problems */ }
    }

    async function loadExpressions() {
        try {
            expr = await api.get(`/guilds/${guildId}/expressions${channelId ? `?channelId=${channelId}` : ''}`);
            composer.setExpressions(expr);
            reactPicker.setLibrary(expr);
            render($('#cm-policy', el), policyNote(expr));
        } catch (err) {
            render($('#cm-policy', el), html`<div class="small text-danger mt-2">${err.message}</div>`);
        }
    }

    async function loadSendLog() {
        const list = $('#cl-list', el);
        try {
            const rows = await api.get(`/guilds/${guildId}/chat/log?limit=25`);
            render(list, rows.length ? html`${rows.map(r => html`<li class="list-group-item">
                <div class="d-flex gap-2"><span class="fw-semibold">${r.actorName || r.actorId || 'Unknown'}</span><span class="adn-badge">${r.action}</span><span class="ms-auto text-body-secondary">${fmtDate(r.at)}</span></div>
                <div class="text-body-secondary">${r.summary}</div></li>`)}`
                : html`<li class="list-group-item text-body-secondary">Nothing sent from the dashboard yet.</li>`);
        } catch (err) {
            render(list, html`<li class="list-group-item text-danger">${err.message}</li>`);
        }
    }

    function syncSendState() {
        const ch = current();
        sendBtn.disabled = !ch || !ch.botCanSend;
        sendBtn.title = !ch ? 'Choose a channel first' : ch.botCanSend ? '' : 'Adonis cannot post in this channel';
    }

    async function selectChannel(id) {
        channelId = id;
        if (id) sessionStorage.setItem(storeKey, id); else sessionStorage.removeItem(storeKey);
        composer.setReply(null);
        reactPicker.close();
        syncSendState();
        if (!id) { render(log, emptyState('chat-dots', 'Pick a channel to see its recent messages.')); return; }
        await Promise.all([loadHistory(), loadExpressions()]);
    }

    // ----- reactions + polls -----
    function replaceMessage(m) {
        if (!m || m.channelId !== channelId) return;
        messages.set(m.id, m);
        drawLog({ scroll: 'auto' });
    }

    async function addReaction(messageId, token) {
        try {
            const res = await api.post(`/guilds/${guildId}/chat/${channelId}/${messageId}/reactions`, { emoji: token });
            replaceMessage(res.message);
        } catch (err) { toastError(err, 'No reaction added'); }
    }

    async function removeReaction(messageId, token) {
        try {
            const res = await api.del(`/guilds/${guildId}/chat/${channelId}/${messageId}/reactions?emoji=${encodeURIComponent(token)}`);
            replaceMessage(res.message);
        } catch (err) { toastError(err, 'Reaction not removed'); }
    }

    // ----- events -----
    select.addEventListener('change', () => selectChannel(select.value));
    $('#ch-adonis-only', el).addEventListener('change', loadHistory);
    $('#ch-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, loadHistory));
    $('#cl-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, loadSendLog));

    log.addEventListener('click', async (e) => {
        const older = e.target.closest('#ch-older');
        if (older) {
            const oldest = [...messages.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
            await withBusy(older, async () => {
                try {
                    const page = await fetchPage(oldest?.id);
                    page.forEach(m => messages.set(m.id, m));
                    hasOlder = page.length >= PAGE;
                    drawLog({ scroll: 'prepend' });
                } catch (err) { toastError(err); }
            });
            return;
        }
        const reactBtn = e.target.closest('[data-react]');
        if (reactBtn) {
            const m = messages.get(reactBtn.dataset.react);
            reactTo = reactBtn.dataset.react;
            reactPicker.open(`React as Adonis to ${m?.author?.name || 'this message'}`);
            reactPicker.panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            return;
        }
        const chip = e.target.closest('[data-reaction]');
        if (chip && !chip.disabled) {
            const id = chip.closest('.adn-msg')?.dataset.id;
            if (!id) return;
            chip.disabled = true;
            await (chip.classList.contains('is-me') ? removeReaction(id, chip.dataset.reaction) : addReaction(id, chip.dataset.reaction));
            if (chip.isConnected) chip.disabled = false;
            return;
        }
        const endBtn = e.target.closest('[data-end-poll]');
        if (endBtn) {
            if (!(await confirmDialog({ title: 'End this poll now?', body: 'Voting closes immediately and the results become final. This is logged.', confirmText: 'End poll' }))) return;
            await withBusy(endBtn, async () => {
                try {
                    const res = await api.post(`/guilds/${guildId}/chat/${channelId}/${endBtn.dataset.endPoll}/poll/end`, {});
                    replaceMessage(res.message);
                    toast('Poll ended.', 'success');
                    loadSendLog();
                } catch (err) { toastError(err, 'Poll not ended'); }
            });
            return;
        }
        const replyBtn = e.target.closest('[data-reply]');
        if (replyBtn) { composer.setReply(messages.get(replyBtn.dataset.reply)); return; }
        const delBtn = e.target.closest('[data-delete]');
        if (delBtn) {
            const id = delBtn.dataset.delete;
            if (!(await confirmDialog({ title: 'Delete this message?', body: 'The message Adonis sent will be removed from Discord. This is logged.', confirmText: 'Delete', danger: true }))) return;
            try {
                await api.del(`/guilds/${guildId}/chat/${channelId}/${id}`);
                messages.delete(id);
                drawLog({ scroll: 'auto' });
                toast('Message deleted.', 'success');
                loadSendLog();
            } catch (err) { toastError(err, 'Not deleted'); }
        }
    });

    $('#cm-form', el).addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!channelId) return toast('Choose a channel first.', 'warning');
        let body;
        try { body = await composer.body(); } catch (err) { return toast(err.message, 'warning'); }
        body.channelId = channelId;
        await withBusy(sendBtn, async () => {
            try {
                const res = await api.post(`/guilds/${guildId}/chat`, body, { timeoutMs: 60_000 });
                const notes = [];
                if (res.stickerMode === 'image') notes.push('The sticker was sent as an image.');
                if (res.emojiStripped) notes.push('External emojis this server does not allow were shown as :name: (or left off poll answers).');
                toast([body.poll ? 'Poll posted as Adonis.' : 'Sent as Adonis.', ...notes].join(' '), notes.length ? 'warning' : 'success', { delay: notes.length ? 8000 : 4500 });
                composer.reset();
                if (res.message?.channelId === channelId) { messages.set(res.message.id, res.message); drawLog(); }
                loadSendLog();
            } catch (err) { toastError(err, 'Not sent'); }
        });
    });

    // ----- initial load -----
    try {
        channels = await api.get(`/guilds/${guildId}/chat/channels`);
    } catch (err) {
        render(el, errorState(err));
        return { isDirty: () => false };
    }
    if (!channels.some(c => c.id === channelId)) channelId = '';
    render(select, channelOptions(channels, channelId));
    select.disabled = false;
    syncSendState();
    loadSendLog();
    if (channelId) await selectChannel(channelId); else loadExpressions();

    poller = createPoller(refreshLatest, 20_000, { immediate: false });

    return {
        isDirty: () => composer.isDirty(),
        destroy() { destroyed = true; poller?.stop(); composer.destroy(); }
    };
}

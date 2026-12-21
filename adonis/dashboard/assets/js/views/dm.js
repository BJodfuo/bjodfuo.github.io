// ============================================================
// DIRECT MESSAGES — Bot Global Admins only (#/dm)
// ============================================================
// The API checks the recipient (real user, not a bot, shares a server with
// Adonis), rate-limits sends (6/min, 60/hour per admin; 3/min per recipient)
// and writes every send and every history view to the global audit log.
// Server tone settings never apply in DMs.
// ============================================================

import { api } from '../api.js';
import { $, html, render, toast, toastError, withBusy, spinner, emptyState, errorState, fmtDate } from '../ui.js';
import { composerHtml, createComposer, messageHtml, paintEmbeds } from '../composer.js';

export default {
    title: 'Direct messages',
    async mount(el) {
        let recipient = null;

        render(el, html`
            <div class="adn-page-head">
                <div><h1>Direct messages</h1><div class="adn-sub">Send a DM as Adonis. Bot admins only. Every send and history view is audit-logged.</div></div>
            </div>
            <div class="row g-3">
                <div class="col-xl-7">
                    <section class="adn-card" aria-labelledby="dm-h">
                        <div class="adn-card-head flex-wrap">
                            <h2 id="dm-h" class="me-2"><i class="bi bi-person me-1"></i>Recipient</h2>
                            <form class="d-flex gap-2 flex-grow-1" id="dm-lookup" novalidate>
                                <label class="visually-hidden" for="dm-user">Discord user ID</label>
                                <input class="form-control form-control-sm" id="dm-user" inputmode="numeric" maxlength="20" placeholder="Discord user ID" autocomplete="off">
                                <button class="btn btn-sm btn-outline-secondary text-nowrap" type="submit" data-busy-text="Opening…"><i class="bi bi-chat-left-text me-1"></i>Open conversation</button>
                            </form>
                        </div>
                        <div class="adn-chat-log" id="dm-log" aria-live="polite">${emptyState('envelope', 'Enter a user ID to open the conversation. Opening it is logged.')}</div>
                    </section>
                </div>
                <div class="col-xl-5">
                    <section class="adn-card" aria-labelledby="dmc-h">
                        <div class="adn-card-head"><h2 id="dmc-h"><i class="bi bi-send me-1"></i>Message</h2></div>
                        <form class="adn-card-body" id="dm-form" novalidate>
                            <div class="small mb-2" id="dm-to">To: <span class="text-body-secondary">nobody yet</span></div>
                            ${composerHtml('dmc', { emojis: true, placeholder: 'Write a DM…' })}
                            <div class="small text-body-secondary mt-2"><i class="bi bi-shield-check me-1"></i>Mentions never ping in DMs. Adonis adds nothing to your text.</div>
                            <div class="d-flex mt-3"><button type="submit" class="btn btn-adn btn-sm ms-auto" id="dm-send" data-busy-text="Sending…" disabled><i class="bi bi-send me-1"></i>Send DM</button></div>
                        </form>
                    </section>
                    <section class="adn-card mt-3" aria-labelledby="dml-h">
                        <div class="adn-card-head"><h2 id="dml-h"><i class="bi bi-clock-history me-1"></i>DM log</h2>
                            <button class="btn btn-sm btn-outline-secondary ms-auto" id="dml-refresh" aria-label="Refresh DM log" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                        <div class="adn-card-body p-0"><ul class="list-group list-group-flush small" id="dml-list"></ul></div>
                    </section>
                </div>
            </div>`);

        const log = $('#dm-log', el);
        const composer = createComposer(el, 'dmc');
        el.addEventListener('composer:error', (e) => toast(e.detail, 'warning', { delay: 7000 }));
        // Every emoji Adonis can use works in DMs (its app emojis and every server's).
        api.get('/dm/expressions').then(data => composer.setExpressions(data)).catch(() => { /* Unicode emojis still work */ });

        function drawConversation(messages) {
            render(log, messages.length ? html`${messages.map(m => messageHtml(m))}` : emptyState('chat', 'No messages with this user yet.'));
            paintEmbeds(log);
            log.scrollTop = log.scrollHeight;
        }

        async function open(userId) {
            render(log, spinner('Opening conversation…'));
            try {
                const data = await api.get(`/dm/${userId}/messages?limit=30`);
                recipient = data.recipient;
                render($('#dm-to', el), html`To: <strong>${recipient.displayName}</strong> <span class="adn-id">@${recipient.username} · ${recipient.id}</span>`);
                $('#dm-send', el).disabled = false;
                drawConversation(data.messages);
            } catch (err) {
                recipient = null;
                $('#dm-send', el).disabled = true;
                render($('#dm-to', el), html`To: <span class="text-body-secondary">nobody yet</span>`);
                render(log, errorState(err));
            }
        }

        async function loadLog() {
            const list = $('#dml-list', el);
            try {
                const rows = await api.get('/dm/log?limit=50');
                render(list, rows.length ? html`${rows.map(r => html`<li class="list-group-item">
                    <div class="d-flex gap-2"><span class="fw-semibold">${r.actorName || r.actorId}</span><span class="adn-badge">${r.action}</span><span class="ms-auto text-body-secondary">${fmtDate(r.at)}</span></div>
                    <div class="text-body-secondary">${r.summary}</div></li>`)}` : html`<li class="list-group-item text-body-secondary">No DMs sent yet.</li>`);
            } catch (err) {
                render(list, html`<li class="list-group-item text-danger">${err.message}</li>`);
            }
        }

        $('#dm-lookup', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const userId = $('#dm-user', el).value.trim();
            if (!/^\d{17,20}$/.test(userId)) return toast('Enter a valid Discord user ID (17–20 digits).', 'warning');
            await withBusy(e.submitter, () => open(userId));
            loadLog();
        });

        $('#dm-form', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!recipient) return toast('Open a conversation first.', 'warning');
            let body;
            try { body = await composer.body(); } catch (err) { return toast(err.message, 'warning'); }
            body.userId = recipient.id;
            await withBusy($('#dm-send', el), async () => {
                try {
                    const res = await api.post('/dm', body, { timeoutMs: 60_000 });
                    toast(`DM sent to ${res.recipient.displayName}.`, 'success');
                    composer.reset();
                    await open(recipient.id);
                    loadLog();
                } catch (err) { toastError(err, 'DM not sent'); }
            });
        });
        $('#dml-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, loadLog));

        loadLog();
        return { isDirty: () => composer.isDirty(), destroy: () => composer.destroy() };
    }
};

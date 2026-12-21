// ============================================================
// GLOBAL ANNOUNCEMENTS — Bot Global Admins only (#/announcements)
// ============================================================
// Consent first: only servers whose admins picked an announcements
// channel (Server → Settings) can receive one. Preview (dry run) shows
// exactly where it would go; sending runs in the background on the bot
// (about one server every 1.2 s) and is audit-logged per delivery.
// ============================================================

import { api } from '../api.js';
import { $, html, render, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState, fmtNum } from '../ui.js';
import { composerHtml, createComposer } from '../composer.js';

function targetsTable(targets) {
    if (!targets.length) return emptyState('megaphone', 'No server has opted in yet. Server admins opt in under Server → Settings → Adonis announcements.');
    return html`<div class="table-responsive"><table class="table table-sm adn-table">
        <thead><tr><th>Server</th><th>Channel</th><th>Status</th></tr></thead>
        <tbody>${targets.map(t => html`<tr>
            <td><div class="fw-semibold">${t.guildName}</div><div class="adn-id">${t.guildId}</div></td>
            <td class="small">${t.channelName ? `#${t.channelName}` : t.channelId}</td>
            <td>${t.deliverable ? html`<span class="adn-badge is-ok"><i class="bi bi-check"></i>Ready</span>` : html`<span class="adn-badge is-bad" title="${t.problem}"><i class="bi bi-x"></i>${t.problem}</span>`}</td>
        </tr>`)}</tbody></table></div>`;
}

export default {
    title: 'Announcements',
    async mount(el) {
        let jobTimer = null;
        let destroyed = false;

        render(el, html`
            <div class="adn-page-head">
                <div><h1>Announcements</h1><div class="adn-sub">Post an update in every server that opted in. Bot admins only. Mentions never ping.</div></div>
            </div>
            <div class="row g-3">
                <div class="col-xl-6">
                    <section class="adn-card" aria-labelledby="an-h">
                        <div class="adn-card-head"><h2 id="an-h"><i class="bi bi-megaphone me-1"></i>Compose</h2></div>
                        <form class="adn-card-body" id="an-form" novalidate>
                            ${composerHtml('anc', { emojis: true, placeholder: 'What’s new with Adonis?' })}
                            <div class="d-flex flex-wrap gap-2 mt-3">
                                <button type="button" class="btn btn-sm btn-outline-secondary" id="an-preview" data-busy-text="Checking…"><i class="bi bi-eye me-1"></i>Preview recipients</button>
                                <button type="submit" class="btn btn-sm btn-danger ms-auto" id="an-send" data-busy-text="Starting…" disabled><i class="bi bi-send me-1"></i>Send</button>
                            </div>
                            <div class="form-text">Run a preview first; it checks the message and lists exactly which servers would receive it. At most 3 sends per 10 minutes.</div>
                        </form>
                    </section>
                    <section class="adn-card mt-3" id="an-job-card" hidden aria-labelledby="an-job-h">
                        <div class="adn-card-head"><h2 id="an-job-h"><i class="bi bi-activity me-1"></i>Delivery</h2></div>
                        <div class="adn-card-body" id="an-job"></div>
                    </section>
                </div>
                <div class="col-xl-6">
                    <section class="adn-card" aria-labelledby="ant-h">
                        <div class="adn-card-head"><h2 id="ant-h"><i class="bi bi-hdd-stack me-1"></i>Opted-in servers</h2><span class="small text-body-secondary ms-auto" id="an-count"></span>
                            <button class="btn btn-sm btn-outline-secondary" id="ant-refresh" aria-label="Refresh" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                        <div id="an-targets">${spinner()}</div>
                    </section>
                </div>
            </div>`);

        const composer = createComposer(el, 'anc', { onChange: () => { $('#an-send', el).disabled = true; } });
        el.addEventListener('composer:error', (e) => toast(e.detail, 'warning', { delay: 7000 }));
        // Announcements reach many servers: offer only emojis that render everywhere
        // (standard emojis + Adonis' own app emojis), not one server's custom emojis.
        api.get('/dm/expressions').then(data => composer.setExpressions({
            groups: (data.groups || []).filter(g => g.kind === 'app'),
            emojis: (data.emojis || []).filter(e => e.group === 'app')
        })).catch(() => { /* Unicode emojis still work */ });
        let previewCount = 0;

        async function loadTargets() {
            try {
                const data = await api.get('/announcements/targets');
                $('#an-count', el).textContent = `${fmtNum(data.optedIn)} of ${fmtNum(data.totalServers)} servers`;
                render($('#an-targets', el), targetsTable(data.targets));
            } catch (err) {
                render($('#an-targets', el), errorState(err));
            }
        }

        function drawJob(job) {
            $('#an-job-card', el).hidden = false;
            const done = job.sent + job.failed;
            const pct = job.total ? Math.round((done / job.total) * 100) : 100;
            render($('#an-job', el), html`
                <div class="d-flex small mb-1"><span>${job.status === 'running' ? 'Sending…' : job.status === 'finished' ? 'Finished' : 'Stopped with an error'}</span>
                    <span class="ms-auto">${fmtNum(job.sent)} sent · ${fmtNum(job.failed)} failed · ${fmtNum(job.total)} total</span></div>
                <div class="progress mb-3" role="progressbar" aria-label="Delivery progress" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" id="an-bar"></div></div>
                <ul class="list-unstyled small mb-0">${job.results.filter(r => !r.ok).map(r => html`<li class="text-danger"><i class="bi bi-x-circle me-1"></i>${r.guildName}: ${r.error}</li>`)}</ul>`);
            $('#an-bar', el).style.width = `${pct}%`;
        }

        async function pollJob(jobId) {
            if (destroyed) return;
            try {
                const job = await api.get(`/announcements/jobs/${jobId}`);
                drawJob(job);
                if (job.status === 'running') { jobTimer = setTimeout(() => pollJob(jobId), 2500); return; }
                toast(`Announcement finished: ${job.sent} sent, ${job.failed} failed.`, job.failed ? 'warning' : 'success');
            } catch (err) {
                toastError(err, 'Could not read delivery progress');
            }
        }

        $('#an-preview', el).addEventListener('click', async (e) => {
            let body;
            try { body = await composer.body(); } catch (err) { return toast(err.message, 'warning'); }
            await withBusy(e.currentTarget, async () => {
                try {
                    const res = await api.post('/announcements', { ...body, dryRun: true }, { timeoutMs: 60_000 });
                    render($('#an-targets', el), targetsTable(res.targets));
                    previewCount = res.deliverable;
                    $('#an-send', el).disabled = !res.deliverable;
                    $('#an-send', el).innerHTML = `<i class="bi bi-send me-1"></i>Send to ${res.deliverable} server${res.deliverable === 1 ? '' : 's'}`;
                    toast(res.deliverable ? `Looks good. ${res.deliverable} server(s) can receive it.` : 'No opted-in server can receive it right now.', res.deliverable ? 'info' : 'warning');
                } catch (err) { toastError(err, 'Preview failed'); }
            });
        });

        $('#an-form', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            let body;
            try { body = await composer.body(); } catch (err) { return toast(err.message, 'warning'); }
            const ok = await confirmDialog({
                title: `Send to ${previewCount} server${previewCount === 1 ? '' : 's'}?`,
                body: 'The announcement will be posted in every opted-in server listed. This cannot be undone from the dashboard.',
                confirmText: 'Send announcement',
                danger: true
            });
            if (!ok) return;
            await withBusy($('#an-send', el), async () => {
                try {
                    const res = await api.post('/announcements', { ...body, dryRun: false }, { timeoutMs: 60_000 });
                    composer.reset();
                    drawJob(res.job);
                    pollJob(res.job.id);
                } catch (err) { toastError(err, 'Not sent'); }
            });
            $('#an-send', el).disabled = true;
        });
        $('#ant-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, loadTargets));

        await loadTargets();
        return {
            isDirty: () => composer.isDirty(),
            destroy() { destroyed = true; clearTimeout(jobTimer); composer.destroy(); }
        };
    }
};

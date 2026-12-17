// ============================================================
// BACKUP — export / import JSON configuration backups
// ============================================================
// Export: GET /backup → downloads adonis-backup-<date>.json
// Import: file → dry run (shows planned + skipped) → confirm → apply.
// Import is merge-only on the server: it never deletes anything.
// ============================================================

import { api } from '../api.js';
import { $, $$, html, render, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState, downloadJson, readJsonFile, stamp } from '../ui.js';
import { guildIcon } from './guilds.js';

const SECTION_LABELS = { ai: 'AI switches & model', rules: 'Personality rules', presence: 'Bot presence', guilds: 'Server configs & role shops' };

export default {
    title: 'Backup',
    async mount(el) {
        render(el, html`
            <div class="adn-page-head">
                <div><h1>Backup</h1><div class="adn-sub">Download your configuration as JSON, or restore it from a file.</div></div>
            </div>
            <div class="row g-3">
                <div class="col-xl-5">
                    <div class="adn-card h-100">
                        <div class="adn-card-head"><h2><i class="bi bi-cloud-arrow-down me-1"></i>Export</h2></div>
                        <div class="adn-card-body">
                            <p class="small text-body-secondary">Includes AI settings, dashboard rules override (if any), presence, and each selected server's config + role shop. Economy balances are not included.</p>
                            <div class="d-flex align-items-center mb-2">
                                <span class="fw-semibold small">Servers</span>
                                <button class="btn btn-link btn-sm ms-auto p-0" id="ex-all" type="button">Select all</button>
                                <span class="mx-1 text-body-secondary">·</span>
                                <button class="btn btn-link btn-sm p-0" id="ex-none" type="button">None</button>
                            </div>
                            <div id="ex-guilds" class="border rounded-3 p-2 mb-3 overflow-auto" style="max-height:260px">${spinner()}</div>
                            <button class="btn btn-adn w-100" id="ex-go" data-busy-text="Exporting…"><i class="bi bi-download me-1"></i>Download backup</button>
                        </div>
                    </div>
                </div>
                <div class="col-xl-7">
                    <div class="adn-card h-100">
                        <div class="adn-card-head"><h2><i class="bi bi-cloud-arrow-up me-1"></i>Import</h2></div>
                        <div class="adn-card-body">
                            <label class="form-label small" for="im-file">Backup file (.json)</label>
                            <input type="file" class="form-control form-control-sm mb-3" id="im-file" accept="application/json,.json">
                            <div id="im-summary"></div>
                        </div>
                    </div>
                </div>
            </div>`);

        // ---------- export ----------
        try {
            const guilds = await api.get('/guilds');
            render($('#ex-guilds', el), guilds.length ? html`${guilds.map(g => html`
                <label class="d-flex align-items-center gap-2 p-1 rounded small">
                    <input class="form-check-input mt-0" type="checkbox" value="${g.id}" checked>
                    ${guildIcon(g)}<span class="text-truncate">${g.name}</span><span class="adn-id ms-auto">${g.id}</span>
                </label>`)}` : emptyState('hdd-stack', 'No servers.'));
        } catch (err) {
            render($('#ex-guilds', el), errorState(err));
        }
        const boxes = () => $$('#ex-guilds input[type=checkbox]', el);
        $('#ex-all', el).addEventListener('click', () => boxes().forEach(b => { b.checked = true; }));
        $('#ex-none', el).addEventListener('click', () => boxes().forEach(b => { b.checked = false; }));
        $('#ex-go', el).addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
            const all = boxes();
            const picked = all.filter(b => b.checked).map(b => b.value);
            const query = picked.length === all.length ? 'all' : picked.join(',');
            if (!query) return toast('Select at least one server (or all).', 'warning');
            try {
                const backup = await api.get(`/backup?guilds=${encodeURIComponent(query)}`, { timeoutMs: 60_000 });
                downloadJson(`adonis-backup-${stamp()}.json`, backup);
                toast(`Backup downloaded (${Object.keys(backup.guilds).length} server${Object.keys(backup.guilds).length === 1 ? '' : 's'}).`, 'success');
            } catch (err) { toastError(err, 'Export failed'); }
        }));

        // ---------- import ----------
        let backup = null;
        const summary = $('#im-summary', el);

        $('#im-file', el).addEventListener('change', async (e) => {
            const file = e.target.files[0];
            backup = null;
            summary.replaceChildren();
            if (!file) return;
            try {
                backup = await readJsonFile(file);
                if (backup?.format !== 'adonis-dashboard-backup') throw new Error('This is not an Adonis dashboard backup file.');
            } catch (err) {
                backup = null;
                render(summary, html`<div class="alert alert-danger small py-2">${err.message}</div>`);
                return;
            }
            const guildCount = Object.keys(backup.guilds || {}).length;
            const has = { ai: Boolean(backup.ai), rules: Boolean(backup.ai?.rules), presence: Boolean(backup.presence), guilds: guildCount > 0 };
            render(summary, html`
                <div class="small mb-2">Exported <strong>${backup.exportedAt ? new Date(backup.exportedAt).toLocaleString() : 'unknown date'}</strong>${backup.exportedBy ? ` by ${backup.exportedBy}` : ''} · ${guildCount} server${guildCount === 1 ? '' : 's'}</div>
                <div class="fw-semibold small mb-1">Sections to restore</div>
                <div class="mb-3">${Object.entries(SECTION_LABELS).map(([k, label]) => html`
                    <div class="form-check"><input class="form-check-input" type="checkbox" id="im-s-${k}" value="${k}" ${has[k] ? 'checked' : 'disabled'}>
                    <label class="form-check-label small" for="im-s-${k}">${label}${has[k] ? '' : ' (not in file)'}</label></div>`)}</div>
                <button class="btn btn-outline-secondary btn-sm" id="im-preview" data-busy-text="Checking…"><i class="bi bi-eye me-1"></i>Preview changes (dry run)</button>
                <div id="im-result" class="mt-3"></div>`);
            $('#im-preview', el).addEventListener('click', (ev) => withBusy(ev.currentTarget, () => run(true)));
        });

        const selectedSections = () => $$('#im-summary input[type=checkbox]:checked', el).map(b => b.value);

        function resultTable(title, list, cls) {
            if (!list.length) return '';
            return html`<div class="fw-semibold small mt-2 ${cls}">${title} (${list.length})</div>
                <div class="table-responsive"><table class="table table-sm adn-table"><tbody>
                ${list.map(x => html`<tr><td class="text-nowrap"><span class="adn-badge">${x.section}</span></td><td class="small">${x.target}</td><td class="small">${x.summary || x.reason}</td></tr>`)}
                </tbody></table></div>`;
        }

        async function run(dryRun) {
            const sections = selectedSections();
            if (!sections.length) return toast('Select at least one section.', 'warning');
            const out = $('#im-result', el);
            try {
                const r = await api.post('/backup/import', { backup, dryRun, sections }, { timeoutMs: 60_000 });
                if (dryRun) {
                    render(out, html`
                        ${r.planned.length ? '' : html`<div class="alert alert-secondary small py-2">Nothing to apply.</div>`}
                        ${resultTable('Will apply', r.planned, 'text-success')}
                        ${resultTable('Will skip', r.skipped, 'text-warning')}
                        ${r.planned.length ? html`<button class="btn btn-adn btn-sm mt-2" id="im-apply" data-busy-text="Applying…"><i class="bi bi-check2-all me-1"></i>Apply ${r.planned.length} change${r.planned.length === 1 ? '' : 's'}</button>` : ''}`);
                    $('#im-apply', el)?.addEventListener('click', async (ev) => {
                        if (!(await confirmDialog({ title: 'Apply this backup?', body: `${r.planned.length} change(s) will be written. Existing values not in the file are kept.`, confirmText: 'Apply backup' }))) return;
                        await withBusy(ev.currentTarget, () => run(false));
                    });
                } else {
                    render(out, html`${resultTable('Applied', r.applied, 'text-success')}${resultTable('Skipped', r.skipped, 'text-warning')}`);
                    toast(`Backup applied: ${r.applied.length} change(s)${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}.`, r.skipped.length ? 'warning' : 'success');
                }
            } catch (err) {
                toastError(err, dryRun ? 'Preview failed' : 'Import failed');
            }
        }

        return { isDirty: () => false };
    }
};

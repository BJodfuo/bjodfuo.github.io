// ============================================================
// AI CHAT — global switch, Gemini model, personality rules editor
// ============================================================
// Rules = src/config/adonis_rules.jsonc. Saving writes a Firebase
// override and the file itself; aimessages.js hot-reloads it, so the
// new personality is live immediately and survives Render redeploys.
// ============================================================

import { api } from '../api.js';
import { $, html, render, fmtDate, toast, toastError, withBusy, confirmDialog, spinner, errorState, downloadJson, readJsonFile, stamp } from '../ui.js';

export default {
    title: 'AI Chat',
    async mount(el) {
        render(el, spinner('Loading AI configuration…'));
        let settings, rulesInfo;
        try {
            [settings, rulesInfo] = await Promise.all([api.get('/ai'), api.get('/ai/rules')]);
        } catch (err) {
            render(el, errorState(err));
            return null;
        }
        let original = JSON.stringify(rulesInfo.rules, null, 2);

        render(el, html`
            <div class="adn-page-head">
                <div><h1>AI Chat</h1><div class="adn-sub">Gemini settings and Adonis' personality rules.</div></div>
            </div>
            <div class="row g-3">
                <div class="col-xl-4">
                    <div class="adn-card mb-3">
                        <div class="adn-card-head"><h2>Runtime</h2></div>
                        <div class="adn-card-body">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <div><div class="fw-semibold">AI replies (global)</div><div class="small text-body-secondary">Overrides every server's own toggle when off.</div></div>
                                <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" id="ai-global" aria-label="AI replies enabled globally"></div>
                            </div>
                            <form id="ai-model-form" novalidate>
                                <label class="form-label small" for="ai-model">Gemini model</label>
                                <div class="input-group input-group-sm">
                                    <input class="form-control adn-mono" id="ai-model" maxlength="64" spellcheck="false" autocomplete="off">
                                    <button class="btn btn-adn" type="submit" data-busy-text="…">Save</button>
                                </div>
                                <div class="form-text">Leave empty to use the default (<span class="adn-mono" id="ai-default"></span>). Takes effect on the next AI request.</div>
                            </form>
                            <hr>
                            <dl class="row small mb-0">
                                <dt class="col-7 fw-normal text-body-secondary">Active model</dt><dd class="col-5 adn-mono text-truncate" id="ai-active"></dd>
                                <dt class="col-7 fw-normal text-body-secondary">API keys configured</dt><dd class="col-5" id="ai-keys"></dd>
                            </dl>
                        </div>
                    </div>
                    <div class="adn-card">
                        <div class="adn-card-head"><h2>Rules source</h2></div>
                        <div class="adn-card-body small" id="ai-source"></div>
                    </div>
                </div>
                <div class="col-xl-8">
                    <div class="adn-card">
                        <div class="adn-card-head"><h2>Personality rules <span class="adn-mono text-body-secondary fw-normal">adonis_rules.jsonc</span></h2>
                            <div class="ms-auto d-flex flex-wrap gap-2">
                                <button class="btn btn-sm btn-outline-secondary" id="ru-format" title="Pretty-print"><i class="bi bi-text-indent-left"></i></button>
                                <label class="btn btn-sm btn-outline-secondary mb-0" title="Load a JSON file into the editor"><i class="bi bi-upload"></i><input type="file" accept="application/json,.json,.jsonc" id="ru-file" hidden></label>
                                <button class="btn btn-sm btn-outline-secondary" id="ru-download" title="Download"><i class="bi bi-download"></i></button>
                                <button class="btn btn-sm btn-outline-secondary" id="ru-revert">Revert</button>
                                <button class="btn btn-sm btn-outline-danger" id="ru-reset" data-busy-text="…">Reset to repo</button>
                                <button class="btn btn-sm btn-adn" id="ru-save" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save &amp; apply</button>
                            </div>
                        </div>
                        <div class="adn-card-body">
                            <textarea class="form-control adn-editor" id="ru-editor" spellcheck="false" rows="24" aria-label="Personality rules JSON"></textarea>
                            <div class="d-flex flex-wrap gap-3 small mt-2"><span id="ru-status"></span><span class="ms-auto text-body-secondary" id="ru-size"></span></div>
                        </div>
                    </div>
                </div>
            </div>`);

        const editor = $('#ru-editor', el);
        editor.value = original;

        function paintSettings() {
            $('#ai-global', el).checked = settings.globalActive;
            $('#ai-model', el).value = settings.modelOverride || '';
            $('#ai-model', el).placeholder = settings.envDefaultModel;
            $('#ai-default', el).textContent = settings.envDefaultModel;
            $('#ai-active', el).textContent = settings.model;
            $('#ai-keys', el).textContent = `${settings.keysConfigured} of 3`;
        }
        function paintSource() {
            render($('#ai-source', el), rulesInfo.source === 'dashboard'
                ? html`<span class="adn-badge is-accent mb-2"><i class="bi bi-cloud-check"></i>Dashboard override</span>
                    <p class="mb-1">Saved ${fmtDate(rulesInfo.updatedAt)} by ${rulesInfo.updatedBy || 'unknown'}.</p>
                    <p class="mb-0 text-body-secondary">Stored in Firebase and re-applied on every restart. “Reset to repo” goes back to the file in your Git repo.</p>`
                : html`<span class="adn-badge mb-2"><i class="bi bi-git"></i>Repository file</span>
                    <p class="mb-0 text-body-secondary">Using the rules committed in the bot repo. Saving here creates a dashboard override.</p>`);
        }
        paintSettings();
        paintSource();

        const status = $('#ru-status', el);
        function validate() {
            try {
                const obj = JSON.parse(editor.value);
                if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Top level must be a JSON object.');
                const warn = ['bot_profile', 'hierarchy'].filter(k => !(k in obj));
                editor.classList.remove('is-invalid');
                status.className = warn.length ? 'text-warning' : 'text-success';
                status.textContent = `Valid JSON${warn.length ? ` · missing ${warn.join(', ')} (Adonis relies on these)` : ''}${editor.value !== original ? ' · unsaved changes' : ''}`;
                $('#ru-size', el).textContent = `${(new Blob([editor.value]).size / 1024).toFixed(1)} KB`;
                return obj;
            } catch (e) {
                editor.classList.add('is-invalid');
                status.className = 'text-danger';
                status.textContent = e.message;
                return null;
            }
        }
        editor.addEventListener('input', validate);
        editor.addEventListener('keydown', (e) => {
            if (e.key === 'Tab') { e.preventDefault(); editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end'); }
            if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); $('#ru-save', el).click(); }
        });
        validate();

        $('#ai-global', el).addEventListener('change', async (e) => {
            const want = e.target.checked;
            e.target.disabled = true;
            try {
                settings = await api.patch('/ai', { globalActive: want });
                paintSettings();
                toast(`AI replies ${want ? 'enabled' : 'disabled'} globally.`, want ? 'success' : 'warning');
            } catch (err) {
                e.target.checked = !want;
                toastError(err);
            } finally { e.target.disabled = false; }
        });

        $('#ai-model-form', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const model = $('#ai-model', el).value.trim();
            if (model && !/^[a-z0-9][a-z0-9.-]*$/i.test(model)) return toast('Model names use letters, numbers, dots and dashes only.', 'warning');
            await withBusy(e.submitter, async () => {
                try {
                    settings = await api.patch('/ai', { model });
                    paintSettings();
                    toast(model ? `Model set to ${settings.model}.` : 'Model reset to default.', 'success');
                } catch (err) { toastError(err); }
            });
        });

        $('#ru-format', el).addEventListener('click', () => { const o = validate(); if (o) { editor.value = JSON.stringify(o, null, 2); validate(); } });
        $('#ru-revert', el).addEventListener('click', () => { editor.value = original; validate(); });
        $('#ru-download', el).addEventListener('click', () => { const o = validate(); if (o) downloadJson(`adonis_rules-${stamp()}.json`, o); else toast('Fix the JSON errors first.', 'warning'); });
        $('#ru-file', el).addEventListener('change', async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            try {
                const obj = await readJsonFile(file);
                editor.value = JSON.stringify(obj, null, 2);
                validate();
                toast(`Loaded ${file.name} into the editor. Review, then Save & apply.`, 'info');
            } catch (err) { toastError(err); }
        });

        $('#ru-save', el).addEventListener('click', async (e) => {
            const rules = validate();
            if (!rules) return toast('Fix the JSON errors first.', 'warning');
            if (editor.value === original) return toast('No changes to save.', 'info');
            if (!(await confirmDialog({ title: 'Apply new personality rules?', body: 'Adonis will use these rules for every new AI reply, immediately.', confirmText: 'Save & apply' }))) return;
            await withBusy(e.currentTarget, async () => {
                try {
                    rulesInfo = await api.put('/ai/rules', { rules });
                    original = JSON.stringify(rulesInfo.rules, null, 2);
                    editor.value = original;
                    validate();
                    paintSource();
                    toast('Personality rules saved and live.', 'success');
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });

        $('#ru-reset', el).addEventListener('click', async (e) => {
            if (!(await confirmDialog({ title: 'Reset to repository rules?', body: 'This deletes the dashboard override and restores adonis_rules.jsonc from your Git repo. Download a copy first if you want to keep it.', confirmText: 'Reset', danger: true }))) return;
            await withBusy(e.currentTarget, async () => {
                try {
                    rulesInfo = await api.post('/ai/rules/reset');
                    original = JSON.stringify(rulesInfo.rules, null, 2);
                    editor.value = original;
                    validate();
                    paintSource();
                    toast('Rules restored from the repository.', 'success');
                } catch (err) { toastError(err); }
            });
        });

        return { isDirty: () => editor.value !== original };
    }
};

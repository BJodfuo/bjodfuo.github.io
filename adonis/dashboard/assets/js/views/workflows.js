// ============================================================
// SERVER TAB: WORKFLOWS  (#/guilds/<id>/workflows)
// ============================================================
// "When X happens, if Y, do Z". The editor is generated from the schema
// the API sends (the same definitions the bot validates against), so a
// new trigger, condition or action on the bot appears here by itself.
// Conditions and actions that need something the trigger doesn't give
// (e.g. "delete the message" on a member join) are not offered, and are
// flagged if the trigger changes under them. Off until turned on.
// ============================================================

import { api } from '../api.js';
import { $, $$, html, raw, render, timeAgo, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState } from '../ui.js';
import { channelOptions, roleOptions, mountChannelList } from './pickers.js';
import { featureCard, wireFeatureSwitch, variablesBlock, wireColorFields, HEX, postableChannels, chatChannels, unassignableReason, splitList } from './autokit.js';

const hex = (n) => (Number.isInteger(n) ? `#${n.toString(16).padStart(6, '0')}` : (typeof n === 'string' ? n : ''));
const DEFAULT_COLOR = '#5865f2';

/** Starting points; the member fills in channels and roles. */
const STARTERS = [
    ['welcome', 'door-open', 'Welcome message', { name: 'Welcome message', trigger: { type: 'member_join' }, conditions: [], actions: [{ type: 'send_message', content: 'Welcome to **{server}**, {user.mention}! 🎉', asEmbed: true }] }],
    ['goodbye', 'door-closed', 'Goodbye message', { name: 'Goodbye message', trigger: { type: 'member_leave' }, conditions: [], actions: [{ type: 'send_message', content: '**{user.name}** left the server. 👋' }] }],
    ['autorole', 'person-plus', 'Role on join', { name: 'Role on join', trigger: { type: 'member_join' }, conditions: [], actions: [{ type: 'add_role' }] }],
    ['keyword', 'chat-left-text', 'Keyword reply', { name: 'Keyword reply', cooldownSeconds: 30, trigger: { type: 'message' }, conditions: [{ type: 'text_contains', words: ['how do i join'], wholeWord: true }], actions: [{ type: 'reply', content: 'Hey {user.mention}, check the pinned messages!' }] }],
    ['reaction', 'emoji-smile', 'Reaction role', { name: 'Reaction role', trigger: { type: 'reaction_add', emoji: '✅' }, conditions: [], actions: [{ type: 'add_role' }] }],
    ['scheduled', 'alarm', 'Scheduled message', { name: 'Daily reminder', trigger: { type: 'schedule', intervalMinutes: 1440 }, conditions: [], actions: [{ type: 'send_message', content: 'Daily reminder: be kind and have fun! 💜' }] }],
    ['boost', 'gem', 'Boost thank-you', { name: 'Boost thank-you', trigger: { type: 'member_boost' }, conditions: [], actions: [{ type: 'send_message', content: 'Thank you for boosting **{server}**, {user.mention}! 💎', asEmbed: true }] }]
];

const clone = (x) => JSON.parse(JSON.stringify(x));

export async function mountWorkflows(el, guildId, { detail }) {
    render(el, spinner('Loading workflows…'));
    let data;
    let draft = null;       // the workflow being edited (id absent = new)
    let dirty = false;
    let lists = new Map();  // "path|key" -> channel list (channels fields)

    try {
        data = await api.get(`/guilds/${guildId}/workflows`);
    } catch (err) {
        render(el, errorState(err, 'wf-retry'));
        $('#wf-retry', el)?.addEventListener('click', () => mountWorkflows(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    const S = () => data.schema;
    const provides = () => new Set(S().triggers[draft.trigger.type]?.provides || []);
    const fits = (def) => def.needs.every(n => provides().has(n));

    // ============================================================
    // PAGE
    // ============================================================
    function draw({ skipEditor = false } = {}) {
        const s = data.settings;
        const full = data.workflows.length >= S().limits.maxWorkflows;
        render(el, html`
            ${featureCard({
                id: 'wf', icon: 'diagram-3', title: 'Workflows', enabled: s.enabled, command: '/workflow',
                text: 'Automate your server: when something happens (a member joins, a message is sent, a reaction is added…), check conditions, then run actions like sending a message or giving a role.'
            })}
            <div id="wf-editor"></div>
            <section class="adn-card" aria-labelledby="wf-list-h">
                <div class="adn-card-head"><h2 id="wf-list-h">Workflows <span class="text-body-secondary fw-normal">${data.workflows.length} / ${S().limits.maxWorkflows}</span></h2>
                    <button class="btn btn-sm btn-adn ms-auto" id="wf-new" ${full ? raw('disabled title="Limit reached"') : ''}><i class="bi bi-plus-lg me-1"></i>New workflow</button></div>
                ${!s.enabled && data.workflows.length ? html`<div class="alert alert-secondary small m-3 mb-0"><i class="bi bi-pause-circle me-1"></i>Workflows are off, so none of these run yet.</div>` : ''}
                <div class="adn-card-body border-bottom">
                    <div class="small text-body-secondary mb-2">Start from a template</div>
                    <div class="d-flex flex-wrap gap-2">${STARTERS.map(([id, icon, label]) => html`<button type="button" class="btn btn-sm btn-outline-secondary" data-starter="${id}" ${full ? raw('disabled') : ''}><i class="bi bi-${icon} me-1"></i>${label}</button>`)}</div>
                </div>
                <div class="table-responsive"><table class="table adn-table align-middle"><tbody id="wf-body">
                    ${data.workflows.map(w => {
                        const last = data.recentRuns.find(r => r.workflowId === w.id);
                        return html`<tr data-id="${w.id}">
                            <td class="adn-w-40"><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" data-toggle aria-label="${w.name} on or off" ${w.enabled ? raw('checked') : ''}></div></td>
                            <td><div class="fw-semibold">${w.name}</div><div class="small text-body-secondary">${w.summary}</div></td>
                            <td class="small text-body-secondary text-nowrap">${last ? html`${last.ok ? html`<i class="bi bi-check-circle text-success me-1"></i>` : html`<i class="bi bi-x-circle text-danger me-1" title="${last.error || ''}"></i>`}ran ${timeAgo(last.at)}` : ''}</td>
                            <td class="text-end text-nowrap">
                                <button class="btn btn-sm btn-outline-secondary" data-edit title="Edit" aria-label="Edit ${w.name}"><i class="bi bi-pencil"></i></button>
                                <button class="btn btn-sm btn-outline-secondary" data-copy title="Duplicate" aria-label="Duplicate ${w.name}" ${full ? raw('disabled') : ''}><i class="bi bi-copy"></i></button>
                                <button class="btn btn-sm btn-outline-danger" data-remove data-busy-text="…" title="Delete" aria-label="Delete ${w.name}"><i class="bi bi-trash"></i></button>
                            </td></tr>`;
                    })}
                </tbody></table></div>
                ${data.workflows.length ? '' : emptyState('diagram-3', 'No workflows yet. Pick a template above or press New workflow.')}
            </section>
            ${data.recentRuns.length ? html`<section class="adn-card mt-3" aria-labelledby="wf-runs-h">
                <div class="adn-card-head"><h2 id="wf-runs-h"><i class="bi bi-clock-history me-1"></i>Recent runs</h2><span class="small text-body-secondary ms-auto">Since Adonis last restarted</span></div>
                <div class="table-responsive"><table class="table table-sm adn-table mb-0"><tbody>
                    ${data.recentRuns.slice(0, 20).map(r => html`<tr>
                        <td class="small text-body-secondary text-nowrap">${timeAgo(r.at)}</td>
                        <td class="small">${r.name}</td>
                        <td class="small">${r.ok ? html`<span class="adn-badge is-ok">ok</span>` : html`<span class="adn-badge is-bad">failed</span> <span class="text-body-secondary">${r.error}</span>`}</td></tr>`)}
                </tbody></table></div>
            </section>` : ''}`);

        wireFeatureSwitch(el, 'wf', {
            label: 'Workflows',
            save: async (on) => { data = await api.patch(`/guilds/${guildId}/workflows/settings`, { enabled: on }); keepEditorAcrossRedraw(); }
        });
        $('#wf-new', el).addEventListener('click', () => openEditor({ name: '', enabled: true, cooldownSeconds: 0, trigger: { type: 'member_join' }, conditions: [], actions: [] }));
        $$('[data-starter]', el).forEach(b => b.addEventListener('click', () => openEditor(clone(STARTERS.find(x => x[0] === b.dataset.starter)[3]))));
        $('#wf-body', el).addEventListener('click', onListClick);
        $('#wf-body', el).addEventListener('change', onToggle);
        if (!skipEditor) drawEditor();
    }

    async function onListClick(e) {
        const id = e.target.closest('tr')?.dataset.id;
        const w = id && data.workflows.find(x => x.id === id);
        if (!w) return;
        if (e.target.closest('[data-edit]')) openEditor(clone(w));
        if (e.target.closest('[data-copy]')) {
            const { id: _id, createdAt, createdBy, updatedAt, lastRunAt, summary, ...rest } = clone(w);
            openEditor({ ...rest, name: `${w.name} (copy)`.slice(0, S().limits.nameMax), enabled: false });
        }
        const btn = e.target.closest('[data-remove]');
        if (btn) {
            if (!(await confirmDialog({ title: `Delete “${w.name}”?`, body: 'This can’t be undone.', confirmText: 'Delete', danger: true }))) return;
            await withBusy(btn, async () => {
                try {
                    data = await api.del(`/guilds/${guildId}/workflows/${w.id}`);
                    if (draft?.id === w.id) { draft = null; dirty = false; }
                    toast(`“${w.name}” deleted.`, 'success');
                    keepEditorAcrossRedraw();
                } catch (err) { toastError(err); }
            });
        }
    }

    async function onToggle(e) {
        const input = e.target.closest('[data-toggle]');
        const id = input?.closest('tr')?.dataset.id;
        if (!id) return;
        input.disabled = true;
        try {
            data = await api.patch(`/guilds/${guildId}/workflows/${id}`, { enabled: input.checked });
            toast(`Workflow ${input.checked ? 'on' : 'off'}.`, 'info');
            keepEditorAcrossRedraw();
        } catch (err) {
            input.checked = !input.checked;
            input.disabled = false;
            toastError(err, 'Not saved');
        }
    }

    function keepEditorAcrossRedraw() {
        const kept = draft ? $('#wf-editor', el)?.firstElementChild : null;
        const keptLists = lists, keptDirty = dirty;
        draw({ skipEditor: Boolean(kept) });
        if (kept) { $('#wf-editor', el).replaceChildren(kept); lists = keptLists; dirty = keptDirty; }
    }

    // ============================================================
    // EDITOR
    // ============================================================
    async function openEditor(next) {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'The workflow you are editing has unsaved changes.', confirmText: 'Discard', danger: true }))) return;
        draft = next;
        dirty = !next.id && next.actions.length > 0; // a filled-in template counts as an edit
        drawEditor();
        $('#wf-editor', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('#wf-name', el)?.focus();
    }

    async function tryClose() {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'Your changes to this workflow will be lost.', confirmText: 'Discard', danger: true }))) return;
        draft = null;
        dirty = false;
        lists = new Map();
        drawEditor();
    }

    const stepAt = (path) => {
        if (path === 'trigger') return draft.trigger;
        const [kind, i] = path.split('.');
        return draft[kind][Number(i)];
    };

    function drawEditor() {
        const host = $('#wf-editor', el);
        if (!host) return;
        lists = new Map();
        if (!draft) { render(host, ''); return; }
        const L = S().limits;
        const condChoices = Object.entries(S().conditions).filter(([, d]) => fits(d));
        const actChoices = Object.entries(S().actions).filter(([, d]) => fits(d));
        render(host, html`
            <form class="adn-card mb-3" id="wf-form" novalidate aria-labelledby="wf-form-h">
                <div class="adn-card-head"><h2 id="wf-form-h">${draft.id ? 'Edit workflow' : 'New workflow'}</h2>
                    <button type="button" class="btn-close ms-auto" id="wf-close" aria-label="Close the editor"></button></div>
                <div class="adn-card-body">
                    <div class="row g-3 mb-3">
                        <div class="col-md-6">
                            <label class="form-label small" for="wf-name">Name</label>
                            <input class="form-control form-control-sm" id="wf-name" data-meta="name" maxlength="${L.nameMax}" value="${draft.name}" placeholder="Welcome message" required>
                        </div>
                        <div class="col-md-3">
                            <label class="form-label small" for="wf-cooldown">Cooldown per member (s)</label>
                            <input class="form-control form-control-sm" id="wf-cooldown" data-meta="cooldownSeconds" type="number" min="0" max="${L.cooldownMax}" step="1" value="${draft.cooldownSeconds || 0}">
                        </div>
                        <div class="col-md-3 d-flex align-items-end">
                            <div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" role="switch" id="wf-enabled" data-meta="enabled" ${draft.enabled !== false ? raw('checked') : ''}><label class="form-check-label" for="wf-enabled">Active</label></div>
                        </div>
                    </div>

                    <h3 class="adn-flow-h"><i class="bi bi-lightning-charge me-1"></i>When</h3>
                    <div class="adn-step">
                        <select class="form-select form-select-sm mb-2" id="wf-trigger" aria-label="Trigger">
                            ${Object.entries(S().triggers).map(([k, d]) => html`<option value="${k}" ${k === draft.trigger.type ? raw('selected') : ''}>${d.label}</option>`)}
                        </select>
                        ${fieldsRow('trigger', S().triggers[draft.trigger.type], draft.trigger)}
                    </div>

                    <h3 class="adn-flow-h"><i class="bi bi-funnel me-1"></i>Only if <span class="fw-normal text-body-secondary small">(all must be true; optional)</span></h3>
                    ${draft.conditions.map((c, i) => stepCard(`conditions.${i}`, S().conditions[c.type], c, i, { reorder: false }))}
                    ${draft.conditions.length < L.maxConditions ? addRow('cond', 'Add a condition…', condChoices) : ''}

                    <h3 class="adn-flow-h"><i class="bi bi-play-circle me-1"></i>Then <span class="fw-normal text-body-secondary small">(in this order)</span></h3>
                    ${draft.actions.length ? '' : html`<div class="small text-body-secondary mb-2">Add at least one action.</div>`}
                    ${draft.actions.map((a, i) => stepCard(`actions.${i}`, S().actions[a.type], a, i, { reorder: true, count: draft.actions.length }))}
                    ${draft.actions.length < L.maxActions ? addRow('act', 'Add an action…', actChoices) : ''}

                    ${variablesBlock(data.variables, { title: 'Variables for messages, DMs and nicknames' })}
                    <div class="d-flex gap-2 mt-3">
                        <button type="submit" class="btn btn-adn btn-sm" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>${draft.id ? 'Save workflow' : 'Create workflow'}</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" id="wf-cancel">Cancel</button>
                    </div>
                </div>
            </form>`);

        const form = $('#wf-form', el);
        $$('[data-channels]', form).forEach(node => {
            const { path, key } = node.dataset;
            const step = stepAt(path);
            const list = mountChannelList(node, {
                channels: chatChannels(detail), value: step[key] || [],
                onChange: () => { step[key] = list.known(); dirty = true; }
            });
            lists.set(`${path}|${key}`, list);
        });
        wireColorFields(form);
        form.addEventListener('input', onFieldInput);
        form.addEventListener('change', onFieldInput);
        form.addEventListener('click', onStepButton);
        $('#wf-trigger', el).addEventListener('change', (e) => {
            draft.trigger = { type: e.target.value };
            dirty = true;
            drawEditor();
        });
        $('#wf-close', el).addEventListener('click', tryClose);
        $('#wf-cancel', el).addEventListener('click', tryClose);
        form.addEventListener('submit', save);
    }

    function addRow(kind, placeholder, choices) {
        return html`<div class="input-group input-group-sm mb-2 adn-add-step">
            <select class="form-select" id="wf-add-${kind}" aria-label="${placeholder}">
                <option value="">${placeholder}</option>
                ${choices.map(([k, d]) => html`<option value="${k}">${d.label}</option>`)}
            </select>
            <button type="button" class="btn btn-outline-secondary" data-add="${kind}"><i class="bi bi-plus-lg me-1"></i>Add</button>
        </div>`;
    }

    function stepCard(path, def, step, index, { reorder, count = 0 }) {
        if (!def) return '';
        const ok = fits(def);
        return html`<div class="adn-step ${ok ? '' : 'is-bad'}">
            <div class="d-flex align-items-center gap-2 mb-2">
                <span class="adn-step-num">${index + 1}</span>
                <span class="fw-semibold small">${def.label}</span>
                ${ok ? '' : html`<span class="adn-badge is-bad">doesn’t work with this trigger</span>`}
                <div class="ms-auto d-flex gap-1">
                    ${reorder ? html`<button type="button" class="btn btn-sm btn-link p-0 px-1" data-move="${path}" data-dir="-1" aria-label="Move up" ${index === 0 ? raw('disabled') : ''}><i class="bi bi-arrow-up"></i></button>
                        <button type="button" class="btn btn-sm btn-link p-0 px-1" data-move="${path}" data-dir="1" aria-label="Move down" ${index === count - 1 ? raw('disabled') : ''}><i class="bi bi-arrow-down"></i></button>` : ''}
                    <button type="button" class="btn btn-sm btn-link text-danger p-0 px-1" data-drop="${path}" aria-label="Remove ${def.label}"><i class="bi bi-x-lg"></i></button>
                </div>
            </div>
            ${fieldsRow(path, def, step)}
        </div>`;
    }

    function fieldsRow(path, def, step) {
        if (!def?.fields.length) return '';
        return html`<div class="row g-2">${def.fields.map(f => {
            const wide = ['template', 'words', 'channels'].includes(f.type);
            const narrow = f.type === 'bool';
            return html`<div class="${wide ? 'col-12' : narrow ? 'col-auto d-flex align-items-end' : 'col-md-6'}">${fieldControl(path, f, step)}</div>`;
        })}</div>`;
    }

    function fieldControl(path, f, step) {
        const id = `wf-${path.replace('.', '-')}-${f.key}`;
        const value = step[f.key];
        const req = f.required ? html` <span class="text-danger" aria-hidden="true">*</span>` : '';
        const label = html`<label class="form-label small mb-1" for="${id}">${f.label}${req}</label>`;
        const help = f.help ? html`<div class="form-text mt-1">${f.help}</div>` : '';
        const sel = (options) => html`${label}<select class="form-select form-select-sm" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="${f.type}">${options}</select>${help}`;
        switch (f.type) {
            case 'channel': {
                const here = provides().has('channel');
                return sel(channelOptions(postableChannels(detail), value || '', { none: here && !f.required ? '— Where it happened —' : 'Choose a channel…' }));
            }
            case 'chatChannel': return sel(channelOptions(chatChannels(detail), value || '', { none: f.required ? 'Choose a channel…' : '— Any —' }));
            case 'voiceChannel': return sel(channelOptions(detail.voiceChannels || [], value || '', { none: f.required ? 'Choose a voice channel…' : '— Any voice channel —' }));
            case 'role': return sel(roleOptions(detail.roles, value || ''));
            case 'assignableRole': return sel(roleOptions(detail.roles, value || '', { disabledIf: unassignableReason }));
            case 'channels': return html`<div class="small mb-1">${f.label}${req}</div><div data-channels data-path="${path}" data-key="${f.key}"></div>${help}`;
            case 'bool': return html`<div class="form-check form-switch mb-1"><input class="form-check-input" type="checkbox" role="switch" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="bool" ${value ? raw('checked') : ''}><label class="form-check-label small" for="${id}">${f.label}</label></div>`;
            case 'int': return html`${label}<input class="form-control form-control-sm" type="number" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="int" step="1" ${f.min !== undefined ? raw(`min="${Number(f.min)}"`) : ''} ${f.max !== undefined ? raw(`max="${Number(f.max)}"`) : ''} value="${value ?? ''}">${help}`;
            case 'template': return html`${label}<textarea class="form-control form-control-sm" rows="3" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="template" maxlength="${f.max || 2000}">${value || ''}</textarea>${help}`;
            case 'words': return html`${label}<textarea class="form-control form-control-sm" rows="2" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="words">${(value || []).join('\n')}</textarea>${help}`;
            case 'color': return html`${label}<div class="input-group input-group-sm">
                <input type="color" class="form-control form-control-color" data-color-pick="${id}" value="${HEX.test(hex(value)) ? hex(value) : DEFAULT_COLOR}" aria-label="${f.label} picker">
                <input type="text" class="form-control" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="color" value="${hex(value)}" placeholder="Default" maxlength="7"></div>${help}`;
            case 'emoji': return html`${label}<input class="form-control form-control-sm" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="emoji" value="${value || ''}" placeholder="🎉 or <:name:id>" autocomplete="off">${help}`;
            case 'messageId': return html`${label}<input class="form-control form-control-sm" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="messageId" value="${value || ''}" inputmode="numeric" maxlength="20" placeholder="Right-click the message → Copy Message ID" autocomplete="off">${help}`;
            default: return html`${label}<input class="form-control form-control-sm" id="${id}" data-path="${path}" data-key="${f.key}" data-ftype="text" value="${value || ''}" maxlength="${f.max || 200}">${help}`;
        }
    }

    function onFieldInput(e) {
        const t = e.target;
        if (t.dataset.meta) {
            const k = t.dataset.meta;
            draft[k] = k === 'enabled' ? t.checked : k === 'cooldownSeconds' ? Number(t.value || 0) : t.value;
            dirty = true;
            return;
        }
        if (!t.dataset.path || !t.dataset.key) return;
        const step = stepAt(t.dataset.path);
        if (!step) return;
        const type = t.dataset.ftype;
        let value;
        if (type === 'bool') value = t.checked;
        else if (type === 'int') value = t.value === '' ? undefined : Number(t.value);
        else if (type === 'words') value = splitList(t.value);
        else if (type === 'template') value = t.value.trim() ? t.value : undefined;
        else value = t.value.trim() || undefined;
        if (value === undefined || value === false || (Array.isArray(value) && !value.length)) delete step[t.dataset.key];
        else step[t.dataset.key] = value;
        dirty = true;
    }

    function onStepButton(e) {
        const add = e.target.closest('[data-add]');
        if (add) {
            const kind = add.dataset.add;
            const type = $(`#wf-add-${kind}`, el).value;
            if (!type) return toast(`Pick ${kind === 'cond' ? 'a condition' : 'an action'} first.`, 'warning');
            draft[kind === 'cond' ? 'conditions' : 'actions'].push({ type });
            dirty = true;
            drawEditor();
            return;
        }
        const drop = e.target.closest('[data-drop]');
        if (drop) {
            const [kind, i] = drop.dataset.drop.split('.');
            draft[kind].splice(Number(i), 1);
            dirty = true;
            drawEditor();
            return;
        }
        const move = e.target.closest('[data-move]');
        if (move) {
            const [kind, i] = move.dataset.move.split('.');
            const from = Number(i), to = from + Number(move.dataset.dir);
            const list = draft[kind];
            if (to < 0 || to >= list.length) return;
            [list[from], list[to]] = [list[to], list[from]];
            dirty = true;
            drawEditor();
        }
    }

    function check() {
        if (!draft.name.trim()) throw new Error('Give the workflow a name.');
        if (!draft.actions.length) throw new Error('Add at least one action.');
        const bad = [...draft.conditions.map(c => S().conditions[c.type]), ...draft.actions.map(a => S().actions[a.type])].find(d => d && !fits(d));
        if (bad) throw new Error(`“${bad.label}” doesn’t work with this trigger. Remove it or pick another trigger.`);
        const isEmpty = (x) => x === undefined || x === '' || (Array.isArray(x) && !x.length);
        const missing = (step, def, where) => {
            const field = def?.fields.find(f => f.required && isEmpty(step[f.key]));
            return field ? `${where}: fill in “${field.label}”.` : '';
        };
        const problems = [
            missing(draft.trigger, S().triggers[draft.trigger.type], 'When'),
            ...draft.conditions.map((c, i) => missing(c, S().conditions[c.type], `Condition ${i + 1}`)),
            ...draft.actions.map((a, i) => missing(a, S().actions[a.type], `Action ${i + 1}`))
        ].filter(Boolean);
        if (problems.length) throw new Error(problems[0]);
        if (!provides().has('channel')) {
            const i = draft.actions.findIndex(a => a.type === 'send_message' && !a.channelId);
            if (i >= 0) throw new Error(`Action ${i + 1}: choose the channel to send the message in.`);
        }
    }

    async function save(e) {
        e.preventDefault();
        try { check(); } catch (err) { return toast(err.message, 'warning'); }
        const body = {
            name: draft.name.trim(),
            enabled: draft.enabled !== false,
            cooldownSeconds: Number(draft.cooldownSeconds || 0),
            trigger: draft.trigger,
            conditions: draft.conditions,
            actions: draft.actions
        };
        await withBusy(e.submitter, async () => {
            try {
                data = draft.id
                    ? await api.put(`/guilds/${guildId}/workflows/${draft.id}`, body)
                    : await api.post(`/guilds/${guildId}/workflows`, body);
                toast(`“${body.name}” saved.${data.settings.enabled ? '' : ' Turn workflows on to run it.'}`, 'success');
                draft = null;
                dirty = false;
                draw();
            } catch (err) { toastError(err, 'Not saved'); }
        });
    }

    draw();
    return { isDirty: () => Boolean(draft && dirty) };
}

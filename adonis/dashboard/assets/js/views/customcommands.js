// ============================================================
// SERVER TAB: CUSTOM COMMANDS  (#/guilds/<id>/commands)
// ============================================================
// Dashboard twin of /customcommand: commands that answer with text or an
// embed, can give or take roles, and can also be slash commands. Off
// until the server turns them on. Every write returns the whole list.
// ============================================================

import { api } from '../api.js';
import { $, html, raw, render, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState, bindTableFilter } from '../ui.js';
import { mountChannelList, mountRoleList } from './pickers.js';
import {
    featureCard, wireFeatureSwitch, variablesBlock, colorField, wireColorFields, HEX,
    chatChannels, unassignableReason, splitList, roleName
} from './autokit.js';

const NAME_RE = /^[a-z0-9_-]{1,32}$/;
const REPLY_LABELS = { reply: 'Reply to the member', channel: 'Post in the channel', dm: 'DM the member' };
const hex = (n) => (Number.isInteger(n) ? `#${n.toString(16).padStart(6, '0')}` : '');

export async function mountCustomCommands(el, guildId, { detail }) {
    render(el, spinner('Loading custom commands…'));
    let data;
    let editing = null;   // null | 'new' | command name
    let dirty = false;
    let lists = {};

    try {
        data = await api.get(`/guilds/${guildId}/customcommands`);
    } catch (err) {
        render(el, errorState(err, 'cc-retry'));
        $('#cc-retry', el)?.addEventListener('click', () => mountCustomCommands(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    const prefix = () => data.settings.prefix || data.defaultPrefix;
    const L = () => data.limits;

    // ============================================================
    // PAGE
    // ============================================================
    function draw({ skipEditor = false } = {}) {
        const s = data.settings;
        const full = data.commands.length >= L().maxCommands;
        render(el, html`
            ${featureCard({
                id: 'cc', icon: 'terminal', title: 'Custom commands', enabled: s.enabled, command: '/customcommand',
                text: 'Your own commands that reply with text or an embed, and can give or take roles. Members run them with the prefix, and as slash commands if you choose.',
                extra: html`<form class="d-flex flex-wrap align-items-end gap-2 mt-3" id="cc-prefix-form" novalidate>
                    <div><label class="form-label small mb-1" for="cc-prefix">Prefix</label>
                        <input class="form-control form-control-sm adn-w-110" id="cc-prefix" maxlength="${L().prefixMax}" value="${s.prefix}" placeholder="${data.defaultPrefix}" autocomplete="off"></div>
                    <button class="btn btn-sm btn-outline-secondary" type="submit" data-busy-text="…">Save prefix</button>
                    <div class="form-text m-0">Empty uses Adonis’ own prefix, <code>${data.defaultPrefix}</code>.</div>
                </form>`
            })}
            <div id="cc-editor"></div>
            <section class="adn-card" aria-labelledby="cc-list-h">
                <div class="adn-card-head"><h2 id="cc-list-h">Commands <span class="text-body-secondary fw-normal">${data.commands.length} / ${L().maxCommands}</span></h2>
                    <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="cc-filter" placeholder="Filter commands" aria-label="Filter commands"></div>
                    <button class="btn btn-sm btn-adn" id="cc-new" ${full ? raw('disabled title="Limit reached"') : ''}><i class="bi bi-plus-lg me-1"></i>New command</button>
                </div>
                ${!s.enabled && data.commands.length ? html`<div class="alert alert-secondary small m-3 mb-0"><i class="bi bi-pause-circle me-1"></i>Custom commands are off, so members can’t use these yet.</div>` : ''}
                <div class="table-responsive"><table class="table adn-table align-middle">
                    <tbody id="cc-body">${data.commands.map(row)}</tbody>
                </table></div>
                ${data.commands.length ? '' : emptyState('terminal', raw(`No custom commands yet. Press <strong>New command</strong> to make one, e.g. <code>${prefix()}rules</code>.`))}
            </section>`);

        wireFeatureSwitch(el, 'cc', {
            label: 'Custom commands',
            save: async (on) => { data = await api.patch(`/guilds/${guildId}/customcommands/settings`, { enabled: on }); keepEditorAcrossRedraw(); }
        });
        $('#cc-prefix-form', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const value = $('#cc-prefix', el).value.trim();
            if (value === data.settings.prefix) return;
            if (/\s/.test(value)) return toast('The prefix can’t contain spaces.', 'warning');
            await withBusy(e.submitter, async () => {
                try {
                    data = await api.patch(`/guilds/${guildId}/customcommands/settings`, { prefix: value });
                    toast(value ? `Prefix is now ${value}` : 'Prefix reset to the default.', 'success');
                    keepEditorAcrossRedraw();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
        bindTableFilter($('#cc-filter', el), $('#cc-body', el));
        $('#cc-new', el).addEventListener('click', () => openEditor('new'));
        $('#cc-body', el).addEventListener('click', async (e) => {
            const name = e.target.closest('tr')?.dataset.name;
            if (!name) return;
            if (e.target.closest('[data-edit]')) openEditor(name);
            if (e.target.closest('[data-remove]')) removeCommand(name, e.target.closest('[data-remove]'));
        });
        if (!skipEditor) drawEditor();
    }

    function row(c) {
        const roleNote = [
            c.addRoleIds.length ? `gives ${c.addRoleIds.map(id => roleName(detail, id)).join(', ')}` : '',
            c.removeRoleIds.length ? `removes ${c.removeRoleIds.map(id => roleName(detail, id)).join(', ')}` : ''
        ].filter(Boolean).join(' · ');
        return html`<tr data-name="${c.name}">
            <td class="text-nowrap">
                <code>${prefix()}${c.name}</code>
                ${c.slash ? html` <span class="adn-badge is-accent" title="Also a slash command">/${c.name}</span>` : ''}
                ${c.enabled ? '' : html` <span class="adn-badge is-warn">off</span>`}
                ${c.aliases.length ? html`<div class="small text-body-secondary">also ${c.aliases.map(a => prefix() + a).join(', ')}</div>` : ''}
            </td>
            <td class="small">
                <div class="text-truncate adn-trunc" title="${c.response}">${c.response || (c.embed ? html`<i class="bi bi-card-text me-1"></i>Embed${c.embed.title ? `: ${c.embed.title}` : ''}` : html`<span class="text-body-secondary">No text</span>`)}</div>
                ${roleNote ? html`<div class="text-body-secondary text-truncate adn-trunc"><i class="bi bi-person-badge me-1"></i>${roleNote}</div>` : ''}
            </td>
            <td class="small text-body-secondary">
                ${REPLY_LABELS[c.replyMode]}${c.cooldownSeconds ? ` · ${c.cooldownSeconds}s cooldown` : ''}
                ${c.allowedRoleIds.length || c.allowedChannelIds.length ? html`<div><i class="bi bi-lock me-1"></i>Restricted</div>` : ''}
            </td>
            <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-secondary" data-edit title="Edit" aria-label="Edit ${c.name}"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" data-remove data-busy-text="…" title="Delete" aria-label="Delete ${c.name}"><i class="bi bi-trash"></i></button>
            </td>
        </tr>`;
    }

    /** A settings save redraws the page; keep an open editor (and its edits) out of that. */
    function keepEditorAcrossRedraw() {
        const kept = editing ? $('#cc-editor', el)?.firstElementChild : null;
        const keptLists = lists, keptDirty = dirty;
        draw({ skipEditor: Boolean(kept) });
        if (kept) { $('#cc-editor', el).replaceChildren(kept); lists = keptLists; dirty = keptDirty; }
    }

    // ============================================================
    // EDITOR
    // ============================================================
    async function openEditor(target) {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'The command you are editing has unsaved changes.', confirmText: 'Discard', danger: true }))) return;
        editing = target;
        dirty = false;
        drawEditor();
        $('#cc-editor', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('#cc-name', el)?.focus();
    }

    function closeEditor() {
        editing = null;
        dirty = false;
        lists = {};
        drawEditor();
    }

    function drawEditor() {
        const host = $('#cc-editor', el);
        if (!host) return;
        if (!editing) { render(host, ''); return; }
        const c = editing === 'new' ? null : data.commands.find(x => x.name === editing);
        if (editing !== 'new' && !c) { editing = null; render(host, ''); return; }
        const v = c || { name: '', description: '', response: '', embed: null, replyMode: 'reply', aliases: [], deleteTrigger: false, ephemeral: false, slash: false, allowedRoleIds: [], allowedChannelIds: [], addRoleIds: [], removeRoleIds: [], cooldownSeconds: 0, enabled: true };
        const e = v.embed || {};
        render(host, html`
            <form class="adn-card mb-3" id="cc-form" novalidate aria-labelledby="cc-form-h">
                <div class="adn-card-head"><h2 id="cc-form-h">${c ? html`Edit <code>${prefix()}${c.name}</code>` : 'New custom command'}</h2>
                    <button type="button" class="btn-close ms-auto" id="cc-close" aria-label="Close the editor"></button></div>
                <div class="adn-card-body">
                    <div class="row g-3">
                        <div class="col-md-4">
                            <label class="form-label small" for="cc-name">Name</label>
                            <div class="input-group input-group-sm"><span class="input-group-text">${prefix()}</span>
                                <input class="form-control" id="cc-name" name="name" maxlength="32" required value="${v.name}" placeholder="rules" autocomplete="off" spellcheck="false"></div>
                            <div class="form-text">Lowercase letters, numbers, - and _.</div>
                        </div>
                        <div class="col-md-8">
                            <label class="form-label small" for="cc-desc">Description</label>
                            <input class="form-control form-control-sm" id="cc-desc" name="description" maxlength="${L().descriptionMax}" value="${v.description}" placeholder="Shows the server rules">
                            <div class="form-text">Shown in the slash command list.</div>
                        </div>
                        <div class="col-12">
                            <label class="form-label small d-flex" for="cc-response">Response <span class="ms-auto text-body-secondary" id="cc-response-count"></span></label>
                            <textarea class="form-control form-control-sm" id="cc-response" name="response" rows="4" maxlength="${L().responseMax}" placeholder="Hey {user.mention}, read the rules in #rules!">${v.response}</textarea>
                            ${variablesBlock(data.variables)}
                        </div>
                        <div class="col-12">
                            <div class="form-check form-switch">
                                <input class="form-check-input" type="checkbox" role="switch" id="cc-embed-on" name="embedOn" ${v.embed ? raw('checked') : ''}>
                                <label class="form-check-label" for="cc-embed-on">Add an embed</label>
                            </div>
                            <div class="row g-2 mt-1" id="cc-embed" ${v.embed ? '' : raw('hidden')}>
                                <div class="col-md-8"><label class="form-label small" for="cc-e-title">Title</label>
                                    <input class="form-control form-control-sm" id="cc-e-title" name="e.title" maxlength="${L().embedTitleMax}" value="${e.title || ''}"></div>
                                <div class="col-md-4"><label class="form-label small" for="cc-e-color">Colour</label>${colorField('cc-e-color', hex(e.color), 'Embed colour', { name: 'e.color' })}</div>
                                <div class="col-12"><label class="form-label small" for="cc-e-desc">Text</label>
                                    <textarea class="form-control form-control-sm" id="cc-e-desc" name="e.description" rows="3" maxlength="${L().embedDescriptionMax}">${e.description || ''}</textarea></div>
                                <div class="col-md-6"><label class="form-label small" for="cc-e-image">Image URL</label>
                                    <input class="form-control form-control-sm" id="cc-e-image" name="e.imageUrl" type="url" value="${e.imageUrl || ''}" placeholder="https://…"></div>
                                <div class="col-md-6"><label class="form-label small" for="cc-e-thumb">Thumbnail URL</label>
                                    <input class="form-control form-control-sm" id="cc-e-thumb" name="e.thumbnailUrl" type="url" value="${e.thumbnailUrl || ''}" placeholder="https://…"></div>
                                <div class="col-12"><label class="form-label small" for="cc-e-footer">Footer</label>
                                    <input class="form-control form-control-sm" id="cc-e-footer" name="e.footer" maxlength="${L().embedFooterMax}" value="${e.footer || ''}"></div>
                                <div class="col-12 form-text mt-0">Variables work in the embed too.</div>
                            </div>
                        </div>
                        <div class="col-md-4">
                            <label class="form-label small" for="cc-mode">Answer by</label>
                            <select class="form-select form-select-sm" id="cc-mode" name="replyMode">${data.replyModes.map(m => html`<option value="${m}" ${m === v.replyMode ? raw('selected') : ''}>${REPLY_LABELS[m] || m}</option>`)}</select>
                        </div>
                        <div class="col-md-4">
                            <label class="form-label small" for="cc-aliases">Aliases</label>
                            <input class="form-control form-control-sm" id="cc-aliases" name="aliases" value="${v.aliases.join(', ')}" placeholder="rule, r" autocomplete="off" spellcheck="false">
                            <div class="form-text">Other names, comma-separated (up to ${L().aliasesMax}).</div>
                        </div>
                        <div class="col-md-4">
                            <label class="form-label small" for="cc-cooldown">Cooldown per member (seconds)</label>
                            <input class="form-control form-control-sm adn-w-110" id="cc-cooldown" name="cooldownSeconds" type="number" min="0" max="${L().cooldownMax}" step="1" value="${v.cooldownSeconds}">
                        </div>
                        <div class="col-12 d-flex flex-wrap gap-4">
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="cc-enabled" name="enabled" ${v.enabled ? raw('checked') : ''}><label class="form-check-label" for="cc-enabled">Active</label></div>
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="cc-slash" name="slash" ${v.slash ? raw('checked') : ''}><label class="form-check-label" for="cc-slash">Also a slash command</label></div>
                            <div class="form-check form-switch mb-0" id="cc-ephemeral-wrap" ${v.slash ? '' : raw('hidden')}><input class="form-check-input" type="checkbox" role="switch" id="cc-ephemeral" name="ephemeral" ${v.ephemeral ? raw('checked') : ''}><label class="form-check-label" for="cc-ephemeral">Slash answer only visible to the member</label></div>
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="cc-delete" name="deleteTrigger" ${v.deleteTrigger ? raw('checked') : ''}><label class="form-check-label" for="cc-delete">Delete the member’s message</label></div>
                        </div>
                        <div class="col-md-6"><div class="small fw-semibold mb-1">Only members with one of these roles</div><div data-list="allowedRoleIds"></div><div class="form-text">Empty: everyone.</div></div>
                        <div class="col-md-6"><div class="small fw-semibold mb-1">Only in these channels</div><div data-list="allowedChannelIds"></div><div class="form-text">Empty: every channel.</div></div>
                        <div class="col-md-6"><div class="small fw-semibold mb-1">Give these roles</div><div data-list="addRoleIds"></div></div>
                        <div class="col-md-6"><div class="small fw-semibold mb-1">Remove these roles</div><div data-list="removeRoleIds"></div></div>
                    </div>
                    <div class="d-flex gap-2 mt-3">
                        <button type="submit" class="btn btn-adn btn-sm" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>${c ? 'Save command' : 'Create command'}</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" id="cc-cancel">Cancel</button>
                        <span class="small text-body-secondary align-self-center ms-auto">Slash commands appear in Discord a few seconds after saving.</span>
                    </div>
                </div>
            </form>`);

        const form = $('#cc-form', el);
        const markDirty = () => { dirty = true; syncForm(); };
        const roles = detail.roles;
        lists = {
            allowedRoleIds: mountRoleList($('[data-list="allowedRoleIds"]', form), { roles, value: v.allowedRoleIds, max: L().rolesMax, onChange: markDirty }),
            allowedChannelIds: mountChannelList($('[data-list="allowedChannelIds"]', form), { channels: chatChannels(detail), value: v.allowedChannelIds, onChange: markDirty }),
            addRoleIds: mountRoleList($('[data-list="addRoleIds"]', form), { roles, value: v.addRoleIds, max: L().rolesMax, disabledIf: unassignableReason, onChange: markDirty }),
            removeRoleIds: mountRoleList($('[data-list="removeRoleIds"]', form), { roles, value: v.removeRoleIds, max: L().rolesMax, disabledIf: unassignableReason, onChange: markDirty })
        };
        wireColorFields(form);
        form.addEventListener('input', markDirty);
        form.addEventListener('change', markDirty);
        $('#cc-close', el).addEventListener('click', tryClose);
        $('#cc-cancel', el).addEventListener('click', tryClose);
        form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            let body;
            try { body = collect(); } catch (err) { return toast(err.message, 'warning'); }
            const target = editing === 'new' ? body.name : editing;
            await withBusy(ev.submitter, async () => {
                try {
                    data = await api.put(`/guilds/${guildId}/customcommands/${encodeURIComponent(target)}`, body);
                    toast(`${prefix()}${body.name} saved.`, 'success');
                    editing = null;
                    dirty = false;
                    draw();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });
        syncForm();
        dirty = false;
    }

    function syncForm() {
        const form = $('#cc-form', el);
        if (!form) return;
        $('#cc-embed', el).hidden = !form.elements.embedOn.checked;
        $('#cc-ephemeral-wrap', el).hidden = !form.elements.slash.checked;
        $('#cc-response-count', el).textContent = `${form.elements.response.value.length}/${L().responseMax}`;
    }

    async function tryClose() {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'Your changes to this command will be lost.', confirmText: 'Discard', danger: true }))) return;
        closeEditor();
    }

    /** Form → PUT body (whole command). Throws a readable error for obvious mistakes. */
    function collect() {
        const f = $('#cc-form', el).elements;
        const name = f.name.value.trim().toLowerCase().replace(/^\//, '');
        if (!NAME_RE.test(name)) throw new Error('The name must be 1–32 characters: lowercase letters, numbers, - and _.');
        if (editing === 'new' && data.commands.some(c => c.name === name || c.aliases.includes(name))) throw new Error(`${prefix()}${name} already exists. Edit it instead.`);
        const aliases = splitList(f.aliases.value).map(a => a.toLowerCase().replace(/^\//, ''));
        const badAlias = aliases.find(a => !NAME_RE.test(a));
        if (badAlias) throw new Error(`The alias "${badAlias}" isn’t valid: lowercase letters, numbers, - and _.`);
        if (aliases.length > L().aliasesMax) throw new Error(`Up to ${L().aliasesMax} aliases.`);
        const cooldown = Number(f.cooldownSeconds.value || 0);
        if (!Number.isInteger(cooldown) || cooldown < 0 || cooldown > L().cooldownMax) throw new Error(`The cooldown must be 0–${L().cooldownMax} seconds.`);

        let embed = null;
        if (f.embedOn.checked) {
            const color = f['e.color'].value.trim();
            if (color && !HEX.test(color)) throw new Error('The embed colour must be a hex colour like #5865f2, or empty.');
            embed = {
                title: f['e.title'].value.trim(), description: f['e.description'].value.trim(), color: color || null,
                imageUrl: f['e.imageUrl'].value.trim(), thumbnailUrl: f['e.thumbnailUrl'].value.trim(), footer: f['e.footer'].value.trim()
            };
            if (!embed.title && !embed.description && !embed.imageUrl) throw new Error('The embed needs a title, text or image (or switch the embed off).');
        }
        const body = {
            name,
            description: f.description.value.trim(),
            response: f.response.value.trim(),
            embed,
            replyMode: f.replyMode.value,
            aliases,
            cooldownSeconds: cooldown,
            enabled: f.enabled.checked,
            slash: f.slash.checked,
            ephemeral: f.slash.checked && f.ephemeral.checked,
            deleteTrigger: f.deleteTrigger.checked,
            allowedRoleIds: lists.allowedRoleIds.known(),
            allowedChannelIds: lists.allowedChannelIds.known(),
            addRoleIds: lists.addRoleIds.known(),
            removeRoleIds: lists.removeRoleIds.known()
        };
        if (!body.response && !embed && !body.addRoleIds.length && !body.removeRoleIds.length) throw new Error('Add a response, an embed, or a role to give or remove.');
        return body;
    }

    async function removeCommand(name, button) {
        const c = data.commands.find(x => x.name === name);
        if (!(await confirmDialog({ title: `Delete ${prefix()}${name}?`, body: `${c?.slash ? `The /${name} slash command is removed too. ` : ''}This can’t be undone.`, confirmText: 'Delete', danger: true }))) return;
        await withBusy(button, async () => {
            try {
                data = await api.del(`/guilds/${guildId}/customcommands/${encodeURIComponent(name)}`);
                if (editing === name) { editing = null; dirty = false; }
                toast(`${prefix()}${name} deleted.`, 'success');
                keepEditorAcrossRedraw();
            } catch (err) { toastError(err); }
        });
    }

    draw();
    return { isDirty: () => Boolean(editing && dirty) };
}

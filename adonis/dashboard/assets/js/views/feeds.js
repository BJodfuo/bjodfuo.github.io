// ============================================================
// SERVER TAB: SOCIAL FEEDS  (#/guilds/<id>/feeds)
// ============================================================
// Dashboard twin of /feeds: announce new YouTube videos, Twitch streams,
// X posts, Reddit posts, Bluesky and Mastodon posts and any RSS/Atom feed
// in a channel, with an optional role ping. Off until turned on. Adding
// a feed (or changing its account) looks the account up on the platform,
// which can take a few seconds. A new feed records what is already there
// and only announces what comes after.
// ============================================================

import { api } from '../api.js';
import { $, html, raw, render, timeAgo, untilText, toast, toastError, withBusy, confirmDialog, spinner, emptyState, errorState } from '../ui.js';
import { channelOptions } from './pickers.js';
import { featureCard, wireFeatureSwitch, variablesBlock, postableChannels, channelName, roleName } from './autokit.js';

const ICONS = { youtube: 'youtube', twitch: 'twitch', x: 'twitter-x', reddit: 'reddit', bluesky: 'bluesky', mastodon: 'mastodon', rss: 'rss' };
const icon = (platform) => ICONS[platform] || 'broadcast';

export async function mountFeeds(el, guildId, { detail }) {
    render(el, spinner('Loading social feeds…'));
    let data;
    let editing = null;  // null | 'new' | feed id
    let dirty = false;

    try {
        data = await api.get(`/guilds/${guildId}/feeds`);
    } catch (err) {
        render(el, errorState(err, 'fd-retry'));
        $('#fd-retry', el)?.addEventListener('click', () => mountFeeds(el, guildId, { detail }));
        return { isDirty: () => false };
    }

    const platform = (id) => data.platforms.find(p => p.platform === id);
    const postable = postableChannels(detail);

    // ============================================================
    // PAGE
    // ============================================================
    function draw({ skipEditor = false } = {}) {
        const s = data.settings;
        const full = data.feeds.length >= data.limits.maxFeeds;
        const unavailable = data.platforms.filter(p => !p.available);
        render(el, html`
            ${featureCard({
                id: 'fd', icon: 'broadcast', title: 'Social feeds', enabled: s.enabled, command: '/feeds',
                text: 'Announce new YouTube videos, Twitch streams, X, Reddit, Bluesky and Mastodon posts, or any RSS feed, in a channel, with an optional role ping.'
            })}
            <div id="fd-editor"></div>
            <section class="adn-card" aria-labelledby="fd-list-h">
                <div class="adn-card-head"><h2 id="fd-list-h">Feeds <span class="text-body-secondary fw-normal">${data.feeds.length} / ${data.limits.maxFeeds}</span></h2>
                    <button class="btn btn-sm btn-adn ms-auto" id="fd-new" ${full ? raw('disabled title="Limit reached"') : ''}><i class="bi bi-plus-lg me-1"></i>Add feed</button></div>
                ${!s.enabled && data.feeds.length ? html`<div class="alert alert-secondary small m-3 mb-0"><i class="bi bi-pause-circle me-1"></i>Social feeds are off, so these aren’t checked yet.</div>` : ''}
                <div class="table-responsive"><table class="table adn-table align-middle"><tbody id="fd-body">${data.feeds.map(row)}</tbody></table></div>
                ${data.feeds.length ? '' : emptyState('broadcast', 'No feeds yet. Press Add feed to follow a YouTube channel, a streamer, a subreddit…')}
                <div class="adn-card-body border-top small text-body-secondary">
                    ${data.platforms.map(p => html`<span class="me-3 text-nowrap" title="${p.available ? `Checked every ${p.intervalMinutes} min` : p.unavailableReason}"><i class="bi bi-${icon(p.platform)} me-1"></i>${p.label}
                        ${p.available ? html`<span class="text-body-tertiary">· ${p.intervalMinutes} min</span>` : html`<span class="adn-badge is-warn">needs setup</span>`}</span>`)}
                    ${unavailable.length ? html`<div class="mt-2">Platforms marked “needs setup” need API keys on the bot’s side first (see the README).</div>` : ''}
                </div>
            </section>`);

        wireFeatureSwitch(el, 'fd', {
            label: 'Social feeds',
            save: async (on) => { data = await api.patch(`/guilds/${guildId}/feeds/settings`, { enabled: on }); keepEditorAcrossRedraw(); }
        });
        $('#fd-new', el).addEventListener('click', () => openEditor('new'));
        $('#fd-body', el).addEventListener('click', onListClick);
        $('#fd-body', el).addEventListener('change', onToggle);
        if (!skipEditor) drawEditor();
    }

    function row(f) {
        const p = platform(f.platform);
        const st = f.status;
        const statusText = st?.lastError
            ? html`<span class="text-danger-emphasis" title="${st.lastError}"><i class="bi bi-exclamation-triangle me-1"></i>Failing (${st.errorCount}×), retry ${untilText(st.nextCheckAt)}</span>`
            : st?.lastCheckedAt ? html`Checked ${timeAgo(st.lastCheckedAt)}` : html`Not checked yet`;
        return html`<tr data-id="${f.id}">
            <td class="adn-w-40"><div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" data-toggle aria-label="${f.displayName} on or off" ${f.enabled ? raw('checked') : ''}></div></td>
            <td>
                <div class="fw-semibold"><i class="bi bi-${icon(f.platform)} me-1" title="${p?.label || f.platform}"></i>${f.accountUrl ? html`<a href="${f.accountUrl}" target="_blank" rel="noopener noreferrer">${f.displayName}</a>` : f.displayName}
                    ${p && !p.available ? html` <span class="adn-badge is-warn" title="${p.unavailableReason}">platform needs setup</span>` : ''}</div>
                <div class="small text-body-secondary">→ ${channelName(detail, f.channelId)}${f.roleId ? ` · pings ${roleName(detail, f.roleId)}` : ''}${f.platform === 'youtube' && !f.includeShorts ? ' · no Shorts' : ''}${f.autoPublish ? ' · auto-publish' : ''}</div>
            </td>
            <td class="small text-body-secondary">
                <div>${statusText}</div>
                ${f.state?.lastPostAt ? html`<div>Last post ${timeAgo(f.state.lastPostAt)}</div>` : ''}
            </td>
            <td class="text-end text-nowrap">
                <button class="btn btn-sm btn-outline-secondary" data-test data-busy-text="…" title="Post the newest item now" aria-label="Test ${f.displayName}"><i class="bi bi-send"></i></button>
                <button class="btn btn-sm btn-outline-secondary" data-edit title="Edit" aria-label="Edit ${f.displayName}"><i class="bi bi-pencil"></i></button>
                <button class="btn btn-sm btn-outline-danger" data-remove data-busy-text="…" title="Remove" aria-label="Remove ${f.displayName}"><i class="bi bi-trash"></i></button>
            </td>
        </tr>`;
    }

    async function onListClick(e) {
        const id = e.target.closest('tr')?.dataset.id;
        const f = id && data.feeds.find(x => x.id === id);
        if (!f) return;
        if (e.target.closest('[data-edit]')) return openEditor(id);
        const testBtn = e.target.closest('[data-test]');
        if (testBtn) {
            if (!(await confirmDialog({ title: `Post the newest item from ${f.displayName}?`, body: `It is posted in ${channelName(detail, f.channelId)} now${f.roleId ? `, pinging ${roleName(detail, f.roleId)}` : ''}.`, confirmText: 'Post it' }))) return;
            await withBusy(testBtn, async () => {
                try {
                    const res = await api.post(`/guilds/${guildId}/feeds/${id}/test`, {});
                    if (res.posted) toast(`Posted “${res.title || 'the newest item'}”.`, 'success');
                    else toast(res.reason || 'Nothing to post yet.', 'info');
                } catch (err) { toastError(err, 'Test failed'); }
            });
            return;
        }
        const removeBtn = e.target.closest('[data-remove]');
        if (removeBtn) {
            if (!(await confirmDialog({ title: `Remove ${f.displayName}?`, body: 'New posts from this account will no longer be announced here.', confirmText: 'Remove', danger: true }))) return;
            await withBusy(removeBtn, async () => {
                try {
                    data = await api.del(`/guilds/${guildId}/feeds/${id}`);
                    if (editing === id) { editing = null; dirty = false; }
                    toast(`${f.displayName} removed.`, 'success');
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
            data = await api.put(`/guilds/${guildId}/feeds/${id}`, { enabled: input.checked });
            toast(`Feed ${input.checked ? 'on' : 'paused'}.`, 'info');
            keepEditorAcrossRedraw();
        } catch (err) {
            input.checked = !input.checked;
            input.disabled = false;
            toastError(err, 'Not saved');
        }
    }

    function keepEditorAcrossRedraw() {
        const kept = editing ? $('#fd-editor', el)?.firstElementChild : null;
        const keptDirty = dirty;
        draw({ skipEditor: Boolean(kept) });
        if (kept) { $('#fd-editor', el).replaceChildren(kept); dirty = keptDirty; }
    }

    // ============================================================
    // EDITOR
    // ============================================================
    async function openEditor(target) {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'The feed you are editing has unsaved changes.', confirmText: 'Discard', danger: true }))) return;
        editing = target;
        dirty = false;
        drawEditor();
        $('#fd-editor', el).scrollIntoView({ behavior: 'smooth', block: 'start' });
        $(editing === 'new' ? '#fd-platform' : '#fd-account', el)?.focus();
    }

    async function tryClose() {
        if (dirty && !(await confirmDialog({ title: 'Discard your edits?', body: 'Your changes to this feed will be lost.', confirmText: 'Discard', danger: true }))) return;
        editing = null;
        dirty = false;
        drawEditor();
    }

    function drawEditor() {
        const host = $('#fd-editor', el);
        if (!host) return;
        if (!editing) { render(host, ''); return; }
        const f = editing === 'new' ? null : data.feeds.find(x => x.id === editing);
        if (editing !== 'new' && !f) { editing = null; render(host, ''); return; }
        const firstAvailable = data.platforms.find(p => p.available)?.platform || data.platforms[0]?.platform;
        const v = f || { platform: firstAvailable, input: '', channelId: '', roleId: '', message: '', embed: platform(firstAvailable)?.embedDefault ?? true, includeShorts: true, autoPublish: false, enabled: true };
        const everyone = detail.id;
        render(host, html`
            <form class="adn-card mb-3" id="fd-form" novalidate aria-labelledby="fd-form-h">
                <div class="adn-card-head"><h2 id="fd-form-h">${f ? html`Edit <i class="bi bi-${icon(f.platform)} mx-1"></i>${f.displayName}` : 'Add a feed'}</h2>
                    <button type="button" class="btn-close ms-auto" id="fd-close" aria-label="Close the editor"></button></div>
                <div class="adn-card-body">
                    <div class="row g-3">
                        <div class="col-md-4">
                            <label class="form-label small" for="fd-platform">Platform</label>
                            <select class="form-select form-select-sm" id="fd-platform" name="platform" ${f ? raw('disabled') : ''}>
                                ${data.platforms.map(p => html`<option value="${p.platform}" ${p.platform === v.platform ? raw('selected') : ''} ${!p.available && !f ? raw('disabled') : ''}>${p.label}${p.available ? '' : ' (needs setup)'}</option>`)}
                            </select>
                            ${f ? html`<div class="form-text">To change the platform, add a new feed.</div>` : ''}
                        </div>
                        <div class="col-md-8">
                            <label class="form-label small" for="fd-account">Account</label>
                            <input class="form-control form-control-sm" id="fd-account" name="account" maxlength="300" required value="${v.input}" autocomplete="off" spellcheck="false">
                            <div class="form-text" id="fd-account-hint"></div>
                        </div>
                        <div class="col-md-6">
                            <label class="form-label small" for="fd-channel">Post in</label>
                            <select class="form-select form-select-sm" id="fd-channel" name="channelId" required>${channelOptions(postable, v.channelId, { none: 'Choose a channel…' })}</select>
                        </div>
                        <div class="col-md-6">
                            <label class="form-label small" for="fd-role">Ping</label>
                            <select class="form-select form-select-sm" id="fd-role" name="roleId">
                                <option value="">— No ping —</option>
                                <option value="${everyone}" ${v.roleId === everyone ? raw('selected') : ''}>@everyone</option>
                                ${detail.roles.map(r => html`<option value="${r.id}" ${r.id === v.roleId ? raw('selected') : ''}>@${r.name}</option>`)}
                            </select>
                        </div>
                        <div class="col-12">
                            <label class="form-label small d-flex" for="fd-message">Message <span class="ms-auto text-body-secondary" id="fd-message-count"></span></label>
                            <textarea class="form-control form-control-sm" id="fd-message" name="message" rows="2" maxlength="${data.limits.messageMax}">${v.message}</textarea>
                            <div class="form-text">Empty uses the default shown. The role ping goes first unless you place <code>{role}</code> yourself.</div>
                            ${variablesBlock(data.variables)}
                        </div>
                        <div class="col-12 d-flex flex-wrap gap-4">
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="fd-enabled" name="enabled" ${v.enabled ? raw('checked') : ''}><label class="form-check-label" for="fd-enabled">Active</label></div>
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="fd-embed" name="embed" ${v.embed ? raw('checked') : ''}><label class="form-check-label" for="fd-embed">Adonis embed<span class="d-block small text-body-secondary" id="fd-embed-help"></span></label></div>
                            <div class="form-check form-switch mb-0" id="fd-shorts-wrap"><input class="form-check-input" type="checkbox" role="switch" id="fd-shorts" name="includeShorts" ${v.includeShorts ? raw('checked') : ''}><label class="form-check-label" for="fd-shorts">Include Shorts</label></div>
                            <div class="form-check form-switch mb-0" id="fd-publish-wrap"><input class="form-check-input" type="checkbox" role="switch" id="fd-publish" name="autoPublish" ${v.autoPublish ? raw('checked') : ''}><label class="form-check-label" for="fd-publish">Publish to following servers</label></div>
                        </div>
                    </div>
                    <div class="d-flex flex-wrap gap-2 mt-3 align-items-center">
                        <button type="submit" class="btn btn-adn btn-sm" data-busy-text="Looking it up…"><i class="bi bi-check2 me-1"></i>${f ? 'Save feed' : 'Add feed'}</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" id="fd-cancel">Cancel</button>
                        <span class="small text-body-secondary ms-auto">${f ? '' : 'Posts already there are not announced: only new ones.'}</span>
                    </div>
                </div>
            </form>`);

        const form = $('#fd-form', el);
        let embedTouched = Boolean(f);
        form.addEventListener('input', (e) => { dirty = true; if (e.target.name === 'embed') embedTouched = true; syncForm(); });
        form.addEventListener('change', (e) => {
            dirty = true;
            if (e.target.name === 'embed') embedTouched = true;
            // New feed: follow each platform's sensible embed default until the member picks.
            if (e.target.name === 'platform' && !embedTouched) form.elements.embed.checked = platform(e.target.value)?.embedDefault ?? true;
            syncForm();
        });
        $('#fd-close', el).addEventListener('click', tryClose);
        $('#fd-cancel', el).addEventListener('click', tryClose);
        form.addEventListener('submit', (e) => save(e, f));
        syncForm();
    }

    function syncForm() {
        const form = $('#fd-form', el);
        if (!form) return;
        const fl = form.elements;
        const p = platform(fl.platform.value);
        fl.account.placeholder = p?.accountHint || '';
        $('#fd-account-hint', el).textContent = p ? `${p.accountHint}. Checked every ${p.intervalMinutes} minutes.${p.available ? '' : ` ${p.unavailableReason}`}` : '';
        fl.message.placeholder = p?.defaultMessage || '';
        $('#fd-message-count', el).textContent = `${fl.message.value.length}/${data.limits.messageMax}`;
        $('#fd-embed-help', el).textContent = fl.embed.checked ? 'Title, picture and link in a card.' : 'Just the message and link; Discord shows its own preview.';
        $('#fd-shorts-wrap', el).hidden = fl.platform.value !== 'youtube';
        const ch = postable.find(c => c.id === fl.channelId.value);
        const announce = ch?.type === 'announcement';
        $('#fd-publish-wrap', el).hidden = !announce;
        if (!announce) fl.autoPublish.checked = false;
    }

    async function save(e, existing) {
        e.preventDefault();
        const fl = $('#fd-form', el).elements;
        const body = {
            account: fl.account.value.trim(),
            channelId: fl.channelId.value,
            roleId: fl.roleId.value,
            message: fl.message.value.trim(),
            embed: fl.embed.checked,
            includeShorts: fl.includeShorts.checked,
            autoPublish: fl.autoPublish.checked,
            enabled: fl.enabled.checked
        };
        if (!body.account) return toast('Enter the account to follow.', 'warning');
        if (!body.channelId) return toast('Choose the channel to post in.', 'warning');
        if (!existing) body.platform = fl.platform.value;
        await withBusy(e.submitter, async () => {
            try {
                data = existing
                    ? await api.put(`/guilds/${guildId}/feeds/${existing.id}`, body)
                    : await api.post(`/guilds/${guildId}/feeds`, body);
                toast(existing ? 'Feed saved.' : `Feed added.${data.settings.enabled ? '' : ' Turn social feeds on to start checking it.'}`, 'success');
                editing = null;
                dirty = false;
                draw();
            } catch (err) { toastError(err, 'Not saved'); }
        });
    }

    draw();
    return { isDirty: () => Boolean(editing && dirty) };
}

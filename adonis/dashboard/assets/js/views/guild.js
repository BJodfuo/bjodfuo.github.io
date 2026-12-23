// ============================================================
// SERVER DETAIL — settings, levels, tickets, chat as Adonis, role shop,
//                 moderation, custom commands, workflows, AI moderation,
//                 social feeds, audit, raw JSON
// ============================================================
// Route: #/guilds/<id>/<settings|levels|tickets|chat|shop|moderation|commands|workflows|automod|feeds|audit|json>
// Reachable by Guild Administrators of this server and by bot admins.
// The API re-checks that on every request; this page only reflects it.
// Only changed fields are sent (PATCH diff), so each save is a small,
// targeted Firebase write on the backend.
// ============================================================

import { api } from '../api.js';
import {
    $, $$, html, raw, render, fmtNum, fmtDate, toast, toastError, withBusy, confirmDialog,
    spinner, emptyState, errorState, bindTableFilter, downloadJson, stamp
} from '../ui.js';
import { guildIcon } from './guilds.js';
import { mountChat } from './chat.js';
import { mountAudit } from './audit.js';
import { mountLevels } from './levels.js';
import { mountTickets } from './tickets.js';
import { mountCustomCommands } from './customcommands.js';
import { mountWorkflows } from './workflows.js';
import { mountAutomod } from './automod.js';
import { mountFeeds } from './feeds.js';
import { channelOptions, mountChannelList, sameIds } from './pickers.js';

const TABS = [
    ['settings', 'gear', 'Settings'], ['levels', 'trophy', 'Levels'], ['tickets', 'ticket-perforated', 'Tickets'],
    ['chat', 'chat-dots', 'Chat as Adonis'], ['shop', 'bag', 'Role shop'], ['moderation', 'shield-check', 'Moderation'],
    ['commands', 'terminal', 'Custom commands'], ['workflows', 'diagram-3', 'Workflows'], ['automod', 'robot', 'AI moderation'],
    ['feeds', 'broadcast', 'Social feeds'], ['audit', 'journal-text', 'Audit log'], ['json', 'braces', 'Raw JSON']
];
const EDITABLE_KEYS = ['aiAutoReply', 'aiModerationLogChannel', 'tone', 'expressions', 'announcements', 'autoKickNoAvatar', 'confession', 'counting', 'oneWordStory', 'features'];
// Command families a server can switch off (services/featureGates.js on the bot).
const FEATURES = [
    ['fun', 'controller', 'Fun commands', 'Games, trivia, roasts, /ship, /gif and the other /fun commands.'],
    ['image', 'palette', 'Image commands', 'AI image generation and editing with /image.']
];
const MAX_CUSTOM_TONE = 500;
const TONES = [
    ['default', 'Default', 'Adonis’ normal confident, witty personality.'],
    ['respect', 'Respectful', 'Polite and warm; no roasting, even when provoked.'],
    ['disrespect', 'Cheeky banter', 'Sarcastic trash talk and roasts of takes. Never slurs, threats or attacks on who people are.'],
    ['custom', 'Custom', 'Describe the style yourself (500 characters). Safety rules still apply.']
];

// Short-lived per-guild cache so switching tabs doesn't refetch.
const memo = new Map(); // guildId -> { detail, config, at }
const MEMO_TTL = 30_000;

async function loadGuild(guildId, force = false) {
    const hit = memo.get(guildId);
    if (!force && hit && Date.now() - hit.at < MEMO_TTL) return hit;
    const [detail, config] = await Promise.all([api.get(`/guilds/${guildId}`), api.get(`/guilds/${guildId}/config${force ? '?fresh=1' : ''}`)]);
    const entry = { detail, config, at: Date.now() };
    memo.set(guildId, entry);
    return entry;
}
const updateMemoConfig = (guildId, config) => { const e = memo.get(guildId); if (e) e.config = config; };

/** The editable subset of a config, as shown in the JSON editor / sent in a full save. */
function editableConfig(c) {
    return {
        aiAutoReply: c.aiAutoReply,
        aiModerationLogChannel: c.aiModerationLogChannel,
        tone: { profile: c.tone.profile, custom: c.tone.custom },
        expressions: { ...c.expressions },
        announcements: { channelId: c.announcements.channelId },
        autoKickNoAvatar: c.autoKickNoAvatar === true,
        confession: { confessionChannel: c.confession.confessionChannel, confessionLogChannel: c.confession.confessionLogChannel, allowAttachments: c.confession.allowAttachments },
        counting: c.counting ? { channelId: c.counting.channelId, allowMath: c.counting.allowMath } : null,
        oneWordStory: c.oneWordStory ? { channelId: c.oneWordStory.channelId } : null,
        // Older backends have no feature switches; leave the key out rather than send nulls.
        ...(c.features ? { features: Object.fromEntries(Object.entries(c.features).map(([k, f]) => [k, { enabled: f.enabled, blockedChannels: [...f.blockedChannels] }])) } : {})
    };
}

export default {
    title: 'Server',
    async mount(el, { guildId, tab }) {
        tab = tab || 'settings';
        render(el, spinner('Loading server…'));

        let data;
        try {
            data = await loadGuild(guildId);
        } catch (err) {
            render(el, html`<a href="#/guilds" class="small text-decoration-none"><i class="bi bi-arrow-left"></i> Servers</a>${errorState(err, 'gd-retry')}`);
            $('#gd-retry', el)?.addEventListener('click', () => { memo.delete(guildId); this.mount(el, { guildId, tab }); });
            return null;
        }
        const { detail } = data;
        document.title = `${detail.name} · Adonis`;
        const p = detail.botPermissions;
        const permBadge = (okay, label) => html`<span class="adn-badge ${okay ? 'is-ok' : 'is-bad'}"><i class="bi bi-${okay ? 'check' : 'x'}"></i>${label}</span>`;

        render(el, html`
            <a href="#/guilds" class="small text-decoration-none d-inline-block mb-2"><i class="bi bi-arrow-left"></i> Servers</a>
            <div class="adn-page-head">
                <div class="d-flex align-items-center gap-3">
                    ${guildIcon(detail, 'lg')}
                    <div>
                        <h1>${detail.name}</h1>
                        <div class="adn-sub"><span class="adn-id">${detail.id}</span> · ${fmtNum(detail.memberCount)} members · joined ${fmtDate(detail.joinedAt)}</div>
                    </div>
                </div>
                <div class="adn-actions flex-wrap">
                    ${p.administrator ? permBadge(true, 'Administrator') : [permBadge(p.manageRoles, 'Manage Roles'), permBadge(p.moderateMembers, 'Timeout'), permBadge(p.kickMembers, 'Kick'), permBadge(p.banMembers, 'Ban')]}
                    <button class="btn btn-sm btn-outline-secondary" id="gd-reload" title="Reload from database" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
                </div>
            </div>
            <ul class="nav adn-tabs" role="tablist">
                ${TABS.map(([id, icon, label]) => html`<li class="nav-item"><a class="nav-link ${id === tab ? 'active' : ''}" ${id === tab ? raw('aria-current="page"') : ''} href="#/guilds/${guildId}/${id}"><i class="bi bi-${icon} me-1"></i>${label}</a></li>`)}
            </ul>
            <div id="gd-tab"></div>`);

        let view = null;
        $('#gd-reload', el).addEventListener('click', async (e) => {
            if (view?.isDirty?.() && !(await confirmDialog({ title: 'Reload and discard edits?', body: 'Unsaved changes on this tab will be lost.', confirmText: 'Reload', danger: true }))) return;
            await withBusy(e.currentTarget, async () => {
                try {
                    data = await loadGuild(guildId, true);
                    view.destroy?.();
                    view = await TAB_MOUNTERS[tab]($('#gd-tab', el), guildId, data);
                    toast('Reloaded from the database.', 'info');
                } catch (err) { toastError(err); }
            });
        });

        view = await TAB_MOUNTERS[tab]($('#gd-tab', el), guildId, data);
        return {
            destroy: () => view?.destroy?.(),
            isDirty: () => Boolean(view?.isDirty?.())
        };
    }
};

// ============================================================
// TAB: SETTINGS
// ============================================================
async function mountSettings(el, guildId, { detail, config }) {
    let cfg = config;
    const ch = detail.channels;
    const postable = ch.filter(c => c.type !== 'forum');
    // Per-channel switches also accept voice channels (their text chat runs commands too).
    const switchable = [...ch, ...(detail.voiceChannels || [])];
    const switchableIds = new Set(switchable.map(c => c.id));
    // Channel lists aren't form fields: their drafts live here and survive redraws.
    const featureDraft = () => Object.fromEntries(FEATURES.map(([name]) => [name, [...(cfg.features?.[name]?.blockedChannels || [])]]));
    let blocked = featureDraft();
    const lists = {};

    const draw = () => render(el, html`
        <form id="st-form" novalidate>
        <div class="row g-3">
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-ai-h">
                    <div class="adn-card-head"><h2 id="st-ai-h"><i class="bi bi-stars me-1"></i>AI chat</h2></div>
                    <div class="adn-card-body">
                        <div class="d-flex justify-content-between align-items-center mb-3">
                            <div><div class="fw-semibold">AI auto-reply</div><div class="small text-body-secondary">Reply when mentioned or replied to in this server.</div></div>
                            <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" name="aiAutoReply" aria-label="AI auto-reply" ${cfg.aiAutoReply ? raw('checked') : ''}></div>
                        </div>
                        <label class="form-label small" for="st-modlog">Moderation log channel</label>
                        <select class="form-select form-select-sm" id="st-modlog" name="aiModerationLogChannel">${channelOptions(ch, cfg.aiModerationLogChannel)}</select>
                        <div class="form-text">AI moderation and dashboard moderation actions are logged here.</div>
                        <div class="d-flex justify-content-between align-items-center mt-3">
                            <div><div class="fw-semibold">Auto-kick accounts without a profile picture</div><div class="small text-body-secondary">New members with no avatar get a DM explaining why, then are kicked. Bots are never kicked. Off by default.</div></div>
                            <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" name="autoKickNoAvatar" aria-label="Auto-kick accounts without a profile picture" ${cfg.autoKickNoAvatar ? raw('checked') : ''}></div>
                        </div>
                    </div>
                </section>
            </div>
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-tone-h">
                    <div class="adn-card-head"><h2 id="st-tone-h"><i class="bi bi-chat-quote me-1"></i>Tone in this server</h2></div>
                    <div class="adn-card-body">
                        <fieldset>
                            <legend class="visually-hidden">Tone profile</legend>
                            ${TONES.map(([id, label, help]) => html`<div class="form-check mb-2">
                                <input class="form-check-input" type="radio" name="tone.profile" id="st-tone-${id}" value="${id}" ${cfg.tone.profile === id ? raw('checked') : ''}>
                                <label class="form-check-label" for="st-tone-${id}"><span class="fw-semibold">${label}</span><span class="d-block small text-body-secondary">${help}</span></label>
                            </div>`)}
                        </fieldset>
                        <div id="st-custom-wrap" ${cfg.tone.profile === 'custom' ? '' : raw('hidden')}>
                            <label class="form-label small d-flex" for="st-custom">Custom tone <span class="ms-auto text-body-secondary" id="st-custom-count"></span></label>
                            <textarea class="form-control form-control-sm" id="st-custom" name="tone.custom" rows="3" maxlength="${MAX_CUSTOM_TONE}" placeholder="e.g. Speak like a laid-back surfer, keep it short and friendly.">${cfg.tone.custom}</textarea>
                        </div>
                        <div class="form-text"><i class="bi bi-shield-lock me-1"></i>Applies only to replies in this server. Direct messages always use Adonis’ default tone.</div>
                    </div>
                </section>
            </div>
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-expr-h">
                    <div class="adn-card-head"><h2 id="st-expr-h"><i class="bi bi-emoji-smile me-1"></i>Emojis &amp; stickers</h2></div>
                    <div class="adn-card-body">
                        <div class="form-check form-switch mb-2">
                            <input class="form-check-input" type="checkbox" role="switch" id="st-ext-emoji" name="expressions.allowExternalEmojis" ${cfg.expressions.allowExternalEmojis ? raw('checked') : ''}>
                            <label class="form-check-label" for="st-ext-emoji">Allow external emojis<span class="d-block small text-body-secondary">Let Adonis use custom emojis from other servers here (AI replies, reactions and Chat as Adonis).</span></label>
                        </div>
                        <div class="form-check form-switch mb-2">
                            <input class="form-check-input" type="checkbox" role="switch" id="st-ext-sticker" name="expressions.allowExternalStickers" ${cfg.expressions.allowExternalStickers ? raw('checked') : ''}>
                            <label class="form-check-label" for="st-ext-sticker">Allow external stickers<span class="d-block small text-body-secondary">Let Adonis post stickers from other servers here.</span></label>
                        </div>
                        <div class="form-text">Adonis also needs the <em>Use External Emojis</em> / <em>Use External Stickers</em> permission in the channel. When it is missing, external emojis are shown as <code>:name:</code> and stickers are sent as images.</div>
                    </div>
                </section>
            </div>
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-ann-h">
                    <div class="adn-card-head"><h2 id="st-ann-h"><i class="bi bi-megaphone me-1"></i>Adonis announcements</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="st-ann">Announcements channel</label>
                        <select class="form-select form-select-sm" id="st-ann" name="announcements.channelId">${channelOptions(postable, cfg.announcements.channelId)}</select>
                        <div class="form-text">Opt in to occasional updates from the Adonis team. Leave as “None” and this server never receives them.</div>
                    </div>
                </section>
            </div>
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-games-h">
                    <div class="adn-card-head"><h2 id="st-games-h"><i class="bi bi-123 me-1"></i>Community games</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="st-count">Counting channel</label>
                        <select class="form-select form-select-sm" id="st-count" name="counting.channelId">${channelOptions(ch, cfg.counting?.channelId || '')}</select>
                        <div class="d-flex flex-wrap align-items-center gap-3 mt-2 mb-3">
                            <div class="form-check form-switch mb-0"><input class="form-check-input" type="checkbox" role="switch" id="st-math" name="counting.allowMath" ${cfg.counting?.allowMath !== false ? raw('checked') : ''}><label class="form-check-label small" for="st-math">Allow math expressions</label></div>
                            ${cfg.counting ? html`<span class="adn-badge">Current ${fmtNum(cfg.counting.current)}</span><span class="adn-badge is-accent">High score ${fmtNum(cfg.counting.highestCount)}</span>` : html`<span class="small text-body-secondary">Not set up yet.</span>`}
                        </div>
                        <label class="form-label small" for="st-story">One-word story channel</label>
                        <select class="form-select form-select-sm" id="st-story" name="oneWordStory.channelId">${channelOptions(ch, cfg.oneWordStory?.channelId || '')}</select>
                    </div>
                </section>
            </div>
            <div class="col-xl-6">
                <section class="adn-card h-100" aria-labelledby="st-conf-h">
                    <div class="adn-card-head"><h2 id="st-conf-h"><i class="bi bi-incognito me-1"></i>Confessions</h2><span class="small text-body-secondary ms-auto">${fmtNum(cfg.confession.counter)} posted</span></div>
                    <div class="adn-card-body">
                        <div class="row g-2 mb-2">
                            <div class="col-sm-6">
                                <label class="form-label small" for="st-conf-ch">Confession channel</label>
                                <select class="form-select form-select-sm" id="st-conf-ch" name="confession.confessionChannel">${channelOptions(postable, cfg.confession.confessionChannel)}</select>
                            </div>
                            <div class="col-sm-6">
                                <label class="form-label small" for="st-conf-log">Staff log channel</label>
                                <select class="form-select form-select-sm" id="st-conf-log" name="confession.confessionLogChannel">${channelOptions(postable, cfg.confession.confessionLogChannel)}</select>
                            </div>
                        </div>
                        <div class="form-check form-switch mb-1">
                            <input class="form-check-input" type="checkbox" role="switch" id="st-conf-att" name="confession.allowAttachments" ${cfg.confession.allowAttachments ? raw('checked') : ''}>
                            <label class="form-check-label small" for="st-conf-att">Allow images &amp; files in confessions and replies</label>
                        </div>
                        <div class="form-text mb-3">Run <code>/initconfession</code> once to post the confession button panel. Changing the channel here moves where new confessions go.</div>
                        <div class="fw-semibold small mb-2">Banned from confessing (${cfg.confession.bannedUsers.length})</div>
                        <div class="table-responsive mb-2"><table class="table table-sm adn-table"><tbody>
                            ${cfg.confession.bannedUsers.length ? cfg.confession.bannedUsers.map(b => html`<tr>
                                <td class="adn-id">${b.userId}</td><td class="small">${b.reason}</td><td class="small text-body-secondary">${fmtDate(b.bannedAt)}</td>
                                <td class="text-end"><button type="button" class="btn btn-sm btn-link text-danger p-0" data-unban-confess="${b.userId}">Unban</button></td></tr>`)
                            : html`<tr><td class="small text-body-secondary">Nobody is banned.</td></tr>`}
                        </tbody></table></div>
                        <div class="input-group input-group-sm">
                            <input class="form-control" id="cf-user" placeholder="User ID" inputmode="numeric" maxlength="20" aria-label="User ID to ban from confessions">
                            <input class="form-control" id="cf-reason" placeholder="Reason (optional)" maxlength="300" aria-label="Reason">
                            <button type="button" class="btn btn-outline-danger" id="cf-ban" data-busy-text="…">Ban</button>
                        </div>
                    </div>
                </section>
            </div>
            ${cfg.features ? html`<div class="col-12">
                <section class="adn-card" aria-labelledby="st-feat-h">
                    <div class="adn-card-head"><h2 id="st-feat-h"><i class="bi bi-toggles me-1"></i>Fun &amp; image commands</h2><span class="small text-body-secondary ms-auto">Same as <code>/funconfig</code></span></div>
                    <div class="adn-card-body">
                        ${FEATURES.map(([name, icon, label, help]) => {
                            const f = cfg.features[name] || { enabled: true, forcedOff: false };
                            return html`<div class="row g-3 adn-feature-row">
                                <div class="col-lg-5">
                                    <div class="d-flex justify-content-between align-items-start gap-3">
                                        <div>
                                            <div class="fw-semibold"><i class="bi bi-${icon} me-1"></i>${label}</div>
                                            <div class="small text-body-secondary">${help}</div>
                                            ${f.forcedOff ? html`<span class="adn-badge is-warn mt-2"><i class="bi bi-lock"></i>Switched off for this server by the Adonis team</span>` : ''}
                                        </div>
                                        <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" name="features.${name}.enabled" aria-label="${label} in this server" ${f.enabled ? raw('checked') : ''}></div>
                                    </div>
                                </div>
                                <div class="col-lg-7">
                                    <div class="small fw-semibold mb-1">Off in these channels</div>
                                    <div data-feature-list="${name}"></div>
                                </div>
                            </div>`;
                        })}
                        <div class="form-text mt-3">Threads follow their parent channel. Members who try a switched-off command get a private note that it is off here.</div>
                    </div>
                </section>
            </div>` : ''}
        </div>
        <div class="adn-card mt-3 p-3 d-flex align-items-center gap-2 position-sticky bottom-0 shadow" id="st-savebar" hidden>
            <i class="bi bi-pencil-square text-warning"></i><span class="small">You have unsaved changes.</span>
            <button type="button" class="btn btn-sm btn-outline-secondary ms-auto" id="st-discard">Discard</button>
            <button type="submit" class="btn btn-sm btn-adn" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Save changes</button>
        </div>
        </form>`);

    /** Current form → PATCH body containing only what changed. */
    function diff() {
        const f = $('#st-form', el);
        const patch = {};
        const v = (name) => f.elements[name];
        if (v('aiAutoReply').checked !== cfg.aiAutoReply) patch.aiAutoReply = v('aiAutoReply').checked;
        if (v('autoKickNoAvatar').checked !== (cfg.autoKickNoAvatar === true)) patch.autoKickNoAvatar = v('autoKickNoAvatar').checked;
        if (v('aiModerationLogChannel').value !== (cfg.aiModerationLogChannel || '')) patch.aiModerationLogChannel = v('aiModerationLogChannel').value;

        const profile = f.querySelector('input[name="tone.profile"]:checked')?.value || 'default';
        const custom = v('tone.custom').value;
        const tone = {};
        if (profile !== cfg.tone.profile) tone.profile = profile;
        if (custom.trim() !== (cfg.tone.custom || '').trim()) tone.custom = custom;
        if (profile === 'custom' && !custom.trim()) throw new Error('Describe the custom tone, or pick another option.');
        if (Object.keys(tone).length) patch.tone = tone;

        const expressions = {};
        for (const k of ['allowExternalEmojis', 'allowExternalStickers']) {
            if (v(`expressions.${k}`).checked !== cfg.expressions[k]) expressions[k] = v(`expressions.${k}`).checked;
        }
        if (Object.keys(expressions).length) patch.expressions = expressions;

        if (v('announcements.channelId').value !== (cfg.announcements.channelId || '')) patch.announcements = { channelId: v('announcements.channelId').value };

        const confession = {};
        for (const k of ['confessionChannel', 'confessionLogChannel']) {
            if (v(`confession.${k}`).value !== (cfg.confession[k] || '')) confession[k] = v(`confession.${k}`).value;
        }
        if (v('confession.allowAttachments').checked !== cfg.confession.allowAttachments) confession.allowAttachments = v('confession.allowAttachments').checked;
        if (Object.keys(confession).length) patch.confession = confession;

        const countCh = v('counting.channelId').value, math = v('counting.allowMath').checked;
        const counting = {};
        if (countCh !== (cfg.counting?.channelId || '')) counting.channelId = countCh;
        if ((cfg.counting || countCh) && math !== (cfg.counting?.allowMath !== false)) counting.allowMath = math;
        if (Object.keys(counting).length) patch.counting = counting;
        const storyCh = v('oneWordStory.channelId').value;
        if (storyCh !== (cfg.oneWordStory?.channelId || '')) patch.oneWordStory = { channelId: storyCh };

        if (cfg.features) {
            const features = {};
            for (const [name] of FEATURES) {
                const cur = cfg.features[name] || { enabled: true, blockedChannels: [] };
                const f = {};
                const on = v(`features.${name}.enabled`).checked;
                if (on !== cur.enabled) f.enabled = on;
                // Deleted channels are never sent, so a real edit also cleans them up.
                const next = blocked[name].filter(id => switchableIds.has(id));
                if (!sameIds(next, cur.blockedChannels.filter(id => switchableIds.has(id)))) f.blockedChannels = next;
                if (Object.keys(f).length) features[name] = f;
            }
            if (Object.keys(features).length) patch.features = features;
        }
        return patch;
    }

    function refreshDirty() {
        let dirty = false;
        try { dirty = Object.keys(diff()).length > 0; } catch { dirty = true; }
        $('#st-savebar', el).hidden = !dirty;
        const profile = $('#st-form', el).querySelector('input[name="tone.profile"]:checked')?.value;
        $('#st-custom-wrap', el).hidden = profile !== 'custom';
        $('#st-custom-count', el).textContent = `${$('#st-custom', el).value.length}/${MAX_CUSTOM_TONE}`;
        return dirty;
    }

    function wire() {
        const form = $('#st-form', el);
        for (const [name] of FEATURES) {
            const host = form.querySelector(`[data-feature-list="${name}"]`);
            if (!host) continue;
            lists[name] = mountChannelList(host, {
                channels: switchable,
                value: blocked[name],
                onChange: () => { blocked[name] = lists[name].all(); refreshDirty(); }
            });
        }
        form.addEventListener('input', refreshDirty);
        form.addEventListener('change', refreshDirty);
        $('#st-discard', el).addEventListener('click', () => { blocked = featureDraft(); draw(); wire(); });
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            let patch;
            try { patch = diff(); } catch (err) { toastError(err); return; }
            if (!Object.keys(patch).length) return;
            await withBusy(e.submitter, async () => {
                try {
                    cfg = await api.patch(`/guilds/${guildId}/config`, patch);
                    updateMemoConfig(guildId, cfg);
                    blocked = featureDraft();
                    toast('Server settings saved.', 'success');
                    draw(); wire();
                } catch (err) { toastError(err, 'Not saved'); }
            });
        });

        $('#cf-ban', el).addEventListener('click', async (e) => {
            const userId = $('#cf-user', el).value.trim();
            if (!/^\d{17,20}$/.test(userId)) return toast('Enter a valid Discord user ID.', 'warning');
            await withBusy(e.currentTarget, async () => {
                try {
                    const next = await api.post(`/guilds/${guildId}/confession/bans`, { userId, reason: $('#cf-reason', el).value.trim() || undefined });
                    cfg = { ...cfg, confession: next.confession };
                    updateMemoConfig(guildId, next);
                    toast('User banned from confessions.', 'success');
                    redrawKeepingEdits();
                } catch (err) { toastError(err); }
            });
        });
        $$('[data-unban-confess]', el).forEach(btn => btn.addEventListener('click', async () => {
            if (!(await confirmDialog({ title: 'Remove confession ban?', body: `User ${btn.dataset.unbanConfess} will be able to confess again.`, confirmText: 'Unban' }))) return;
            try {
                const next = await api.del(`/guilds/${guildId}/confession/bans/${btn.dataset.unbanConfess}`);
                cfg = { ...cfg, confession: next.confession };
                updateMemoConfig(guildId, next);
                toast('Confession ban removed.', 'success');
                redrawKeepingEdits();
            } catch (err) { toastError(err); }
        }));
        refreshDirty();
    }

    /** Confession ban changes are saved instantly; keep any pending form edits across the redraw. */
    function redrawKeepingEdits() {
        const f = $('#st-form', el);
        const saved = [...f.elements].filter(x => x.name).map(x => [x.name, x.type, x.value, x.checked]);
        draw();
        const f2 = $('#st-form', el);
        for (const [name, type, value, checked] of saved) {
            if (type === 'radio') { const r = f2.querySelector(`input[name="${name}"][value="${value}"]`); if (r) r.checked = checked; continue; }
            const x = f2.elements[name];
            if (!x) continue;
            if (type === 'checkbox') x.checked = checked; else x.value = value;
        }
        wire();
    }

    draw();
    wire();
    return { isDirty: () => !$('#st-savebar', el)?.hidden };
}

// ============================================================
// TAB: ROLE SHOP
// ============================================================
async function mountShop(el, guildId, { detail }) {
    render(el, spinner('Loading shop…'));
    let shop;

    const sellable = () => detail.roles.filter(r => !r.managed && !shop.some(s => s.roleId === r.id));

    function draw() {
        render(el, html`
            <div class="row g-3">
                <div class="col-xl-8">
                    <div class="adn-card">
                        <div class="adn-card-head"><h2>Roles for sale</h2>
                            <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="sh-filter" placeholder="Filter roles" aria-label="Filter roles"></div></div>
                        <div class="table-responsive"><table class="table adn-table">
                            <thead><tr><th>Role</th><th class="num">Price (aura)</th><th></th></tr></thead>
                            <tbody id="sh-body">${shop.map(s => html`<tr data-role="${s.roleId}">
                                <td><span class="adn-role-dot" data-role-color="${s.color}"></span>${s.name}
                                    ${!s.exists ? html` <span class="adn-badge is-bad">deleted</span>` : !s.assignableByBot ? html` <span class="adn-badge is-warn" title="This role is above the bot's highest role, so purchases will fail.">bot can’t assign</span>` : ''}
                                    <div class="adn-id">${s.roleId}</div></td>
                                <td class="num adn-w-180"><input type="number" class="form-control form-control-sm text-end" min="0" step="1" value="${s.price}" aria-label="Price for ${s.name}" data-price></td>
                                <td class="text-end text-nowrap">
                                    <button class="btn btn-sm btn-outline-secondary" data-save data-busy-text="…" title="Save price"><i class="bi bi-check2"></i></button>
                                    <button class="btn btn-sm btn-outline-danger" data-remove title="Remove from shop"><i class="bi bi-trash"></i></button>
                                </td></tr>`)}</tbody>
                        </table></div>
                        ${shop.length ? '' : emptyState('bag', 'No roles are for sale yet.')}
                    </div>
                </div>
                <div class="col-xl-4">
                    <form class="adn-card" id="sh-add">
                        <div class="adn-card-head"><h2>Add a role</h2></div>
                        <div class="adn-card-body">
                            <label class="form-label small" for="sh-role">Role</label>
                            <select class="form-select form-select-sm mb-2" id="sh-role" required>
                                <option value="">Choose a role…</option>
                                ${sellable().map(r => html`<option value="${r.id}">${r.name}${r.assignableByBot ? '' : ' (above bot)'}</option>`)}
                            </select>
                            <label class="form-label small" for="sh-price">Price (aura)</label>
                            <input type="number" class="form-control form-control-sm mb-3" id="sh-price" min="0" step="1" required placeholder="1000">
                            <button class="btn btn-adn btn-sm w-100" type="submit" data-busy-text="Adding…"><i class="bi bi-plus-lg me-1"></i>Add to shop</button>
                            <div class="form-text">Members buy roles with <code>/shop</code>. The bot's role must be above the role it sells.</div>
                        </div>
                    </form>
                </div>
            </div>`);

        // Role colours via CSSOM: the dashboard CSP allows no inline style attributes.
        $$('[data-role-color]', el).forEach(d => { if (/^#[0-9a-f]{6}$/i.test(d.dataset.roleColor)) d.style.background = d.dataset.roleColor; });
        bindTableFilter($('#sh-filter', el), $('#sh-body', el));

        $('#sh-body', el).addEventListener('click', async (e) => {
            const tr = e.target.closest('tr');
            const roleId = tr?.dataset.role;
            if (!roleId) return;
            const saveBtn = e.target.closest('[data-save]');
            if (saveBtn) {
                const price = Number($('[data-price]', tr).value);
                if (!Number.isSafeInteger(price) || price < 0) return toast('Price must be a whole number ≥ 0.', 'warning');
                await withBusy(saveBtn, async () => {
                    try { shop = await api.put(`/guilds/${guildId}/shop/${roleId}`, { price }); toast('Price saved.', 'success'); draw(); } catch (err) { toastError(err); }
                });
            }
            if (e.target.closest('[data-remove]')) {
                const name = shop.find(s => s.roleId === roleId)?.name || roleId;
                if (!(await confirmDialog({ title: 'Remove from shop?', body: `“${name}” will no longer be purchasable. Members who already own it keep it.`, confirmText: 'Remove', danger: true }))) return;
                try { shop = await api.del(`/guilds/${guildId}/shop/${roleId}`); toast('Role removed from shop.', 'success'); draw(); } catch (err) { toastError(err); }
            }
        });

        $('#sh-add', el).addEventListener('submit', async (e) => {
            e.preventDefault();
            const roleId = $('#sh-role', el).value, price = Number($('#sh-price', el).value);
            if (!roleId) return toast('Choose a role.', 'warning');
            if (!Number.isSafeInteger(price) || price < 0) return toast('Price must be a whole number ≥ 0.', 'warning');
            await withBusy(e.submitter, async () => {
                try { shop = await api.put(`/guilds/${guildId}/shop/${roleId}`, { price }); toast('Role added to the shop.', 'success'); draw(); } catch (err) { toastError(err); }
            });
        });
    }

    try {
        shop = await api.get(`/guilds/${guildId}/shop`);
        draw();
    } catch (err) {
        render(el, errorState(err));
    }
    return { isDirty: () => false };
}

// ============================================================
// TAB: MODERATION
// ============================================================
const DURATIONS = [['60000', '1 minute'], ['300000', '5 minutes'], ['600000', '10 minutes'], ['3600000', '1 hour'], ['21600000', '6 hours'], ['86400000', '1 day'], ['604800000', '1 week'], ['2419200000', '28 days']];
const DELETE_WINDOWS = [['0', "Don't delete messages"], ['3600', 'Last hour'], ['86400', 'Last 24 hours'], ['604800', 'Last 7 days']];

async function mountModeration(el, guildId, { detail }) {
    render(el, html`
        <div class="row g-3">
            <div class="col-xl-5">
                <form class="adn-card" id="md-form" novalidate>
                    <div class="adn-card-head"><h2><i class="bi bi-hammer me-1"></i>Moderation action</h2></div>
                    <div class="adn-card-body">
                        <label class="form-label small" for="md-action">Action</label>
                        <select class="form-select form-select-sm mb-2" id="md-action">
                            <option value="timeout">Timeout</option><option value="untimeout">Remove timeout</option>
                            <option value="kick">Kick</option><option value="ban">Ban</option><option value="unban">Unban</option>
                        </select>
                        <label class="form-label small" for="md-user">User ID</label>
                        <input class="form-control form-control-sm mb-2" id="md-user" inputmode="numeric" maxlength="20" placeholder="123456789012345678" required>
                        <div id="md-duration-wrap">
                            <label class="form-label small" for="md-duration">Duration</label>
                            <select class="form-select form-select-sm mb-2" id="md-duration">${DURATIONS.map(([v, l]) => html`<option value="${v}" ${v === '600000' ? raw('selected') : ''}>${l}</option>`)}</select>
                        </div>
                        <div id="md-delete-wrap" hidden>
                            <label class="form-label small" for="md-delete">Delete recent messages</label>
                            <select class="form-select form-select-sm mb-2" id="md-delete">${DELETE_WINDOWS.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>
                        </div>
                        <label class="form-label small" for="md-reason">Reason</label>
                        <input class="form-control form-control-sm mb-3" id="md-reason" maxlength="400" placeholder="Shown in the audit log">
                        <button class="btn btn-danger btn-sm w-100" type="submit" data-busy-text="Executing…"><i class="bi bi-lightning-charge me-1"></i>Execute</button>
                        <div class="form-text">Checked against the bot's permissions and role hierarchy. Logged to the server's AI moderation log channel when one is set.</div>
                    </div>
                </form>
            </div>
            <div class="col-xl-7">
                <div class="adn-card">
                    <div class="adn-card-head"><h2><i class="bi bi-slash-circle me-1"></i>Bans</h2>
                        <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="bn-filter" placeholder="Filter bans" aria-label="Filter bans" disabled></div>
                        <button class="btn btn-sm btn-outline-secondary" id="bn-load" data-busy-text="Loading…"><i class="bi bi-download me-1"></i>Load bans</button></div>
                    <div class="table-responsive"><table class="table adn-table"><tbody id="bn-body"></tbody></table></div>
                    <div id="bn-empty">${emptyState('slash-circle', raw('Bans are fetched from Discord on demand.<br>Press “Load bans”.'))}</div>
                </div>
            </div>
        </div>`);

    const action = $('#md-action', el);
    const syncFields = () => {
        $('#md-duration-wrap', el).hidden = action.value !== 'timeout';
        $('#md-delete-wrap', el).hidden = action.value !== 'ban';
    };
    action.addEventListener('change', syncFields);
    syncFields();

    const LABELS = { timeout: 'Timeout', untimeout: 'Remove timeout for', kick: 'Kick', ban: 'Ban', unban: 'Unban' };

    async function moderate(body, button) {
        const danger = ['kick', 'ban'].includes(body.action);
        const ok = await confirmDialog({
            title: `${LABELS[body.action]} ${body.userId}?`,
            body: html`<p class="mb-1">Server: <strong>${detail.name}</strong></p><p class="mb-0 small text-body-secondary">Reason: ${body.reason || 'No reason provided'}</p>`,
            confirmText: LABELS[body.action].split(' ')[0],
            danger
        });
        if (!ok) return false;
        return withBusy(button, async () => {
            try {
                await api.post(`/guilds/${guildId}/moderation`, body);
                toast(`${LABELS[body.action]} ${body.userId}: done.`, 'success');
                return true;
            } catch (err) { toastError(err, 'Action failed'); return false; }
        });
    }

    $('#md-form', el).addEventListener('submit', async (e) => {
        e.preventDefault();
        const userId = $('#md-user', el).value.trim();
        if (!/^\d{17,20}$/.test(userId)) return toast('Enter a valid Discord user ID (17–20 digits).', 'warning');
        const body = { action: action.value, userId, reason: $('#md-reason', el).value.trim() };
        if (body.action === 'timeout') body.durationMs = Number($('#md-duration', el).value);
        if (body.action === 'ban') body.deleteMessageSeconds = Number($('#md-delete', el).value);
        if (await moderate(body, e.submitter)) {
            $('#md-reason', el).value = '';
            if (['ban', 'unban'].includes(body.action) && bansLoaded) loadBans(true);
        }
    });

    let bansLoaded = false;
    const bnBody = $('#bn-body', el);
    const applyFilter = bindTableFilter($('#bn-filter', el), bnBody);

    async function loadBans(fresh = false) {
        try {
            const bans = await api.get(`/guilds/${guildId}/bans${fresh ? '?fresh=1' : ''}`);
            bansLoaded = true;
            $('#bn-filter', el).disabled = false;
            render(bnBody, html`${bans.map(b => html`<tr data-user="${b.userId}">
                <td><div class="fw-semibold">${b.username}</div><div class="adn-id">${b.userId}</div></td>
                <td class="small">${b.reason || html`<span class="text-body-secondary">No reason</span>`}</td>
                <td class="text-end"><button class="btn btn-sm btn-outline-secondary" data-unban data-busy-text="…">Unban</button></td></tr>`)}`);
            render($('#bn-empty', el), bans.length ? '' : emptyState('emoji-smile', 'No bans in this server.'));
            applyFilter();
        } catch (err) {
            render($('#bn-empty', el), errorState(err));
        }
    }

    $('#bn-load', el).addEventListener('click', (e) => withBusy(e.currentTarget, () => loadBans(bansLoaded)));
    bnBody.addEventListener('click', async (e) => {
        const btn = e.target.closest('[data-unban]');
        if (!btn) return;
        const userId = btn.closest('tr').dataset.user;
        if (await moderate({ action: 'unban', userId, reason: 'Unbanned via dashboard' }, btn)) loadBans(true);
    });

    return { isDirty: () => false };
}

// ============================================================
// TAB: RAW JSON
// ============================================================
async function mountJson(el, guildId, { config }) {
    let original = JSON.stringify(editableConfig(config), null, 2);

    render(el, html`
        <div class="adn-card">
            <div class="adn-card-head"><h2>Editable configuration</h2>
                <span class="small text-body-secondary">Read-only data (counters, confession records) is not included.</span>
                <div class="ms-auto d-flex flex-wrap gap-2">
                    <button class="btn btn-sm btn-outline-secondary" id="js-format"><i class="bi bi-text-indent-left me-1"></i>Format</button>
                    <button class="btn btn-sm btn-outline-secondary" id="js-download"><i class="bi bi-download me-1"></i>Download</button>
                    <button class="btn btn-sm btn-outline-secondary" id="js-revert">Revert</button>
                    <button class="btn btn-sm btn-adn" id="js-save" data-busy-text="Saving…"><i class="bi bi-check2 me-1"></i>Validate &amp; save</button>
                </div>
            </div>
            <div class="adn-card-body">
                <textarea class="form-control adn-editor" id="js-editor" spellcheck="false" aria-label="Server configuration JSON">${original}</textarea>
                <div class="small mt-2" id="js-status"></div>
            </div>
        </div>`);

    const editor = $('#js-editor', el);
    const status = $('#js-status', el);

    function parse() {
        try {
            const obj = JSON.parse(editor.value);
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Top level must be an object.');
            const unknown = Object.keys(obj).filter(k => !EDITABLE_KEYS.includes(k));
            if (unknown.length) throw new Error(`Unknown key(s): ${unknown.join(', ')}`);
            editor.classList.remove('is-invalid');
            status.className = 'small mt-2 text-success';
            status.textContent = editor.value === original ? 'Valid JSON · no changes' : 'Valid JSON · unsaved changes';
            return obj;
        } catch (e) {
            editor.classList.add('is-invalid');
            status.className = 'small mt-2 text-danger';
            status.textContent = e.message;
            return null;
        }
    }
    editor.addEventListener('input', parse);
    editor.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') { e.preventDefault(); editor.setRangeText('  ', editor.selectionStart, editor.selectionEnd, 'end'); }
    });
    parse();

    $('#js-format', el).addEventListener('click', () => { const o = parse(); if (o) { editor.value = JSON.stringify(o, null, 2); parse(); } });
    $('#js-revert', el).addEventListener('click', () => { editor.value = original; parse(); });
    $('#js-download', el).addEventListener('click', () => { const o = parse(); if (o) downloadJson(`adonis-server-${guildId}-${stamp()}.json`, o); });
    $('#js-save', el).addEventListener('click', async (e) => {
        const obj = parse();
        if (!obj) return toast('Fix the JSON errors first.', 'warning');
        // Send only keys that changed, and never null sections (they mean "not configured").
        const before = JSON.parse(original);
        const patch = {};
        for (const [k, v] of Object.entries(obj)) {
            if (v === null) continue;
            if (JSON.stringify(v) !== JSON.stringify(before[k])) patch[k] = v;
        }
        if (!Object.keys(patch).length) return toast('Nothing to save.', 'info');
        await withBusy(e.currentTarget, async () => {
            try {
                const cfg = await api.patch(`/guilds/${guildId}/config`, patch);
                updateMemoConfig(guildId, cfg);
                original = JSON.stringify(editableConfig(cfg), null, 2);
                editor.value = original;
                parse();
                toast('Configuration saved.', 'success');
            } catch (err) {
                status.className = 'small mt-2 text-danger';
                status.textContent = err.message;
                toastError(err, 'Not saved');
            }
        });
    });

    return { isDirty: () => editor.value !== original };
}

const TAB_MOUNTERS = {
    settings: mountSettings, levels: mountLevels, tickets: mountTickets, chat: mountChat,
    shop: mountShop, moderation: mountModeration, commands: mountCustomCommands, workflows: mountWorkflows,
    automod: mountAutomod, feeds: mountFeeds, audit: mountAudit, json: mountJson
};

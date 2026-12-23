// ============================================================
// AUDIT LOG
// ============================================================
// • Server tab  (#/guilds/<id>/audit): that server's log — Guild Admins + bot admins.
// • Global page (#/audit): DMs, announcements, bot tweaks — bot admins only.
// Entries are kept for AUDIT_RETENTION_DAYS (default 90) on the backend.
// ============================================================

import { api } from '../api.js';
import { $, html, render, fmtDate, timeAgo, spinner, emptyState, errorState, withBusy, bindTableFilter } from '../ui.js';

const GUILD_FILTERS = [['', 'All actions'], ['chat.', 'Chat as Adonis'], ['config.', 'Settings'], ['levels.', 'Levels'], ['tickets.', 'Tickets'], ['shop.', 'Role shop'], ['moderation.', 'Moderation'], ['confession.', 'Confessions'], ['announcement.', 'Announcements']];
const GLOBAL_FILTERS = [['', 'All actions'], ['dm.', 'DMs'], ['announcement.', 'Announcements'], ['bot.', 'Bot settings'], ['economy.', 'Economy'], ['backup.', 'Backup']];

function table(rows) {
    if (!rows.length) return emptyState('journal', 'No audit entries match.');
    return html`<div class="table-responsive"><table class="table adn-table align-top">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
        <tbody id="au-body">${rows.map(r => html`<tr>
            <td class="small text-nowrap" title="${fmtDate(r.at)}">${timeAgo(r.at)}</td>
            <td class="small"><div class="fw-semibold">${r.actorName || 'Unknown'}</div><div class="adn-id">${r.actorId || ''}</div></td>
            <td><span class="adn-badge">${r.action}</span></td>
            <td class="small">${r.summary || ''}
                ${r.targetUserId || r.channelId || r.messageId ? html`<div class="adn-id">${[r.targetUserId && `user ${r.targetUserId}`, r.channelId && `channel ${r.channelId}`, r.messageId && `message ${r.messageId}`].filter(Boolean).join(' · ')}</div>` : ''}
                ${r.content ? html`<details class="mt-1"><summary class="text-body-secondary">Content</summary><div class="adn-msg-text">${r.content}</div></details>` : ''}
            </td></tr>`)}</tbody></table></div>`;
}

async function mountLog(el, { path, filters, title, intro, guildPicker = false }) {
    render(el, html`
        ${title ? html`<div class="adn-page-head"><div><h1>${title}</h1><div class="adn-sub">${intro}</div></div></div>` : ''}
        <section class="adn-card">
            <div class="adn-card-head flex-wrap">
                <label class="visually-hidden" for="au-prefix">Filter by action</label>
                <select class="form-select form-select-sm w-auto" id="au-prefix">${filters.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select>
                ${guildPicker ? html`<label class="visually-hidden" for="au-guild">Server ID</label><input class="form-control form-control-sm w-auto" id="au-guild" inputmode="numeric" maxlength="20" placeholder="Server ID (optional)">` : ''}
                <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="au-filter" placeholder="Search entries" aria-label="Search entries"></div>
                <button class="btn btn-sm btn-outline-secondary" id="au-refresh" aria-label="Refresh" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
            </div>
            <div id="au-table">${spinner()}</div>
        </section>`);

    async function load() {
        const params = new URLSearchParams({ limit: '200' });
        const prefix = $('#au-prefix', el).value;
        if (prefix) params.set('prefix', prefix);
        const gid = guildPicker ? $('#au-guild', el).value.trim() : '';
        if (gid) {
            if (!/^\d{17,20}$/.test(gid)) { render($('#au-table', el), errorState(new Error('Enter a valid server ID, or leave it empty for the global log.'))); return; }
            params.set('guildId', gid);
        }
        try {
            const rows = await api.get(`${path}?${params}`);
            render($('#au-table', el), table(rows));
            const body = $('#au-body', el);
            if (body) bindTableFilter($('#au-filter', el), body)();
        } catch (err) {
            render($('#au-table', el), errorState(err));
        }
    }
    $('#au-prefix', el).addEventListener('change', load);
    $('#au-guild', el)?.addEventListener('change', load);
    $('#au-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, load));
    await load();
    return { isDirty: () => false };
}

/** Server tab. */
export function mountAudit(el, guildId) {
    return mountLog(el, { path: `/guilds/${guildId}/audit`, filters: GUILD_FILTERS });
}

/** Global page (bot admins). */
export default {
    title: 'Audit log',
    mount(el) {
        return mountLog(el, {
            path: '/audit',
            filters: GLOBAL_FILTERS,
            title: 'Audit log',
            intro: 'Every DM, announcement, bot setting change, economy adjustment and backup. Enter a server ID to see that server’s log.',
            guildPicker: true
        });
    }
};

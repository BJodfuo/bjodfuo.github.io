// ============================================================
// SERVERS — list of guilds the bot is in, with live search
// ============================================================

import { api } from '../api.js';
import { $, html, render, fmtNum, fmtDate, skeletonRows, emptyState, errorState, bindTableFilter, withBusy } from '../ui.js';

export const guildIcon = (g, size = '') => (g.icon
    ? html`<img src="${g.icon}" class="adn-guild-icon ${size}" alt="">`
    : html`<span class="adn-guild-icon ${size}" aria-hidden="true">${(g.name || '?').trim().charAt(0).toUpperCase()}</span>`);

export default {
    title: 'Servers',
    async mount(el) {
        render(el, html`
            <div class="adn-page-head">
                <div><h1>Servers</h1><div class="adn-sub">Servers Adonis is in. Select one to manage its configuration.</div></div>
                <div class="adn-actions">
                    <div class="adn-search"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="g-filter" placeholder="Filter by name or ID" aria-label="Filter servers"></div>
                    <span class="small text-body-secondary" id="g-count"></span>
                    <button class="btn btn-sm btn-outline-secondary" id="g-refresh" data-busy-text="Loading…"><i class="bi bi-arrow-clockwise"></i></button>
                </div>
            </div>
            <div class="adn-card">
                <div class="table-responsive">
                    <table class="table adn-table">
                        <thead><tr><th>Server</th><th class="num">Members</th><th class="num d-none d-md-table-cell">Channels</th><th class="num d-none d-md-table-cell">Roles</th><th class="d-none d-lg-table-cell">Joined</th></tr></thead>
                        <tbody id="g-body">${skeletonRows(4, 5)}</tbody>
                    </table>
                </div>
                <div id="g-empty"></div>
            </div>`);

        const body = $('#g-body', el);
        const applyFilter = bindTableFilter($('#g-filter', el), body, { countEl: $('#g-count', el) });

        async function load() {
            $('#g-empty', el).replaceChildren();
            try {
                const guilds = await api.get('/guilds');
                render(body, html`${guilds.map(g => html`
                    <tr class="is-link" data-id="${g.id}" tabindex="0">
                        <td><div class="d-flex align-items-center gap-2">${guildIcon(g)}<div><div class="fw-semibold">${g.name}</div><div class="adn-id">${g.id}</div></div></div></td>
                        <td class="num">${fmtNum(g.memberCount)}</td>
                        <td class="num d-none d-md-table-cell">${fmtNum(g.channelCount)}</td>
                        <td class="num d-none d-md-table-cell">${fmtNum(g.roleCount)}</td>
                        <td class="d-none d-lg-table-cell small">${fmtDate(g.joinedAt)}</td>
                    </tr>`)}`);
                if (!guilds.length) render($('#g-empty', el), emptyState('hdd-stack', 'The bot is not in any servers yet.'));
                applyFilter();
            } catch (err) {
                body.replaceChildren();
                render($('#g-empty', el), errorState(err, 'g-retry'));
                $('#g-retry', el)?.addEventListener('click', load);
            }
        }

        const open = (tr) => { if (tr?.dataset.id) location.hash = `#/guilds/${tr.dataset.id}`; };
        body.addEventListener('click', (e) => open(e.target.closest('tr')));
        body.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e.target.closest('tr')); });
        $('#g-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, load));

        await load();
    }
};

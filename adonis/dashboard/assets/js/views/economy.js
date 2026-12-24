// ============================================================
// ECONOMY — global aura leaderboard + per-user management
// ============================================================
// Route: #/economy            leaderboard
//        #/economy/<userId>   leaderboard + that user's profile panel
// ============================================================

import { api } from '../api.js';
import {
    $, html, render, fmtNum, fmtDate, timeAgo, untilText, toast, toastError, withBusy, confirmDialog,
    skeletonRows, spinner, emptyState, errorState, bindTableFilter, downloadJson, stamp
} from '../ui.js';

const DAY_MS = 86_400_000;
const HEX = /^#[0-9a-f]{6}$/i;

/** Donatello supporter gem, shown to the left of the name (CSS diamond if the emoji URL is missing). */
export const gemBadge = (s) => (s?.gem ? html`<span class="adn-gem${s.shimmer ? ' is-shimmer' : ''}${s.gem.iconUrl ? '' : ' no-icon'}" title="${s.gem.name} · Donatello supporter">${s.gem.iconUrl ? html`<img src="${s.gem.iconUrl}" alt="${s.gem.name}" loading="lazy">` : ''}</span>` : '');

const userCell = (u, id, s = null) => html`<div class="d-flex align-items-center gap-2">
    ${u?.avatar ? html`<img src="${u.avatar}" class="adn-avatar" alt="" loading="lazy">` : html`<span class="adn-avatar d-inline-block"></span>`}
    <div class="text-truncate"><div class="fw-semibold adn-name-line">${gemBadge(s)}<span class="text-truncate${s?.gradientName ? ' adn-gem-name' : ''}">${u?.displayName || 'Unknown user'}</span></div><div class="adn-id">${u?.username ? `@${u.username} · ` : ''}${id}</div></div></div>`;

/**
 * Per-row gem colours. Set through the CSSOM because the dashboard CSP
 * (style-src 'self') blocks inline style attributes.
 */
export function applyGemPalettes(body, rows) {
    const palettes = new Map(rows.filter(r => r.supporter?.gem?.palette).map(r => [r.userId, r.supporter.gem.palette]));
    for (const tr of body.querySelectorAll('tr.adn-supporter-row')) {
        const p = palettes.get(tr.dataset.id);
        if (!p) continue;
        for (const [k, v] of [['h', p.highlight], ['l', p.light], ['c', p.core], ['d', p.deep]]) {
            if (HEX.test(v)) tr.style.setProperty(`--gem-${k}`, v);
        }
    }
}

export default {
    title: 'Economy',
    async mount(el, { userId }) {
        render(el, html`
            <div class="adn-page-head">
                <div><h1>Economy</h1><div class="adn-sub">Global aura balances shared across every server.</div></div>
                <form class="adn-actions" id="ec-lookup" role="search">
                    <div class="input-group input-group-sm">
                        <input class="form-control" id="ec-user" inputmode="numeric" maxlength="20" placeholder="Look up user ID" aria-label="User ID" value="${userId || ''}">
                        <button class="btn btn-adn" type="submit"><i class="bi bi-search"></i></button>
                    </div>
                </form>
            </div>
            <div class="row g-3">
                <div class="${userId ? 'col-xl-7' : 'col-12'}">
                    <div class="adn-card">
                        <div class="adn-card-head"><h2>Leaderboard</h2>
                            <div class="ms-auto d-flex flex-wrap gap-2 align-items-center">
                                <div class="adn-search"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="lb-filter" placeholder="Filter by name or ID" aria-label="Filter leaderboard"></div>
                                <span class="small text-body-secondary" id="lb-count"></span>
                                <select class="form-select form-select-sm w-auto" id="lb-limit" aria-label="Rows">
                                    <option value="25">Top 25</option><option value="50" selected>Top 50</option><option value="100">Top 100</option><option value="200">Top 200</option>
                                </select>
                                <button class="btn btn-sm btn-outline-secondary" id="lb-export" title="Download as JSON"><i class="bi bi-download"></i></button>
                                <button class="btn btn-sm btn-outline-secondary" id="lb-refresh" title="Refresh" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button>
                            </div>
                        </div>
                        <div class="table-responsive"><table class="table adn-table">
                            <thead><tr><th class="num">#</th><th>User</th><th class="num">Aura</th><th class="num d-none d-md-table-cell">Earned</th><th class="num d-none d-md-table-cell">Spent</th><th class="num d-none d-lg-table-cell">Streak</th></tr></thead>
                            <tbody id="lb-body">${skeletonRows(6, 6)}</tbody>
                        </table></div>
                        <div id="lb-empty"></div>
                        <div class="small text-body-secondary px-3 pb-3" id="lb-meta"></div>
                    </div>
                </div>
                ${userId ? html`<div class="col-xl-5"><div id="ec-profile">${spinner('Loading profile…')}</div></div>` : ''}
            </div>`);

        let rows = [];
        const body = $('#lb-body', el);
        const applyFilter = bindTableFilter($('#lb-filter', el), body, { countEl: $('#lb-count', el) });

        async function loadBoard(fresh = false) {
            $('#lb-empty', el).replaceChildren();
            const limit = $('#lb-limit', el).value;
            try {
                rows = await api.get(`/economy/leaderboard?limit=${limit}${fresh ? '&fresh=1' : ''}`);
                render(body, html`${rows.map(r => html`<tr class="is-link ${r.userId === userId ? 'table-active' : ''} ${r.supporter ? 'adn-supporter-row' : ''}" data-id="${r.userId}" tabindex="0">
                    <td class="num fw-semibold">${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</td>
                    <td>${userCell(r.user, r.userId, r.supporter)}</td>
                    <td class="num fw-semibold">${fmtNum(r.aura)}</td>
                    <td class="num d-none d-md-table-cell">${fmtNum(r.totalEarned)}</td>
                    <td class="num d-none d-md-table-cell">${fmtNum(r.totalSpent)}</td>
                    <td class="num d-none d-lg-table-cell">${r.dailyStreak ? `🔥 ${r.dailyStreak}` : '—'}</td></tr>`)}`);
                applyGemPalettes(body, rows);
                if (!rows.length) render($('#lb-empty', el), emptyState('gem', 'No one has any aura yet.'));
                $('#lb-meta', el).textContent = `Loaded ${timeAgo(Date.now())} · cached on the server for up to 60s to save Firebase reads.`;
                applyFilter();
            } catch (err) {
                body.replaceChildren();
                render($('#lb-empty', el), errorState(err, 'lb-retry'));
                $('#lb-retry', el)?.addEventListener('click', () => loadBoard());
            }
        }

        const open = (tr) => { if (tr?.dataset.id) location.hash = `#/economy/${tr.dataset.id}`; };
        body.addEventListener('click', (e) => open(e.target.closest('tr')));
        body.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(e.target.closest('tr')); });
        $('#lb-limit', el).addEventListener('change', () => loadBoard());
        $('#lb-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, () => loadBoard(true)));
        $('#lb-export', el).addEventListener('click', () => downloadJson(`adonis-leaderboard-${stamp()}.json`, rows.map(({ user, supporter, ...r }) => ({ ...r, username: user?.username || null, gem: supporter?.gem?.id || null }))));
        $('#ec-lookup', el).addEventListener('submit', (e) => {
            e.preventDefault();
            const id = $('#ec-user', el).value.trim();
            if (!/^\d{17,20}$/.test(id)) return toast('Enter a valid Discord user ID (17–20 digits).', 'warning');
            location.hash = `#/economy/${id}`;
        });

        await Promise.all([loadBoard(), userId ? loadProfile(el, userId, () => loadBoard(true)) : null]);
        return { isDirty: () => false };
    }
};

async function loadProfile(el, userId, onChange, fresh = false) {
    const box = $('#ec-profile', el);
    let p;
    try {
        p = await api.get(`/economy/users/${userId}${fresh ? '?fresh=1' : ''}`);
    } catch (err) {
        render(box, html`<div class="adn-card">${err.status === 404 ? emptyState('person-x', 'This user has no economy profile yet.') : errorState(err)}
            <div class="text-center pb-3"><a href="#/economy" class="small">Close</a></div></div>`);
        return;
    }

    const nextDaily = p.lastDaily ? p.lastDaily + DAY_MS : 0;
    render(box, html`
        <div class="adn-card mb-3">
            <div class="adn-card-head">
                ${p.user?.avatar ? html`<img src="${p.user.avatar}" class="adn-avatar" alt="">` : ''}
                <h2 class="text-truncate">${p.user?.displayName || 'Unknown user'}</h2>
                <span class="adn-id">${userId}</span>
                <a href="#/economy" class="btn-close ms-auto" aria-label="Close profile"></a>
            </div>
            <div class="adn-card-body">
                <div class="row g-2 text-center mb-3">
                    <div class="col-4"><div class="small text-body-secondary">Aura</div><div class="fs-4 fw-bold">${fmtNum(p.aura)}</div></div>
                    <div class="col-4"><div class="small text-body-secondary">Earned</div><div class="fs-5 fw-semibold">${fmtNum(p.totalEarned)}</div></div>
                    <div class="col-4"><div class="small text-body-secondary">Spent</div><div class="fs-5 fw-semibold">${fmtNum(p.totalSpent)}</div></div>
                </div>
                <dl class="row small mb-3">
                    <dt class="col-5 fw-normal text-body-secondary">Daily streak</dt><dd class="col-7">${p.dailyStreak ? `🔥 ${p.dailyStreak}` : '—'} · next daily ${untilText(nextDaily)}</dd>
                    <dt class="col-5 fw-normal text-body-secondary">/work</dt><dd class="col-7">${untilText(p.workCooldown)}</dd>
                    <dt class="col-5 fw-normal text-body-secondary">/crime</dt><dd class="col-7">${untilText(p.crimeCooldown)}</dd>
                    <dt class="col-5 fw-normal text-body-secondary">Donatello supporter</dt><dd class="col-7">${p.supporter ? html`<span class="d-inline-flex align-items-center gap-1">${p.supporter.gem?.iconUrl ? html`<img src="${p.supporter.gem.iconUrl}" class="adn-emoji" alt="">` : ''}${p.supporter.tierLabel}${p.supporter.gem ? ` · ${p.supporter.gem.name}` : ''}</span><div class="small text-body-secondary">${[p.supporter.isSubscriber ? `subscribed${p.supporter.subscriptionExpiresAt ? `, renews by ${fmtDate(p.supporter.subscriptionExpiresAt)}` : ''}` : null, p.supporter.totalDonated ? `${p.supporter.totalDonated} ${p.supporter.currency || ''} donated`.trim() : null].filter(Boolean).join(' · ')}</div>` : '—'}</dd>
                    <dt class="col-5 fw-normal text-body-secondary">Last update</dt><dd class="col-7">${fmtDate(p.updatedAt)}</dd>
                </dl>
                <form id="pf-adjust" class="mb-2" novalidate>
                    <label class="form-label small" for="pf-amount">Adjust aura (negative to remove)</label>
                    <div class="input-group input-group-sm">
                        <input type="number" class="form-control" id="pf-amount" step="1" placeholder="+500 or -200" required>
                        <input class="form-control" id="pf-note" maxlength="120" placeholder="Note (optional)" aria-label="Note">
                        <button class="btn btn-adn" type="submit" data-busy-text="…">Apply</button>
                    </div>
                </form>
                <button class="btn btn-sm btn-outline-secondary" id="pf-cooldowns" data-busy-text="Resetting…"><i class="bi bi-stopwatch me-1"></i>Reset /work &amp; /crime cooldowns</button>
            </div>
        </div>
        <div class="adn-card">
            <div class="adn-card-head"><h2>Recent transactions</h2>
                <div class="adn-search ms-auto"><i class="bi bi-search"></i><input type="search" class="form-control form-control-sm" id="tx-filter" placeholder="Filter" aria-label="Filter transactions"></div></div>
            <div class="table-responsive adn-max-h-420"><table class="table table-sm adn-table">
                <thead><tr><th>When</th><th>Type</th><th class="num">Amount</th><th>Note</th></tr></thead>
                <tbody id="tx-body">${p.transactions.map(t => html`<tr>
                    <td class="small text-nowrap" title="${fmtDate(t.at)}">${timeAgo(t.at)}</td>
                    <td><span class="adn-badge">${t.type}</span></td>
                    <td class="num fw-semibold ${t.amount < 0 ? 'text-danger' : 'text-success'}">${t.amount > 0 ? '+' : ''}${fmtNum(t.amount)}</td>
                    <td class="small">${t.note || ''}</td></tr>`)}</tbody>
            </table></div>
            ${p.transactions.length ? '' : emptyState('receipt', 'No transactions recorded.')}
            ${p.purchases.length ? html`<div class="px-3 pb-3 small"><div class="fw-semibold mb-1">Shop purchases</div>${p.purchases.map(x => html`<div class="adn-id">role ${x.roleId} in ${x.guildId} · ${fmtDate(x.at)}</div>`)}</div>` : ''}
        </div>`);

    bindTableFilter($('#tx-filter', el), $('#tx-body', el));

    $('#pf-adjust', el).addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = Number($('#pf-amount', el).value);
        if (!Number.isSafeInteger(amount) || amount === 0) return toast('Enter a non-zero whole number.', 'warning');
        const note = $('#pf-note', el).value.trim();
        const ok = await confirmDialog({
            title: `${amount > 0 ? 'Give' : 'Remove'} ${fmtNum(Math.abs(amount))} aura?`,
            body: html`<p class="mb-0">${p.user?.displayName || userId}: ${fmtNum(p.aura)} → <strong>${fmtNum(p.aura + amount)}</strong></p>`,
            confirmText: amount > 0 ? 'Give aura' : 'Remove aura',
            danger: amount < 0
        });
        if (!ok) return;
        await withBusy(e.submitter, async () => {
            try {
                await api.post(`/economy/users/${userId}/adjust`, { amount, ...(note ? { note } : {}) });
                toast('Balance updated.', 'success');
                await loadProfile(el, userId, onChange, true);
                onChange();
            } catch (err) { toastError(err, 'Not updated'); }
        });
    });

    $('#pf-cooldowns', el).addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
        try {
            await api.post(`/economy/users/${userId}/reset-cooldowns`);
            toast('Cooldowns reset.', 'success');
            await loadProfile(el, userId, onChange, true);
        } catch (err) { toastError(err); }
    }));
}

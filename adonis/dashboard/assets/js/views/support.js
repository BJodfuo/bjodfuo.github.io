// ============================================================
// SUPPORT THE OWNER (DONATELLO) + SUPPORTER LEADERBOARD  (#/support)
// ============================================================
// Open to everyone who is signed in. The list has the people whose Donatello
// support is linked to their Discord account, biggest supporter first.
// The API decides what may be shown: amounts only reach bot admins, and
// supporters who hide themselves come without a name. Donatello opens in a
// new tab; nothing is paid on this site.
// ============================================================

import { api } from '../api.js';
import { $, html, raw, render, fmtNum, fmtDate, toast, toastError, withBusy, skeletonRows, emptyState, errorState } from '../ui.js';
import { gemBadge, applyGemPalettes } from './economy.js';

const DONATELLO_URL = 'https://donatello.to/BJodfuo';
const TIER_BADGE = { supporter: '', patron: 'is-accent', benefactor: 'is-warn', owner: 'is-ok' };
const DISCORD_AVATAR = /^https:\/\/cdn\.discordapp\.com\//;

const donatelloHref = (url) => (/^https:\/\/\S+$/.test(url || '') ? url : DONATELLO_URL);
const shortUrl = (url) => url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '');

export default {
    title: 'Support Adonis',
    async mount(el) {
        render(el, html`
            <div class="adn-page-head"><div><h1>Support Adonis</h1><div class="adn-sub">Adonis is free. Donations on Donatello help its owner keep it running.</div></div></div>
            <div class="row g-3">
                <div class="col-xl-4">
                    <section class="adn-card mb-3" aria-labelledby="su-donatello-h">
                        <div class="adn-card-body">
                            <h2 class="h5 mb-2" id="su-donatello-h"><i class="bi bi-heart me-2"></i>Support the owner</h2>
                            <p class="small text-body-secondary">Give once or subscribe. Supporters get gems, titles and other looks in Discord.</p>
                            <a class="btn btn-donatello w-100" id="su-donatello" href="${DONATELLO_URL}" target="_blank" rel="noopener noreferrer"><i class="bi bi-heart-fill me-2"></i>Open <span id="su-donatello-url">${shortUrl(DONATELLO_URL)}</span><span class="visually-hidden"> (new tab)</span></a>
                        </div>
                    </section>
                    <section class="adn-card mb-3" aria-labelledby="su-how-h">
                        <div class="adn-card-head"><h2 id="su-how-h">Get on the list</h2></div>
                        <div class="adn-card-body small">
                            <ol class="ps-3 mb-2">
                                <li class="mb-1">Run <code>/supporter link</code> in Discord to get your code and your donation link.</li>
                                <li class="mb-1">Donate with that link, or paste the code into the message on Donatello.</li>
                                <li>Adonis adds you here and unlocks your perks.</li>
                            </ol>
                            <div class="text-body-secondary">Subscribed, or paid without the code? Ask a bot admin to link your payment.</div>
                        </div>
                    </section>
                    <section class="adn-card" aria-labelledby="su-tiers-h">
                        <div class="adn-card-head"><h2 id="su-tiers-h">Tiers</h2></div>
                        <ul class="list-group list-group-flush small" id="su-tiers"><li class="list-group-item text-body-secondary">Loading…</li></ul>
                    </section>
                </div>
                <div class="col-xl-8">
                    <div id="su-me"></div>
                    <section class="adn-card" aria-labelledby="su-lb-h">
                        <div class="adn-card-head"><h2 id="su-lb-h"><i class="bi bi-trophy me-1"></i>Supporter leaderboard</h2><span class="small text-body-secondary ms-auto" id="su-count"></span>
                            <button type="button" class="btn btn-sm btn-outline-secondary" id="su-refresh" aria-label="Refresh the leaderboard" data-busy-text="…"><i class="bi bi-arrow-clockwise"></i></button></div>
                        <div id="su-list"><table class="table adn-table"><tbody>${skeletonRows(5, 4)}</tbody></table></div>
                    </section>
                </div>
            </div>`);

        const person = (s) => (s.hidden
            ? html`<div class="d-flex align-items-center gap-2"><span class="adn-avatar d-inline-flex align-items-center justify-content-center"><i class="bi bi-incognito"></i></span><span class="text-body-secondary">Anonymous supporter</span></div>`
            : html`<div class="d-flex align-items-center gap-2">
                ${s.user.avatar && DISCORD_AVATAR.test(s.user.avatar) ? html`<img src="${s.user.avatar}" class="adn-avatar" alt="" loading="lazy">` : html`<span class="adn-avatar d-inline-flex align-items-center justify-content-center"><i class="bi bi-person"></i></span>`}
                <div class="text-truncate"><div class="fw-semibold adn-name-line">${gemBadge(s.supporter)}<span class="text-truncate${s.supporter?.gradientName ? ' adn-gem-name' : ''}">${s.user.name}</span>${s.flair ? html`<span title="${s.flair.label}">${s.flair.emoji}</span>` : ''}${s.isYou ? html`<span class="adn-badge">You</span>` : ''}</div>
                    ${s.title ? html`<div class="small text-body-secondary text-truncate">${s.title}</div>` : ''}</div></div>`);

        function draw(data) {
            const page = donatelloHref(data.donatelloUrl);
            $('#su-donatello', el).href = page;
            $('#su-donatello-url', el).textContent = shortUrl(page);
            render($('#su-tiers', el), html`${data.tiers.map(t => html`<li class="list-group-item d-flex justify-content-between gap-3"><span class="adn-badge ${TIER_BADGE[t.id] || ''}">${t.label}</span><span class="text-body-secondary text-end">${t.how}</span></li>`)}`);

            const amounts = data.supporters.some(s => s.totalDonated !== undefined);
            $('#su-count', el).textContent = data.total > data.supporters.length ? `Top ${data.supporters.length} of ${fmtNum(data.total)}` : data.total ? `${fmtNum(data.total)} supporter${data.total === 1 ? '' : 's'}` : '';
            render($('#su-list', el), data.supporters.length ? html`<div class="table-responsive"><table class="table adn-table align-middle">
                <thead><tr><th class="num adn-w-40">#</th><th>Supporter</th><th>Tier</th>${amounts ? html`<th class="num">Total <span class="text-lowercase fw-normal">(bot admins only)</span></th>` : ''}<th class="d-none d-md-table-cell">Since</th></tr></thead>
                <tbody>${data.supporters.map(s => html`<tr class="${s.supporter ? 'adn-supporter-row' : ''}" data-id="${s.rank}">
                    <td class="num"><span class="adn-rank ${s.rank <= 3 ? `is-${s.rank}` : ''}">${s.rank}</span></td>
                    <td>${person(s)}</td>
                    <td class="text-nowrap"><span class="adn-badge ${TIER_BADGE[s.tier] || ''}">${s.tierLabel}</span>${s.isSubscriber ? html` <span class="small text-body-secondary" title="Subscriber"><i class="bi bi-arrow-repeat"></i><span class="visually-hidden">Subscriber</span></span>` : ''}</td>
                    ${amounts ? html`<td class="num">${fmtNum(s.totalDonated)} ${s.currency || ''}</td>` : ''}
                    <td class="small text-body-secondary d-none d-md-table-cell">${s.supporterSince ? fmtDate(s.supporterSince) : ''}</td>
                </tr>`)}</tbody></table></div>`
                : emptyState('heart', 'No linked supporters yet. You could be the first.'));
            applyGemPalettes($('#su-list', el), data.supporters.map(s => ({ userId: String(s.rank), supporter: s.supporter })));

            render($('#su-me', el), data.me.isSupporter ? html`<section class="adn-card mb-3" aria-label="Your support"><div class="adn-card-body d-flex align-items-center gap-3">
                <div class="flex-grow-1"><div class="fw-semibold">Thank you for your support <span class="adn-badge ${TIER_BADGE[data.me.tier] || ''} ms-1">${data.me.tierLabel}</span></div>
                    <div class="small text-body-secondary">Show my name on this list. When off, you appear as “Anonymous supporter”.</div></div>
                <div class="form-check form-switch fs-5 mb-0"><input class="form-check-input" type="checkbox" role="switch" id="su-visible" aria-label="Show my name on the supporter leaderboard" ${data.me.visible ? raw('checked') : ''}></div>
            </div></section>` : '');
            $('#su-visible', el)?.addEventListener('change', async (e) => {
                const input = e.currentTarget;
                input.disabled = true;
                try {
                    draw(await api.patch('/supporters/me', { visible: input.checked }));
                    toast(input.checked ? 'Your name is shown on the list.' : 'Your name is hidden from the list.', 'success');
                } catch (err) {
                    input.checked = !input.checked;
                    input.disabled = false;
                    toastError(err, 'Not saved');
                }
            });
        }

        async function load() {
            try {
                draw(await api.get('/supporters'));
            } catch (err) {
                render($('#su-tiers', el), html`<li class="list-group-item text-body-secondary">Not available right now.</li>`);
                render($('#su-list', el), errorState(err, 'su-retry'));
                $('#su-retry', el)?.addEventListener('click', load);
            }
        }
        $('#su-refresh', el).addEventListener('click', (e) => withBusy(e.currentTarget, load));
        await load();
        return null;
    }
};

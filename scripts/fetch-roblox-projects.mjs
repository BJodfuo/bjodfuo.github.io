#!/usr/bin/env node
// ============================================================
// Refresh data/roblox-projects.json from Roblox's official public APIs.
// ============================================================
// Runs in GitHub Actions (.github/workflows/roblox-projects.yml), server side,
// so the site needs no CORS proxy (the old page called RoProxy from every
// visitor's browser) and visitors' browsers never contact Roblox's APIs.
//
// Output is sanitised: plain strings (rendered with textContent), clamped
// numbers, ISO dates, and image URLs only from Roblox's thumbnail CDN.
//
//   node scripts/fetch-roblox-projects.mjs                 write the file
//   node scripts/fetch-roblox-projects.mjs --dry-run       print, don't write
//   ROBLOX_GROUP_ID=123 node scripts/fetch-roblox-projects.mjs
// No dependencies; Node 20+.
// ============================================================

import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_GROUP_ID = 5661840;
const OUT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'roblox-projects.json');
const USER_AGENT = 'bjodfuo.github.io-project-list (+https://bjodfuo.github.io/roblox-projects)';
const IMAGE_URL = /^https:\/\/tr\.rbxcdn\.com\/[A-Za-z0-9._~/-]{1,300}$/;
const MAX_GAMES = 200;
const BATCH = 50;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// ---------- sanitisers ----------
const str = (v, max) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const count = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), Number.MAX_SAFE_INTEGER) : 0);
const isoDate = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const imageUrl = (v) => (typeof v === 'string' && IMAGE_URL.test(v) ? v : null);
const id = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);

/** GET JSON with a timeout; retries 429/5xx twice with back-off. */
export async function fetchJson(fetchImpl, url, { retries = 2, backoffMs = 1500 } = {}) {
    for (let attempt = 0; ; attempt++) {
        let res;
        try {
            res = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
        } catch (err) {
            if (attempt < retries) { await sleep(backoffMs * (attempt + 1)); continue; }
            throw new Error(`${url}: ${err.message}`);
        }
        if (res.ok) return res.json();
        if ((res.status === 429 || res.status >= 500) && attempt < retries) { await sleep(backoffMs * (attempt + 1)); continue; }
        throw new Error(`${url}: HTTP ${res.status}`);
    }
}

/** Collect and sanitise the group's public games. */
export async function collect({ fetchImpl = fetch, groupId = DEFAULT_GROUP_ID, backoffMs } = {}) {
    const get = (url) => fetchJson(fetchImpl, url, { backoffMs });

    const group = await get(`https://groups.roblox.com/v1/groups/${groupId}`).catch(() => null);

    // 1. Public experiences owned by the group (paginated).
    const universeIds = [];
    let cursor = '';
    for (let page = 0; page < 10 && universeIds.length < MAX_GAMES; page++) {
        const data = await get(`https://games.roblox.com/v2/groups/${groupId}/gamesV2?accessFilter=2&sortOrder=Desc&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        for (const g of data?.data || []) { const u = id(g?.id); if (u && !universeIds.includes(u)) universeIds.push(u); }
        cursor = typeof data?.nextPageCursor === 'string' ? data.nextPageCursor : '';
        if (!cursor) break;
    }
    const ids = universeIds.slice(0, MAX_GAMES);

    // 2. Details, votes, icons and screenshots, in batches.
    const details = new Map(), votes = new Map(), icons = new Map(), shots = new Map();
    for (const batch of chunks(ids, BATCH)) {
        const list = batch.join(',');
        const [d, v, i, t] = await Promise.all([
            get(`https://games.roblox.com/v1/games?universeIds=${list}`),
            get(`https://games.roblox.com/v1/games/votes?universeIds=${list}`).catch(() => null),
            get(`https://thumbnails.roblox.com/v1/games/icons?universeIds=${list}&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false`).catch(() => null),
            get(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${list}&countPerUniverse=10&defaults=true&size=768x432&format=Png&isCircular=false`).catch(() => null)
        ]);
        for (const g of d?.data || []) if (id(g?.id)) details.set(g.id, g);
        for (const x of v?.data || []) if (id(x?.id)) votes.set(x.id, x);
        for (const x of i?.data || []) if (id(x?.targetId) && x.state === 'Completed') icons.set(x.targetId, x.imageUrl);
        for (const x of t?.data || []) {
            const u = id(x?.universeId);
            if (u) shots.set(u, (x.thumbnails || []).filter(s => s?.state === 'Completed').map(s => imageUrl(s.imageUrl)).filter(Boolean).slice(0, 10));
        }
    }

    const games = ids.filter(u => details.has(u)).map(u => {
        const g = details.get(u);
        const vt = votes.get(u) || {};
        return {
            universeId: u,
            rootPlaceId: id(g.rootPlaceId),
            name: str(g.name, 120) || 'Untitled experience',
            description: str(g.description, 4000),
            playing: count(g.playing),
            visits: count(g.visits),
            favorites: count(g.favoritedCount),
            created: isoDate(g.created),
            updated: isoDate(g.updated),
            upVotes: count(vt.upVotes),
            downVotes: count(vt.downVotes),
            icon: imageUrl(icons.get(u)),
            screenshots: shots.get(u) || []
        };
    }).filter(g => g.rootPlaceId)
        .sort((a, b) => b.playing - a.playing || b.visits - a.visits);

    return { groupId, groupName: str(group?.name, 100), games };
}

const withoutTimestamp = (doc) => JSON.stringify({ ...doc, generatedAt: null });

/** Write atomically; refuse to replace a non-empty list with an empty one (API hiccup). */
export async function save(doc, { file = OUT_FILE, allowEmpty = false } = {}) {
    let previous = null;
    try { previous = JSON.parse(await readFile(file, 'utf8')); } catch { /* first run */ }
    if (!doc.games.length && previous?.games?.length && !allowEmpty) {
        throw new Error('Roblox returned no games but the current file has some; not overwriting (use --allow-empty to force).');
    }
    if (previous && withoutTimestamp(previous) === withoutTimestamp(doc)) return { changed: false };
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`);
    await rename(tmp, file);
    return { changed: true };
}

async function main() {
    const args = new Set(process.argv.slice(2));
    const groupId = Number(process.env.ROBLOX_GROUP_ID || DEFAULT_GROUP_ID);
    if (!Number.isSafeInteger(groupId) || groupId <= 0) throw new Error('ROBLOX_GROUP_ID must be a positive integer.');
    const data = await collect({ groupId });
    const doc = { generatedAt: new Date().toISOString(), ...data };
    if (args.has('--dry-run')) { console.log(JSON.stringify(doc, null, 2)); return; }
    const { changed } = await save(doc, { allowEmpty: args.has('--allow-empty') });
    console.log(`${doc.games.length} game(s) for group ${groupId}${doc.groupName ? ` (${doc.groupName})` : ''}; ${changed ? 'file updated' : 'no changes'}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch(err => { console.error(`fetch-roblox-projects: ${err.message}`); process.exit(1); });
}

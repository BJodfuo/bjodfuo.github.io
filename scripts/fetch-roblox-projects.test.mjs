// node --test scripts/   (offline: Roblox's APIs are mocked)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { collect, save, fetchJson } from './fetch-roblox-projects.mjs';

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function mockRoblox({ failFirstDetails = false } = {}) {
    const calls = [];
    let detailsCalls = 0;
    const fetchImpl = async (url) => {
        calls.push(url);
        const u = new URL(url);
        if (u.hostname === 'groups.roblox.com') return json({ id: 1, name: 'Pew Studioz' });
        if (u.pathname.endsWith('/gamesV2')) {
            return u.searchParams.get('cursor') === 'page2'
                ? json({ data: [{ id: 30 }], nextPageCursor: null })
                : json({ data: [{ id: 10 }, { id: 20 }, { id: 'bad' }], nextPageCursor: 'page2' });
        }
        if (u.pathname === '/v1/games') {
            detailsCalls++;
            if (failFirstDetails && detailsCalls === 1) return json({}, 503);
            return json({ data: [
                { id: 10, rootPlaceId: 1010, name: 'Quiet Game', description: 'x'.repeat(5000), playing: 1, visits: 900, favoritedCount: 5, created: '2024-01-01T00:00:00Z', updated: '2026-12-01T00:00:00Z' },
                { id: 20, rootPlaceId: 2020, name: '<img src=x onerror=alert(1)>', description: 'Busy', playing: 40, visits: 50, favoritedCount: -3, created: 'not a date', updated: null },
                { id: 30, rootPlaceId: 3030, name: 'Third', description: '', playing: 1, visits: 5000 }
            ] });
        }
        if (u.pathname === '/v1/games/votes') return json({ data: [{ id: 10, upVotes: 9, downVotes: 1 }] });
        if (u.pathname === '/v1/games/icons') return json({ data: [
            { targetId: 10, state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/abc/150/150/Image/Png' },
            { targetId: 20, state: 'Completed', imageUrl: 'https://evil.example/tracker.png' }
        ] });
        if (u.pathname === '/v1/games/multiget/thumbnails') return json({ data: [
            { universeId: 10, thumbnails: [{ state: 'Completed', imageUrl: 'https://tr.rbxcdn.com/s1/768/432/Image/Png' }, { state: 'Pending', imageUrl: 'https://tr.rbxcdn.com/s2/768/432/Image/Png' }] },
            { universeId: 20, thumbnails: [{ state: 'Completed', imageUrl: 'javascript:alert(1)' }] }
        ] });
        return json({}, 404);
    };
    return { fetchImpl, calls };
}

test('collects, paginates, merges and sorts by players then visits', async () => {
    const { fetchImpl, calls } = mockRoblox();
    const doc = await collect({ fetchImpl, groupId: 1 });
    assert.equal(doc.groupName, 'Pew Studioz');
    assert.deepEqual(doc.games.map(g => g.universeId), [20, 30, 10]);
    assert.ok(calls.some(c => c.includes('cursor=page2')), 'second page requested');
    assert.ok(calls.every(c => /^https:\/\/(games|thumbnails|groups)\.roblox\.com\//.test(c)), 'only official Roblox API hosts');
});

test('sanitises strings, numbers, dates and image URLs', async () => {
    const { fetchImpl } = mockRoblox();
    const doc = await collect({ fetchImpl, groupId: 1 });
    const busy = doc.games.find(g => g.universeId === 20);
    const quiet = doc.games.find(g => g.universeId === 10);
    assert.equal(busy.name, '<img src=x onerror=alert(1)>', 'kept as text; the page renders with textContent');
    assert.equal(busy.favorites, 0);
    assert.equal(busy.created, null);
    assert.equal(busy.icon, null, 'non-Roblox CDN icon dropped');
    assert.deepEqual(busy.screenshots, [], 'javascript: URL dropped');
    assert.equal(quiet.description.length, 4000);
    assert.equal(quiet.icon, 'https://tr.rbxcdn.com/abc/150/150/Image/Png');
    assert.deepEqual(quiet.screenshots, ['https://tr.rbxcdn.com/s1/768/432/Image/Png'], 'pending thumbnails skipped');
    assert.equal(quiet.upVotes, 9);
    assert.equal(quiet.created, '2024-01-01T00:00:00.000Z');
});

test('retries a 503 once and then succeeds', async () => {
    const { fetchImpl } = mockRoblox({ failFirstDetails: true });
    const doc = await collect({ fetchImpl, groupId: 1, backoffMs: 1 });
    assert.equal(doc.games.length, 3);
});

test('fetchJson gives up on 404 without retrying', async () => {
    let n = 0;
    await assert.rejects(fetchJson(async () => { n++; return json({}, 404); }, 'https://games.roblox.com/x', { backoffMs: 1 }), /HTTP 404/);
    assert.equal(n, 1);
});

test('save: atomic write, no-op when only the timestamp changed, refuses empty overwrite', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'rbx-'));
    const file = path.join(dir, 'roblox-projects.json');
    const doc = { generatedAt: '2026-01-01T00:00:00.000Z', groupId: 1, groupName: 'G', games: [{ universeId: 1 }] };
    assert.deepEqual(await save(doc, { file }), { changed: true });
    assert.deepEqual(await save({ ...doc, generatedAt: '2026-01-02T00:00:00.000Z' }, { file }), { changed: false });
    await assert.rejects(save({ ...doc, games: [] }, { file }), /not overwriting/);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).games.length, 1);
    assert.deepEqual(await save({ ...doc, games: [] }, { file, allowEmpty: true }), { changed: true });
    await writeFile(file, 'not json');
    assert.deepEqual(await save(doc, { file }), { changed: true }, 'a corrupt file is replaced');
});

// ============================================================
// COUNTING REACTIONS (a card on the Settings tab)
// ============================================================
// The same settings as /countingreactions. guild.js owns the draft and the
// save button; this module draws the card, edits the draft and turns it
// into the `counting.reactions` part of the PATCH body.
//
// Draft: { valid: [token], restart: [token], milestoneMode,
//          rows: [{ number: '100', repeating: false, emojis: [token] }] }
// ============================================================

import { $, html, raw, render, toast } from '../ui.js';
import { emojiPickerHtml, createEmojiPicker } from '../emoji-picker.js';
import { mountEmojiList } from './pickers.js';

const MAX_EMOJIS = 5;
const MAX_MILESTONES = 50;
const MAX_REPEATING = 10;
const MAX_NUMBER = 1_000_000_000;
const MODES = [
    ['replace', 'Replace the correct-number reaction'],
    ['after', 'Stack: correct-number reaction, then milestone'],
    ['before', 'Stack: milestone, then correct-number reaction']
];

/** Saved reactions → draft; null when there is nothing to edit. */
export function countingDraft(r) {
    if (!r) return null;
    const rows = (map, repeating) => Object.keys(map).map(Number).sort((a, b) => a - b).map(n => ({ number: String(n), repeating, emojis: [...map[n]] }));
    return { valid: [...r.valid], restart: [...r.restart], milestoneMode: r.milestoneMode, rows: [...rows(r.milestones, false), ...rows(r.repeating, true)] };
}

/** Draft → the API's shape. Throws an Error with a readable message when a row is incomplete. */
export function readCountingDraft(draft) {
    const out = { valid: draft.valid, restart: draft.restart, milestoneMode: draft.milestoneMode, milestones: {}, repeating: {} };
    for (const row of draft.rows) {
        const n = Number(row.number);
        const min = row.repeating ? 2 : 1;
        if (!row.number.trim() || !Number.isInteger(n) || n < min || n > MAX_NUMBER) throw new Error(`Each milestone needs a whole number from ${min} to ${MAX_NUMBER.toLocaleString('en-US')}.`);
        if (!row.emojis.length) throw new Error(`Add an emoji for milestone ${n}, or remove it.`);
        const map = row.repeating ? out.repeating : out.milestones;
        if (map[n]) throw new Error(`Milestone ${n} is listed twice.`);
        map[n] = row.emojis;
    }
    if (Object.keys(out.milestones).length > MAX_MILESTONES) throw new Error(`You can set at most ${MAX_MILESTONES} milestones.`);
    if (Object.keys(out.repeating).length > MAX_REPEATING) throw new Error(`You can set at most ${MAX_REPEATING} repeating milestones.`);
    return out;
}

// Number keys are always listed in ascending order, so equal settings give equal text.
const fingerprint = (r) => JSON.stringify([r.valid, r.restart, r.milestoneMode, r.milestones, r.repeating]);
/** Same settings, including the order of the emojis. */
export const sameCountingReactions = (a, b) => fingerprint(a) === fingerprint(b);

export const countingReactionsCard = () => html`<div class="col-12">
    <section class="adn-card" aria-labelledby="st-cr-h">
        <div class="adn-card-head"><h2 id="st-cr-h"><i class="bi bi-123 me-1"></i>Counting reactions</h2><span class="small text-body-secondary ms-auto">Same as <code>/countingreactions</code></span></div>
        <div class="adn-card-body">
            <div class="row g-4">
                <div class="col-lg-5">
                    ${[['valid', 'Correct number', 'Default: ✅ new record, ☑️ close to it, ✔️ far below it'], ['restart', 'Broken count', 'Default: ❌']].map(([key, label, help]) => html`<div class="mb-3">
                        <div class="fw-semibold small">${label}</div>
                        <div class="form-text mt-0 mb-1">${help}</div>
                        <div class="d-flex flex-wrap align-items-center gap-2"><div data-cr-list="${key}"></div>
                            <button type="button" class="btn btn-sm btn-outline-secondary" data-cr-pick="${key}" aria-controls="st-cr-picker" aria-label="Add an emoji: ${label}"><i class="bi bi-plus-lg"></i></button></div>
                    </div>`)}
                    <label class="form-label small fw-semibold" for="st-cr-mode">When a number is a milestone</label>
                    <select class="form-select form-select-sm" id="st-cr-mode">${MODES.map(([id, label]) => html`<option value="${id}">${label}</option>`)}</select>
                </div>
                <div class="col-lg-7">
                    <div class="fw-semibold small">Milestones</div>
                    <div class="form-text mt-0 mb-2">“Only” is that one number. “Every” is all its multiples: every 100 is 100, 200, 300… An “only” milestone wins over an “every” one.</div>
                    <div data-cr-rows></div>
                    <button type="button" class="btn btn-sm btn-outline-secondary" data-cr-add><i class="bi bi-plus-lg me-1"></i>Add a milestone</button>
                </div>
            </div>
            ${emojiPickerHtml('st-cr-picker', { caption: 'Emoji', fullCaption: true })}
            <div class="form-text mt-3">Up to ${MAX_EMOJIS} emojis each, added in the order shown. If one can no longer be used, Adonis falls back to the correct-number reaction and then to the default. Adonis needs <em>Add Reactions</em> and <em>Read Message History</em> in the counting channel.</div>
        </div>
    </section>
</div>`;

/**
 * Wire the card. Edits go straight into `draft`, so they survive a redraw of the form.
 * @param {(picker) => void} openLibrary  gives an opened picker the server's custom emojis
 */
export function mountCountingReactions(root, { draft, onChange, openLibrary }) {
    const rowsEl = $('[data-cr-rows]', root);
    const lists = {};  // 'valid' | 'restart' → list
    let rowLists = []; // the same, per milestone
    let target = null; // the list the picker adds to

    const picker = createEmojiPicker(root, 'st-cr-picker', {
        keepOpen: true,
        onPick: (pick) => {
            const problem = target?.add(pick.token);
            if (problem) toast(problem, 'warning');
        }
    });
    const pickFor = (list, caption) => {
        if (picker.isOpen() && target === list) return picker.close();
        target = list;
        picker.open(caption);
        openLibrary(picker);
    };

    for (const key of ['valid', 'restart']) {
        lists[key] = mountEmojiList($(`[data-cr-list="${key}"]`, root), {
            value: draft[key], max: MAX_EMOJIS, empty: 'Default',
            onChange: () => { draft[key] = lists[key].all(); onChange(); }
        });
        $(`[data-cr-pick="${key}"]`, root).addEventListener('click', () => pickFor(lists[key], key === 'valid' ? 'Correct number' : 'Broken count'));
    }

    const mode = $('#st-cr-mode', root);
    mode.value = draft.milestoneMode;
    mode.addEventListener('change', () => { draft.milestoneMode = mode.value; onChange(); });

    function drawRows() {
        render(rowsEl, html`${draft.rows.length ? draft.rows.map((row, i) => html`<div class="d-flex flex-wrap align-items-center gap-2 mb-2" data-cr-row="${i}">
            <select class="form-select form-select-sm w-auto" data-cr-kind aria-label="Milestone ${i + 1}: only this number or every multiple">
                <option value="only">Only</option><option value="every" ${row.repeating ? raw('selected') : ''}>Every</option></select>
            <input type="number" class="form-control form-control-sm adn-w-180" data-cr-number min="1" max="${MAX_NUMBER}" step="1" placeholder="100" value="${row.number}" aria-label="Milestone ${i + 1}: number">
            <div data-cr-emojis></div>
            <button type="button" class="btn btn-sm btn-outline-secondary" data-cr-row-pick aria-controls="st-cr-picker" aria-label="Add an emoji to milestone ${i + 1}"><i class="bi bi-plus-lg"></i></button>
            <button type="button" class="btn btn-sm btn-outline-danger" data-cr-remove aria-label="Remove milestone ${i + 1}"><i class="bi bi-trash"></i></button>
        </div>`) : html`<p class="small text-body-secondary mb-2">No milestones yet.</p>`}`);
        rowLists = draft.rows.map((row, i) => {
            const list = mountEmojiList($(`[data-cr-row="${i}"] [data-cr-emojis]`, rowsEl), {
                value: row.emojis, max: MAX_EMOJIS, empty: 'No emoji yet',
                onChange: () => { row.emojis = list.all(); onChange(); }
            });
            return list;
        });
    }

    const rowOf = (e) => { const el = e.target.closest('[data-cr-row]'); return el ? Number(el.dataset.crRow) : -1; };
    const edited = (e) => {
        const row = draft.rows[rowOf(e)];
        if (!row) return;
        if (e.target.matches('[data-cr-number]')) row.number = e.target.value;
        if (e.target.matches('[data-cr-kind]')) row.repeating = e.target.value === 'every';
        onChange();
    };
    rowsEl.addEventListener('input', edited);
    rowsEl.addEventListener('change', edited);
    rowsEl.addEventListener('click', (e) => {
        const i = rowOf(e);
        if (i < 0) return;
        if (e.target.closest('[data-cr-row-pick]')) pickFor(rowLists[i], `Milestone ${draft.rows[i].number || i + 1}`);
        if (e.target.closest('[data-cr-remove]')) {
            draft.rows.splice(i, 1);
            picker.close();
            drawRows();
            onChange();
        }
    });
    $('[data-cr-add]', root).addEventListener('click', () => {
        draft.rows.push({ number: '', repeating: false, emojis: [] });
        picker.close();
        drawRows();
        onChange();
        $(`[data-cr-row="${draft.rows.length - 1}"] [data-cr-number]`, rowsEl).focus();
    });
    drawRows();
}

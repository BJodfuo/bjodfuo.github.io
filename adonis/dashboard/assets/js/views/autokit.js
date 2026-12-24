// ============================================================
// SHARED PIECES FOR THE AUTOMATION TABS
// ============================================================
// Custom commands, Workflows, Strict moderation, AI moderation and Social
// feeds are all off until a server turns them on (like Dyno). Each tab starts with the same
// switch card, lists its template variables the same way and uses the
// same colour field. No inline styles anywhere (dashboard CSP).
// ============================================================

import { $, $$, html, raw, toast, toastError } from '../ui.js';

export const HEX = /^#[0-9a-f]{6}$/i;
const DEFAULT_COLOR = '#5865f2';

/**
 * The "this feature is off / on" card at the top of an automation tab.
 * `extra` is markup shown under the text (e.g. the custom command prefix).
 */
export function featureCard({ id, icon, title, text, enabled, command, extra = '', disabledReason = '' }) {
    return html`<section class="adn-card mb-3" aria-labelledby="${id}-h">
        <div class="adn-card-body d-flex align-items-start gap-3">
            <div class="flex-grow-1 min-w-0">
                <h2 class="h6 mb-1" id="${id}-h"><i class="bi bi-${icon} me-1"></i>${title}
                    <span class="adn-badge ${enabled ? 'is-ok' : ''} ms-2" id="${id}-state">${enabled ? 'On' : 'Off'}</span></h2>
                <div class="small text-body-secondary">${text}${command ? html` Same as <code>${command}</code>.` : ''}</div>
                ${disabledReason ? html`<div class="small text-warning-emphasis mt-1"><i class="bi bi-exclamation-triangle me-1"></i>${disabledReason}</div>` : ''}
                ${extra}
            </div>
            <div class="form-check form-switch fs-4 mb-0">
                <input class="form-check-input" type="checkbox" role="switch" id="${id}-switch" aria-label="${title} in this server"
                    ${enabled ? raw('checked') : ''} ${disabledReason && !enabled ? raw('disabled') : ''}>
            </div>
        </div>
    </section>`;
}

/**
 * Save the feature switch as soon as it is flipped. `save(on)` returns the
 * new view; on failure the switch flips back.
 */
export function wireFeatureSwitch(root, id, { save, label }) {
    const input = $(`#${id}-switch`, root);
    if (!input) return;
    input.addEventListener('change', async () => {
        const on = input.checked;
        input.disabled = true;
        try {
            await save(on);
            toast(`${label} ${on ? 'turned on' : 'turned off'}.`, on ? 'success' : 'info');
        } catch (err) {
            input.checked = !on;
            toastError(err, 'Not saved');
        } finally {
            input.disabled = false;
        }
    });
}

/** A collapsed list of the {variables} a text field understands. */
export function variablesBlock(variables, { title = 'Variables you can use' } = {}) {
    if (!variables?.length) return '';
    return html`<details class="small mt-2">
        <summary class="text-body-secondary">${title}</summary>
        <table class="table table-sm adn-table mt-2 mb-0"><tbody>
            ${variables.map(v => html`<tr><td class="text-nowrap"><code>${v.name}</code></td><td class="text-body-secondary">${v.help}</td></tr>`)}
        </tbody></table>
    </details>`;
}

/** Native colour picker + hex text field ('' = default colour). */
export const colorField = (id, value, label, { name = '' } = {}) => html`<div class="input-group input-group-sm">
    <input type="color" class="form-control form-control-color" data-color-pick="${id}" value="${HEX.test(value || '') ? value : DEFAULT_COLOR}" aria-label="${label} picker">
    <input type="text" class="form-control" id="${id}" ${name ? raw(`name="${name}"`) : ''} value="${value || ''}" placeholder="Default" maxlength="7" aria-label="${label} (hex, empty for default)">
</div>`;

export function wireColorFields(root) {
    $$('[data-color-pick]', root).forEach(pick => {
        const text = $(`#${pick.dataset.colorPick}`, root);
        if (!text || pick.dataset.wired) return;
        pick.dataset.wired = '1';
        pick.addEventListener('input', () => { text.value = pick.value; text.dispatchEvent(new Event('input', { bubbles: true })); });
        text.addEventListener('input', () => { if (HEX.test(text.value.trim())) pick.value = text.value.trim(); });
    });
}

/** 🎉 as text; <:name:id> as its CDN image. */
export function emojiView(emoji) {
    const custom = /^<(a?):(\w{2,32}):(\d{17,20})>$/.exec(emoji || '');
    if (custom) return html`<img class="adn-emoji" src="https://cdn.discordapp.com/emojis/${custom[3]}.${custom[1] ? 'gif' : 'png'}?size=32" alt=":${custom[2]}:" title=":${custom[2]}:">`;
    return emoji || '';
}

/** Text channels Adonis can post in (no forums). */
export const postableChannels = (detail) => detail.channels.filter(c => c.type !== 'forum');

/** Text + voice channels (voice channels have a text chat too). */
export const chatChannels = (detail) => [...postableChannels(detail), ...(detail.voiceChannels || [])];

/** Channel name for display, or a "deleted" marker. */
export function channelName(detail, id) {
    if (!id) return '';
    const c = [...detail.channels, ...(detail.voiceChannels || [])].find(x => x.id === id);
    return c ? `${c.type === 'voice' ? '🔊 ' : '#'}${c.name}` : `deleted channel`;
}

export function roleName(detail, id) {
    if (!id) return '';
    if (id === detail.id) return '@everyone';
    return detail.roles.find(r => r.id === id)?.name || 'deleted role';
}

/** "Above Adonis" / "managed" reason for roles Adonis can't hand out. */
export const unassignableReason = (role) => (role.managed ? 'managed' : role.assignableByBot ? '' : 'above Adonis');

/** Split "a, b\nc" into trimmed, non-empty, unique entries. */
export const splitList = (text) => [...new Set(String(text || '').split(/[\n,]/).map(s => s.trim()).filter(Boolean))];

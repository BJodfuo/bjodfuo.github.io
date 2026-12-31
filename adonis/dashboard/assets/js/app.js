// ============================================================
// APP SHELL: boot → (wake backend) → auth → /me → hash router
// ============================================================
// Hash routing (#/economy, #/guilds/<id>/shop …) means GitHub Pages only
// ever serves /adonis/dashboard/index.html — refreshing any view can't 404.
//
// Roles (from GET /me):
//   bot_admin   — every page.
//   guild_admin — Servers, plus each server they administer; Support.
//   member      — Servers (empty state with an invite link); Support.
// Route guards and hidden nav items are only for clarity. The API refuses
// anything a user is not allowed to do, whatever this file shows.
// ============================================================

import { CONFIG } from './config.js';
import { api, apiUrl, events, ensureAwake, getSession, saveSession, clearSession, getPhase } from './api.js';
import { $, $$, toast, toggleTheme, render, html, confirmDialog, errorState } from './ui.js';
import { setMe, can, role, ROLE_LABELS } from './state.js';

// cap: the /me capability a route needs (null = any signed-in user).
const ROUTES = [
    { re: /^\/overview$/, nav: 'overview', cap: 'globalControls', load: () => import('./views/overview.js') },
    { re: /^\/guilds$/, nav: 'guilds', cap: null, load: () => import('./views/guilds.js') },
    { re: /^\/guilds\/(\d{17,20})(?:\/(settings|levels|tickets|chat|shop|moderation|commands|workflows|automod|strictmod|feeds|audit|json))?$/, keys: ['guildId', 'tab'], nav: 'guilds', cap: null, load: () => import('./views/guild.js') },
    { re: /^\/support$/, nav: 'support', cap: null, load: () => import('./views/support.js') },
    { re: /^\/economy(?:\/(\d{17,20}))?$/, keys: ['userId'], nav: 'economy', cap: 'economyGlobal', load: () => import('./views/economy.js') },
    { re: /^\/dm$/, nav: 'dm', cap: 'dmSend', load: () => import('./views/dm.js') },
    { re: /^\/announcements$/, nav: 'announcements', cap: 'announcements', load: () => import('./views/announcements.js') },
    { re: /^\/audit$/, nav: 'audit', cap: 'auditGlobal', load: () => import('./views/audit.js') },
    { re: /^\/ai$/, nav: 'ai', cap: 'globalControls', load: () => import('./views/ai.js') },
    { re: /^\/logs$/, nav: 'logs', cap: 'globalControls', load: () => import('./views/logs.js') },
    { re: /^\/backup$/, nav: 'backup', cap: 'globalControls', load: () => import('./views/backup.js') }
];

const homeHash = () => (can('globalControls') ? '#/overview' : '#/guilds');

let current = null;          // { destroy?, isDirty? } returned by the mounted view
let currentHash = '';
let shellShown = false;
let routeSeq = 0;

// ---------- screens ----------
function showScreen(id) {
    for (const s of ['boot', 'login', 'shell']) $(`#${s}`).hidden = s !== id;
}

// ---------- connection indicator + wake banner ----------
function updateConnection({ phase, elapsedMs = 0 }) {
    const labels = { online: 'Backend online', waking: 'Waking backend…', offline: 'Backend unreachable', unknown: 'Connecting…' };
    $$('[data-conn]').forEach(dot => { dot.className = `adn-conn-dot is-${phase}`; });
    $('#conn-text').textContent = labels[phase] || phase;

    const banner = $('#wake-banner');
    if (!shellShown) {
        // Boot screen progress instead of the banner.
        if (phase === 'waking') {
            const pct = Math.min(95, 8 + (elapsedMs / CONFIG.wakeTimeoutMs) * 100 * 1.6);
            $('#boot-progress').style.width = `${pct}%`;
            $('#boot-status').textContent = `Waking up the backend… ${Math.round(elapsedMs / 1000)}s`;
            $('#boot-hint').hidden = false;
        }
        return;
    }
    banner.hidden = phase === 'online' || phase === 'unknown';
    banner.classList.toggle('is-offline', phase === 'offline');
    $('#wake-retry').hidden = phase !== 'offline';
    $('#wake-banner-text').textContent = phase === 'offline'
        ? 'Backend unreachable. Your last data is still shown.'
        : `Backend is waking up (Render free tier)… ${elapsedMs ? `${Math.round(elapsedMs / 1000)}s` : ''}`;
    if (phase === 'waking') ensureAwake().catch(() => {}); // drive the wake loop
}

events.addEventListener('phase', (e) => updateConnection(e.detail));
events.addEventListener('unauthorized', () => {
    if (!shellShown) return;
    clearSession();
    toast('Your session expired. Please sign in again.', 'warning');
    showLogin();
});
// Banned from Adonis while signed in: the notice stays on the login screen. (During boot, boot() shows it.)
events.addEventListener('blacklisted', (e) => {
    if (!shellShown) return;
    clearSession();
    showLogin(e.detail.message);
});
$('#wake-retry').addEventListener('click', () => ensureAwake({ force: true }).catch(() => {}));

// ---------- login ----------
function randomNonce() {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function showLoginError(msg) {
    const el = $('#login-error');
    el.textContent = msg;
    el.hidden = !msg;
}

async function showLogin(errorMessage = '') {
    shellShown = false;
    destroyCurrent();
    showScreen('login');
    showLoginError(errorMessage);
    try {
        const cfg = await api.get('/auth/config', { auth: false });
        $('#login-discord').disabled = !cfg.discord;
        $('#login-discord').title = cfg.discord ? '' : 'Discord login is not configured on the server.';
        if (!cfg.discord) showLoginError('Discord login is not configured on the backend yet. See DASHBOARD.md in the bot repository.');
    } catch (err) {
        showLoginError(err.message);
    }
}

$('#login-discord').addEventListener('click', () => {
    const nonce = randomNonce();
    sessionStorage.setItem('adonis.oauthNonce', nonce);
    sessionStorage.setItem('adonis.remember', $('#login-remember').checked ? '1' : '0');
    const ret = `${location.origin}${CONFIG.basePath}`;
    location.href = apiUrl(`/auth/discord/login?return=${encodeURIComponent(ret)}&nonce=${encodeURIComponent(nonce)}`);
});

// ---------- shell ----------
/** Show or hide nav items by capability (data-cap on the <li>). */
function applyCapabilities() {
    $$('[data-cap]').forEach(li => { li.hidden = !can(li.dataset.cap); });
    $('#nav-admin-label').hidden = !can('globalControls');
}

async function enterApp(session, me) {
    setMe(me);
    shellShown = true;
    showScreen('shell');
    $('#me-name').textContent = me.user?.name || session.user?.name || 'Signed in';
    $('#me-method').textContent = ROLE_LABELS[role()] || '';
    const avatar = me.user?.avatar || session.user?.avatar;
    if (avatar && /^https:\/\/cdn\.discordapp\.com\//.test(avatar)) $('#me-avatar').src = avatar;
    applyCapabilities();
    updateConnection({ phase: getPhase() });
    if (!location.hash.startsWith('#/')) history.replaceState(null, '', `${CONFIG.basePath}${homeHash()}`);
    await route();
}

/** Load /me for a stored or freshly issued session, then open the app. */
async function startSession(session) {
    const me = await api.get('/me');
    return enterApp(session, me);
}

$('#logout').addEventListener('click', async () => {
    if (current?.isDirty?.() && !(await confirmDialog({ title: 'Sign out?', body: 'You have unsaved changes that will be lost.', confirmText: 'Sign out', danger: true }))) return;
    clearSession();
    toast('Signed out.', 'info');
    showLogin();
});

function syncThemeIcon() {
    const dark = document.documentElement.getAttribute('data-bs-theme') === 'dark';
    $('#theme-toggle').innerHTML = `<i class="bi bi-${dark ? 'sun' : 'moon-stars'}"></i>`;
}
$('#theme-toggle').addEventListener('click', () => { toggleTheme(); syncThemeIcon(); });
syncThemeIcon();

// ---------- router ----------
function destroyCurrent() {
    try { current?.destroy?.(); } catch (err) { console.error(err); }
    current = null;
}

function match(path) {
    for (const r of ROUTES) {
        const m = path.match(r.re);
        if (m) return { route: r, params: Object.fromEntries((r.keys || []).map((k, i) => [k, m[i + 1] || null])) };
    }
    return null;
}

async function route() {
    if (!shellShown) return;
    const path = location.hash.replace(/^#/, '') || homeHash().slice(1);
    const found = match(path);
    // Unknown route, or one this role cannot use: go home instead.
    if (!found || (found.route.cap && !can(found.route.cap))) {
        if (found) toast('That page is only available to Adonis bot admins.', 'warning');
        history.replaceState(null, '', `${CONFIG.basePath}${homeHash()}`);
        return route();
    }

    const seq = ++routeSeq;
    destroyCurrent();
    currentHash = location.hash;
    $$('[data-nav]').forEach(a => {
        const active = a.dataset.nav === found.route.nav;
        a.classList.toggle('active', active);
        if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    window.bootstrap.Offcanvas.getInstance($('#sidebar'))?.hide();

    const view = $('#view');
    try {
        const mod = await found.route.load();
        if (seq !== routeSeq) return; // user navigated again meanwhile
        view.replaceChildren();
        document.title = `${mod.default.title || 'Dashboard'} · Adonis`;
        current = (await mod.default.mount(view, found.params)) || null;
        view.focus({ preventScroll: true });
        window.scrollTo(0, 0);
    } catch (err) {
        console.error(err);
        render(view, errorState(err));
    }
}

window.addEventListener('hashchange', async () => {
    if (!shellShown) return;
    if (current?.isDirty?.()) {
        const leave = await confirmDialog({ title: 'Discard unsaved changes?', body: 'You have edits on this page that have not been saved.', confirmText: 'Discard', danger: true });
        if (!leave) {
            history.replaceState(null, '', currentHash); // put the URL back; replaceState fires no hashchange
            return;
        }
    }
    route();
});

window.addEventListener('beforeunload', (e) => {
    if (current?.isDirty?.()) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- boot ----------
async function boot() {
    showScreen('boot');
    $('#boot-progress').style.width = '8%';

    // Returning from Discord OAuth: #auth=<one-time code>&nonce=… or #auth_error=…
    let oauth = null;
    if (/^#auth(_error)?=/.test(location.hash)) {
        oauth = new URLSearchParams(location.hash.slice(1));
        history.replaceState(null, '', CONFIG.basePath);
    }

    try {
        await ensureAwake({ force: true }); // boot is user-initiated (page load / Try again)
    } catch (err) {
        $('#boot-status').textContent = err.message;
        $('#boot-retry').hidden = false;
        return;
    }
    $('#boot-progress').style.width = '100%';

    if (oauth?.get('auth_error')) return showLogin(oauth.get('auth_error'));
    if (oauth?.get('auth')) {
        const expected = sessionStorage.getItem('adonis.oauthNonce');
        const remember = sessionStorage.getItem('adonis.remember') === '1';
        sessionStorage.removeItem('adonis.oauthNonce');
        sessionStorage.removeItem('adonis.remember');
        if (!expected || expected !== oauth.get('nonce')) return showLogin('Login could not be verified (it was started in another tab or expired). Please try again.');
        try {
            const session = await api.post('/auth/exchange', { code: oauth.get('auth') }, { auth: false });
            saveSession(session, remember);
            toast(`Welcome, ${session.user.name}!`, 'success');
            return await startSession(session);
        } catch (err) {
            clearSession();
            return showLogin(err.message);
        }
    }

    const session = getSession();
    if (!session) return showLogin();
    try {
        return await startSession(session);
    } catch (err) {
        clearSession();
        return showLogin(err.status === 401 || err.status === 403 ? err.message : '');
    }
}

$('#boot-retry').addEventListener('click', () => {
    $('#boot-retry').hidden = true;
    $('#boot-status').textContent = 'Connecting to the backend…';
    boot();
});

boot();

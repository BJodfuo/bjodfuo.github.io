// ============================================================
// DASHBOARD CONFIGURATION  —  the only file you normally edit
// ============================================================

export const CONFIG = {
    // Your Render service URL (no trailing slash). Must match the backend's
    // DASHBOARD_ORIGINS / DASHBOARD_URL setup — see DASHBOARD.md in the bot repo.
    apiBase: 'https://adonis-discord-bot.onrender.com',

    // Where this dashboard is served from on GitHub Pages.
    basePath: '/adonis/dashboard/',

    // Polling: only runs while the tab is visible and you are active.
    pollStatusMs: 30_000,
    pollLogsMs: 5_000,
    // Stop polling after this much inactivity, so Render's free instance can sleep.
    idleAfterMs: 10 * 60_000,

    // How long to keep waiting for a sleeping Render instance before giving up.
    wakeTimeoutMs: 150_000,
    requestTimeoutMs: 15_000
};

// Local development: when served from localhost, talk to a local bot instead
// (override with localStorage.setItem('adonis.apiBase', 'http://localhost:3000')).
// Never honoured on the public site, so a crafted link can't redirect logins elsewhere.
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    CONFIG.apiBase = localStorage.getItem('adonis.apiBase') || 'http://localhost:3000';
}

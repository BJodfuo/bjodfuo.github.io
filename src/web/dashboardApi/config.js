// ============================================================
// DASHBOARD API CONFIGURATION (read once from environment)
// ============================================================
// Required:
//   DASHBOARD_TOKEN_SECRET   ≥ 32 random chars; signs admin tokens.
//   DASHBOARD_ADMIN_IDS      comma-separated Discord user IDs allowed in.
// Reused from the existing bot:
//   DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET   (Discord OAuth2 app)
//   RENDER_EXTERNAL_URL                        (set automatically by Render)
// Optional:
//   DASHBOARD_ORIGINS                default https://bjodfuo.github.io
//   DASHBOARD_URL                    default https://bjodfuo.github.io/adonis/dashboard/
//   DASHBOARD_OAUTH_REDIRECT_URI     default ${RENDER_EXTERNAL_URL}/api/v1/auth/discord/callback
//   DASHBOARD_TOKEN_TTL_HOURS        default 12
//   DASHBOARD_ALLOW_PASSWORD_LOGIN   "true" to also accept the legacy /admins username+password
// ============================================================

const crypto = require('crypto');

const clean = (v) => (typeof v === 'string' ? v.trim().replace(/^['"]|['"]$/g, '').trim() : '');
const list = (v) => clean(v).split(',').map(s => s.trim()).filter(Boolean);
const stripSlash = (u) => u.replace(/\/+$/, '');

const renderUrl = stripSlash(clean(process.env.RENDER_EXTERNAL_URL));

let tokenSecret = clean(process.env.DASHBOARD_TOKEN_SECRET);
let tokenSecretEphemeral = false;
if (tokenSecret.length < 32) {
    // Still boots so the bot keeps working, but sessions die on every restart.
    tokenSecret = crypto.randomBytes(48).toString('hex');
    tokenSecretEphemeral = true;
}

const config = {
    origins: (list(process.env.DASHBOARD_ORIGINS).length ? list(process.env.DASHBOARD_ORIGINS) : ['https://bjodfuo.github.io']).map(stripSlash),
    dashboardUrl: clean(process.env.DASHBOARD_URL) || 'https://bjodfuo.github.io/adonis/dashboard/',
    adminIds: new Set(list(process.env.DASHBOARD_ADMIN_IDS).filter(id => /^\d{17,20}$/.test(id))),
    tokenSecret,
    tokenSecretEphemeral,
    tokenTtlMs: Math.min(Math.max(Number(clean(process.env.DASHBOARD_TOKEN_TTL_HOURS)) || 12, 1), 168) * 3600 * 1000,
    allowPasswordLogin: clean(process.env.DASHBOARD_ALLOW_PASSWORD_LOGIN).toLowerCase() === 'true',
    discord: {
        clientId: clean(process.env.DISCORD_CLIENT_ID),
        clientSecret: clean(process.env.DISCORD_CLIENT_SECRET),
        redirectUri: clean(process.env.DASHBOARD_OAUTH_REDIRECT_URI) ||
            (renderUrl ? `${renderUrl}/api/v1/auth/discord/callback` : 'http://localhost:3000/api/v1/auth/discord/callback')
    }
};

config.discordOAuthEnabled = Boolean(config.discord.clientId && config.discord.clientSecret && config.adminIds.size);

/** Startup diagnostics (printed once when the router mounts). */
config.describe = () => {
    const warnings = [];
    if (config.tokenSecretEphemeral) warnings.push('DASHBOARD_TOKEN_SECRET missing/short — using a random secret; admins are logged out on every restart.');
    if (!config.adminIds.size) warnings.push('DASHBOARD_ADMIN_IDS is empty — Discord login will reject everyone.');
    if (!config.discord.clientId || !config.discord.clientSecret) warnings.push('DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET missing — Discord login disabled.');
    if (!config.discordOAuthEnabled && !config.allowPasswordLogin) warnings.push('No login method is enabled; the dashboard API is unusable.');
    return warnings;
};

module.exports = config;

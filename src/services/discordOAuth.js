// ============================================================
// DISCORD OAUTH SERVICE
// ============================================================
// Lets public applicants authorize with their Discord account
// so their Discord username + ID are fetched automatically instead
// of being manually typed (reduces fraud / mistakes).
//
// Requires env:
//   DISCORD_CLIENT_ID     - OAuth2 client id
//   DISCORD_CLIENT_SECRET - OAuth2 client secret
//   DISCORD_REDIRECT_URI  - e.g. http://localhost:3000/api/oauth/discord/callback
//
// The callback stores the Discord identity in a short-lived in-memory
// map keyed by a random "did" token passed via the redirect state so the
// apply form can pick it up on `?did=...`.
// ============================================================

const BASE = 'https://discord.com/api/v10';

const oauthTokens = new Map(); // did -> { id, username, global_name, avatar, expiresAt }
const TOKEN_TTL = 5 * 60 * 1000; // 5 minutes

// 💾 RAM: periodically drop expired did-tokens so the Map can't grow unbounded.
setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of oauthTokens) {
        if (!entry || entry.expiresAt < now) oauthTokens.delete(key);
    }
}, 5 * 60 * 1000).unref();

function oauthEnabled() {
    return !!(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET);
}

function buildAuthorizeURL(guildId) {
    const redirectUri = encodeURIComponent(process.env.DISCORD_REDIRECT_URI || '');
    const state = encodeURIComponent(guildId || '');
    const query = [
        'response_type=code',
        'client_id=' + encodeURIComponent(process.env.DISCORD_CLIENT_ID),
        `redirect_uri=${redirectUri}`,
        `state=${state}`,
        'scope=' + encodeURIComponent('identify'),
        'prompt=consent'
    ].join('&');
    return `${BASE}/oauth2/authorize?${query}`;
}

async function exchangeCode(code) {
    const body = new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID,
        client_secret: process.env.DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code,
        redirect_uri: process.env.DISCORD_REDIRECT_URI || ''
    });

    const res = await fetch(`${BASE}/oauth2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
    });

    if (!res.ok) {
        const text = await res.text();
        throw new Error(`Discord token exchange failed: ${res.status} ${text}`);
    }

    return res.json();
}

async function fetchIdentity(accessToken) {
    const res = await fetch(`${BASE}/users/@me`, {
        headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!res.ok) {
        throw new Error(`Discord identity fetch failed: ${res.status}`);
    }
    return res.json();
}

/**
 * Handle the OAuth callback.
 * @returns {Promise<string>} the "did" token to hand to the apply form
 */
async function handleCallback(code, guildId) {
    const tokenData = await exchangeCode(code);
    const identity = await fetchIdentity(tokenData.access_token);

    const did = Math.random().toString(36).substring(2) + Date.now().toString(36);
    oauthTokens.set(did, {
        id: identity.id,
        username: identity.username || 'Unknown',
        global_name: identity.global_name || identity.username || 'Unknown',
        avatar: identity.avatar || null,
        guildId: guildId || '',
        expiresAt: Date.now() + TOKEN_TTL
    });

    return did;
}

/**
 * Retrieve and consume a stored OAuth identity ("did").
 * @returns {object|null}
 */
function consumeDid(did) {
    if (!did) return null;
    const entry = oauthTokens.get(did);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        oauthTokens.delete(did);
        return null;
    }
    // Keep it so the apply form can re-read on reload, but ensure expiry check
    return entry;
}

module.exports = {
    oauthEnabled,
    buildAuthorizeURL,
    handleCallback,
    consumeDid
};


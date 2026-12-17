# Adonis Admin Dashboard

A static admin dashboard on GitHub Pages (`https://bjodfuo.github.io/adonis/dashboard/`) that talks to this bot's Render service through a REST API at `/api/v1`.

- **Frontend:** HTML, Bootstrap 5.3 (CDN, SRI-pinned) and vanilla ES modules. There is no build step.
- **Backend:** an Express router in `src/web/dashboardApi/`, mounted by `src/web/gateway.js`. It adds no npm dependencies.
- **Data:** the bot's existing secondary Realtime Database app (`FIREBASE_SERVICE_ACCOUNT_AUTH`).

The old cookie-based dashboard served at `/dashboard` on Render keeps working unchanged.

---

## 1. Setup

### 1.1 Discord developer portal

1. Open your bot application and go to **OAuth2 → Redirects**.
2. Add `https://bjodfuo-github-io.onrender.com/api/v1/auth/discord/callback`.
3. Keep the existing apply-form redirect too.

### 1.2 Render environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DASHBOARD_TOKEN_SECRET` | **yes** | random per boot | At least 32 random characters. Signs admin tokens. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. |
| `DASHBOARD_ADMIN_IDS` | **yes** | — | Comma-separated Discord user IDs that may sign in, e.g. `123456789012345678,234567890123456789`. |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | yes (already set) | — | Reused from the apply-form OAuth. |
| `RENDER_EXTERNAL_URL` | auto | set by Render | Used to build the OAuth callback URL. |
| `DASHBOARD_ORIGINS` | no | `https://bjodfuo.github.io` | CORS allow-list (comma-separated, no paths). Add `http://localhost:5500` for local frontend work. |
| `DASHBOARD_URL` | no | `https://bjodfuo.github.io/adonis/dashboard/` | Where OAuth sends you back when no return URL is given. |
| `DASHBOARD_OAUTH_REDIRECT_URI` | no | `${RENDER_EXTERNAL_URL}/api/v1/auth/discord/callback` | Override only if you use a custom domain. |
| `DASHBOARD_TOKEN_TTL_HOURS` | no | `12` | Session length, 1–168 hours. |
| `DASHBOARD_ALLOW_PASSWORD_LOGIN` | no | `false` | Set to `true` to also accept the legacy `/admins/{username}` login. That login checks a bcrypt `passwordHash`, or falls back to the plain `password` field. |

If something is missing, the bot still boots, and the log prints a `⚠️ [DASHBOARD]` warning for each gap.

### 1.3 Firebase (recommended)

Add an index to the auth database's rules. The leaderboard query then filters on the server instead of downloading every profile:

```json
{
  "rules": {
    "economy": { ".indexOn": ["aura"] }
  }
}
```

The dashboard writes only two nodes of its own: `dashboard/settings` and `dashboard/aiRules`. The Admin SDK bypasses rules, so nothing else is needed.

### 1.4 GitHub Pages

1. Copy `adonis/dashboard/` into the root of the `bjodfuo.github.io` repo.
2. Set `apiBase` in `adonis/dashboard/assets/js/config.js` to your Render URL.
3. Commit and push.

`404.html` redirects deep links such as `/adonis/dashboard/economy` to `/adonis/dashboard/#/economy`, so refreshes never 404.

### 1.5 Local development

```powershell
# terminal 1 — bot (DASHBOARD_ORIGINS must include http://localhost:5500)
npm start
# terminal 2 — serve the Pages repo root
python -m http.server 5500
# open http://localhost:5500/adonis/dashboard/
```

On `localhost` the frontend calls `http://localhost:3000`. To point it elsewhere, run `localStorage.setItem('adonis.apiBase', 'http://…')`.

---

## 2. Folder structure

```
adonis-main/src/web/
├── gateway.js                    ← one added line: app.use('/api/v1', require('./dashboardApi')(client))
└── dashboardApi/
    ├── index.js                  router assembly, middleware order, error envelope
    ├── config.js                 env parsing + startup warnings
    ├── lib/
    │   ├── http.js               HttpError, ok(), input validators
    │   ├── cache.js              TTL cache with in-flight de-duplication
    │   └── logBuffer.js          console capture ring buffer (+ secret redaction, audit lines)
    ├── middleware/
    │   ├── cors.js               strict origin allow-list, 24h preflight cache
    │   ├── rateLimit.js          fixed-window limiter (IP / admin)
    │   └── auth.js               HMAC tokens, requireAdmin, requireJson
    ├── services/
    │   ├── store.js              all Firebase access (targeted reads, update() writes, caching)
    │   ├── discord.js            cache-first guild/user helpers
    │   ├── validators.js         domain validation shared by routes and backup import
    │   └── botRuntime.js         presence / AI switch / model, re-applied at boot
    └── routes/
        ├── auth.js               Discord OAuth2, one-time code exchange, legacy password
        ├── status.js             ping, status, presence, AI settings + rules, logs
        ├── guilds.js             guild list/detail, config, shop, moderation, confession bans
        ├── economy.js            leaderboard, profiles, aura adjustments
        └── backup.js             export / import (dry run)

bjodfuo.github.io/
├── 404.html                      + deep-link redirect for /adonis/dashboard/*
└── adonis/dashboard/
    ├── index.html                shell, CSP, boot / login / app screens
    └── assets/
        ├── css/dashboard.css
        ├── img/adonis-mark.svg
        └── js/
            ├── config.js         ← set apiBase here
            ├── theme-init.js     applies saved theme before first paint
            ├── api.js            fetch wrapper, wake-up handling, token storage
            ├── ui.js             safe templating, toasts, modals, poller, filters
            ├── app.js            boot, OAuth return, login, hash router
            └── views/            overview, guilds, guild, economy, ai, logs, backup
```

---

## 3. API contract

Base URL: `https://bjodfuo-github-io.onrender.com/api/v1`

All responses use one envelope:

```jsonc
{ "ok": true,  "data": { /* … */ } }
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": null } }
```

Authenticated requests send `Authorization: Bearer <token>`. Request bodies are JSON; a body sent with another content type gets `415`.

Common error codes:

| Code | HTTP status | Meaning |
|---|---|---|
| `UNAUTHORIZED` | 401 | No token, or the token expired. |
| `FORBIDDEN` | 403 | The admin was removed from `DASHBOARD_ADMIN_IDS`. |
| `ORIGIN_FORBIDDEN` | 403 | The request came from an origin not in the allow-list. |
| `VALIDATION_ERROR` | 400 | The input failed validation. |
| `NOT_FOUND` / `GUILD_NOT_FOUND` | 404 | No such resource, or the bot is not in that server. |
| `RATE_LIMITED` | 429 | Too many requests; see the `Retry-After` header. |
| `BOT_NOT_READY` / `DATABASE_UNAVAILABLE` | 503 | Discord or Firebase is not available yet. |
| `DISCORD_ERROR` | 400 | Discord rejected a moderation action. |

### Public

| Method & path | Request | Response `data` |
|---|---|---|
| `GET /ping` | — | `{ botReady, startupState, bootId, ts }` |
| `GET /auth/config` | — | `{ discord: bool, password: bool }` |
| `GET /auth/discord/login?return=<url>&nonce=<16–64 chars>` | browser navigation | `302` → Discord |
| `GET /auth/discord/callback` | Discord redirect | `302` → `<dashboard>#auth=<one-time code>&nonce=…`, or `#auth_error=<msg>` |
| `POST /auth/exchange` | `{ code }` | `{ token, expiresAt, user: { id, name, avatar, method } }` |
| `POST /auth/password` | `{ username, password }` | same as `/auth/exchange` (only when enabled) |

### Admin

| Method & path | Request | Response `data` |
|---|---|---|
| `GET /auth/me` | — | `{ user }` |
| `GET /status` | — | `{ botReady, startupState, bootId, tag, avatar, pingMs, guildCount, memberCount, commandsLoaded, botUptimeSec, processUptimeSec, memoryMb{rss,heapUsed}, aiAutomationActive, geminiModel, presence{status,activityType,text,url}, node, serverTime }` |
| `POST /bot/presence` | `{ status: online\|idle\|dnd\|invisible, activityType: none\|custom\|playing\|watching\|listening\|competing\|streaming, text?, url? }` | `{ presence }` |
| `GET /ai` | — | `{ globalActive, model, modelOverride, envDefaultModel, keysConfigured }` |
| `PATCH /ai` | `{ globalActive?, model? }` (`""` resets the model) | same as `GET /ai` |
| `GET /ai/rules` | — | `{ rules, source: repo\|dashboard, updatedAt, updatedBy }` |
| `PUT /ai/rules` | `{ rules: {…} }` (max 256 KB) | same as `GET /ai/rules` |
| `POST /ai/rules/reset` | — | same as `GET /ai/rules` |
| `GET /logs?after=<seq>&level=info\|warn\|error&limit=1–1000` | — | `{ bootId, lastSeq, entries: [{ seq, ts, level, msg }] }` |
| `GET /guilds` | — | `[{ id, name, icon, memberCount, ownerId, joinedAt, channelCount, roleCount }]` |
| `GET /guilds/:guildId` | — | the list fields plus `channels[{id,name,type,category,botCanSend}]`, `roles[{id,name,color,position,managed,assignableByBot}]`, `botPermissions{…}` |
| `GET /guilds/:guildId/config?fresh=1` | — | `{ aiAutoReply, autoReviewInstructions, autoReviewLogChannel, aiModerationLogChannel, applicationQuestions[], confession{confessionChannel, confessionLogChannel, counter, bannedUsers[]}, counting{channelId, allowMath, current, highestCount}\|null, oneWordStory{channelId}\|null, updatedAt }` |
| `PATCH /guilds/:guildId/config` | any of `aiAutoReply`, `autoReviewInstructions` (≤1024 chars), `autoReviewLogChannel`, `aiModerationLogChannel`, `applicationQuestions[1–25]`, `counting{channelId?, allowMath?}`, `oneWordStory{channelId}` | the updated config |
| `GET /guilds/:guildId/shop` | — | `[{ roleId, name, color, price, exists, assignableByBot }]` |
| `PUT /guilds/:guildId/shop/:roleId` | `{ price: 0–1e12 }` | the updated shop |
| `DELETE /guilds/:guildId/shop/:roleId` | — | the updated shop |
| `GET /guilds/:guildId/bans?fresh=1` | — | `[{ userId, username, reason }]` |
| `POST /guilds/:guildId/moderation` | `{ action: timeout\|untimeout\|kick\|ban\|unban, userId, reason?, durationMs? (5s–28d), deleteMessageSeconds? (0–604800) }` | `{ action, userId, done }` |
| `POST /guilds/:guildId/confession/bans` | `{ userId, reason? }` | the updated config |
| `DELETE /guilds/:guildId/confession/bans/:userId` | — | the updated config |
| `GET /economy/leaderboard?limit=1–200` | — | `[{ rank, userId, aura, totalEarned, totalSpent, dailyStreak, lastDaily, workCooldown, crimeCooldown, updatedAt, user{id,username,displayName,avatar}\|null }]` |
| `GET /economy/users/:userId` | — | a profile with the same fields, plus `transactions[]` (newest first) and `purchases[]` |
| `POST /economy/users/:userId/adjust` | `{ amount: ±1–1e9, note? }` | the profile |
| `POST /economy/users/:userId/reset-cooldowns` | — | the profile |
| `GET /backup?guilds=all\|<id,id>` | — | backup document (see below) |
| `POST /backup/import` | `{ backup, dryRun = true, sections?: [ai, rules, presence, guilds] }` | `{ dryRun, planned[], applied[], skipped[] }` |

Backup document:

```jsonc
{
  "format": "adonis-dashboard-backup", "version": 1,
  "exportedAt": "2026-12-17T12:00:00.000Z", "exportedBy": "BJodfuo",
  "ai": { "globalActive": true, "model": "", "rules": null },
  "presence": { "status": "idle", "activityType": "custom", "text": "⛈️ BECOME ADONIS! ⛈️", "url": "" },
  "guilds": { "<guildId>": { "name": "…", "config": { /* PATCH fields */ }, "shop": { "<roleId>": 1000 } } }
}
```

- `ai.rules` is `null` unless a dashboard override is active.
- Import is merge-only: it never deletes anything, and every value goes through the same validators as the normal UI.

---

## 4. How it behaves

### Authentication

Cookies can't be used: browsers block third-party cookies between `github.io` and `onrender.com`. Instead, the backend issues stateless HMAC tokens.

- **No database reads per request.** Tokens are checked by signature, not looked up.
- **Survives restarts.** A Render restart does not log admins out.
- **Revocation.** Admin IDs are re-checked on every request, so removing an ID locks that person out immediately. Rotating `DASHBOARD_TOKEN_SECRET` signs everyone out.
- **Token never in a URL.** The OAuth callback returns only a 60-second one-time code plus a nonce that the browser checks against `sessionStorage`. The token itself is fetched with a POST.
- **Open redirects are blocked.** OAuth only returns to an origin in the allow-list.

### Security

- **CORS:** only allow-listed origins receive CORS headers. Unknown origins get `403`.
- **Browser hardening:** the frontend has a strict CSP (no inline scripts) and escapes every interpolated value.
- **Rate limits:** 240 requests/min per IP overall, 15/min on auth endpoints, and 60 writes/min per admin.
- **Password lockout:** 5 failed password logins lock that IP out for 15 minutes.

### Render cold starts

1. The frontend pings `/ping` with back-off. During a cold start it may time out, get refused, or receive Render's own 502 page, which has no CORS headers.
2. Meanwhile it shows a wake-up screen, or a banner if you are already signed in.
3. Read requests retry automatically after wake-up. Writes wait for wake-up before they are sent, and are never auto-retried, so nothing is applied twice.

### Keeping Render and Firebase costs down

- **Polling:** status refreshes every 30 s and logs every 5 s. Polling runs only while the tab is visible, and stops after 10 minutes without input.
- **Preflight caching:** CORS preflights are cached for 24 h.
- **Server-side caches:**

  | Data | Cache time |
  |---|---|
  | Guild config | 5 min |
  | Role shop | 5 min |
  | Leaderboard | 60 s |
  | Economy profile | 30 s |
  | Discord user lookup | 6 h |

  Each cache is invalidated when that data is written. Identical concurrent requests share one database read.
- **Targeted reads:** guild config is read field by field, never the whole `servers/{id}` node (which also holds every confession record).
- **Targeted writes:** writes use multi-path `update()`. The bot's own config cache is patched in place, so it sees changes without re-reading.

### Live changes without touching `aimessages.js`

| Setting | How the change reaches the bot |
|---|---|
| AI global switch | Sets `client.aiAutomationActive`. |
| Gemini model | Sets `process.env.GEMINI_MODEL`, which `getGeminiModel()` reads on every request. |
| Personality rules | Writes `src/config/adonis_rules.jsonc`, which `aimessages.js` already watches with `fs.watch`. |
| Presence | Calls `setPresence` on the client. |

All four are saved in `dashboard/*` and re-applied at boot, so they survive restarts and redeploys.

When a rules override is active, the repo version of the rules file is kept in `src/config/.adonis_rules.repo.jsonc` (git-ignored). **Reset to repo** restores it.

> When you run the bot locally with a rules override saved in Firebase, `adonis_rules.jsonc` in your working tree is overwritten at boot. Use **Reset to repo** before committing rules changes.

### Logs

`console.*` output goes into a 1000-line in-memory ring buffer. Known secrets and bearer tokens are redacted before storing. Each dashboard action writes a `🛂 [DASHBOARD AUDIT]` line, which also appears in Render's log viewer.

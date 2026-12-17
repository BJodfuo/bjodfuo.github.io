# Adonis Discord Bot

Adonis is a Discord.js v14 bot with Gemini-powered conversation and deterministic Discord automation. Gemini handles natural-language interpretation and personality; Discord API results are authoritative for every server action.

## Requirements

- Node.js 20 or newer
- A Discord bot application and token
- Discord server permissions for the bot
- Gemini API key(s) for AI conversation
- Firebase configuration for persistent server settings and the existing economy features

## Installation

```powershell
npm install
npm start
```

The start command runs:

```text
node --max-old-space-size=256 index.js
```

The bot also exposes a health endpoint at `http://localhost:3000/health`.

Do not commit `.env`, bot tokens, Gemini keys, Firebase credentials, or other secrets.

## Environment

The bot loads environment variables from `.env`. The important values include:

- Discord bot token and client configuration
- `GEMINI_API_KEY`
- Optional Gemini fallbacks:
  - `GEMINI_API_KEY_FALLBACK_1`
  - `GEMINI_API_KEY_FALLBACK_2`
- Firebase service-account/database configuration

Gemini keys are tried in the configured order. Automation verification is only used for automation responses, not ordinary conversation, to avoid doubling the normal chat request cost.

## AI conversation

Adonis:

- Answers directly before adding personality.
- Uses short, readable responses by default.
- Uses server name, server ID, current channel, current user, mentioned users, and recent channel history as context.
- Does not confuse game/studio lore with the actual Discord server.
- Uses exact IDs for Architect classification.
- Applies deterministic Aura rules for praise, criticism, and protected project references.
- Supports direct AI comparisons with a clear answer instead of lore-only evasions.
- Keeps internal JSON control fields out of Discord messages.
- Responds in servers only when directly mentioned or when replying to an Adonis message. DMs are supported.
- Supports custom emoji, sticker, and reaction context when available.
- Has deterministic Aura sentiment handling instead of trusting Gemini's requested Aura value.
- Uses a two-stage automation flow: execute the Discord action first, then optionally ask Gemini to phrase the verified result.
- Never allows Gemini to turn a failed Discord action into a success message.
- Counting configuration and the current count are stored in Firebase per server, so bot restarts do not reset the active counting run. Re-running `/initcounting` preserves the existing count instead of starting over.
- Counting now reacts with a green check for a new high score, a blue check when close to the high score, and a grey check when far below it. Deleting the latest valid number or editing it to an invalid/wrong value is detected and announced without treating ordinary message deletions or harmless edits as counting violations.
- `/chess` starts a readable board-based chess game with legal move selection, turn enforcement, check/checkmate/draw detection, resign/status controls, optional opponent joining, rematches, and selectable variants:
  - **Classic**: standard chess.
  - **King of the Hill**: move your king onto d4, e4, d5, or e5 to win.
  - **Capture Rush**: the first side to capture 10 points of material wins.
  - **Giveaway**: captures are mandatory at every search depth; check/checkmate do not end the game, and you win by losing all non-king pieces or having no legal moves.
  - **Chaos Cycle**: every fourth move teleports a random non-king piece.
  - **Portal Panic**: a piece landing on a1, h8, d1, or e8 teleports to its paired portal.
- **Adonis vs Adonis** mode runs two Adonis chess engines against each other in the same editable board message, with a Stop battle button and rematches.
- Bot games support a selectable strength ladder: **Beginner (400)**, **Rookie (600)**, **Scout (750)**, **Casual (900)**, **Grinder (1050)**, **Tactician (1200)**, **Attacker (1350)**, **Positional (1500)**, **Expert (1650)**, **Master (1800)**, **Grandmaster (1950)**, **Engine (2100)**, and **Adonis (2300 Elo)**. These are gameplay labels, not official ratings. Choose **Play against bot** or **Bot vs Bot** in `/chess`, then select the bots from the dropdown menus. Chess is available in servers, DMs, and supported group DMs.
- `/chess-stop` stops every active chess game owned by the caller, including games in servers they can no longer access. It can be run from a DM.
- AI context, response, and automation-verification limits stay fixed regardless of concurrent request volume; no shared activity signal is used to reduce them.
- Automation results remain application-authoritative, and optional Gemini phrasing uses the same fixed verification limits for every request.

### Personality and roast escalation

Adonis has a confident, playful personality defined in [`src/config/adonis_rules.jsonc`](./src/config/adonis_rules.jsonc).

Repeated identical prompts from the same user are tracked in memory:

- First prompt: normal playful tone.
- Repeated prompt within two minutes: harmless playful roast.
- Continued repetition: sharper roast focused on the user's wording, behavior, or argument.

Roasts must not target protected traits, private information, appearance, basic human worth, threats, slurs, or encouragement of harm.

## Discord automation

Automation is implemented in [`src/behaviours/aimessages.js`](./src/behaviours/aimessages.js). Actions are executed by Discord.js before the final response is sent.

### Direct AI command

Use `/ask` to talk to Adonis without pinging or replying to him:

```text
/ask message: explain how this server's invite system works
```

`/ask` is available in server channels, bot DMs, and supported private contexts through Discord's external command installation settings. It routes the prompt through the same AI handler used for direct mentions, so the normal personality, server context, automation safeguards, and verified response behavior remain in place.

The legacy prefix form is also supported when the configured prefix is `a!`:

```text
a!ask explain this to me
```

### Invites

Supported requests include:

```text
create a server invite
create an invite and DM it to <@USER_ID>
delete this invite: https://discord.gg/example
delete the last invite
delete all invite links
```

Invite behavior:

- Creates an actual Discord invite, not an invented URL.
- Can deliver the invite in the current channel or by DM.
- Can delete a specific invite by code/URL.
- Can delete the most recently created invite.
- Can delete all active invites when requested.
- Reports missing permissions or Discord API failures.

The requester needs invite-management access, and the bot needs `Create Instant Invite` in the target channel. Administrators are recognized as having the relevant permission.

### Reactions and stickers

Adonis can execute reaction requests instead of merely describing them:

```text
react to me with 20 unique reactions
react to this message with emojis from the available guilds
```

Reaction behavior:

- Uses available Unicode and custom guild emoji.
- Deduplicates emoji selections.
- Supports up to 20 requested reactions.
- Reports how many reactions were actually applied.
- Reports individual failures when Discord rejects a reaction.
- Can use stickers and reactions selected by the AI response when the request is conversational.

### Channels and categories

Supported channel types include:

- Text
- Voice
- Announcement/news
- Stage
- Category

Examples:

```text
create a channel named sjpike
create a channel named 67bludsonly in a category named cpinchannel
create a category named cphere and create a channel named 67bludsonly
create 5 channels labeled general and number them
create 100 channels inside category "Testing"
delete test and old-chat channels
delete the new category
move sjpike channel to Text channels
move the channel to the Text channels category
```

Channel behavior:

- Creates the resource before reporting completion.
- Creates numbered batches such as `general-1` through `general-5`.
- Supports batches up to 100 channels.
- Can create a category and place channels inside it.
- Can delete a category and all child channels.
- Can move channels with Discord.js `channel.edit({ parent: category.id })`.
- Uses the most recently created channel for follow-ups such as “move the channel”.
- Stores batch channel IDs so a permission follow-up can apply to every created channel.
- If a requested category is missing, Adonis reports that no channel was created and can remember the request while the user asks it to create the category.
- Reports partial batch completion and the actual Discord error when a later creation fails.

The requester and bot need `Manage Channels`. Administrators are accepted as authorized requesters, but the bot's own role and Discord hierarchy still control what it can actually do.

### Channel permissions

After channel creation, Adonis can ask:

```text
What permissions should I configure for them?
```

Examples:

```text
make it private
make it public
give <@ROLE_ID> view and send permissions
do not let <@ROLE_ID> view it
let <@USER_ID> react but not send messages
```

Supported permission aliases include viewing, sending, reacting, attaching files, embedding links, mentioning everyone, connecting, speaking, streaming, video, moving members, muting, deafening, moderating, kicking, banning, managing channels, managing roles, webhooks, threads, messages, expressions, events, nicknames, invites, and Administrator.

The phrase `all permissions` or `all perms` expands to all permission flags exposed by Discord.js.

Permission follow-ups only respond when the user directly mentions or replies to Adonis. This prevents Adonis from reacting to unrelated conversation.

### Roles

Role creation:

```text
create a role with administrator perms
create a role named "Head Admin" with all permissions
create a role named "Moderator" above role "Admin"
```

Role management:

```text
give <@&ROLE_ID> to <@USER_ID>
remove <@&ROLE_ID> from <@USER_ID>
delete the role "Moderator"
rename the role "Moderator" to "Senior Moderator"
move the role "Helper" above role "Member"
move the role "Helper" below role "Moderator"
change the role "Moderator" permissions to manage messages and timeout members
```

Role behavior:

- Executes role creation, assignment, removal, deletion, renaming, positioning, and permission updates through Discord.js.
- Supports Administrator and all-permission requests.
- Checks requester and bot `Manage Roles` access.
- Refuses managed roles and roles at or above the bot's highest role.
- Checks the target member's hierarchy before assignment/removal.
- Reports the actual Discord API failure instead of claiming that the action succeeded.

### Moderation

Natural-language moderation supports:

```text
ban <@USER_ID>
kick <@USER_ID>
timeout <@USER_ID> for 10m
untimeout <@USER_ID>
```

Moderation behavior:

- Requires an explicit target mention.
- Supports timeout durations from 5 seconds to 28 days.
- Supports timeout follow-ups such as `10m`, `1h`, or `1d` when Adonis asks for a duration.
- Supports removing a timeout through `untimeout`.
- Checks the requester's real Discord permission, including Administrator.
- Checks requester-vs-target hierarchy.
- Checks bot-vs-target hierarchy and whether the bot can perform the action.
- Does not claim success when Discord rejects the operation.

Automated moderation requires a configured audit log channel. If one is missing, Adonis can create:

```text
AdonisLogs > AutomativeLogs
```

The audit channel is stored per server and moderation actions include the target, requester, reason, action, and timestamp.

## Server configuration

Per-server settings are persisted by [`src/services/serverConfig.js`](./src/services/serverConfig.js) under the server's Firebase configuration node.

Current AI-related settings include:

- `aiAutoReply`: enables or disables AI replies for a server.
- `aiModerationLogChannel`: stores the configured automated moderation audit channel.
- `autoReviewInstructions`: existing server-review configuration.
- `autoReviewLogChannel`: existing server-review log configuration.
- Confession configuration managed by the confession store.

## Confessions

The `/initconfession` utility command supports anonymous confession setup with an optional private log channel.

When a private log is requested, Adonis can reuse or create an `AdonisLogs` category and a `ConfessLog` channel with inherited private permissions.

Relevant files:

- [`src/commands/utility/initconfession.js`](./src/commands/utility/initconfession.js)
- [`src/commands/utility/confess.js`](./src/commands/utility/confess.js)
- [`src/services/confessionStore.js`](./src/services/confessionStore.js)

## Permission model

The bot recognizes a member as authorized when they have the exact permission required for the operation or the Discord `Administrator` permission.

This does not bypass Discord's hierarchy rules:

- The bot cannot manage roles above its highest role.
- The bot cannot moderate members it cannot moderate.
- Discord can still reject actions because of channel overwrites, managed roles, hierarchy, or missing bot permissions.
- Every failed action is returned with a failure message rather than a fake success message.

## Main project locations

- [`index.js`](./index.js): application entry point.
- [`src/behaviours/aimessages.js`](./src/behaviours/aimessages.js): AI chat, automation parsing, execution, verification, permissions, and response gating.
- [`src/config/adonis_rules.jsonc`](./src/config/adonis_rules.jsonc): personality, hierarchy, lore, Aura, and roast rules.
- [`src/services/serverConfig.js`](./src/services/serverConfig.js): persistent per-server configuration.
- [`src/commands/`](./src/commands/): slash and utility commands.
- [`src/behaviours/commandInit.js`](./src/behaviours/commandInit.js): command/message routing.
- [`src/web/gateway.js`](./src/web/gateway.js): health endpoint and gateway status.
- [`src/web/dashboardApi/`](./src/web/dashboardApi/): REST API (`/api/v1`) for the GitHub Pages admin dashboard — setup and API contract in [`DASHBOARD.md`](./DASHBOARD.md).

## Testing and validation

Syntax validation for the main automation file:

```powershell
node --check .\src\behaviours\aimessages.js
```

Health check:

```powershell
curl.exe -s http://localhost:3000/health
```

A healthy response reports `status: "online"` and `botReady: true`.

## Operational notes

- Automation state such as pending permission prompts and pending follow-ups is held in memory and resets when the process restarts.
- Large batch operations are sequential and capped at 100 channels.
- Discord rate limits may affect very large batches.
- Global slash-command registration can take time to appear; guild-specific registration is faster when configured.
- Keep bot and Gemini credentials private and rotate any credential that has been exposed.

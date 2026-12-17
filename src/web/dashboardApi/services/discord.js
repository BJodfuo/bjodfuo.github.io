// ============================================================
// DISCORD HELPERS (cache-first, rate-limit friendly)
// ============================================================
// Everything here prefers discord.js' in-memory caches (populated by
// the Guilds / GuildMembers intents) and only falls back to REST with
// small concurrency + long-lived result caching.
// ============================================================

const { ChannelType, PermissionFlagsBits } = require('discord.js');
const cache = require('../lib/cache');
const { HttpError } = require('../lib/http');

const USER_TTL = 6 * 60 * 60 * 1000;
const MAX_REST_LOOKUPS = 25; // per call, to stay far from Discord rate limits

function requireReady(client) {
    if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
        throw new HttpError(503, 'BOT_NOT_READY', 'The bot is still connecting to Discord. Try again in a few seconds.');
    }
}

function getGuild(client, guildId) {
    requireReady(client);
    const guild = client.guilds.cache.get(guildId);
    if (!guild) throw new HttpError(404, 'GUILD_NOT_FOUND', 'The bot is not in that server.');
    return guild;
}

const iconUrl = (guild) => guild.iconURL({ size: 128, extension: 'png' }) || null;

function summarizeGuild(guild) {
    return {
        id: guild.id,
        name: guild.name,
        icon: iconUrl(guild),
        memberCount: guild.memberCount || 0,
        ownerId: guild.ownerId,
        joinedAt: guild.joinedTimestamp || null,
        channelCount: guild.channels.cache.size,
        roleCount: guild.roles.cache.size
    };
}

const TEXTLIKE = new Set([ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);

function guildDetail(guild) {
    const me = guild.members.me;
    const channels = guild.channels.cache
        .filter(c => TEXTLIKE.has(c.type))
        .sort((a, b) => (a.parent?.rawPosition ?? -1) - (b.parent?.rawPosition ?? -1) || a.rawPosition - b.rawPosition)
        .map(c => ({
            id: c.id,
            name: c.name,
            type: c.type === ChannelType.GuildAnnouncement ? 'announcement' : c.type === ChannelType.GuildForum ? 'forum' : 'text',
            category: c.parent?.name || null,
            botCanSend: me ? Boolean(c.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) : false
        }));

    const roles = guild.roles.cache
        .filter(r => r.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .map(r => ({
            id: r.id,
            name: r.name,
            color: r.hexColor,
            position: r.position,
            managed: r.managed,
            assignableByBot: r.editable && !r.managed
        }));

    const perms = me?.permissions;
    return {
        ...summarizeGuild(guild),
        channels,
        roles,
        botPermissions: {
            administrator: Boolean(perms?.has(PermissionFlagsBits.Administrator)),
            manageRoles: Boolean(perms?.has(PermissionFlagsBits.ManageRoles)),
            kickMembers: Boolean(perms?.has(PermissionFlagsBits.KickMembers)),
            banMembers: Boolean(perms?.has(PermissionFlagsBits.BanMembers)),
            moderateMembers: Boolean(perms?.has(PermissionFlagsBits.ModerateMembers))
        }
    };
}

/** Make sure a channel ID belongs to this guild and is text-capable. */
function assertGuildChannel(guild, channelId, field) {
    if (!channelId) return '';
    const ch = guild.channels.cache.get(channelId);
    if (!ch || !TEXTLIKE.has(ch.type)) throw new HttpError(400, 'VALIDATION_ERROR', `${field} is not a text channel in this server.`);
    return channelId;
}

function userSummary(u) {
    return { id: u.id, username: u.username, displayName: u.globalName || u.username, avatar: u.displayAvatarURL({ size: 64, extension: 'png' }), bot: Boolean(u.bot) };
}

/**
 * Resolve user IDs → { id: summary|null }. Cache first, then a bounded
 * number of REST lookups; misses are cached too so they aren't retried.
 */
async function resolveUsers(client, ids) {
    const out = {};
    const toFetch = [];
    for (const id of [...new Set(ids)]) {
        const cached = cache.get(`user:${id}`);
        if (cached !== undefined) { out[id] = cached; continue; }
        const u = client?.users?.cache.get(id);
        if (u) { out[id] = cache.set(`user:${id}`, userSummary(u), USER_TTL); continue; }
        toFetch.push(id);
    }
    if (client?.isReady?.()) {
        const batch = toFetch.slice(0, MAX_REST_LOOKUPS);
        for (let i = 0; i < batch.length; i += 5) {
            await Promise.all(batch.slice(i, i + 5).map(async (id) => {
                const u = await client.users.fetch(id).catch(() => null);
                out[id] = cache.set(`user:${id}`, u ? userSummary(u) : null, USER_TTL);
            }));
        }
    }
    for (const id of toFetch) if (!(id in out)) out[id] = null;
    return out;
}

module.exports = { requireReady, getGuild, summarizeGuild, guildDetail, assertGuildChannel, resolveUsers };

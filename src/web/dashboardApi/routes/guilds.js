// ============================================================
// GUILD MANAGEMENT ROUTES
// ============================================================
// GET    /guilds                               list servers the bot is in (memory only)
// GET    /guilds/:guildId                      channels, roles, bot permissions (memory only)
// GET    /guilds/:guildId/config               editable config (+ ?fresh=1 to bypass cache)
// PATCH  /guilds/:guildId/config               partial update (targeted RTDB writes)
// GET    /guilds/:guildId/shop                 aura role shop
// PUT    /guilds/:guildId/shop/:roleId         { price }
// DELETE /guilds/:guildId/shop/:roleId
// GET    /guilds/:guildId/bans                 Discord bans (cached 60s)
// POST   /guilds/:guildId/moderation           { action, userId, reason, durationMs?, deleteMessageSeconds? }
// POST   /guilds/:guildId/confession/bans      { userId, reason }
// DELETE /guilds/:guildId/confession/bans/:userId
// ============================================================

const express = require('express');
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { ok, v, HttpError } = require('../lib/http');
const cache = require('../lib/cache');
const { audit } = require('../lib/logBuffer');
const store = require('../services/store');
const discord = require('../services/discord');
const validate = require('../services/validators');

const MOD_COLORS = { timeout: 0xf1c40f, untimeout: 0x2ecc71, kick: 0xe67e22, ban: 0xe74c3c, unban: 0x3498db };
const MOD_PERMS = {
    timeout: PermissionFlagsBits.ModerateMembers,
    untimeout: PermissionFlagsBits.ModerateMembers,
    kick: PermissionFlagsBits.KickMembers,
    ban: PermissionFlagsBits.BanMembers,
    unban: PermissionFlagsBits.BanMembers
};

module.exports = function guildRoutes(client) {
    const r = express.Router();
    const actor = (req) => `${req.admin.name} (${req.admin.id})`;

    /** Resolves + validates :guildId once for every /guilds/:guildId/* route. */
    r.param('guildId', (req, res, next, id) => {
        try {
            req.guild = discord.getGuild(client, v.snowflake(id, 'guildId'));
            next();
        } catch (err) {
            next(err);
        }
    });

    r.get('/guilds', (req, res) => {
        discord.requireReady(client);
        const list = client.guilds.cache.map(discord.summarizeGuild).sort((a, b) => b.memberCount - a.memberCount);
        ok(res, list);
    });

    r.get('/guilds/:guildId', (req, res) => ok(res, discord.guildDetail(req.guild)));

    // ---------- config ----------
    r.get('/guilds/:guildId/config', async (req, res) => {
        ok(res, await store.getGuildConfig(req.guild.id, { force: req.query.fresh === '1' }));
    });

    r.patch('/guilds/:guildId/config', async (req, res) => {
        const patch = validate.guildConfigPatch(req.guild, req.body);
        const config = await store.patchGuildConfig(req.guild.id, patch);
        audit(actor(req), 'GUILD_CONFIG', `${req.guild.name} (${req.guild.id}) fields=${Object.keys(patch).join(',')}`);
        ok(res, config);
    });

    // ---------- role shop ----------
    async function shopView(guild, force = false) {
        const raw = await store.getShop(guild.id, { force });
        return Object.entries(raw).map(([roleId, e]) => {
            const role = guild.roles.cache.get(roleId);
            return {
                roleId,
                name: role?.name || e?.displayName || '(deleted role)',
                color: role?.hexColor || '#99aab5',
                price: Number(e?.price) || 0,
                exists: Boolean(role),
                assignableByBot: Boolean(role?.editable && !role?.managed)
            };
        }).sort((a, b) => a.price - b.price);
    }

    r.get('/guilds/:guildId/shop', async (req, res) => ok(res, await shopView(req.guild, req.query.fresh === '1')));

    r.put('/guilds/:guildId/shop/:roleId', async (req, res) => {
        const entry = validate.shopEntry(req.guild, req.params.roleId, req.body);
        await store.setShopRole(req.guild.id, entry.roleId, entry.price, entry.displayName);
        audit(actor(req), 'SHOP_SET', `${req.guild.name}: ${entry.displayName} = ${entry.price}`);
        ok(res, await shopView(req.guild));
    });

    r.delete('/guilds/:guildId/shop/:roleId', async (req, res) => {
        const roleId = v.snowflake(req.params.roleId, 'roleId');
        await store.removeShopRole(req.guild.id, roleId);
        audit(actor(req), 'SHOP_REMOVE', `${req.guild.name}: ${roleId}`);
        ok(res, await shopView(req.guild));
    });

    // ---------- moderation ----------
    r.get('/guilds/:guildId/bans', async (req, res) => {
        const guild = req.guild;
        if (!guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
            throw new HttpError(403, 'MISSING_PERMISSION', 'The bot lacks Ban Members in this server.');
        }
        const bans = await cache.wrap(`bans:${guild.id}`, 60 * 1000, async () => {
            const fetched = await guild.bans.fetch();
            return fetched.map(b => ({ userId: b.user.id, username: b.user.username, reason: b.reason || '' }));
        }, { force: req.query.fresh === '1' });
        ok(res, bans);
    });

    r.post('/guilds/:guildId/moderation', async (req, res) => {
        const guild = req.guild;
        const m = validate.moderation(req.body);
        const me = guild.members.me;

        if (!me?.permissions.has(MOD_PERMS[m.action])) throw new HttpError(403, 'MISSING_PERMISSION', `The bot lacks the permission needed to ${m.action} in this server.`);
        if (m.userId === client.user.id) throw new HttpError(400, 'VALIDATION_ERROR', 'The bot cannot moderate itself.');
        if (m.userId === guild.ownerId && m.action !== 'unban') throw new HttpError(400, 'VALIDATION_ERROR', 'The server owner cannot be moderated.');

        const auditReason = `[Dashboard: ${req.admin.name}] ${m.reason || 'No reason provided'}`.slice(0, 512);
        const member = ['timeout', 'untimeout', 'kick', 'ban'].includes(m.action)
            ? await guild.members.fetch(m.userId).catch(() => null)
            : null;

        if (['timeout', 'untimeout', 'kick'].includes(m.action) && !member) throw new HttpError(404, 'NOT_FOUND', 'That user is not a member of this server.');
        if ((m.action === 'timeout' || m.action === 'untimeout') && !member.moderatable) throw new HttpError(403, 'HIERARCHY', 'That member is above the bot in the role hierarchy.');
        if (m.action === 'kick' && !member.kickable) throw new HttpError(403, 'HIERARCHY', 'That member is above the bot in the role hierarchy.');
        if (m.action === 'ban' && member && !member.bannable) throw new HttpError(403, 'HIERARCHY', 'That member is above the bot in the role hierarchy.');

        try {
            if (m.action === 'timeout') await member.timeout(m.durationMs, auditReason);
            else if (m.action === 'untimeout') await member.timeout(null, auditReason);
            else if (m.action === 'kick') await member.kick(auditReason);
            else if (m.action === 'ban') await guild.bans.create(m.userId, { reason: auditReason, deleteMessageSeconds: m.deleteMessageSeconds });
            else if (m.action === 'unban') await guild.bans.remove(m.userId, auditReason);
        } catch (err) {
            // Discord's own message (e.g. "Unknown Ban") is the useful part.
            throw new HttpError(400, 'DISCORD_ERROR', `Discord rejected the action: ${err.message}`);
        }
        cache.del(`bans:${guild.id}`);
        audit(actor(req), `MOD_${m.action.toUpperCase()}`, `${guild.name}: user=${m.userId} reason="${m.reason}"`);

        // Mirror into the server's configured AI moderation log channel, if any.
        const cfg = await store.getGuildConfig(guild.id).catch(() => null);
        const logChannel = cfg?.aiModerationLogChannel ? guild.channels.cache.get(cfg.aiModerationLogChannel) : null;
        if (logChannel?.isTextBased()) {
            const embed = new EmbedBuilder()
                .setTitle(`🛡️ Dashboard ${m.action}`)
                .setColor(MOD_COLORS[m.action])
                .addFields(
                    { name: 'Target', value: `<@${m.userId}> (${m.userId})`, inline: true },
                    { name: 'Operator', value: req.admin.name, inline: true },
                    ...(m.action === 'timeout' ? [{ name: 'Duration', value: `${Math.round(m.durationMs / 60000)} min`, inline: true }] : []),
                    { name: 'Reason', value: m.reason || 'No reason provided' }
                )
                .setTimestamp();
            logChannel.send({ embeds: [embed] }).catch(() => null);
        }
        ok(res, { action: m.action, userId: m.userId, done: true });
    });

    // ---------- confession bans ----------
    r.post('/guilds/:guildId/confession/bans', async (req, res) => {
        const userId = v.snowflake(req.body?.userId, 'userId');
        const reason = v.string(req.body?.reason ?? 'Banned via dashboard', 'reason', { max: 300 }) || 'Banned via dashboard';
        await store.setConfessionBan(req.guild.id, userId, reason);
        audit(actor(req), 'CONFESSION_BAN', `${req.guild.name}: ${userId}`);
        ok(res, await store.getGuildConfig(req.guild.id));
    });

    r.delete('/guilds/:guildId/confession/bans/:userId', async (req, res) => {
        const userId = v.snowflake(req.params.userId, 'userId');
        await store.setConfessionBan(req.guild.id, userId, null);
        audit(actor(req), 'CONFESSION_UNBAN', `${req.guild.name}: ${userId}`);
        ok(res, await store.getGuildConfig(req.guild.id));
    });

    return r;
};

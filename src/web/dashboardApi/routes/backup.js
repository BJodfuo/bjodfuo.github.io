// ============================================================
// CONFIG BACKUP: EXPORT / IMPORT
// ============================================================
// GET  /backup?guilds=all|<id,id>        → backup JSON (download)
// POST /backup/import                    { backup, dryRun = true, sections? }
//
// Backup format (version 1):
// {
//   format: "adonis-dashboard-backup", version: 1, exportedAt, exportedBy,
//   ai:       { globalActive, model, rules|null },
//   presence: { status, activityType, text, url } | null,
//   guilds:   { "<guildId>": { name, config: {...}, shop: { "<roleId>": <price> } } }
// }
//
// Import is MERGE-only: it sets the values present in the file and never
// deletes anything (e.g. shop roles missing from the file are kept).
// Every value goes through the same validators as the normal UI, and a
// dry run returns the planned changes without writing.
// ============================================================

const express = require('express');
const { ok, v, bad } = require('../lib/http');
const { audit } = require('../lib/logBuffer');
const store = require('../services/store');
const runtime = require('../services/botRuntime');
const discord = require('../services/discord');
const validate = require('../services/validators');

const FORMAT = 'adonis-dashboard-backup';
const MAX_GUILDS = 100;
const SECTIONS = ['ai', 'rules', 'presence', 'guilds'];

module.exports = function backupRoutes(client) {
    const r = express.Router();
    const actor = (req) => `${req.admin.name} (${req.admin.id})`;

    r.get('/backup', async (req, res) => {
        discord.requireReady(client);
        const wanted = String(req.query.guilds || 'all');
        const ids = wanted === 'all'
            ? [...client.guilds.cache.keys()]
            : wanted.split(',').map(id => v.snowflake(id, 'guilds'));
        if (ids.length > MAX_GUILDS) throw bad(`At most ${MAX_GUILDS} servers per backup.`);

        const settings = await store.getSettings();
        const rules = await store.getRules();
        const guilds = {};
        for (const id of ids) {
            const guild = discord.getGuild(client, id);
            const [cfg, shop] = await Promise.all([store.getGuildConfig(id), store.getShop(id)]);
            guilds[id] = {
                name: guild.name,
                config: {
                    aiAutoReply: cfg.aiAutoReply,
                    autoReviewInstructions: cfg.autoReviewInstructions,
                    autoReviewLogChannel: cfg.autoReviewLogChannel,
                    aiModerationLogChannel: cfg.aiModerationLogChannel,
                    applicationQuestions: cfg.applicationQuestions,
                    counting: cfg.counting ? { channelId: cfg.counting.channelId, allowMath: cfg.counting.allowMath } : null,
                    oneWordStory: cfg.oneWordStory
                },
                shop: Object.fromEntries(Object.entries(shop).map(([roleId, e]) => [roleId, Number(e?.price) || 0]))
            };
        }

        const backup = {
            format: FORMAT,
            version: 1,
            exportedAt: new Date().toISOString(),
            exportedBy: req.admin.name,
            ai: {
                globalActive: client.aiAutomationActive !== false,
                model: settings.geminiModel || '',
                rules: rules.source === 'dashboard' ? rules.rules : null
            },
            presence: settings.presence || null,
            guilds
        };
        audit(actor(req), 'BACKUP_EXPORT', `${ids.length} guild(s)`);
        res.setHeader('Cache-Control', 'no-store');
        ok(res, backup);
    });

    r.post('/backup/import', async (req, res) => {
        discord.requireReady(client);
        const body = v.plainObject(req.body, 'Body');
        const backup = v.plainObject(body.backup, 'backup');
        if (backup.format !== FORMAT || backup.version !== 1) throw bad(`Not an ${FORMAT} v1 file.`);
        const dryRun = body.dryRun !== false;
        let sections = SECTIONS;
        if (body.sections !== undefined) {
            if (!Array.isArray(body.sections)) throw bad('sections must be an array.');
            sections = body.sections.map(s => v.oneOf(s, 'sections[]', SECTIONS));
        }

        const plan = [];     // { section, target, summary, apply: async fn }
        const skipped = [];  // { section, target, reason }
        const tryPlan = (section, target, fn) => {
            try {
                fn();
            } catch (err) {
                skipped.push({ section, target, reason: err.message });
            }
        };

        // ---- AI switches ----
        if (sections.includes('ai') && backup.ai) {
            tryPlan('ai', 'settings', () => {
                const s = validate.aiSettings({ globalActive: backup.ai.globalActive, model: backup.ai.model ?? '' });
                plan.push({
                    section: 'ai', target: 'settings', summary: `AI ${s.globalActive ? 'on' : 'off'}, model "${s.model || 'default'}"`,
                    apply: async () => {
                        client.aiAutomationActive = s.globalActive;
                        runtime.applyModel(s.model);
                        await store.saveSettings({ aiAutomationActive: s.globalActive, geminiModel: s.model || null }, actor(req));
                    }
                });
            });
        }

        // ---- AI rules ----
        if (sections.includes('rules') && backup.ai?.rules) {
            tryPlan('rules', 'adonis_rules', () => {
                const rules = validate.aiRules(backup.ai.rules);
                plan.push({ section: 'rules', target: 'adonis_rules', summary: `Replace personality rules (${Object.keys(rules).length} top-level keys)`, apply: () => store.saveRules(rules, actor(req)) });
            });
        }

        // ---- presence ----
        if (sections.includes('presence') && backup.presence) {
            tryPlan('presence', 'bot', () => {
                const p = validate.presence(backup.presence);
                plan.push({
                    section: 'presence', target: 'bot', summary: `${p.status} / ${p.activityType} "${p.text}"`,
                    apply: async () => {
                        runtime.applyPresence(client, p);
                        await store.saveSettings({ presence: p }, actor(req));
                    }
                });
            });
        }

        // ---- guilds ----
        if (sections.includes('guilds') && backup.guilds) {
            v.plainObject(backup.guilds, 'backup.guilds');
            const entries = Object.entries(backup.guilds);
            if (entries.length > MAX_GUILDS) throw bad(`At most ${MAX_GUILDS} servers per import.`);

            for (const [guildId, g] of entries) {
                let guild;
                try {
                    guild = discord.getGuild(client, v.snowflake(guildId, 'guildId'));
                } catch (err) {
                    skipped.push({ section: 'guilds', target: guildId, reason: err.message });
                    continue;
                }
                const label = `${guild.name} (${guild.id})`;

                if (g?.config) {
                    tryPlan('guilds', `${label} config`, () => {
                        const cfg = { ...g.config };
                        if (cfg.counting === null) delete cfg.counting;
                        if (cfg.oneWordStory === null) delete cfg.oneWordStory;
                        const patch = validate.guildConfigPatch(guild, cfg);
                        plan.push({ section: 'guilds', target: `${label} config`, summary: `Set ${Object.keys(patch).join(', ')}`, apply: () => store.patchGuildConfig(guild.id, patch) });
                    });
                }
                if (g?.shop && typeof g.shop === 'object') {
                    for (const [roleId, price] of Object.entries(g.shop)) {
                        tryPlan('guilds', `${label} shop ${roleId}`, () => {
                            const e = validate.shopEntry(guild, roleId, { price });
                            plan.push({ section: 'guilds', target: `${label} shop`, summary: `${e.displayName} = ${e.price} aura`, apply: () => store.setShopRole(guild.id, e.roleId, e.price, e.displayName) });
                        });
                    }
                }
            }
        }

        const applied = [];
        if (!dryRun) {
            for (const step of plan) {
                try {
                    await step.apply();
                    applied.push({ section: step.section, target: step.target, summary: step.summary });
                } catch (err) {
                    skipped.push({ section: step.section, target: step.target, reason: `Write failed: ${err.message}` });
                }
            }
            audit(actor(req), 'BACKUP_IMPORT', `applied=${applied.length} skipped=${skipped.length}`);
        }

        ok(res, {
            dryRun,
            planned: plan.map(({ section, target, summary }) => ({ section, target, summary })),
            applied,
            skipped
        });
    });

    return r;
};

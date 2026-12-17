// ============================================================
// ANONYMOUS CONFESSION STORE
// ============================================================
// Per-server anonymous confession system, stored in the project's
// DEDICATED Realtime Database (the authorization datastore shared by
// serverConfig.js / applicationStore.js), under `servers/{guildId}/confession`.
//
// NOTE: serverConfig.normalizeConfig() preserves the `confession` object
// so dashboard/config updates never wipe confession data.
//
// Schema: servers/{guildId}/confession
//   {
//     confessionChannel:    <channel id where confessions are posted>,
//     confessionLogChannel: <channel id where staff logs are posted>,
//     counter:              <number — last issued confession number>,
//     messages: {
//       "<number>": {
//         authorId, channelId, messageId, hasImage, createdAt
//       }
//     },
//     updatedAt: <timestamp>
//   }
// ============================================================

const { EmbedBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const fetch = require('node-fetch');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const appName = 'adonisAuthSecondary';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB upload guard
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Discord's default upload limit
const MAX_TEXT_LENGTH = 4000;             // matches embed description limit (4096)
const DEFAULT_CONFESSION_COLOR = 0x9b59b6;

// Shared component IDs so the panel button and modal stay stable across restarts
const CONFESSION_BUTTON_ID = 'adonis_confess_button';
const CONFESSION_MODAL_ID = 'adonis_confess_modal';
const CONFESSION_REPLY_PANEL_ID = 'adonis_confess_reply_panel';

let db = null;

function getDatabaseInstance() {
    if (db) return db;

    try {
        const existingApp = getApps().find(app => app.name === appName);
        let app;
        if (existingApp) {
            app = existingApp;
        } else {
            const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_AUTH;
            if (!rawAccount) {
                console.warn('⚠️ [CONFESSION_STORE]: FIREBASE_SERVICE_ACCOUNT_AUTH is missing. Confessions unavailable.');
                return null;
            }

            let serviceAccount;
            if (typeof rawAccount === 'string') {
                let clean = rawAccount.trim();
                if ((clean.startsWith("'") && clean.endsWith("'")) ||
                    (clean.startsWith('"') && clean.endsWith('"'))) {
                    clean = clean.slice(1, -1);
                }
                serviceAccount = JSON.parse(clean);
            } else {
                serviceAccount = rawAccount;
            }

            if (serviceAccount && serviceAccount.private_key) {
                serviceAccount.private_key = serviceAccount.private_key.split('\\n').join('\n');
            }

            const computedDbUrl = `https://${serviceAccount.project_id}-default-rtdb.firebaseio.com/`;

            app = initializeApp({
                credential: cert(serviceAccount),
                databaseURL: computedDbUrl
            }, appName);
        }

        db = getDatabase(app);
        console.log('✅ [CONFESSION_STORE]: Authorization RTDB initialized for confessions.');
    } catch (err) {
        console.error('❌ [CONFESSION_STORE]: RTDB initialization failed:', err.message);
        db = null;
    }

    return db;
}

// ============================================================
// DATA ACCESS
// ============================================================

/**
 * Fetch the confession settings for a guild.
 * @returns {Promise<{ confessionChannel: string, confessionLogChannel: string, counter: number }>}
 */
async function getConfessionConfig(guildId) {
    const defaults = { confessionChannel: '', confessionLogChannel: '', counter: 0 };
    const storeDb = getDatabaseInstance();
    if (!storeDb) return defaults;

    try {
        const snapshot = await storeDb.ref(`/servers/${guildId}/confession`).once('value');
        const val = snapshot.val() || {};
        return {
            confessionChannel: typeof val.confessionChannel === 'string' ? val.confessionChannel : '',
            confessionLogChannel: typeof val.confessionLogChannel === 'string' ? val.confessionLogChannel : '',
            counter: typeof val.counter === 'number' && Number.isFinite(val.counter) ? val.counter : 0
        };
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to fetch config for guild ${guildId}:`, err.message);
        return defaults;
    }
}

/**
 * Save the confession channels for a guild (and reset the counter + registry).
 */
async function setConfessionChannels(guildId, channelId, logChannelId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await storeDb.ref(`/servers/${guildId}/confession`).set({
            confessionChannel: String(channelId),
            confessionLogChannel: logChannelId ? String(logChannelId) : '',
            counter: 0,
            messages: null,
            updatedAt: Date.now()
        });
        return { success: true };
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to save config for guild ${guildId}:`, err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Atomically reserve the next confession number for a guild (per-server counter).
 */
async function allocateConfessionNumber(guildId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) throw new Error('Authorization RTDB is not available.');

    const ref = storeDb.ref(`/servers/${guildId}/confession/counter`);
    const result = await ref.transaction(current => (typeof current === 'number' && Number.isFinite(current) ? current : 0) + 1);
    return result.snapshot.val();
}

/** Atomically reserve the next reply number for a confession. */
async function allocateConfessionReplyNumber(guildId, number) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) throw new Error('Authorization RTDB is not available.');

    const ref = storeDb.ref(`/servers/${guildId}/confession/messages/${number}/replyCount`);
    const result = await ref.transaction(current =>
        (typeof current === 'number' && Number.isFinite(current) ? current : 0) + 1
    );
    return result.snapshot.val();
}

/**
 * Store the author/channel/message mapping for a posted confession.
 * This is the ONLY place the author identity is kept (for staff logs + edit/delete ownership).
 */
async function registerConfessionMessage(guildId, number, record) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await storeDb.ref(`/servers/${guildId}/confession/messages/${number}`).set({
            number,
            authorId: record.authorId || 'Unknown',
            channelId: record.channelId,
            messageId: record.messageId,
            text: record.text || '',
            imageUrl: record.imageUrl || null,
            imageName: record.imageName || null,
            color: record.color ?? null,
            hasImage: !!record.hasImage,
            createdAt: Date.now()
        });
        await storeDb.ref(`/servers/${guildId}/confession/updatedAt`).set(Date.now());
        return { success: true };
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to register confession #${number}:`, err.message);
        return { success: false, error: err.message };
    }
}

/** Fetch the registry record for a confession number (or null). */
async function getConfessionRecord(guildId, number) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return null;

    try {
        const snapshot = await storeDb.ref(`/servers/${guildId}/confession/messages/${number}`).once('value');
        return snapshot.exists() ? snapshot.val() : null;
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to fetch confession #${number}:`, err.message);
        return null;
    }
}

/** Whether a user is banned from submitting confessions. */
async function isUserBanned(guildId, userId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return false;

    const snapshot = await storeDb.ref(`/servers/${guildId}/confession/bannedUsers`).once('value');
    const bans = snapshot.val() || {};
    return !!bans[userId];
}

/** Ban a user from submitting confessions. */
async function banUser(guildId, userId, reason = 'No reason provided') {
    const storeDb = getDatabaseInstance();
    if (!storeDb) throw new Error('Authorization RTDB is not available.');

    await storeDb.ref(`/servers/${guildId}/confession/bannedUsers/${userId}`).set({
        bannedAt: Date.now(),
        reason,
    });
}

/** Remove a confession ban from a user. */
async function unbanUser(guildId, userId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) throw new Error('Authorization RTDB is not available.');

    await storeDb.ref(`/servers/${guildId}/confession/bannedUsers/${userId}`).remove();
}

/** Find a confession record by its Discord message ID. */
async function findRecordByMessageId(guildId, messageId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return null;

    const snapshot = await storeDb.ref(`/servers/${guildId}/confession/messages`).once('value');
    const records = snapshot.val() || {};
    return Object.values(records).find(record => record.messageId === messageId) || null;
}

/** Patch a confession record (e.g. after an edit changed the image). */
async function updateConfessionRecord(guildId, number, patch) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await storeDb.ref(`/servers/${guildId}/confession/messages/${number}`).update(patch);
        return { success: true };
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to update confession #${number}:`, err.message);
        return { success: false, error: err.message };
    }
}

/** Remove a confession record (after deletion). Numbers stay monotonic — no reuse. */
async function removeConfessionRecord(guildId, number) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        await storeDb.ref(`/servers/${guildId}/confession/messages/${number}`).remove();
        await storeDb.ref(`/servers/${guildId}/confession/updatedAt`).set(Date.now());
        return { success: true };
    } catch (err) {
        console.error(`❌ [CONFESSION_STORE]: Failed to remove confession #${number}:`, err.message);
        return { success: false, error: err.message };
    }
}

// ============================================================
// DISCORD HELPERS
// ============================================================

/** Wrap text in spoilers (neutralizing any nested || so it cannot be un-hidden). */
function spoilerize(text) {
    return `||${String(text).replace(/\|\|/g, '|\u200b|')}||`;
}

/** Whether an attachment is a usable image. */
function isImageAttachment(attachment) {
    if (!attachment) return false;
    if (attachment.contentType && attachment.contentType.startsWith('image/')) return true;
    return /\.(png|jpe?g|gif|webp)$/i.test(attachment.name || '');
}

/** Returns an error string for a bad attachment, or null if it is fine. */
function validateImageAttachment(attachment) {
    if (!attachment) return null;
    if (!isImageAttachment(attachment)) {
        return 'The attachment must be an image (png, jpg, gif or webp).';
    }
    if ((attachment.size || 0) > MAX_IMAGE_BYTES) {
        return 'The image must be smaller than 10MB.';
    }
    return null;
}

/** Download an image so Discord receives real file bytes instead of a remote URL. */
async function downloadImageAttachment(attachment, fallbackName = 'confession.png') {
    if (!attachment?.url) throw new Error('The image URL is missing.');

    const response = await fetch(attachment.url, { timeout: 15000 });
    if (!response.ok) throw new Error(`The image could not be downloaded (${response.status}).`);

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.startsWith('image/')) throw new Error('The URL did not return an image.');

    const buffer = await response.buffer();
    if (buffer.length > MAX_IMAGE_BYTES) throw new Error('The image must be smaller than 10MB.');

    const extension = contentType.split('/')[1]?.split(';')[0] || 'png';
    const suppliedName = attachment.name || fallbackName;
    const baseName = suppliedName.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
    const name = /\.[a-z0-9]+$/i.test(baseName) ? baseName : `${baseName}.${extension}`;
    return { buffer, name };
}

/** Download any supported media so Discord receives real file bytes. */
async function downloadFileAttachment(attachment, fallbackName = 'confession-file') {
    if (!attachment?.url) throw new Error('The file URL is missing.');

    const response = await fetch(attachment.url, { timeout: 15000 });
    if (!response.ok) throw new Error(`The file could not be downloaded (${response.status}).`);

    const buffer = await response.buffer();
    if (buffer.length > MAX_FILE_BYTES) throw new Error('Each file must be smaller than 25MB.');

    const suppliedName = attachment.name || fallbackName;
    const name = suppliedName.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_');
    return { buffer, name, contentType: response.headers.get('content-type') || attachment.contentType || '' };
}

/** Public-facing confession embed — contains NO author identity. */
function normalizeConfessionColor(value) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
        return value;
    }

    if (typeof value !== 'string') return null;
    const hex = value.trim().replace(/^#|^0x/i, '');
    return /^[0-9a-f]{6}$/i.test(hex) ? parseInt(hex, 16) : null;
}

function buildConfessionEmbed(number, text, imageUrl, color) {
    const embed = new EmbedBuilder()
        .setAuthor({ name: `Anonymous Confession #${number}` })
        .setColor(normalizeConfessionColor(color) ?? DEFAULT_CONFESSION_COLOR)
        .setDescription(text || '*📷 Image-only confession*')
        .setTimestamp();
    if (typeof imageUrl === 'string' && imageUrl) embed.setImage(imageUrl);
    return embed;
}

async function getMe(guild) {
    return guild.members.me
        || await guild.members.fetch({ user: guild.client.user.id }).catch(() => null);
}

/** Whether the bot can actually post embeds in the given channel. */
async function canBotPostIn(channel) {
    if (!channel || !channel.isTextBased()) return false;
    const me = await getMe(channel.guild);
    if (!me) return false;
    return channel.permissionsFor(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks
    ]) || false;
}

/**
 * Post a confession to the configured confession channel and register it.
 * @param {object} params { number, text, authorId, imageAttachment? }
 * @returns {Promise<{ success: boolean, message?: object, imageUrl?: string|null, error?: string }>}
 */
async function postConfession(client, guild, { number, text, authorId, imageAttachment, attachments = [], color }) {
    const config = await getConfessionConfig(guild.id);
    if (!config.confessionChannel) {
        return { success: false, error: 'Confessions are not set up on this server yet. An admin must run `a!initconfession` first.' };
    }

    const channel = await guild.channels.fetch(config.confessionChannel).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        return { success: false, error: 'The configured confession channel no longer exists. An admin must re-run `a!initconfession`.' };
    }
    if (!(await canBotPostIn(channel))) {
        return { success: false, error: `I am missing permissions (View Channel / Send Messages / Embed Links) in <#${channel.id}>.` };
    }

    const normalizedColor = normalizeConfessionColor(color) ?? DEFAULT_CONFESSION_COLOR;
    const embed = buildConfessionEmbed(number, text, null, normalizedColor);
    const replyRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(CONFESSION_BUTTON_ID)
            .setLabel('Confess')
            .setEmoji('🕊️')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(`confess_reply_btn_${number}`)
            .setLabel('Reply Anonymously')
            .setEmoji('💬')
            .setStyle(ButtonStyle.Secondary)
    );
    const payload = { embeds: [embed], components: [replyRow] };

    const sourceAttachments = attachments.length ? attachments : (imageAttachment ? [imageAttachment] : []);
    const mediaFiles = [];
    for (const attachment of sourceAttachments) {
        try {
            mediaFiles.push(await downloadFileAttachment(attachment, `confession-${number}-file`));
        } catch (err) {
            return { success: false, error: `Failed to capture media: ${err.message}` };
        }
    }
    const firstImage = mediaFiles.find(file => file.contentType.startsWith('image/'));
    if (firstImage) embed.setImage(`attachment://${firstImage.name}`);
    if (mediaFiles.length) {
        payload.files = mediaFiles.map(file => new AttachmentBuilder(file.buffer, { name: file.name }));
    }

        const message = await channel.send(payload).catch(() => null);

    if (!message) {
        return { success: false, error: 'Failed to post the confession message. Check my permissions in the confession channel.' };
    }

    await registerConfessionMessage(guild.id, number, {
        authorId,
        channelId: channel.id,
        messageId: message.id,
        text,
        imageUrl: firstImage ? sourceAttachments[mediaFiles.indexOf(firstImage)].url : null,
        imageName: firstImage ? firstImage.name : null,
        attachments: mediaFiles.map(file => ({ name: file.name, contentType: file.contentType })),
        color: normalizedColor,
        hasImage: !!imageAttachment
    });

    return {
        success: true,
        message,
        channelId: channel.id,
        messageId: message.id,
        imageUrl: firstImage ? sourceAttachments[mediaFiles.indexOf(firstImage)].url : null,
        imageName: firstImage ? firstImage.name : null,
        attachments: sourceAttachments
    };
}

/**
 * Send the private staff log for a confession (author identity spoilered).
 * @param {object} params { number, text, authorId, imageUrl? }
 */
async function sendConfessionLog(client, guild, { number, text, authorId, imageUrl, imageName, attachments = [] }) {
    try {
        const config = await getConfessionConfig(guild.id);
        if (!config.confessionLogChannel) {
            return { success: false, error: 'No log channel configured.' };
        }

        const channel = await guild.channels.fetch(config.confessionLogChannel).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return { success: false, error: 'Log channel missing.' };
        }
        if (!(await canBotPostIn(channel))) {
            return { success: false, error: 'Missing permissions in log channel.' };
        }

        const embed = new EmbedBuilder()
            .setTitle(`🕵️ Confession Log — #${number}`)
            .setColor(0x2b2d31)
            .setDescription(`**Content:**\n${spoilerize(text || '📷 Image-only confession')}`)
            .addFields(
                {
                    name: '👤 Submitted by',
                    value: `${spoilerize(`<@${authorId}>`)}\n${spoilerize(`ID: ${authorId}`)}`,
                    inline: true
                },
                {
                    name: '🕒 Submitted at',
                    value: `<t:${Math.floor(Date.now() / 1000)}:f>`,
                    inline: true
                }
            )
            .setTimestamp();

        const logAttachments = attachments.length ? attachments : (imageUrl ? [{ url: imageUrl, name: imageName }] : []);
        const mediaFiles = [];
        for (const attachment of logAttachments) {
            try {
                mediaFiles.push(await downloadFileAttachment(attachment, `confession-${number}-file`));
            } catch (err) {
                return { success: false, error: `Failed to capture the log image: ${err.message}` };
            }
        }
        const firstImage = mediaFiles.find(file => file.contentType.startsWith('image/'));
        if (firstImage) embed.setImage(`attachment://${firstImage.name}`);

        const payload = { embeds: [embed] };
        if (mediaFiles.length) {
            payload.files = mediaFiles.map(file => new AttachmentBuilder(file.buffer, { name: file.name }));
        }
        await channel.send(payload);
        return { success: true };
    } catch (err) {
        console.error('❌ [CONFESSION_STORE]: Failed to send confession log:', err.message);
        return { success: false, error: err.message };
    }
}

/** Post an anonymous reply in an existing Discord thread. */
async function postConfessionReply(thread, { text, color, attachments = [], authorName = '👤 Anonymous Reply', number = 'Reply' }) {
    const mediaFiles = [];
    for (const attachment of attachments) {
        mediaFiles.push(await downloadFileAttachment(attachment, 'confession-reply-file'));
    }

    const firstImage = mediaFiles.find(file => file.contentType.startsWith('image/'));
    const embed = buildConfessionEmbed(
        number,
        text,
        firstImage ? `attachment://${firstImage.name}` : null,
        color,
    ).setAuthor({ name: authorName });

    return thread.send({
        embeds: [embed],
        ...(mediaFiles.length
            ? { files: mediaFiles.map(file => new AttachmentBuilder(file.buffer, { name: file.name })) }
            : {}),
    });
}

module.exports = {
    MAX_TEXT_LENGTH,
    normalizeConfessionColor,
    CONFESSION_BUTTON_ID,
    CONFESSION_MODAL_ID,
    CONFESSION_REPLY_PANEL_ID,
    getConfessionConfig,
    setConfessionChannels,
    allocateConfessionNumber,
    allocateConfessionReplyNumber,
    registerConfessionMessage,
    getConfessionRecord,
    isUserBanned,
    banUser,
    unbanUser,
    findRecordByMessageId,
    updateConfessionRecord,
    removeConfessionRecord,
    spoilerize,
    isImageAttachment,
    validateImageAttachment,
    downloadImageAttachment,
    downloadFileAttachment,
    buildConfessionEmbed,
    canBotPostIn,
    postConfession,
    sendConfessionLog,
    postConfessionReply
};

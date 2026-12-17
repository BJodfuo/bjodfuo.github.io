// ============================================================
// AI APPLICANT REVIEW ENGINE
// ============================================================
// Uses Gemini (flash-lite) to review a Discord application's
// questions + answers against a server's stored Firestore
// review instructions, returning a decision of:
//   ACCEPT | IGNORE | DECLINE
//
// Safety rules:
//  - If instructions are empty/missing/erased -> NO-OP (return null).
//  - If instructions exceed 1024 chars -> treat as invalid, NO-OP.
//  - If Gemini fails / errors / malformed output -> fall back to IGNORE.
//  - If autoReviewLogChannel is set, log the decision to that channel.
// ============================================================

const { GoogleGenAI } = require('@google/genai');
const serverConfig = require('./serverConfig');

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const VALID_DECISIONS = ['ACCEPT', 'IGNORE', 'DECLINE'];

/**
 * Validate that the instructions are within the allowed length.
 */
function validateInstructions(instructions) {
    return typeof instructions === 'string' && instructions.trim().length > 0
        ? instructions.trim()
        : null;
}

/**
 * Ask Gemini to review an application payload.
 * @param {object} params
 * @param {string} params.instructions - server AI review instructions
 * @param {string} params.applicantLabel - e.g. "User#1234 (id)"
 * @param {Array<{question: string, answer: string}>} params.qa - questions & answers
 * @returns {Promise<{decision: string, reason: string}>}
 */
async function runGeminiReview({ instructions, applicantLabel, qa }) {
    const qaText = Array.isArray(qa) && qa.length > 0
        ? qa.map((item, i) => `Q${i + 1}: ${item.question}\nA${i + 1}: ${item.answer}`).join('\n\n')
        : '(No application answers were provided.)';

    const prompt =
`You are an automated Discord server application reviewer. Review the applicant's answers against the server's review criteria and decide whether to ACCEPT, IGNORE, or DECLINE the application.

SERVER REVIEW INSTRUCTIONS (CRITERIA):
${instructions}

APPLICANT:
${applicantLabel}

APPLICATION RESPONSES:
${qaText}

Respond with ONLY a single line in this exact format:
DECISION: <ACCEPT|IGNORE|DECLINE>
REASON: <one-to-two sentence concise explanation>`;

    const response = await ai.models.generateContent({
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
            temperature: 0.2,
            maxOutputTokens: 200,
            thinkingConfig: { thinkingBudget: 0 }
        }
    });

    const text = (response.text || '').trim();

    // Parse decision
    const decisionMatch = text.match(/DECISION:\s*(ACCEPT|IGNORE|DECLINE)/i);
    const reasonMatch = text.match(/REASON:\s*(.+)/i);

    const decision = decisionMatch ? decisionMatch[1].toUpperCase() : null;
    const reason = reasonMatch ? reasonMatch[1].trim() : 'No reason provided.';

    if (!decision || !VALID_DECISIONS.includes(decision)) {
        throw new Error('Malformed AI output; missing valid DECISION.');
    }

    return { decision, reason };
}

/**
 * Post a decision log embed to the server's configured log channel.
 * @param {object} client - Discord client
 * @param {string} guildId - guild id
 * @param {object} result - { decision, reason }
 * @param {object} applicantMeta - { tag, id }
 */
async function logDecision(client, guildId, result, applicantMeta) {
    if (!client || !client.channels) return;
    try {
        const config = await serverConfig.getServerConfig(guildId);
        const logChannelId = config.autoReviewLogChannel;
        if (!logChannelId) return;

        const channel = await client.channels.fetch(logChannelId).catch(() => null);
        if (!channel || !channel.isTextBased()) return;

        const { EmbedBuilder } = require('discord.js');

        const colorMap = {
            ACCEPT: 0x2ecc71,
            IGNORE: 0x95a5a6,
            DECLINE: 0xe74c3c
        };

        const embed = new EmbedBuilder()
            .setTitle('🤖 AI Application Review Decision')
            .setColor(colorMap[result.decision] || 0x5865f2)
            .addFields(
                { name: 'Applicant', value: `${applicantMeta.tag || 'Unknown'} (${applicantMeta.id || 'N/A'})`, inline: false },
                { name: 'Decision', value: `**${result.decision}**`, inline: true },
                { name: 'Reasoning', value: result.reason || 'No reasoning provided.', inline: false }
            )
            .setTimestamp();

        await channel.send({ embeds: [embed] });
    } catch (err) {
        console.error(`❌ [AUTO-REVIEW LOG]: Failed to post decision log for guild ${guildId}:`, err.message);
    }
}

/**
 * Main entry point. Reviews an application payload.
 * @param {object} client - Discord client
 * @param {object} payload
 * @param {string} payload.guildId - the guild where the application applies
 * @param {string} [payload.applicantId]
 * @param {string} [payload.applicantTag]
 * @param {Array} [payload.qa] - [{ question, answer }]
 * @returns {Promise<{decision: string|null, reason: string, reviewed: boolean}>}
 */
async function reviewApplication(client, payload) {
    const { guildId, applicantId, applicantTag, qa } = payload || {};
    if (!guildId) {
        return { decision: null, reason: 'No guildId provided.', reviewed: false };
    }

    // 1. Fetch the server's Firestore config
    const config = await serverConfig.getServerConfig(guildId);

    // 2. Short-circuit: empty/erased instructions -> NO-OP
    const instructions = validateInstructions(config.autoReviewInstructions);
    if (!instructions) {
        return {
            decision: null,
            reason: 'No review instructions configured; skipping automated review.',
            reviewed: false
        };
    }

    // 3. Validate instructions length (defensive; service already enforces it)
    if (instructions.length > serverConfig.MAX_INSTRUCTIONS_LENGTH) {
        console.warn(`⚠️ [AUTO-REVIEW]: Instructions for guild ${guildId} exceed max length; skipping.`);
        return { decision: null, reason: 'Instructions exceed max length.', reviewed: false };
    }

    const applicantMeta = {
        id: applicantId || 'N/A',
        tag: applicantTag || 'Unknown Applicant'
    };

    // 4. Run the AI review with IGNORE fallback on any error/malformed output
    let result;
    try {
        result = await runGeminiReview({
            instructions,
            applicantLabel: `${applicantMeta.tag} (${applicantMeta.id})`,
            qa
        });
    } catch (err) {
        console.error(`❌ [AUTO-REVIEW]: Gemini review failed for guild ${guildId}:`, err.message);
        result = { decision: 'IGNORE', reason: 'AI review error; safely defaulted to IGNORE.' };
    }

    // 5. Log the decision if a log channel is configured
    await logDecision(client, guildId, result, applicantMeta);

    return { decision: result.decision, reason: result.reason, reviewed: true };
}

module.exports = {
    reviewApplication,
    runGeminiReview,
    validateInstructions,
    VALID_DECISIONS
};

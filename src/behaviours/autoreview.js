// ============================================================
// AUTO SERVER REVIEW BEHAVIOUR
// ============================================================
// Exposes `client.reviewApplication(payload)` so the AI review
// engine can be triggered whenever an application payload is
// received by the bot (via any application-trigger event,
// custom webhook, or manual dashboard/manual trigger).
//
// NOTE: Discord's built-in "Discord Application" join flow is not
// exposed through the public bot gateway. This service provides
// the reusable trigger hook + optional guildMemberAdd fallback.
// ============================================================

const { reviewApplication } = require('../services/applicationReview');

module.exports = (client) => {
    console.log('🤖 Auto Server Review engine hooked into memory framework.');

    // Expose the review entry point on the client for use anywhere.
    client.reviewApplication = (payload) => reviewApplication(client, payload);

    // Optional fallback: if a guildMemberAdd carries application
    // context (e.g., a custom payload on the member), attempt a review.
    client.on('guildMemberAdd', async (member) => {
        try {
            // This only does something if the guild has review instructions
            // configured AND the member object carries application answers.
            // Discord's native application flow doesn't provide this via
            // gateway events, so this is a safe no-op otherwise.
            const payload = member.applicationPayload || null;
            if (!payload || !Array.isArray(payload.qa) || payload.qa.length === 0) {
                return; // No application payload available -> no-op
            }

            const result = await reviewApplication(client, {
                guildId: member.guild?.id,
                applicantId: member.user?.id,
                applicantTag: member.user?.tag || member.user?.username,
                qa: payload.qa
            });

            if (result.reviewed && result.decision === 'DECLINE') {
                try {
                    await member.send('❌ Your application to join this server was declined by the automated review system.');
                } catch (dmErr) {
                    // Ignore if DMs are locked
                }
                await member.kick('Automated AI Review: Application declined.').catch(() => null);
            }
        } catch (err) {
            console.error('❌ [AUTO-REVIEW]: Error in guildMemberAdd fallback handler:', err.message);
        }
    });
};

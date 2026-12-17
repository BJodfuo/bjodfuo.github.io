const { AttachmentBuilder, PermissionFlagsBits } = require('discord.js');

const authorizedUserIds = new Set([
    '1356328346082082876',
    '1080873109978103848'
]);

module.exports = {
    name: 'say',
    description: "Repeats a message and its attached assets anonymously into the current channel environment.",
    category: 'utility',
    options: [
        {
            name: 'message',
            description: 'The explicit text message context payload to replicate.',
            type: 3, // STRING Type
            required: false
        },
        {
            name: 'attachment',
            description: 'Attach an image, video, audio track, or file asset to mirror anonymously.',
            type: 11, // ATTACHMENT Type
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
        const channel = context.channel;
        const member = context.member;
        const userId = context.user?.id || context.author?.id;

        if (!authorizedUserIds.has(userId)) {
            const denial = 'You are unauthorised to use this command.';
            if (isSlash) {
                await context.reply({ content: denial, ephemeral: false });
            } else {
                await channel.send(denial);
            }
            return;
        }

        let textPayload = '';
        const filesToMirror = [];
        let rawAttachmentData = null;

        // 1. Route extraction targets based on runtime platform
        if (isSlash) {
            textPayload = context.options.getString('message') || '';
            rawAttachmentData = context.options.getAttachment('attachment');
        } else {
            textPayload = args.join(' ');
            if (context.attachments && context.attachments.size > 0) {
                rawAttachmentData = context.attachments.first();
            }
        }

        // Structural validation guard: Don't execute if everything is empty
        if ((!textPayload || textPayload.trim().length === 0) && !rawAttachmentData) return;

        try {
            if (isSlash) {
                // Stealth slash execution layer sequence
                await context.reply({ content: '⚙️ Dispatching...', ephemeral: true });
            } else {
                // Instantly erase trigger tracking message for standard prefix execution
                if (typeof context.delete === 'function') {
                    await context.delete().catch(() => null);
                }
            }

            // 2. Dynamic Permission Evaluation Shield
            // Default setup: Allow standard individual user tags, block mass broadcasts
            const allowedMentionsConfig = {
                parse: ['users'],
                roles: [],
                repliedUser: false
            };

            // If we are in a server channel, dynamically evaluate the invoking user's permissions
            if (member && channel) {
                // Check if the user has the explicit server permission to use @everyone and @here
                const canMentionEveryone = channel.permissionsFor(member).has(PermissionFlagsBits.MentionEveryone);

                if (canMentionEveryone) {
                    // Elevate access: Allow this specific payload to parse everyone, here, and role pings
                    allowedMentionsConfig.parse.push('everyone', 'roles');
                }
            } else if (!context.guild) {
                // If this is a DM environment, pings are naturally isolated, so we can allow all formats
                allowedMentionsConfig.parse.push('everyone', 'roles');
            }

            // 3. Safely capture CDN file arrays down into a local buffer stream to prevent 0-byte errors
            if (rawAttachmentData) {
                const downloadResponse = await fetch(rawAttachmentData.url);
                if (downloadResponse.ok) {
                    const arrayBuffer = await downloadResponse.arrayBuffer();
                    const fileBuffer = Buffer.from(arrayBuffer);

                    // Re-instantiate the asset using the secure raw memory buffer
                    filesToMirror.push(new AttachmentBuilder(fileBuffer, { name: rawAttachmentData.name }));
                } else {
                    console.error('⚠️ Discord CDN Attachment download stream aborted unexpectedly.');
                }
            }

            // 4. Drop the payload directly down with dynamically authorized permission tags
            await channel.send({
                content: textPayload || undefined,
                files: filesToMirror,
                allowedMentions: allowedMentionsConfig
            });

            // Clean up the slash command notification layout if applicable
            if (isSlash) {
                await context.deleteReply().catch(() => null);
            }

        } catch (error) {
            console.error('Error executing discrete say module footprint:', error);
            // If something goes wrong in slash mode, update the ephemeral reply so the interaction doesn't hang
            if (isSlash) {
                await context.editReply({ content: '❌ System Failure: Could not replicate asset attachments.' }).catch(() => null);
            }
        }
    }
};
const { EmbedBuilder } = require('discord.js');
const applicationStore = require('../../services/applicationStore');
const { reviewApplication } = require('../../services/applicationReview');

module.exports = {
    name: 'applications',
    description: 'List and AI-review stored community applications (authorization datastore).',
    category: 'utility',
    canBeUsedExternally: true,
    options: [
        {
            name: 'list',
            description: 'List stored applications for this server.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'status',
                    description: 'Filter by status: pending, accepted, declined, ignored.',
                    type: 3, // STRING
                    required: false
                }
            ]
        },
        {
            name: 'review',
            description: 'Run AI review on a stored application by ID.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'id',
                    description: 'The application ID to review.',
                    type: 3, // STRING
                    required: true
                }
            ]
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const executorId = isSlash ? context.user.id : context.author.id;
        const guild = context.guild;

        const allowedAdmins = ['1080873109978103848', '1356328346082082876'];

        // Parse subcommand
        let action = '';
        let typeValue = '';
        if (isSlash) {
            action = context.options.getSubcommand();
            typeValue = action === 'list'
                ? (context.options.getString('status') || '')
                : (context.options.getString('id') || '');
        } else {
            action = args[0]?.toLowerCase();
            typeValue = args[1] || '';
        }

        if (!action || (action !== 'list' && action !== 'review')) {
            const usageEmbed = new EmbedBuilder()
                .setTitle('⚠️ Applications Module')
                .setColor(0xffaa00)
                .setDescription('Usage:')
                .addFields(
                    { name: 'List', value: '`/applications list [status]`', inline: false },
                    { name: 'Review', value: '`/applications review <id>`', inline: false }
                );
            return isSlash ? context.reply({ embeds: [usageEmbed], ephemeral: true }) : context.reply({ embeds: [usageEmbed] });
        }

        // Admin guard
        if (!allowedAdmins.includes(executorId)) {
            const denied = '⛔ **Access Denied:** You do not have permission to manage applications.';
            return isSlash ? context.reply({ content: denied, ephemeral: true }) : context.reply(denied);
        }

        const guildId = guild ? guild.id : (context.guildId || null);
        if (!guildId && action === 'list') {
            return context.reply({ content: '❌ Run this inside a server to list applications.', ephemeral: true });
        }

        // Zero-supply fallback if no guild context (web terminal)
        const effectiveGuildId = guildId || executorId;

        try {
            // ========== LIST ==========
            if (action === 'list') {
                if (isSlash) await context.deferReply();

                const result = await applicationStore.listApplications(effectiveGuildId, typeValue || undefined);
                if (!result.success) {
                    return isSlash ? context.editReply(`❌ ${result.error}`) : context.reply(`❌ ${result.error}`);
                }

                const apps = result.applications || [];
                if (apps.length === 0) {
                    const msg = `📭 No applications found${typeValue ? ` with status \`${typeValue}\`` : ''} for this server.`;
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const embed = new EmbedBuilder()
                    .setTitle(`📋 Applications for ${guild ? guild.name : 'Server'}`)
                    .setColor(0x5865f2)
                    .setDescription(`${apps.length} application(s) found.`)
                    .setTimestamp();

                apps.slice(0, 10).forEach(app => {
                    const statusEmoji = app.status === 'accepted' ? '✅' : app.status === 'declined' ? '❌' : app.status === 'ignored' ? '⏭️' : '⏳';
                    embed.addFields({
                        name: `${statusEmoji} ${app.applicantTag || 'Unknown'} (${app.id})`,
                        value: `**Status:** ${app.status}\n**ID:** \`${app.id}\`\n**Submitted:** <t:${Math.floor((app.createdAt || Date.now()) / 1000)}:R>`,
                        inline: false
                    });
                });

                if (apps.length > 10) {
                    embed.setFooter({ text: `Showing 10 of ${apps.length}. Use /applications review <id> for details.` });
                }

                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // ========== REVIEW ==========
            if (action === 'review') {
                if (!typeValue) {
                    return context.reply({ content: '❌ You must provide an application ID to review.', ephemeral: true });
                }

                if (isSlash) await context.deferReply();

                const fetched = await applicationStore.getApplication(effectiveGuildId, typeValue);
                if (!fetched.success) {
                    const msg = `❌ ${fetched.error} (ID: \`${typeValue}\`)`;
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const app = fetched.application;

                const result = await reviewApplication(client, {
                    guildId: effectiveGuildId,
                    applicantId: app.applicantId,
                    applicantTag: app.applicantTag,
                    qa: app.qa
                });

                // Persist decision
                let statusLine = '';
                if (result.decision) {
                    const statusMap = { ACCEPT: 'accepted', DECLINE: 'declined', IGNORE: 'ignored' };
                    const newStatus = statusMap[result.decision] || 'pending';
                    await applicationStore.setApplicationStatus(effectiveGuildId, typeValue, newStatus, result.reason);
                    statusLine = `**New Status:** ${newStatus}`;
                }

                const colorMap = { ACCEPT: 0x2ecc71, DECLINE: 0xe74c3c, IGNORE: 0x95a5a6 };
                const embed = new EmbedBuilder()
                    .setTitle('🤖 AI Application Review')
                    .setColor(colorMap[result.decision] || 0x5865f2)
                    .addFields(
                        { name: 'Applicant', value: `${app.applicantTag || 'Unknown'} (${app.applicantId || 'N/A'})`, inline: false },
                        { name: 'Decision', value: `**${result.decision || 'N/A'}**`, inline: true },
                        { name: 'Reason', value: result.reason || 'No reasoning provided.', inline: false }
                    );

                if (statusLine) embed.addFields({ name: 'Status', value: statusLine, inline: true });

                embed.setTimestamp();

                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }
        } catch (err) {
            console.error('❌ [APPLICATIONS CMD ERROR]:', err);
            const errMsg = '❌ System encountered an error processing applications.';
            return isSlash ? context.editReply(errMsg) : context.reply(errMsg);
        }
    }
};

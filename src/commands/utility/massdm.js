const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'massdm',
    description: 'Triggers a mass DM announcement to all human members in the server.',
    category: 'utility',
    options: [
        {
            name: 'message',
            description: 'The content or announcement message to send to everyone.',
            type: 3, // STRING Type
            required: true
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;
        const executor = isSlash ? context.user : context.author;

        const executorMember = await guild.members.fetch(executor.id);
        if (!executorMember.permissions.has(PermissionFlagsBits.Administrator)) {
            return context.reply({ content: '❌ Invalid Permissions: You require `Administrator` privileges.', ephemeral: true });
        }

        let announcementText;

        if (isSlash) {
            announcementText = context.options.getString('message');
        } else {
            announcementText = args.join(' ');
        }

        if (!announcementText || announcementText.trim().length === 0) {
            return context.reply({ content: '❌ Parameter Error: Please provide the message content for the mass DM.', ephemeral: true });
        }

        try {
            if (isSlash) await context.deferReply({ ephemeral: true });

            await guild.members.fetch();
            const targetMembers = guild.members.cache.filter(m => !m.user.bot);

            let sentCount = 0;
            let failedCount = 0;

            const initialMsg = `🔄 Starting mass DM sequence to ${targetMembers.size} member(s)...`;
            if (isSlash) await context.editReply({ content: initialMsg }); else await context.reply({ content: initialMsg });

            // Construct the formatted DM payload with server context
            const dmPayload = `**Announcement from ${guild.name}:**\n${announcementText}`;

            for (const [id, target] of targetMembers) {
                try {
                    await target.send(dmPayload);
                    sentCount++;
                } catch (dmError) {
                    failedCount++;
                }

                // 1 second delay to handle Discord API rate limits safely
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            const successEmbed = new EmbedBuilder()
                .setTitle('⚙️ Mass DM Broadcast Completed')
                .setColor(0x00ff00)
                .addFields(
                    { name: 'Target Server', value: `${guild.name}`, inline: false },
                    { name: 'Successfully Sent', value: `${sentCount}`, inline: true },
                    { name: 'Failed (DMs Closed)', value: `${failedCount}`, inline: true }
                )
                .setFooter({ text: `Initiated by ${executor.tag}` })
                .setTimestamp();

            if (isSlash) {
                await context.editReply({ content: null, embeds: [successEmbed] });
            } else {
                await context.reply({ embeds: [successEmbed] });
            }

        } catch (error) {
            console.error('Error executing mass DM command:', error);
            if (isSlash) await context.editReply({ content: '❌ Action failed during execution.' }); else await context.reply('❌ Action failed during execution.');
        }
    }
};
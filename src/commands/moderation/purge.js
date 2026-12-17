const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'purge',
    description: 'Deletes a specified number of messages from the current channel.',
    category: 'moderation',
    options: [
        {
            name: 'amount',
            description: 'The number of messages to clear (between 1 and 100).',
            type: 4, // INTEGER Type
            required: true
        },
        {
            name: 'target',
            description: 'Filter deletions to only clear messages from a specific user.',
            type: 6, // USER Type
            required: false
        }
    ],
    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
        
        // 1. Permission Validation (Ensure user has Manage Messages authorization)
        const member = context.member;
        if (!member || !member.permissions.has(PermissionFlagsBits.ManageMessages)) {
            const permErr = '❌ **Permission Error:** You need the `Manage Messages` permission to use this command.';
            return isSlash ? context.reply({ content: permErr, ephemeral: true }) : context.reply(permErr);
        }

        // 2. Parse Arguments across both Runtime Pipelines
        let amount = 0;
        let targetUser = null;

        if (isSlash) {
            amount = context.options.getInteger('amount');
            targetUser = context.options.getUser('target');
        } else {
            amount = parseInt(args[0], 10);
            // Handle prefix mention or raw user ID parsing
            if (args[1]) {
                const rawId = args[1].replace(/[^0-9]/g, '');
                try {
                    targetUser = await context.client.users.fetch(rawId);
                } catch {
                    targetUser = null;
                }
            }
        }

        // 3. Error Guard: Ensure amount falls within strict Discord limitations
        if (!amount || isNaN(amount) || amount < 1 || amount > 100) {
            const usageErr = '⚠️ **Syntax Error:** Please provide a valid amount between 1 and 100.\n• Example: `/purge amount: 20` or `a!purge 50`';
            return isSlash ? context.reply({ content: usageErr, ephemeral: true }) : context.reply(usageErr);
        }

        try {
            // Defer execution to allow bulk delete operations processing space
            if (isSlash) await context.deferReply({ ephemeral: true });

            const channel = context.channel;
            
            // Fetch recent messages to filter against if needed (+1 to account for prefix invocation message)
            const fetchLimit = targetUser ? 100 : amount;
            const messages = await channel.messages.fetch({ limit: isSlash ? fetchLimit : fetchLimit + 1 });
            
            let messagesToDelete;
            if (targetUser) {
                // Filter messages belonging only to the specified user target
                messagesToDelete = messages.filter(msg => msg.author.id === targetUser.id).xy(amount);
            } else {
                // If slash command, grab exact amount; if prefix, drop the user's execution message
                messagesToDelete = isSlash ? messages : messages.filter(msg => msg.id !== context.id).xy(amount);
            }

            // 4. Execute Bulk Delete Operation
            const deleted = await channel.bulkDelete(messagesToDelete, true);

            // 5. Build Result Report
            const successEmbed = new EmbedBuilder()
                .setColor(0xff3333)
                .setTitle('🧹 Channel Purge Executed')
                .setDescription(`Successfully cleared **${deleted.size}** messages from this channel.`)
                .setTimestamp();

            if (targetUser) {
                successEmbed.addFields({ name: 'Filtered Target', value: `${targetUser.tag} (\`${targetUser.id}\`)` });
            }

            // 6. Respond and Clean Up Notice
            if (isSlash) {
                await context.editReply({ embeds: [successEmbed] });
            } else {
                const responseMsg = await context.reply({ embeds: [successEmbed] });
                // Automatically auto-wipe the prefix response embed after 5 seconds to keep channel clean
                setTimeout(() => responseMsg.delete().catch(() => null), 5000);
            }

        } catch (error) {
            console.error('Error executing channel purge matrix:', error);
            const errMsg = '❌ **Purge Failure:** Unable to delete messages. Note that Discord completely blocks clearing messages older than 14 days.';
            if (isSlash) await context.editReply({ content: errMsg }).catch(() => null); else context.reply(errMsg).catch(() => null);
        }
    }
};
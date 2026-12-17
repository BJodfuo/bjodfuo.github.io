const { AttachmentBuilder, EmbedBuilder, ApplicationCommandOptionType } = require('discord.js');

module.exports = {
    name: 'data',
    description: 'Manage and update live player JSON metrics from the Hex Wreck cluster.',
    category: 'utility',
    canBeUsedExternally: true,
    options: [
        {
            name: 'show',
            description: 'Display live database profile metrics for a specific user ID.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'roblox_id',
                    description: 'The target Roblox numeric UserID string.',
                    type: 3, // STRING
                    required: true
                }
            ]
        },
        {
            name: 'set',
            description: 'Overwrite target database saves with an uploaded JSON config block.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'roblox_id',
                    description: 'The target Roblox numeric UserID string.',
                    type: 3, // STRING
                    required: true
                },
                {
                    name: 'file',
                    description: 'Upload your clean .json config file payload update here.',
                    type: 11, // ATTACHMENT
                    required: true
                }
            ]
        },
        {
            name: 'reset',
            description: 'Purge target cluster saves completely while generating an audit history backup.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'roblox_id',
                    description: 'The target Roblox numeric UserID string.',
                    type: 3, // STRING
                    required: true
                }
            ]
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const executorId = isSlash ? context.user.id : context.author.id;

        const allowedAdmins = ['1356328346082082876'];

        // 1. Transpile custom sub-command routing variables
        let action = '';
        let robloxUserId = '';

        if (isSlash) {
            action = context.options.getSubcommand();
            robloxUserId = context.options.getString('roblox_id');
        } else {
            action = args[0]?.toLowerCase();
            robloxUserId = args[1];
        }

        // Error Guard: Incorrect parameters or invalid sub-action strings
        if (!action || !robloxUserId || (action !== 'show' && action !== 'reset' && action !== 'set')) {
            const usageEmbed = new EmbedBuilder()
                .setTitle('⚠️ Syntax Error: Data Module parameters mismatch')
                .setColor(0xffaa00)
                .setDescription('You must specify a valid operation along with a correct target Roblox account numeric ID string.')
                .addFields(
                    { name: '💡 Slash Interface Usage', value: '`/data show roblox_id: 12345` \n`/data set roblox_id: 12345 file: [json file]` \n`/data reset roblox_id: 12345`', inline: false },
                    { name: '💡 Legacy Prefix Text Usage', value: '`a!data show [robloxId]` \n`a!data set [robloxId]` *(with attached .json file)* \n`a!data reset [robloxId]`', inline: false }
                );

            return isSlash ? context.reply({ embeds: [usageEmbed], ephemeral: true }) : context.reply({ embeds: [usageEmbed] });
        }

        const dbRef = context.client.db.ref(`PlayerSaves/${robloxUserId}`);

        // ==========================================
        // --- SUB-COMMAND ROUTING 1: SHOW DATA ---
        // ==========================================
        if (action === 'show') {
            try {
                if (isSlash) await context.deferReply();

                const snapshot = await dbRef.once('value');
                if (!snapshot.exists()) {
                    const noData = `❌ No profile records discovered under PlayerSaves for Roblox UserID: **${robloxUserId}**`;
                    return isSlash ? context.editReply(noData) : context.reply(noData);
                }

                const rawJson = JSON.stringify(snapshot.val(), null, 2);
                
                if (rawJson.length > 1500) {
                    const buffer = Buffer.from(rawJson, 'utf-8');
                    const fileAttachment = new AttachmentBuilder(buffer, { name: `player_save_${robloxUserId}.json` });
                    const filePayload = `📦 **Data string too massive for text blocks (${rawJson.length} characters).**\nGenerated live database file dump for Roblox ID \`${robloxUserId}\`:`;
                    
                    return isSlash ? context.editReply({ content: filePayload, files: [fileAttachment] }) : context.reply({ content: filePayload, files: [fileAttachment] });
                } else {
                    const responsePayload = `📊 **Current JSON Data for Roblox ID \`${robloxUserId}\`:**\n\`\`\`json\n${rawJson}\n\`\`\``;
                    return isSlash ? context.editReply(responsePayload) : context.reply(responsePayload);
                }
                
            } catch (error) {
                console.error('Error fetching data payload:', error);
                const errMsg = '❌ System encountered an error processing the data payload.';
                return isSlash ? context.editReply(errMsg) : context.reply(errMsg);
            }
        }

        // ==========================================
        // --- SUB-COMMAND ROUTING 2: SET DATA -----
        // ==========================================
        if (action === 'set') {
            if (!allowedAdmins.includes(executorId)) {
                const accessDenied = '⛔ **Access Denied:** You do not have permissions to modify live database values.';
                return isSlash ? context.reply({ content: accessDenied, ephemeral: true }) : context.reply(accessDenied);
            }

            const attachmentPayload = isSlash ? context.options.getAttachment('file') : context.attachments.first();

            if (!attachmentPayload) {
                const missingFile = '❌ **Error:** This command requires you to upload/attach a `.json` file containing the new data configuration payload.';
                return isSlash ? context.reply({ content: missingFile, ephemeral: true }) : context.reply(missingFile);
            }

            try {
                if (isSlash) await context.deferReply();

                const response = await fetch(attachmentPayload.url);
                if (!response.ok) throw new Error('Failed to download attachment from Discord CDN.');
                
                const fileText = await response.text();
                
                let newDataPayload;
                try {
                    newDataPayload = JSON.parse(fileText);
                } catch (jsonErr) {
                    const badJson = '❌ **Parsing Error:** The uploaded file is not a valid JSON structure. Please check its syntax.';
                    return isSlash ? context.editReply(badJson) : context.reply(badJson);
                }

                const beforeSnapshot = await dbRef.once('value');
                const beforeJson = beforeSnapshot.exists() ? JSON.stringify(beforeSnapshot.val(), null, 2) : "No initial record existed.";

                await dbRef.set(newDataPayload);

                const afterSnapshot = await dbRef.once('value');
                const afterJson = JSON.stringify(afterSnapshot.val(), null, 2);

                if (beforeJson.length > 1500 || afterJson.length > 1500) {
                    const combinedLogs = `⏮️ BEFORE MODIFICATION:\n${beforeJson}\n\n⏭️ AFTER MODIFICATION:\n${afterJson}`;
                    const buffer = Buffer.from(combinedLogs, 'utf-8');
                    const fileAttachment = new AttachmentBuilder(buffer, { name: `update_log_${robloxUserId}.txt` });

                    const filePayload = `🔄 **Database modified via file update, logs compiled into file attachment download due to character limits:**`;
                    return isSlash ? context.editReply({ content: filePayload, files: [fileAttachment] }) : context.reply({ content: filePayload, files: [fileAttachment] });
                } else {
                    const responsePayload = `🔄 **Database Update Log for Roblox ID \`${robloxUserId}\`:**\n\n` +
                        `⏮️ **BEFORE Modification:**\n\`\`\`json\n${beforeJson}\n\`\`\`\n` +
                        `⏭️ **AFTER Modification:**\n\`\`\`json\n${afterJson}\n\`\`\``;
                    return isSlash ? context.editReply(responsePayload) : context.reply(responsePayload);
                }

            } catch (error) {
                console.error('Error executing database update path:', error);
                const errMsg = '❌ System failed to update data path from the uploaded JSON asset configuration.';
                return isSlash ? context.editReply(errMsg) : context.reply(errMsg);
            }
        }

        // ==========================================
        // --- SUB-COMMAND ROUTING 3: RESET DATA ---
        // ==========================================
        if (action === 'reset') {
            if (!allowedAdmins.includes(executorId)) {
                const accessDenied = '⛔ **Access Denied:** You do not have permissions to clear master data pipelines.';
                return isSlash ? context.reply({ content: accessDenied, ephemeral: true }) : context.reply(accessDenied);
            }

            try {
                if (isSlash) await context.deferReply();

                // Fetch data snapshot BEFORE wiping it out
                const snapshot = await dbRef.once('value');
                if (!snapshot.exists()) {
                    const noData = `❌ Cannot reset: No profile records found for Roblox UserID: **${robloxUserId}**`;
                    return isSlash ? context.editReply(noData) : context.reply(noData);
                }

                const rawBeforeJson = JSON.stringify(snapshot.val(), null, 2);

                // Completely remove the data node from the live database tree
                await dbRef.remove();

                const statusHeader = `🗑️ **Database Purge Complete:** Player profile data for Roblox UserID \`${robloxUserId}\` has been reset.`;

                // Output what they had on reset with character length limits checked
                if (rawBeforeJson.length > 1500) {
                    const buffer = Buffer.from(rawBeforeJson, 'utf-8');
                    const fileAttachment = new AttachmentBuilder(buffer, { name: `purged_profile_${robloxUserId}.json` });
                    
                    const filePayload = `${statusHeader}\n📦 **Wiped profile layout was too massive for standard text blocks. Reference file backup created below:**`;
                    return isSlash ? context.editReply({ content: filePayload, files: [fileAttachment] }) : context.reply({ content: filePayload, files: [fileAttachment] });
                } else {
                    const responsePayload = `${statusHeader}\n\n⏮️ **What the user had right before reset:**\n\`\`\`json\n${rawBeforeJson}\n\`\`\``;
                    return isSlash ? context.editReply(responsePayload) : context.reply(responsePayload);
                }

            } catch (error) {
                console.error('Error executing database removal query:', error);
                const errMsg = '❌ System failed to wipe data node due to database permissions.';
                return isSlash ? context.editReply(errMsg) : context.reply(errMsg);
            }
        }
    }
};

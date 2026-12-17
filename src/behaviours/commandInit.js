const { REST, Routes, ApplicationIntegrationType, InteractionContextType } = require('discord.js');
const system = require('../web/controllers/systemController');

module.exports = (client) => {
    const prefix = process.env.PREFIX || 'a!'; // Defaults to 'a!' if not defined in .env
    const chessCommand = client.commands.get('chess');

    client.on('messageDelete', async message => {
        if (chessCommand?.handleMessageDelete) {
            try {
                await chessCommand.handleMessageDelete(message);
            } catch (error) {
                console.error('❌ Error handling deleted chess message:', error.message || error);
            }
        }
    });

    // ==========================================
    // 📡 Global Slash Command Registration
    // ==========================================
    client.once('clientReady', async () => {
        try {
            console.log('📝 Initializing global application command registration...');
            const slashCommands = [];
            const registeredNames = new Set();

            for (const [name, command] of client.commands) {
                // Every loaded command with a name and description is available as a slash command.
                if (command.name && command.description) {

                    const commandData = {
                        name: command.name,
                        description: command.description || 'No description provided',
                        options: command.options || []
                    };

                    if (registeredNames.has(commandData.name)) {
                        console.warn(`⚠️ Skipping duplicate slash command: /${commandData.name}`);
                        continue;
                    }
                    registeredNames.add(commandData.name);

                    // 🌍 Configure Discord to allow external usage (User Apps / DMs)
                    if (command.canBeUsedExternally) {
                        // Allows both Server Install (0) and User Install (1)
                        commandData.integration_types = [
                            ApplicationIntegrationType.GuildInstall,
                            ApplicationIntegrationType.UserInstall
                        ];
                        // Allows execution in Guilds (0), Bot DMs (1), and Group DMs/External Private Channels (2)
                        commandData.contexts = [
                            InteractionContextType.Guild,
                            InteractionContextType.BotDM,
                            InteractionContextType.PrivateChannel
                        ];
                        commandData.dm_permission = true;
                    } else {
                        // Standard commands: Guild Only
                        commandData.integration_types = [ApplicationIntegrationType.GuildInstall];
                        commandData.contexts = [InteractionContextType.Guild];
                    }

                    slashCommands.push(commandData);
                    console.log(`📡 Queued Slash Command: /${command.name} (External: ${!!command.canBeUsedExternally})`);
                }
            }

            if (slashCommands.length > 0) {
                const configuredGuildId = process.env.DISCORD_GUILD_ID || process.env.GUILD_ID;
                const guildIds = configuredGuildId
                    ? [configuredGuildId]
                    : [...client.guilds.cache.keys()];
                if (!configuredGuildId && guildIds.length > 0) {
                    console.log(`ℹ️ No DISCORD_GUILD_ID or GUILD_ID configured; syncing commands to ${guildIds.length} cached guild(s).`);
                }
                const externallyAvailableCommands = slashCommands.filter(command =>
                    command.integration_types?.includes(ApplicationIntegrationType.UserInstall)
                );
                if (externallyAvailableCommands.length > 0) {
                    try {
                        await client.application.commands.set(externallyAvailableCommands);
                        console.log(`✅ Successfully deployed ${externallyAvailableCommands.length} externally available global commands.`);
                    } catch (err) {
                        console.error('❌ External global-command registration failed:', err.message || err);
                    }
                } else if (guildIds.length > 0) {
                    try {
                        await client.application.commands.set([]);
                        console.log('✅ Cleared global commands because this bot has an immediate guild command scope.');
                    } catch (err) {
                        console.error('❌ Global command cleanup failed:', err.message || err);
                    }
                } else {
                    try {
                        await client.application.commands.set(slashCommands);
                        console.log(`✅ Successfully deployed ${slashCommands.length} slash commands globally.`);
                    } catch (err) {
                        console.error('❌ Global slash-command registration failed:', err.message || err);
                    }
                }
                if (guildIds.length > 0) {
                    for (const guildId of guildIds) {
                        let guild = client.guilds.cache.get(guildId);

                        if (!guild) {
                            console.warn(`⚠️ Slash-command guild ${guildId} is not cached yet; fetching it before local registration...`);
                            try {
                                guild = await client.guilds.fetch(guildId);
                            } catch (fetchErr) {
                                console.warn(`⚠️ Unable to fetch guild ${guildId} for immediate slash-command registration: ${fetchErr.message || fetchErr}`);
                            }
                        }

                        if (!guild) {
                            console.warn(`⚠️ Slash-command guild ${guildId} is not available to the bot right now. Global command registration will still continue, but guild registration is deferred.`);
                        } else {
                            try {
                                await guild.commands.set(slashCommands);
                                console.log(`✅ Successfully deployed ${slashCommands.length} slash commands to ${guild.name}.`);
                            } catch (err) {
                                console.error(`❌ Guild slash-command registration failed for ${guild.name}:`, err.message || err);
                            }
                        }
                    }
                } else {
                    console.warn('⚠️ No guilds are available for immediate slash-command registration. Set DISCORD_GUILD_ID or GUILD_ID if the bot has not cached its guilds yet.');
                }
            } else {
                console.log(`⚠️  No valid slash configurations detected in commands repository.`);
            }
        } catch (err) {
            console.error('❌ Failed to register slash commands:', err);
        }
    });

    // ==========================================
    // ⚡ Intercept Slash Command Interactions
    // ==========================================
    client.on('interactionCreate', async interaction => {
        if (!interaction.isChatInputCommand()) {
            if (interaction.isButton?.() || interaction.isStringSelectMenu?.() || interaction.isModalSubmit?.()) {
                const [commandName] = String(interaction.customId || '').split('|');
                if (commandName === 'chess' || commandName === 'chesspick') {
                    const command = client.commands.get('chess');
                    if (command?.handleInteraction) {
                        try { await command.handleInteraction(interaction); }
                        catch (error) { console.error('❌ Error executing chess interaction:', error.message || error); }
                    }
                }
            }
            return;
        }

        const commandName = interaction.commandName.toLowerCase();
        console.log(`⚡ Slash command received: /${commandName}`);

        const command = client.commands.get(commandName);

        if (!command) {
            console.log(`⚠️  Slash command "${commandName}" not found`);
            return interaction.reply({
                content: '❌ Command not found',
                ephemeral: true
            }).catch(console.error);
        }

        // 🔒 DM / External Blocking for Slash Commands
        if (!command.canBeUsedExternally && !interaction.guildId) {
            console.log(`🔒 Blocked slash command /${commandName} - Server only.`);
            return interaction.reply({
                content: '❌ This command can only be used inside Discord servers.',
                ephemeral: true
            }).catch(console.error);
        }

        try {
            await command.execute(interaction, [], client);
            console.log(`✅ Successfully executed slash command: ${commandName}`);
        } catch (error) {
            console.error(`❌ Error executing slash command ${commandName}:`, error.message || error);
            try {
                const response = interaction.replied || interaction.deferred
                    ? interaction.editReply
                    : interaction.reply;

                await response({
                    content: '❌ There was an error executing that command!',
                    ephemeral: true
                }).catch(console.error);
            } catch (replyError) {
                console.error('Failed to send error reply:', replyError);
            }
        }
    });

    // ==========================================
    // 📋 Intercept Legacy Prefix Message Commands
    // ==========================================
    client.on('messageCreate', async message => {
        // 🛑 Ignore ALL bots and webhooks completely
        if (message.author.bot || message.webhookId) return;

        // Skip if message doesn't start with correct prefix
        if (!message.content.startsWith(prefix)) return;

        // Extract command and arguments
        const args = message.content.slice(prefix.length).trim().split(/ +/);
        const commandName = args.shift().toLowerCase();

        // Get command from active command index
        const command = client.commands.get(commandName);

        if (!command) {
            console.log(`⚠️  Prefix command "${commandName}" not found in current collection`);
            return;
        }

        // 🔒 DM / External Blocking for Prefix Commands
        if (!command.canBeUsedExternally && !message.guildId) {
            console.log(`🔒 Blocked legacy command ${prefix}${commandName} - Server only.`);
            return message.reply('❌ This command can only be used inside Discord servers.').catch(console.error);
        }

        try {
            console.log(`📋 Executing legacy command: ${prefix}${commandName} with args: [${args.join(', ')}]`);
            await command.execute(message, args, client);
        } catch (error) {
            console.error(`❌ Error executing legacy command ${commandName}:`, error.message || error);
            if (commandName === 'confess') {
                await message.delete().catch(() => { });
                return;
            }
            if (message.deleted || !message.channel) return;
            try {
                message.reply('❌ There was an error executing that command!').catch(console.error);
            } catch (replyError) {
                console.error('Failed to send error reply:', replyError);
            }
        }
    });
};
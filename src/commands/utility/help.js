const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ComponentType } = require('discord.js');

module.exports = {
    name: 'help',
    description: 'Displays a categorized list of all available command modules with page selection.',
    category: 'utility',
    canBeUsedExternally: true,
    async execute(message) {
        const isSlashInteraction = !message.author;
        const client = message.client;

        // Group your loaded commands by their assigned category properties
        const categories = {};
        client.commands.forEach((cmd) => {
            const categoryName = cmd.category ? cmd.category.toLowerCase() : 'uncategorized';
            if (!categories[categoryName]) {
                categories[categoryName] = [];
            }
            categories[categoryName].push(cmd);
        });

        const uniqueCategories = Object.keys(categories);

        // Build a beautiful landing home page embed
        const createHomeEmbed = () => {
            return new EmbedBuilder()
                .setTitle('📚 Hex Wreck Framework - Help Center')
                .setDescription('Welcome! Select a command category from the menu dropdown below to browse all functional modules deployed inside my configuration matrix.')
                .addFields(
                    { name: '🌐 Total Commands Loaded', value: `\`${client.commands.size}\` modules active`, inline: true },
                    { name: '📂 Core Categories Available', value: `\`${uniqueCategories.length}\` sections indexed`, inline: true }
                )
                .setTimestamp();
        };

        // Create the drop-down selector menu component
        const menuOptions = [
            {
                label: 'Home Page',
                description: 'Return to the primary directory index.',
                value: 'home',
                emoji: '🏠'
            },
            ...uniqueCategories.map(cat => ({
                label: cat.charAt(0).toUpperCase() + cat.slice(1),
                description: `View available ${cat} command footprints.`,
                value: cat,
                emoji: '📁'
            }))
        ];

        const row = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId('help_category_select')
                .setPlaceholder('Choose a category directory...')
                .addOptions(menuOptions)
        );

        // Initialize display response context payload
        let initialReply;
        const payload = { embeds: [createHomeEmbed()], components: [row] };

        if (isSlashInteraction) {
            initialReply = await message.reply({ ...payload, fetchReply: true });
        } else {
            initialReply = await message.reply(payload);
        }

        // Handle user interaction navigation cycles via a component collector loop
        const collector = initialReply.createMessageComponentCollector({
            componentType: ComponentType.StringSelect,
            time: 60000 // Close down active listeners after 60 seconds of inactivity
        });

        collector.on('collect', async (interaction) => {
            // Keep interactions localized to the person who triggered the command
            const triggeringUser = isSlashInteraction ? message.user : message.author;
            if (interaction.user.id !== triggeringUser.id) {
                return interaction.reply({ 
                    content: '❌ You must run the command independently to use this menu.', 
                    ephemeral: true 
                });
            }

            const selectedValue = interaction.values[0];

            if (selectedValue === 'home') {
                await interaction.update({ embeds: [createHomeEmbed()] });
                return;
            }

            // Dynamically construct category-specific embed pages
            const selectedCommands = categories[selectedValue];
            const formattedCategoryName = selectedValue.charAt(0).toUpperCase() + selectedValue.slice(1);

            const categoryEmbed = new EmbedBuilder()
                .setTitle(`📁 ${formattedCategoryName} Command Registry`)
                .setDescription(`Listing active program footprints found under the \`${selectedValue}\` directory file path. Prefix commands with \`a!\` or run via global slash interaction paths.`)
                .setTimestamp();

            selectedCommands.forEach(cmd => {
                categoryEmbed.addFields({
                    name: `\`/${cmd.name.toLowerCase()}\` or \`a!${cmd.name.toLowerCase()}\``,
                    value: cmd.description || '_No comprehensive documentation footprint provided for this module._',
                    inline: false
                });
            });

            await interaction.update({ embeds: [categoryEmbed] });
        });

        collector.on('end', async () => {
            // Securely strip away interactive navigation inputs once tracking expires
            const disabledRow = new ActionRowBuilder().addComponents(
                StringSelectMenuBuilder.from(row.components[0]).setDisabled(true).setPlaceholder('Help session expired.')
            );
            
            try {
                if (isSlashInteraction) {
                    await message.editReply({ components: [disabledRow] });
                } else {
                    await initialReply.edit({ components: [disabledRow] });
                }
            } catch (err) {
                // Mute potential edge exceptions if messages were manually deleted before expiration
            }
        });
    }
};
module.exports = {
    name: 'ask',
    slash: true,
    description: 'Talk to Adonis normally in the current channel or DM.',
    category: 'utility',
    canBeUsedExternally: true,
    options: [
        {
            name: 'message',
            description: 'What you want to say to Adonis.',
            type: 3,
            required: true
        }
    ],
    async execute(interaction, args, client) {
        const isSlash = !interaction.author;
        const prompt = (isSlash
            ? interaction.options.getString('message', true)
            : args.join(' ')
        ).trim();
        if (!prompt) {
            return isSlash
                ? interaction.reply({ content: 'Give me something to respond to.', ephemeral: true })
                : interaction.reply('Give me something to respond to.');
        }

        if (isSlash) await interaction.deferReply();
        const botId = client.user.id;
        const createMentionCollection = () => {
            const collection = new Map();
            collection.first = () => collection.values().next().value;
            return collection;
        };
        const mentionedUsers = createMentionCollection();
        const mentionState = {
            users: mentionedUsers,
            roles: createMentionCollection(),
            has(id) {
                return id === botId;
            }
        };

        const syntheticMessage = {
            author: isSlash ? interaction.user : interaction.author,
            member: interaction.member || null,
            guild: interaction.guild || null,
            channel: interaction.channel,
            content: `<@${botId}> ${prompt}`,
            mentions: mentionState,
            reference: null,
            attachments: isSlash ? new Map() : (interaction.attachments || new Map()),
            embeds: [],
            stickers: new Map(),
            webhookId: null,
            client,
            reply: payload => isSlash ? interaction.editReply(payload) : interaction.reply(payload),
            react: () => Promise.resolve()
        };

        if (typeof client.aiHandleMessage !== 'function') {
            return interaction.editReply('Adonis is still loading. Try again in a moment.');
        }

        await client.aiHandleMessage(syntheticMessage);
    }
};

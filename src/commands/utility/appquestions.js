const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const serverConfig = require('../../services/serverConfig');

module.exports = {
    name: 'appquestions',
    description: 'Customize the application form questions for this server.',
    category: 'utility',
    options: [
        {
            name: 'show',
            description: 'Show the current application questions.',
            type: 1, // SUB_COMMAND
            options: []
        },
        {
            name: 'reset',
            description: 'Reset questions to the default set.',
            type: 1, // SUB_COMMAND
            options: []
        },
        {
            name: 'set',
            description: 'Set custom questions (JSON array).',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'json',
                    description: 'JSON array of questions: [{id,label,type,required,placeholder}]',
                    type: 3, // STRING
                    required: true
                }
            ]
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;
        const executor = isSlash ? context.user : context.author;

        if (!guild) {
            return context.reply({ content: '❌ This command can only be used inside a server.', ephemeral: true });
        }

        // Permission guard
        try {
            const executorMember = isSlash
                ? await guild.members.fetch(executor.id)
                : context.member;
            if (!executorMember.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return context.reply({ content: '❌ Invalid Permissions: You require `ManageGuild` privileges.', ephemeral: true });
            }
        } catch (err) {
            return context.reply({ content: '❌ Could not verify your permissions.', ephemeral: true });
        }

        let action;
        if (isSlash) {
            action = context.options.getSubcommand();
        } else {
            action = args[0]?.toLowerCase();
        }

        if (!action || !['show', 'reset', 'set'].includes(action)) {
            const usageEmbed = new EmbedBuilder()
                .setTitle('⚠️ Application Questions Module')
                .setColor(0xffaa00)
                .setDescription('Usage:')
                .addFields(
                    { name: 'Show', value: '`/appquestions show`', inline: false },
                    { name: 'Reset', value: '`/appquestions reset`', inline: false },
                    { name: 'Set', value: '`/appquestions set <json>`', inline: false }
                );
            return isSlash ? context.reply({ embeds: [usageEmbed], ephemeral: true }) : context.reply({ embeds: [usageEmbed] });
        }

        try {
            // SHOW current questions
            if (action === 'show') {
                const config = await serverConfig.getServerConfig(guild.id, true);
                const questions = Array.isArray(config.applicationQuestions) && config.applicationQuestions.length > 0
                    ? config.applicationQuestions
                    : serverConfig.DEFAULT_APPLICATION_QUESTIONS;

                const embed = new EmbedBuilder()
                    .setTitle('📋 Application Questions')
                    .setColor(0x5865f2)
                    .setDescription(`This server's application form has **${questions.length}** question(s).`)
                    .setFooter({ text: `Server: ${guild.name}` })
                    .setTimestamp();

                let desc = '';
                questions.forEach((q, i) => {
                    desc += `**${i + 1}.** ${q.label || 'Untitled'}`;
                    if (q.required) desc += ' *(required)*';
                    desc += `\n      \`id: ${q.id}\` | type: ${q.type || 'text'}\n`;
                });
                if (desc) embed.addFields({ name: 'Questions', value: desc.slice(0, 1024) });

                return isSlash ? context.reply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // RESET to defaults
            if (action === 'reset') {
                const result = await serverConfig.updateServerConfig(guild.id, {
                    applicationQuestions: serverConfig.DEFAULT_APPLICATION_QUESTIONS
                });
                if (!result.success) {
                    return context.reply({ content: `❌ Failed to reset questions: ${result.error || 'Unknown error'}`, ephemeral: true });
                }
                const embed = new EmbedBuilder()
                    .setTitle('🔄 Application Questions Reset')
                    .setColor(0x2ecc71)
                    .setDescription(`Questions reset to the default set (${serverConfig.DEFAULT_APPLICATION_QUESTIONS.length} questions).`)
                    .setFooter({ text: `Server: ${guild.name}` })
                    .setTimestamp();
                return isSlash ? context.reply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // SET custom questions
            if (action === 'set') {
                let jsonStr;
                if (isSlash) {
                    jsonStr = context.options.getString('json');
                } else {
                    jsonStr = args.slice(1).join(' ');
                }

                let parsed;
                try {
                    parsed = JSON.parse(jsonStr);
                } catch (e) {
                    return context.reply({ content: '❌ Invalid JSON provided. Please provide a valid JSON array of questions.', ephemeral: true });
                }

                if (!Array.isArray(parsed) || parsed.length === 0) {
                    return context.reply({ content: '❌ Questions must be a non-empty JSON array.', ephemeral: true });
                }

                // Normalize each question
                const normalized = parsed.map((q, i) => ({
                    id: String(q.id || ('q_' + i)),
                    label: String(q.label || ('Question ' + (i + 1))),
                    type: q.type === 'textarea' ? 'textarea' : 'text',
                    required: !!q.required,
                    placeholder: q.placeholder ? String(q.placeholder) : undefined
                }));

                const result = await serverConfig.updateServerConfig(guild.id, {
                    applicationQuestions: normalized
                });
                if (!result.success) {
                    return context.reply({ content: `❌ Failed to save questions: ${result.error || 'Unknown error'}`, ephemeral: true });
                }

                const embed = new EmbedBuilder()
                    .setTitle('✅ Application Questions Updated')
                    .setColor(0x2ecc71)
                    .setDescription(`Saved **${normalized.length}** custom question(s).`)
                    .setFooter({ text: `Server: ${guild.name}` })
                    .setTimestamp();

                return isSlash ? context.reply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }
        } catch (err) {
            console.error('❌ [APPQUESTIONS ERROR]:', err);
            return context.reply({ content: '❌ An error occurred while managing application questions.', ephemeral: true });
        }
    }
};

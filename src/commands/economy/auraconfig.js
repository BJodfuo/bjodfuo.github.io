const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const economy = require('../../services/economyStore');

module.exports = {
    name: 'auraconfig',
    description: 'Admin command to configure the per-server aura role shop.',
    category: 'economy',
    options: [
        {
            name: 'add',
            description: 'Add or update a role\'s price in the shop.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'role',
                    description: 'The role to price.',
                    type: 8, // ROLE
                    required: true
                },
                {
                    name: 'price',
                    description: 'The aura price for the role.',
                    type: 4, // INTEGER
                    required: true
                }
            ]
        },
        {
            name: 'remove',
            description: 'Remove a role from the shop.',
            type: 1, // SUB_COMMAND
            options: [
                {
                    name: 'role',
                    description: 'The role to remove from the shop.',
                    type: 8, // ROLE
                    required: true
                }
            ]
        },
        {
            name: 'list',
            description: 'List all configured shop roles.',
            type: 1, // SUB_COMMAND
            options: []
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
            const executorMember = await guild.members.fetch(executor.id);
            if (!executorMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
                return context.reply({ content: '❌ Invalid Permissions: You require `ManageRoles` privileges.', ephemeral: true });
            }
        } catch (err) {
            return context.reply({ content: '❌ Could not verify your permissions.', ephemeral: true });
        }

        let action = '';
        let roleId = '';
        let price = 0;

        if (isSlash) {
            action = context.options.getSubcommand();
            if (action === 'add') {
                roleId = context.options.getRole('role')?.id || '';
                price = context.options.getInteger('price') || 0;
            } else if (action === 'remove') {
                roleId = context.options.getRole('role')?.id || '';
            }
        } else {
            action = args[0]?.toLowerCase();
            const roleMention = context.mentions?.roles?.first();
            if (action === 'add') {
                roleId = roleMention ? roleMention.id : (args[1]?.replace(/[<@&>]/g, '') || '');
                price = parseInt(args[2], 10) || 0;
            } else if (action === 'remove') {
                roleId = roleMention ? roleMention.id : (args[1]?.replace(/[<@&>]/g, '') || '');
            }
        }

        if (!action || !['add', 'remove', 'list'].includes(action)) {
            const usageEmbed = new EmbedBuilder()
                .setTitle('⚠️ AuraConfig Module')
                .setColor(0xffaa00)
                .setDescription('Usage:')
                .addFields(
                    { name: 'Add / Update', value: '`/auraconfig add role: <role> price: <price>`', inline: false },
                    { name: 'Remove', value: '`/auraconfig remove role: <role>`', inline: false },
                    { name: 'List', value: '`/auraconfig list`', inline: false }
                );
            return isSlash ? context.reply({ embeds: [usageEmbed], ephemeral: true }) : context.reply({ embeds: [usageEmbed] });
        }

        try {
            if (isSlash) await context.deferReply();

            // ========== LIST ==========
            if (action === 'list') {
                const { success, roles, error } = await economy.getGuildConfig(guild.id);
                if (!success) {
                    const msg = `❌ Failed to load shop config: ${error}`;
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }
                const entries = Object.entries(roles || {});
                if (entries.length === 0) {
                    return isSlash ? context.editReply('📭 No roles configured in this server\'s shop yet.') : context.reply('📭 No roles configured in this server\'s shop yet.');
                }

                const embed = new EmbedBuilder()
                    .setTitle('🏪 Shop Configuration')
                    .setColor(0xff7b00)
                    .setDescription(`Configured roles for **${guild.name}**.`)
                    .setTimestamp();

                for (const [rId, data] of entries) {
                    const role = await guild.roles.fetch(rId).catch(() => null);
                    const roleName = role ? role.name : (data.displayName || rId);
                    embed.addFields({ name: `🛒 ${roleName}`, value: `Price: **${data.price} aura**\nID: \`${rId}\``, inline: false });
                }

                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // ========== ADD ==========
            if (action === 'add') {
                if (!roleId) {
                    const msg = '❌ You must specify a role.';
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }
                if (!Number.isInteger(price) || price < 0) {
                    const msg = '❌ You must provide a valid non-negative integer price.';
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const role = await guild.roles.fetch(roleId).catch(() => null);
                if (!role) {
                    const msg = '❌ That role does not exist in this server.';
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const result = await economy.setRolePrice(guild.id, roleId, price, role.name);
                if (!result.success) {
                    const msg = `❌ Failed to set role price: ${result.error}`;
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const embed = new EmbedBuilder()
                    .setTitle('✅ Role Price Set')
                    .setColor(0x2ecc71)
                    .setDescription(`**${role.name}** can now be purchased for **${price} aura**.`)
                    .setTimestamp();

                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // ========== REMOVE ==========
            if (action === 'remove') {
                if (!roleId) {
                    const msg = '❌ You must specify a role.';
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const result = await economy.removeRolePrice(guild.id, roleId);
                if (!result.success) {
                    const msg = `❌ Failed to remove role price: ${result.error}`;
                    return isSlash ? context.editReply(msg) : context.reply(msg);
                }

                const embed = new EmbedBuilder()
                    .setTitle('🗑️ Role Removed from Shop')
                    .setColor(0xe74c3c)
                    .setDescription(`Removed <@&${roleId}> from the shop for **${guild.name}**.`)
                    .setTimestamp();

                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }
        } catch (err) {
            console.error('❌ [AURACONFIG ERROR]:', err);
            const msg = '❌ An error occurred while configuring the shop.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};

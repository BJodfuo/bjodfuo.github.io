const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const economy = require('../../services/economyStore');

module.exports = {
    name: 'shop',
    description: 'Browse and buy roles in this server\'s aura shop.',
    category: 'economy',
    options: [
        {
            name: 'role',
            description: 'The role you want to purchase.',
            type: 8, // ROLE
            required: false
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;
        const userId = isSlash ? context.user.id : context.author.id;
        const userTag = isSlash ? context.user.tag : context.author.tag;

        if (!guild) {
            return context.reply({ content: '❌ This command can only be used inside a server.', ephemeral: true });
        }

        try {
            if (isSlash) await context.deferReply();

            const { success: cfgOk, roles, error: cfgErr } = await economy.getGuildConfig(guild.id);
            if (!cfgOk) {
                const msg = `❌ Failed to load shop config: ${cfgErr}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const roleEntries = Object.entries(roles || {});

            // If no role provided, show the shop listing
            let selectedRoleId = null;
            if (isSlash) {
                selectedRoleId = context.options.getRole('role')?.id || null;
            } else {
                const roleMention = context.mentions?.roles?.first();
                selectedRoleId = roleMention ? roleMention.id : (args[0]?.replace(/[<@&>]/g, '') || null);
            }

            // If no specific role requested, show the shop menu
            if (!selectedRoleId) {
                if (roleEntries.length === 0) {
                    const noItems = new EmbedBuilder()
                        .setTitle('🏪 Aura Shop')
                        .setColor(0xffaa00)
                        .setDescription('This server has no roles configured for purchase yet. An admin can add them with `/auraconfig add <role> <price>`.')
                        .setFooter({ text: `${userTag}'s balance can be checked with /aura` })
                        .setTimestamp();
                    return isSlash ? context.editReply({ embeds: [noItems] }) : context.reply({ embeds: [noItems] });
                }

                const { success, profile } = await economy.getProfile(userId);
                const shopEmbed = new EmbedBuilder()
                    .setTitle('🏪 Aura Shop')
                    .setColor(0xff7b00)
                    .setDescription('Purchase roles with your hard-earned aura. Use `/shop <role>` to buy one.')
                    .addFields({ name: 'Your Balance', value: `**${success ? profile.aura : 0} aura** ⚡`, inline: false });

                for (const [roleId, data] of roleEntries) {
                    const role = await guild.roles.fetch(roleId).catch(() => null);
                    const roleName = role ? role.name : (data.displayName || roleId);
                    shopEmbed.addFields({
                        name: `🛒 ${roleName}`,
                        value: `Price: **${data.price} aura**\nID: \`${roleId}\``,
                        inline: false
                    });
                }

                shopEmbed.setFooter({ text: 'BECOME ADONIS! Grind, then spend like a king.' }).setTimestamp();
                return isSlash ? context.editReply({ embeds: [shopEmbed] }) : context.reply({ embeds: [shopEmbed] });
            }

            // Purchase flow
            const roleData = roles[selectedRoleId];
            if (!roleData) {
                const msg = '❌ That role is not available in this server\'s shop.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const targetRole = await guild.roles.fetch(selectedRoleId).catch(() => null);
            if (!targetRole) {
                const msg = '❌ The configured role no longer exists in this server.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const price = roleData.price;
            const { success: profOk, profile, error: profErr } = await economy.getProfile(userId);
            if (!profOk) {
                const msg = `❌ Failed to load your profile: ${profErr}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

if (profile.aura < price) {
                const msg = `❌ You need **${price} aura** to buy this role. Your balance is **${profile.aura} aura**.`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            // Check bot permission to assign roles
            const botMember = await guild.members.fetch(client.user.id);
            if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
                const msg = '❌ I don\'t have the `ManageRoles` permission in this server. Please grant it so I can assign roles.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }
            if (targetRole.position >= botMember.roles.highest.position) {
                const msg = '❌ I don\'t have permission to assign this role (it is above my highest role).';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            // Check if user already owns it
            const member = await guild.members.fetch(userId);
            if (member.roles.cache.has(selectedRoleId)) {
                const msg = '❌ You already own this role.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            // Check if already purchased historically (dedupe)
            const purchaseCheck = await economy.recordRolePurchase(userId, guild.id, selectedRoleId);
            if (purchaseCheck.success === false && purchaseCheck.alreadyOwned) {
                const msg = '❌ You have already purchased this role before.';
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

// Deduct aura from buyer
            const removeResult = await economy.removeAura(userId, price, 'shop', `Purchased role ${targetRole.name} in ${guild.name}.`);
            if (!removeResult.success) {
                const msg = `❌ ${removeResult.error === 'Insufficient aura balance.' ? 'You do not have enough aura.' : removeResult.error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            // Credit the aura to the server owner
            const ownerId = guild.ownerId;
            if (ownerId) {
                await economy.addAura(ownerId, price, 'shop_earn', `Role purchase of ${targetRole.name} in ${guild.name}.`);
            }

            // Assign role
            await member.roles.add(targetRole);

            const embed = new EmbedBuilder()
                .setTitle('🛒 Purchase Successful')
                .setColor(0x2ecc71)
                .setDescription(`${userTag} bought the **${targetRole.name}** role!`)
                .addFields(
                    { name: 'Cost', value: `**${price} aura** ⚡`, inline: true },
                    { name: 'Remaining Balance', value: `**${removeResult.profile.aura} aura**`, inline: true }
                )
                .setFooter({ text: 'Now that\'s a proper aura investment.' })
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });

        } catch (err) {
            console.error('❌ [SHOP ERROR]:', err);
            const msg = '❌ An error occurred while processing the shop command.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};

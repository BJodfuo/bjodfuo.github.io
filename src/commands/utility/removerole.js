const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'removerole',
    description: 'Strips a specified role from a guild member.',
    category: 'utility',
    options: [
        {
            name: 'target',
            description: 'The target member to strip the role from.',
            type: 6, // USER Type
            required: true
        },
        {
            name: 'role',
            description: 'The role to remove from the user.',
            type: 8, // ROLE Type
            required: true
        }
    ],
    async execute(context, args, client) {
        const isSlash = !context.author;
        const guild = context.guild;
        const executor = isSlash ? context.user : context.author;

        const executorMember = await guild.members.fetch(executor.id);
        if (!executorMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
            return context.reply({ content: '❌ Invalid Permissions: You require `ManageRoles` privileges.', ephemeral: true });
        }

        let targetId;
        let roleId;

        if (isSlash) {
            targetId = context.options.getUser('target')?.id;
            roleId = context.options.getRole('role')?.id;
        } else {
            const mention = context.mentions.users.first();
            targetId = mention ? mention.id : args[0]?.replace(/[<@!>]/g, '');
            const roleMention = context.mentions.roles.first();
            roleId = roleMention ? roleMention.id : args[1]?.replace(/[<@&>]/g, '');
        }

        if (!targetId || !/^\d{17,20}$/.test(targetId) || !roleId || !/^\d{17,20}$/.test(roleId)) {
            return context.reply({ content: '❌ Parameter Error: Provide a valid user and role.', ephemeral: true });
        }

        try {
            const targetMember = await guild.members.fetch(targetId).catch(() => null);
            const targetRole = await guild.roles.fetch(roleId).catch(() => null);

            if (!targetMember || !targetRole) return context.reply({ content: '❌ Target or Role not found.', ephemeral: true });
            if (!targetMember.roles.cache.has(targetRole.id)) return context.reply({ content: '❌ Target member does not have this role.', ephemeral: true });

            const botMember = await guild.members.fetch(client.user.id);
            if (targetRole.position >= botMember.roles.highest.position || targetRole.position >= executorMember.roles.highest.position) {
                return context.reply({ content: '❌ Hierarchy Breach: Role is above your or the bot\'s position.', ephemeral: true });
            }

            if (isSlash) await context.deferReply();
            await targetMember.roles.remove(targetRole);

            const successEmbed = new EmbedBuilder()
                .setTitle('⚙️ Role Removed')
                .setColor(0xff0000)
                .setDescription(`Stripped <@&${roleId}> from <@${targetId}>`)
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [successEmbed] }); else await context.reply({ embeds: [successEmbed] });

        } catch (error) {
            if (isSlash) await context.editReply({ content: '❌ Action failed.' }); else await context.reply('❌ Action failed.');
        }
    }
};
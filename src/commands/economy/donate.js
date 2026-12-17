const { EmbedBuilder } = require('discord.js');
const economy = require('../../services/economyStore');

module.exports = {
    name: 'donate',
    description: 'Transfer aura from your global balance to another user.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'target',
            description: 'The user to send aura to.',
            type: 6, // USER
            required: true
        },
        {
            name: 'amount',
            description: 'The amount of aura to donate.',
            type: 4, // INTEGER
            required: true
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const senderId = isSlash ? context.user.id : context.author.id;
        const senderTag = isSlash ? context.user.tag : context.author.tag;

        let targetUser;
        let amount;

        if (isSlash) {
            targetUser = context.options.getUser('target');
            amount = context.options.getInteger('amount');
        } else {
            const mention = context.mentions?.users?.first();
            targetUser = mention;
            amount = parseInt(args[1], 10);
        }

        if (!targetUser) {
            const msg = '❌ You must mention a user to donate to.';
            return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
        }

        if (!amount || !Number.isInteger(amount) || amount <= 0) {
            const msg = '❌ Please provide a valid positive integer amount.';
            return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
        }

        if (targetUser.id === senderId) {
            const msg = '❌ You cannot donate aura to yourself.';
            return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
        }

        try {
            if (isSlash) await context.deferReply();

            // Deduct from sender
            const removeResult = await economy.removeAura(senderId, amount, 'donate', `Donated to ${targetUser.tag || targetUser.username}.`);
            if (!removeResult.success) {
                const msg = `❌ ${removeResult.error === 'Insufficient aura balance.' ? 'You do not have enough aura for that donation.' : removeResult.error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            // Add to recipient
            const addResult = await economy.addAura(targetUser.id, amount, 'donate', `Received from ${senderTag}.`);
            if (!addResult.success) {
                // Rollback: give sender their aura back
                await economy.addAura(senderId, amount, 'refund', 'Failed donation rollback.');
                const msg = `❌ Failed to process donation: ${addResult.error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const embed = new EmbedBuilder()
                .setTitle('💸 Aura Donation')
                .setColor(0x2ecc71)
                .setDescription(`${senderTag} blessed <@${targetUser.id}> with some divine aura.`)
                .addFields(
                    { name: 'Donated', value: `**${amount} aura** ⚡`, inline: true },
                    { name: `${senderTag}'s Balance`, value: `**${removeResult.profile.aura} aura**`, inline: true }
                )
                .setFooter({ text: 'True Adonis energy is shared, not hoarded.' })
                .setTimestamp();

            if (isSlash) await context.editReply({ embeds: [embed] });
            else await context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [DONATE ERROR]:', err);
            const msg = '❌ An error occurred while processing the donation.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};

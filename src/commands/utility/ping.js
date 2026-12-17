module.exports = {
    name: 'ping',
    description: 'Returns bot latency.',
    category: 'utility',
    canBeUsedExternally: true,
    async execute(message, args) {
        const msg = await message.reply('Pinging...');
        const latency = msg.createdTimestamp - message.createdTimestamp;
        msg.edit(`🏓 Pong! Latency is ${latency}ms.`);
    }
};
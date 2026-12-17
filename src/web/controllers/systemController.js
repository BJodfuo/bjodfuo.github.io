const consoleLogs = [];
const MAX_LOGS = 60;

exports.log = (message) => {
    const timestamp = new Date().toLocaleTimeString();
    const formatted = `[${timestamp}] ${message}`;
    console.log(formatted);
    consoleLogs.push(formatted);
    if (consoleLogs.length > MAX_LOGS) {
        consoleLogs.shift();
    }
};

exports.getLogs = (req, res) => {
    res.json(consoleLogs);
};

exports.control = async (req, res, client) => {
    const { action, announcement } = req.body;

    if (action === 'shutdown') {
        exports.log("[SYSTEM]: Force-Stop Instruction executing. Closing processes...");
        res.json({ message: "Shutting down the server. Connection severed." });
        setTimeout(() => process.exit(0), 1000);
    } else if (action === 'announce') {
        // if (!announcement) return res.status(400).json({ error: "Empty announcement payload." });

        // exports.log(`[SYSTEM]: Sending global announcement...`);
        // let sentCount = 0;
        // for (const [id, guild] of client.guilds.cache) {
        //     try {
        //         const systemChannel = guild.systemChannel || guild.channels.cache.find(ch => ch.isTextBased() && ch.viewable);
        //         if (systemChannel) {
        //             await systemChannel.send(announcement);
        //             sentCount++;
        //         }
        //     } catch (err) {
        //         exports.log(`[ERROR]: Failed broadcast inside: ${guild.name}`);
        //     }
        // }
       // res.json({ message: `Global broadcast executed across ${sentCount} servers.` });
       res.json({ message: `Initiating announcement failed. The feature has been disabled.` });
    } else {
        res.status(400).json({ error: "Invalid Action Code." });
    }
};
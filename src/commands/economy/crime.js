const { EmbedBuilder } = require('discord.js');
const economy = require('../../services/economyStore');

const CRIME_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes
const MIN_KEEP = 10; // never drop below this amount on a failed job

const CRIME_JOBS = [
    {
        id: 'pickpocket',
        title: 'Pickpocket',
        description: 'Slip into the crowd and steal from unsuspecting wallets. High chance, low payout.',
        aliases: ['pick', 'pocket', 'street'],
        successChance: 0.72,
        successRange: [25, 55],
        failLoss: (profile) => Math.min(20, Math.max(12, Math.floor(profile.aura * 0.08))),
        successText: [
            'slick fingers and a full pocket made this a clean grab.',
            'you vanished into the crowd with somebody else’s fortune.',
            'the mark never knew what hit them.',
            'you walk away with a heavier wallet and a lighter footprint.'
        ],
        failText: [
            'a guard caught the movement and you had to drop the goods.',
            'you got spotted and lost your haul in the scramble.',
            'a surprised victim screamed and ruined your escape.',
            'your hand got slapped and your pockets came up empty.'
        ]
    },
    {
        id: 'con',
        title: 'Con Artist',
        description: 'Play a long game. Bluff and charm your way into a fast payout.',
        aliases: ['confidence', 'trick', 'scam'],
        successChance: 0.58,
        successRange: [40, 80],
        failLoss: (profile) => Math.min(30, Math.max(15, Math.floor(profile.aura * 0.12))),
        successText: [
            'they believed every word and paid handsomely.',
            'you sold the story like a masterpiece and walked away richer.',
            'a perfect act earned you a fat stack.',
            'their trust was your ticket to profit.'
        ],
        failText: [
            'the mark saw through the lie and cut you off.',
            'the scheme blew up and you lost more than you planned.',
            'they called you out mid-sell and the deal died.',
            'your charm failed and the cops got nervous.'
        ]
    },
    {
        id: 'hacker',
        title: 'Hacker Job',
        description: 'Break into a secure system. High payout if you succeed, heavy consequences on failure.',
        aliases: ['hack', 'cyber', 'digital'],
        successChance: 0.45,
        successRange: [60, 110],
        failLoss: (profile) => Math.min(45, Math.max(25, Math.floor(profile.aura * 0.16))),
        successText: [
            'you bypassed every firewall and siphoned off the credits.',
            'the server spilled its secrets and your wallet got fatter.',
            'the exploit worked perfectly and the vault emptied.',
            'you ghosted through the network with a clean extraction.'
        ],
        failText: [
            'the trace flagged you and the system locked down.',
            'a security protocol triggered and your heist was cut short.',
            'your access got revoked and you paid the price.',
            'the digital alarm woke up the wrong people.'
        ]
    },
    {
        id: 'vault',
        title: 'Vault Job',
        description: 'Hit a high-value target. Rare success means a huge score, but failure costs you dearly.',
        aliases: ['bank', 'robbery', 'vaultbreaker'],
        successChance: 0.36,
        successRange: [80, 140],
        failLoss: (profile) => Math.min(60, Math.max(30, Math.floor(profile.aura * 0.2))),
        successText: [
            'you cracked the vault and walked out with the jackpot.',
            'the safe opened and the loot was yours.',
            'precision and nerves paid off in a massive haul.',
            'you ghosted through the vault with pockets full.'
        ],
        failText: [
            'the alarm shrieked and everything went downhill fast.',
            'the vault stayed shut and you fled empty-handed.',
            'the getaway blew up and you lost a huge chunk.',
            'the target was too well guarded for your crew.'
        ]
    },
    {
        id: 'smuggle',
        title: 'Smuggler',
        description: 'Move contraband through tight security. Good reward if you stay unseen.',
        aliases: ['smuggle', 'silkroad', 'sneak'],
        successChance: 0.52,
        successRange: [50, 90],
        failLoss: (profile) => Math.min(35, Math.max(20, Math.floor(profile.aura * 0.14))),
        successText: [
            'you slipped past the patrols and the goods sold for a hefty sum.',
            'the shipment arrived cleanly and the payoff was worth the risk.',
            'your hidden cargo crossed the border without a hitch.',
            'you moved the load smoothly and fattened your wallet.'
        ],
        failText: [
            'the border scan flagged your shipment and you lost most of it.',
            'a patrol intercepted the goods and your score shrank.',
            'customs found the contraband and the deal collapsed.',
            'the cargo got seized before you could collect.'
        ]
    },
    {
        id: 'heist',
        title: 'Heist',
        description: 'Pull off a coordinated robbery. High risk, huge payout, heavy penalties on failure.',
        aliases: ['heist', 'raid', 'rob'],
        successChance: 0.32,
        successRange: [90, 160],
        failLoss: (profile) => Math.min(70, Math.max(35, Math.floor(profile.aura * 0.22))),
        successText: [
            'the plan clicked and you walked away with a monstrous haul.',
            'every lock gave way and the payoff was legendary.',
            'the heist was surgical and the earnings were enormous.',
            'your crew hit the prize and the vault emptied into your hands.'
        ],
        failText: [
            'the cops showed up early and the operation collapsed.',
            'the plan fell apart and you lost far more than expected.',
            'the alarm tripped and you had to flee empty-handed.',
            'your crew got spooked and the score evaporated.'
        ]
    }
];

const normalizeJobKey = (value) => {
    if (!value) return null;
    return value.toString().trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
};

const resolveCrimeJob = (value) => {
    const normalized = normalizeJobKey(value);
    if (!normalized) return null;
    return CRIME_JOBS.find(job => {
        const keys = [job.id, job.title, ...(job.aliases || [])];
        return keys.some(key => normalizeJobKey(key) === normalized);
    });
};

const pickRandomJob = () => CRIME_JOBS[Math.floor(Math.random() * CRIME_JOBS.length)];

module.exports = {
    name: 'crime',
    description: 'Choose a crime job or let fate decide. Each job has its own risk, reward, and consequences.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'job',
            description: 'Optional crime job to attempt.',
            type: 3,
            required: false,
            choices: CRIME_JOBS.map(job => ({ name: job.title, value: job.id }))
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const userId = isSlash ? context.user.id : context.author.id;
        const userTag = isSlash ? context.user.tag : context.author.tag;

        let selectedJobValue = isSlash ? context.options.getString('job') : (args[0] || '');
        let chosenJob = selectedJobValue ? resolveCrimeJob(selectedJobValue) : null;
        if (selectedJobValue && !chosenJob) {
            const validNames = CRIME_JOBS.map(job => `${job.id} (${job.title})`).join(', ');
            const msg = `❌ Invalid crime job. Valid options are: ${validNames}.`;
            return isSlash ? context.reply({ content: msg, ephemeral: true }) : context.reply(msg);
        }

        const job = chosenJob || pickRandomJob();

        try {
            if (isSlash) await context.deferReply();

            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load your economy profile: ${error}`;
                return isSlash ? context.editReply({ content: msg }) : context.reply(msg);
            }

            const now = Date.now();
            const remaining = (profile.crimeCooldown || 0) - now;
            if (remaining > 0) {
                const mins = Math.ceil(remaining / 60000);
                const embed = new EmbedBuilder()
                    .setTitle('⏳ Crime Cooldown')
                    .setColor(0xffaa00)
                    .setDescription(`The heat is on you. Come back in **${mins} minute(s)** to run another job.`);
                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            const roll = Math.random();
            const successRoll = roll < job.successChance;
            let embed;
            let finalProfile = profile;
            let changeAmount = 0;

            if (successRoll) {
                changeAmount = Math.floor(Math.random() * (job.successRange[1] - job.successRange[0] + 1)) + job.successRange[0];
                const result = await economy.addAura(userId, changeAmount, 'crime', `Successful ${job.id} job.`);
                finalProfile = result.success ? result.profile : profile;
                const text = job.successText[Math.floor(Math.random() * job.successText.length)];

                embed = new EmbedBuilder()
                    .setTitle(`🕶️ ${job.title} Success`)
                    .setColor(0x2ecc71)
                    .setDescription(`${userTag} ${text}`)
                    .addFields(
                        { name: 'Job', value: job.title, inline: true },
                        { name: 'Payout', value: `**+${changeAmount} aura** ⚡`, inline: true },
                        { name: 'Balance', value: `**${finalProfile.aura} aura**`, inline: true }
                    );
            } else {
                changeAmount = job.failLoss(profile);
                if (changeAmount > 0) {
                    const result = await economy.removeAura(userId, changeAmount, 'crime', `Failed ${job.id} job.`);
                    finalProfile = result.success ? result.profile : profile;
                }
                const text = job.failText[Math.floor(Math.random() * job.failText.length)];

                embed = new EmbedBuilder()
                    .setTitle(`🚔 ${job.title} Failure`)
                    .setColor(0xe74c3c)
                    .setDescription(`${userTag} ${text}`)
                    .addFields(
                        { name: 'Job', value: job.title, inline: true },
                        { name: 'Loss', value: `**-${changeAmount} aura** 💀`, inline: true },
                        { name: 'Balance', value: `**${finalProfile.aura} aura**`, inline: true }
                    );
            }

            embed.setFooter({ text: 'Each job behaves differently—choose wisely or let luck decide.' })
                .setTimestamp();

            await economy.setProfileField(userId, 'crimeCooldown', now + CRIME_COOLDOWN_MS);
            return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
        } catch (err) {
            console.error('❌ [CRIME ERROR]:', err);
            const msg = '❌ An error occurred while executing the crime command.';
            if (isSlash) await context.editReply({ content: msg }).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};

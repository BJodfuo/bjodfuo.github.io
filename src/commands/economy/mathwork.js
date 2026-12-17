const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const economy = require('../../services/economyStore');

const MATH_COOLDOWN_MS = 30 * 1000; // 30 seconds

// Difficulty levels: [reward, penalty]
const DIFFICULTIES = [
    { name: 'Easy', reward: 10, penalty: 5 },
    { name: 'Medium', reward: 25, penalty: 12 },
    { name: 'Hard', reward: 40, penalty: 25 },
    { name: 'Insane', reward: 65, penalty: 45 },
    { name: 'Extreme', reward: 100, penalty: 75 }
];

function generateQuestion(difficultyIndex) {
    const d = DIFFICULTIES[difficultyIndex];
    let answer, display;

    if (difficultyIndex === 0) {
        // Easy: Addition/subtraction up to 50
        const op = Math.random() < 0.5 ? '+' : '-';
        let a = Math.floor(Math.random() * 40) + 10;
        let b = Math.floor(Math.random() * 40) + 10;
        if (op === '-' && b > a) [a, b] = [b, a];
        answer = op === '+' ? a + b : a - b;
        display = `${a} ${op} ${b}`;
    } else if (difficultyIndex === 1) {
        // Medium: Multi-digit addition/subtraction & basic multiplication/division
        const variant = Math.floor(Math.random() * 3);
        if (variant === 0) {
            let a = Math.floor(Math.random() * 15) + 3;
            let b = Math.floor(Math.random() * 15) + 3;
            answer = a * b;
            display = `${a} × ${b}`;
        } else if (variant === 1) {
            let b = Math.floor(Math.random() * 12) + 2;
            answer = Math.floor(Math.random() * 15) + 2;
            let a = answer * b;
            display = `${a} ÷ ${b}`;
        } else {
            let a = Math.floor(Math.random() * 100) + 20;
            let b = Math.floor(Math.random() * 100) + 20;
            let op = Math.random() < 0.5 ? '+' : '-';
            if (op === '-' && b > a) [a, b] = [b, a];
            answer = op === '+' ? a + b : a - b;
            display = `${a} ${op} ${b}`;
        }
    } else if (difficultyIndex === 2) {
        // Hard: 3-operand expressions & nested parentheses
        const variant = Math.floor(Math.random() * 3);
        if (variant === 0) {
            let a = Math.floor(Math.random() * 25) + 5;
            let b = Math.floor(Math.random() * 12) + 2;
            let c = Math.floor(Math.random() * 50) + 10;
            answer = a * b + c;
            display = `${a} × ${b} + ${c}`;
        } else if (variant === 1) {
            let a = Math.floor(Math.random() * 20) + 5;
            let b = Math.floor(Math.random() * 20) + 5;
            let c = Math.floor(Math.random() * 10) + 2;
            answer = (a + b) * c;
            display = `(${a} + ${b}) × ${c}`;
        } else {
            let b = Math.floor(Math.random() * 10) + 2;
            let ansPart = Math.floor(Math.random() * 15) + 2;
            let divident = ansPart * b;
            let c = Math.floor(Math.random() * 30) + 5;
            answer = ansPart - c;
            display = `${divident} ÷ ${b} - ${c}`;
        }
    } else if (difficultyIndex === 3) {
        // Insane: Exponents, larger operations, 3-step arithmetic
        const variant = Math.floor(Math.random() * 3);
        if (variant === 0) {
            // Squares and addition/subtraction: a² ± (b * c)
            let a = Math.floor(Math.random() * 15) + 5;
            let b = Math.floor(Math.random() * 12) + 2;
            let c = Math.floor(Math.random() * 10) + 2;
            answer = (a * a) - (b * c);
            display = `${a}² - ${b} × ${c}`;
        } else if (variant === 1) {
            // (a * b) - (c * d)
            let a = Math.floor(Math.random() * 20) + 5;
            let b = Math.floor(Math.random() * 15) + 2;
            let c = Math.floor(Math.random() * 15) + 2;
            let d = Math.floor(Math.random() * 10) + 2;
            answer = (a * b) - (c * d);
            display = `(${a} × ${b}) - (${c} × ${d})`;
        } else {
            // (a² + b) ÷ c
            let c = Math.floor(Math.random() * 8) + 2;
            let mult = Math.floor(Math.random() * 20) + 5;
            let target = c * mult;
            let a = Math.floor(Math.sqrt(target)) - 1;
            if (a < 2) a = 2;
            let b = target - (a * a);
            answer = mult;
            display = `(${a}² + ${b}) ÷ ${c}`;
        }
    } else {
        // Extreme: Cubes, powers, complex order of operations
        const variant = Math.floor(Math.random() * 3);
        if (variant === 0) {
            // Cubes: a³ + b² - c
            let a = Math.floor(Math.random() * 7) + 3; // 3^3 to 9^3
            let b = Math.floor(Math.random() * 12) + 3;
            let c = Math.floor(Math.random() * 50) + 10;
            answer = (a * a * a) + (b * b) - c;
            display = `${a}³ + ${b}² - ${c}`;
        } else if (variant === 1) {
            // Nested multi-step: ((a * b) - c)²
            let a = Math.floor(Math.random() * 8) + 2;
            let b = Math.floor(Math.random() * 6) + 2;
            let c = Math.floor(Math.random() * 5) + 1;
            let inner = (a * b) - c;
            answer = inner * inner;
            display = `((${a} × ${b}) - ${c})²`;
        } else {
            // Big arithmetic: (a * b) + (c³ ÷ d)
            let d = Math.floor(Math.random() * 4) + 2;
            let baseC = d * (Math.floor(Math.random() * 3) + 2);
            let cCube = baseC * baseC * baseC;
            let a = Math.floor(Math.random() * 30) + 10;
            let b = Math.floor(Math.random() * 25) + 5;
            answer = (a * b) + (cCube / d);
            display = `(${a} × ${b}) + (${baseC}³ ÷ ${d})`;
        }
    }

    return { d, display, answer };
}

module.exports = {
    name: 'mathwork',
    description: 'Solve a math problem. Correct answers earn aura, wrong answers lose aura.',
    category: 'economy',
    canBeUsedExternally: true,
    options: [
        {
            name: 'difficulty',
            description: 'Choose problem difficulty.',
            type: 3, // STRING
            required: false,
            choices: [
                { name: 'Easy', value: 'easy' },
                { name: 'Medium', value: 'medium' },
                { name: 'Hard', value: 'hard' },
                { name: 'Insane', value: 'insane' },
                { name: 'Extreme', value: 'extreme' }
            ]
        }
    ],
    async execute(context, args) {
        const isSlash = !context.author;
        const userId = isSlash ? context.user.id : context.author.id;

        let difficultyIndex = 1; // default Medium
        const inputDiff = isSlash 
            ? (context.options.getString('difficulty') || '').toLowerCase()
            : (args[0] || '').toLowerCase();

        if (inputDiff === 'easy') difficultyIndex = 0;
        else if (inputDiff === 'medium') difficultyIndex = 1;
        else if (inputDiff === 'hard') difficultyIndex = 2;
        else if (inputDiff === 'insane') difficultyIndex = 3;
        else if (inputDiff === 'extreme') difficultyIndex = 4;

        try {
            if (isSlash) await context.deferReply();

            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load your economy profile: ${error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const now = Date.now();
            const remaining = profile.workCooldown - now;
            if (remaining > 0) {
                const secs = Math.ceil(remaining / 1000);
                const embed = new EmbedBuilder()
                    .setTitle('⏳ Math Cooldown')
                    .setColor(0xffaa00)
                    .setDescription(`You need a breather. Come back in **${secs} second(s)**.`);
                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            const { d, display, answer } = generateQuestion(difficultyIndex);

            // Build answer buttons (correct answer + 3 distractors)
            const options = new Set([answer]);
            while (options.size < 4) {
                const offset = (Math.floor(Math.random() * 10) + 1) * (difficultyIndex + 1);
                const sign = Math.random() < 0.5 ? 1 : -1;
                options.add(answer + sign * offset);
            }
            const choices = Array.from(options).sort(() => Math.random() - 0.5);

            const questionEmbed = new EmbedBuilder()
                .setTitle('🧮 Math Work')
                .setColor(0x3498db)
                .setDescription(`**${display}**`)
                .addFields(
                    { name: 'Difficulty', value: d.name, inline: true },
                    { name: 'Reward', value: `**+${d.reward} aura**`, inline: true },
                    { name: 'Penalty', value: `**-${d.penalty} aura**`, inline: true }
                )
                .setFooter({ text: 'Choose the correct answer in 30 seconds.' })
                .setTimestamp();

            const row = new ActionRowBuilder();
            choices.forEach((choice, i) => {
                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`math_${choice}`)
                        .setLabel(String(choice))
                        .setStyle(i === 0 ? ButtonStyle.Primary : i === 1 ? ButtonStyle.Success : i === 2 ? ButtonStyle.Danger : ButtonStyle.Secondary)
                );
            });

            let reply;
            if (isSlash) {
                reply = await context.editReply({ embeds: [questionEmbed], components: [row], fetchReply: true });
            } else {
                reply = await context.reply({ embeds: [questionEmbed], components: [row], fetchReply: true });
            }

            const collector = reply.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 30000
            });

            collector.on('collect', async (interaction) => {
                if (interaction.user.id !== userId) {
                    return interaction.reply({ content: '❌ This isn\'t your math problem.', ephemeral: true });
                }

                const picked = parseInt(interaction.customId.replace('math_', ''), 10);
                const isCorrect = picked === answer;

                await economy.setProfileField(userId, 'workCooldown', now + MATH_COOLDOWN_MS);

                let finalProfile = profile;
                if (isCorrect) {
                    const addRes = await economy.addAura(userId, d.reward, 'mathwork', `Correct answer to ${display}.`);
                    if (addRes.success) finalProfile = addRes.profile;
                } else {
                    const penalty = Math.min(d.penalty, finalProfile.aura);
                    if (penalty > 0) {
                        const remRes = await economy.removeAura(userId, penalty, 'mathwork', `Wrong answer to ${display}.`);
                        if (remRes.success) finalProfile = remRes.profile;
                    }
                }

                const resultEmbed = new EmbedBuilder()
                    .setTitle(isCorrect ? '✅ Correct!' : '❌ Wrong!')
                    .setColor(isCorrect ? 0x2ecc71 : 0xe74c3c)
                    .setDescription(`The answer was **${answer}**.\nYou picked **${picked}**.`)
                    .addFields(
                        { name: isCorrect ? 'Earned' : 'Lost', value: isCorrect ? `**+${d.reward} aura** ⚡` : `**-${Math.min(d.penalty, profile.aura)} aura** 💀`, inline: true },
                        { name: 'New Balance', value: `**${finalProfile.aura} aura**`, inline: true }
                    )
                    .setFooter({ text: isCorrect ? 'Brainpower pays off.' : 'The numbers humbled you.' })
                    .setTimestamp();

                await interaction.update({ embeds: [resultEmbed], components: [] });
                collector.stop();
            });

            collector.on('end', async (collected) => {
                if (collected.size === 0) {
                    await economy.setProfileField(userId, 'workCooldown', now + MATH_COOLDOWN_MS);

                    let finalProfile = profile;
                    const penalty = Math.min(d.penalty, finalProfile.aura);
                    if (penalty > 0) {
                        const remRes = await economy.removeAura(userId, penalty, 'mathwork', `Didn't answer ${display} in time.`);
                        if (remRes.success) finalProfile = remRes.profile;
                    }

                    const expired = new EmbedBuilder()
                        .setTitle('⏳ Math Problem Expired')
                        .setColor(0xe74c3c)
                        .setDescription(`Time's up! The answer was **${answer}**. Failing to answer costs you **${penalty} aura**.`)
                        .addFields({ name: 'New Balance', value: `**${finalProfile.aura} aura**`, inline: true })
                        .setFooter({ text: 'Procrastination has a price.' })
                        .setTimestamp();
                    try {
                        if (isSlash) await context.editReply({ embeds: [expired], components: [] });
                        else await reply.edit({ embeds: [expired], components: [] });
                    } catch (err) { /* message may be gone */ }
                }
            });

        } catch (err) {
            console.error('❌ [MATHWORK ERROR]:', err);
            const msg = '❌ An error occurred while processing the math problem.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};
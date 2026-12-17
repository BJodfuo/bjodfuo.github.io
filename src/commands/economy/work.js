const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const economy = require('../../services/economyStore');

const WORK_COOLDOWN_MS = 30 * 1000; // 30 seconds

// Category helper builder to keep code clean while declaring 120+ variations
const createQuestion = (q, correctId) => {
    const opts = [
        { id: 'fix', label: 'Server Fix' },
        { id: 'pitch', label: 'Client Pitch' },
        { id: 'data', label: 'Data Entry' }
    ];
    return { question: q, correct: correctId, options: opts };
};

const WORK_QUESTIONS = [
    // --- 1. Software Engineering & Backend ---
    createQuestion('A major API endpoint is returning 500 internal server errors during peak hours.', 'fix'),
    createQuestion('The production database CPU usage hit 99% due to unindexed queries.', 'fix'),
    createQuestion('Users report that authentication tokens are expiring instantly on login.', 'fix'),
    createQuestion('An unexpected memory leak is crashing the primary server instance every hour.', 'fix'),
    createQuestion('The payment gateway webhooks are dropping incoming transaction confirmations.', 'fix'),
    createQuestion('Deployment pipeline broke because of a broken main branch build.', 'fix'),
    createQuestion('Microservices are timing out while communicating over the internal network.', 'fix'),
    createQuestion('Redis cache cluster ran out of memory, causing site slowdowns.', 'fix'),
    createQuestion('The WebSocket connections are dropping intermittently for live users.', 'fix'),
    createQuestion('SSL certificates expired on the primary production domain.', 'fix'),
    createQuestion('Rate-limiting logic failed, exposing endpoints to automated scraping.', 'fix'),
    createQuestion('Database migration script got stuck halfway through execution.', 'fix'),

    // --- 2. Cybersecurity & System Admin ---
    createQuestion('Suspicious DDoS traffic is spiking server bandwidth. What needs immediate action?', 'fix'),
    createQuestion('Automated logs flagged an unauthorized SSH login attempt on production.', 'fix'),
    createQuestion('A critical zero-day vulnerability was reported in a core backend library.', 'fix'),
    createQuestion('The firewall dropped access rules, leaving backend ports open to the public.', 'fix'),
    createQuestion('Ransomware signature detected on an isolated backup node.', 'fix'),
    createQuestion('API keys were accidentally committed to a public repository. Which task mitigates this?', 'fix'),
    createQuestion('SQL injection attempts detected in the public login form inputs.', 'fix'),
    createQuestion('DNS routing failure is preventing global clients from resolving the domain.', 'fix'),
    createQuestion('Cross-site scripting (XSS) vulnerability found in comment rendering.', 'fix'),
    createQuestion('Storage volume reached 100% capacity, halting write operations.', 'fix'),
    createQuestion('VPN service dropped connections for all remote developers.', 'fix'),
    createQuestion('Unusual admin permission escalations noticed in system audit logs.', 'fix'),

    // --- 3. Client Success & Sales Pitching ---
    createQuestion('A prospective Fortune 500 client wants a product demo before signing.', 'pitch'),
    createQuestion('An enterprise customer is considering renewing their annual contract.', 'pitch'),
    createQuestion('Key stakeholder wants a custom walkthrough of upcoming enterprise features.', 'pitch'),
    createQuestion('A high-value lead is comparing our pricing plans with a top competitor.', 'pitch'),
    createQuestion('Client reported dissatisfaction with onboarding and requested a sync call.', 'pitch'),
    createQuestion('The sales team needs to present the product roadmap to investors.', 'pitch'),
    createQuestion('A client wants to upgrade their tier but needs tailored API quotas.', 'pitch'),
    createQuestion('Customer advisory board requires a presentation on platform security.', 'pitch'),
    createQuestion('An active client expressed interest in beta testing our premium addon.', 'pitch'),
    createQuestion('Inbound lead submitted an inquiry regarding enterprise custom SLA terms.', 'pitch'),
    createQuestion('A churn-risk customer agreed to a retention meeting with the product team.', 'pitch'),
    createQuestion('Partner company requested a co-marketing presentation deck.', 'pitch'),

    // --- 4. Product Management & UX Research ---
    createQuestion('User onboarding bounce rate increased by 20%. Which team task addresses this strategy?', 'pitch'),
    createQuestion('Conducting user research interviews for the next major UI redesign.', 'pitch'),
    createQuestion('A client advisory team requested an alignment call for requested features.', 'pitch'),
    createQuestion('Gathering qualitative feedback from active beta testers on new tools.', 'pitch'),
    createQuestion('Synthesizing feature survey results to present to management.', 'pitch'),
    createQuestion('Pitching proposed feature prioritize lists to client representatives.', 'pitch'),
    createQuestion('Defining user persona requirements for the upcoming mobile client launch.', 'pitch'),
    createQuestion('Hosting a webinar to demo newly released dashboard widgets.', 'pitch'),
    createQuestion('Reviewing client feature request boards to prepare quarterly roadmaps.', 'pitch'),
    createQuestion('Negotiating feature delivery timelines with demanding enterprise partners.', 'pitch'),
    createQuestion('Presenting quarterly product value delivery to executive sponsors.', 'pitch'),
    createQuestion('Structuring customer interview scripts for upcoming usability testing.', 'pitch'),

    // --- 5. Data Entry & Database Management ---
    createQuestion('Your manager asks you to clean up 10,000 duplicate customer entries.', 'data'),
    createQuestion('Quarterly compliance requires updating user profile records manually.', 'data'),
    createQuestion('Analytics team requires clean CSV exports formatted and organized.', 'data'),
    createQuestion('Importing legacy user metadata into the newly formatted schema tables.', 'data'),
    createQuestion('Fixing mismatched user IDs across archived user account databases.', 'data'),
    createQuestion('Standardizing phone number formats across millions of contacts.', 'data'),
    createQuestion('Removing inactive and bounced email addresses from the main mailing list.', 'data'),
    createQuestion('Manual tagging of thousands of uncategorized transaction records.', 'data'),
    createQuestion('Mapping old product SKU codes to the updated catalog indexes.', 'data'),
    createQuestion('Converting raw text survey responses into structured database rows.', 'data'),
    createQuestion('Updating employee permission flags across internal directory records.', 'data'),
    createQuestion('Auditing system logs to remove redundant debugging info strings.', 'data'),

    // --- 6. Analytics & Financial Operations ---
    createQuestion('Reconciling end-of-month billing reports against payment gateway invoices.', 'data'),
    createQuestion('Organizing tax documentation records into structural audit folders.', 'data'),
    createQuestion('Updating spreadsheet ledger entries for company expense reimbursements.', 'data'),
    createQuestion('Categorizing raw expense receipts uploaded by remote team members.', 'data'),
    createQuestion('Formatting quarterly revenue metrics into organized master spreadsheets.', 'data'),
    createQuestion('Verifying payout ledger records before processing payroll transfers.', 'data'),
    createQuestion('Cross-checking inventory stock numbers with database warehouse counts.', 'data'),
    createQuestion('Processing subscription cancellation refund entries in ledger files.', 'data'),
    createQuestion('Standardizing currency exchange values across historical sales data.', 'data'),
    createQuestion('Cataloging vendor invoice numbers for the accounting department.', 'data'),
    createQuestion('Organizing chargeback dispute records for merchant bank reviews.', 'data'),
    createQuestion('Inputting manual wire transfer records into the master finance portal.', 'data'),

    // --- 7. Quality Assurance & Bug Triage ---
    createQuestion('Automated integration tests failed across 15 critical endpoints.', 'fix'),
    createQuestion('A visual regression bug misaligned primary call-to-action buttons.', 'fix'),
    createQuestion('QA found an issue where items remain in cart after complete checkout.', 'fix'),
    createQuestion('Mobile web views break on screens smaller than 375px wide.', 'fix'),
    createQuestion('Dark mode toggle causes unreadable text contrast on user profiles.', 'fix'),
    createQuestion('Users report that pressing back button clears their saved form inputs.', 'fix'),
    createQuestion('File upload component hangs indefinitely when uploading .png files.', 'fix'),
    createQuestion('Localization bug displays raw translation keys instead of translated text.', 'fix'),
    createQuestion('Search filter drop-down menus close before selecting an option.', 'fix'),
    createQuestion('Password reset emails contain expired links immediately upon sending.', 'fix'),
    createQuestion('Infinite scroll component stops loading additional items after page 2.', 'fix'),
    createQuestion('Video playback controls overlap with subtitle layers on Safari browsers.', 'fix'),

    // --- 8. Technical Support & Operations ---
    createQuestion('Customer service queue flooded with complaints about broken login tokens.', 'fix'),
    createQuestion('Internal dashboard loading times exceeded 30 seconds for all agents.', 'fix'),
    createQuestion('Automated cron jobs failed to trigger daily user summary reports.', 'fix'),
    createQuestion('Third-party SMS verification provider service went offline unexpectedly.', 'fix'),
    createQuestion('Email notifications queued up and halted delivery to 50,000 users.', 'fix'),
    createQuestion('Webhook integration with client Slack workspaces stopped broadcasting.', 'fix'),
    createQuestion('Internal staging environment crashed, blocking QA verification.', 'fix'),
    createQuestion('File storage bucket permissions misconfigured, blocking user downloads.', 'fix'),
    createQuestion('API rate limits kicking in prematurely for verified enterprise keys.', 'fix'),
    createQuestion('System clock drifted across cluster nodes, causing token validation fails.', 'fix'),
    createQuestion('Search indexing service crashed, returning zero results site-wide.', 'fix'),
    createQuestion('Export to PDF functionality throwing memory limit crashes.', 'fix'),

    // --- 9. Content, PR & Marketing Operations ---
    createQuestion('Client brand guidelines require updated copy reviews before launch.', 'pitch'),
    createQuestion('Preparing executive briefing points for an upcoming industry panel.', 'pitch'),
    createQuestion('Creating product positioning slides for a press release event.', 'pitch'),
    createQuestion('Drafting product feature announcements for community newsletters.', 'pitch'),
    createQuestion('Pitching joint integration features to a strategic partner network.', 'pitch'),
    createQuestion('Coordinating launch campaign messaging across external media channels.', 'pitch'),
    createQuestion('Presenting social media outreach performance results to shareholders.', 'pitch'),
    createQuestion('Drafting sponsorship proposal details for an upcoming tech summit.', 'pitch'),
    createQuestion('Outlining product value propositions for upcoming ad campaigns.', 'pitch'),
    createQuestion('Hosting an internal town hall to pitch new company initiatives.', 'pitch'),
    createQuestion('Engaging community leaders to showcase upcoming platform updates.', 'pitch'),
    createQuestion('Building promotional deck materials for international expansion.', 'pitch'),

    // --- 10. Human Resources & Legal Compliance ---
    createQuestion('Organizing confidential employee record files into compliant database archives.', 'data'),
    createQuestion('Updating annual policy acknowledgement records across all departments.', 'data'),
    createQuestion('Cataloging contractor NDA agreements into centralized tracking storage.', 'data'),
    createQuestion('Logging mandatory employee training completion timestamps.', 'data'),
    createQuestion('Structuring incoming candidate resumes into organized applicant databases.', 'data'),
    createQuestion('Standardizing internal job descriptions across corporate archives.', 'data'),
    createQuestion('Cross-referencing background check status markers in candidate logs.', 'data'),
    createQuestion('Archiving legacy benefit enrollment paperwork into digital tables.', 'data'),
    createQuestion('Organizing remote worker country jurisdiction codes for compliance.', 'data'),
    createQuestion('Formatting exit interview qualitative notes into master spreadsheets.', 'data'),
    createQuestion('Updating equipment tracking serial numbers assigned to team members.', 'data'),
    createQuestion('Cataloging security badge access levels in the facilities registry.', 'data')
];

const WORK_QUOTES = [
    'locked in, put in the grind, and stacked some serious effort.',
    'clocked in and outdid every expectation.',
    'put their head down and worked the shift like a machine.',
    'crushed the workload and earned every single bit of that aura.',
    'showed up early, worked late, and set the standard.',
    'grinded with pure focus and let the results speak.',
    'tackled the day with unmatched work ethic.',
    'did the unglamorous graft that builds greatness.'
];

module.exports = {
    name: 'work',
    description: 'Put in the grind and earn 5-30 aura for your global balance.',
    category: 'economy',
    canBeUsedExternally: true,
    async execute(context) {
        const isSlash = !context.author;
        const userId = isSlash ? context.user.id : context.author.id;
        const userTag = isSlash ? context.user.tag : context.author.tag;

        try {
            if (isSlash) await context.deferReply();

            const { success, profile, error } = await economy.getProfile(userId);
            if (!success) {
                const msg = `❌ Failed to load your economy profile: ${error}`;
                return isSlash ? context.editReply(msg) : context.reply(msg);
            }

            const now = Date.now();
            const remaining = (profile.workCooldown || 0) - now;
            if (remaining > 0) {
                const secs = Math.ceil(remaining / 1000);
                const embed = new EmbedBuilder()
                    .setTitle('⏳ Work Cooldown')
                    .setColor(0xffaa00)
                    .setDescription(`You're still on shift. Come back in **${secs} second(s)** to grind more aura.`);
                return isSlash ? context.editReply({ embeds: [embed] }) : context.reply({ embeds: [embed] });
            }

            // Pick a random question from 120+ variations
            const question = WORK_QUESTIONS[Math.floor(Math.random() * WORK_QUESTIONS.length)];
            const quote = WORK_QUOTES[Math.floor(Math.random() * WORK_QUOTES.length)];

            // Shuffle button array order on each run so correct answer isn't always in same slot
            const shuffledOptions = [...question.options].sort(() => Math.random() - 0.5);

            const challengeEmbed = new EmbedBuilder()
                .setTitle('🧠 Work Mini-Game')
                .setColor(0x3498db)
                .setDescription(`${userTag}, answer the question correctly to earn a bigger payout.\nCorrect = **30 aura** | Incorrect/Timeout = **5 aura**`)
                .addFields(
                    { name: 'Situation', value: question.question, inline: false },
                    { name: 'How to play', value: 'Select the task that best matches the situation below.', inline: false }
                )
                .setFooter({ text: 'This is a skill-based work challenge.' })
                .setTimestamp();

            const row = new ActionRowBuilder().addComponents(
                shuffledOptions.map(option =>
                    new ButtonBuilder()
                        .setCustomId(option.id)
                        .setLabel(option.label)
                        .setStyle(ButtonStyle.Primary)
                )
            );

            const prompt = isSlash
                ? await context.editReply({ embeds: [challengeEmbed], components: [row] })
                : await context.reply({ embeds: [challengeEmbed], components: [row], fetchReply: true });

            const collector = prompt.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: 20000
            });

            const resolveResult = async (selected, timedOut = false) => {
                const won = !timedOut && selected === question.correct;
                const earned = won ? 30 : 5;
                const result = await economy.addAura(userId, earned, 'work', won ? 'Answered work mini-game correctly.' : 'Missed work mini-game question.');
                const finalProfile = result.success ? result.profile : profile;
                await economy.setProfileField(userId, 'workCooldown', now + WORK_COOLDOWN_MS);

                const title = won ? '💰 Work Challenge Won' : '⚠️ Work Challenge Result';
                const description = won
                    ? `**${userTag}** ${quote}\n\n**Outcome:** Correct choice! Earned maximum payout.`
                    : timedOut
                        ? `**${userTag}** ran out of time on the shift! Earned a partial bonus.`
                        : `**${userTag}** made the wrong call on this task! Earned a partial bonus.`;

                const resultEmbed = new EmbedBuilder()
                    .setTitle(title)
                    .setColor(won ? 0x2ecc71 : 0xe74c3c)
                    .setDescription(description)
                    .addFields(
                        { name: 'Earned', value: `**+${earned} aura** ⚡`, inline: true },
                        { name: 'New Balance', value: `**${finalProfile.aura} aura**`, inline: true }
                    )
                    .setFooter({ text: 'BECOME ADONIS! Be the grind.' })
                    .setTimestamp();

                const updatePayload = { embeds: [resultEmbed], components: [] };
                if (isSlash) await context.editReply(updatePayload).catch(() => null);
                else await prompt.edit(updatePayload).catch(() => null);
            };

            collector.on('collect', async (interaction) => {
                if (interaction.user.id !== userId) {
                    return interaction.reply({ content: '❌ This is not your shift.', ephemeral: true });
                }

                await resolveResult(interaction.customId);
                await interaction.deferUpdate().catch(() => null);
                collector.stop();
            });

            collector.on('end', async (collected) => {
                if (collected.size === 0) {
                    await resolveResult(null, true);
                }
            });

            return;
        } catch (err) {
            console.error('❌ [WORK ERROR]:', err);
            const msg = '❌ An error occurred while executing the work command.';
            if (isSlash) await context.editReply(msg).catch(() => null);
            else context.reply(msg).catch(() => null);
        }
    }
};
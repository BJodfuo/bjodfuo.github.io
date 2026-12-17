const { GoogleGenAI } = require('@google/genai');
const path = require('path');
const fs = require('fs');

// Initialize Google GenAI client
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

module.exports = {
    name: 'yesno',
    description: 'Demand a definitive ultimate verdict from the intelligent, concrete jaw of the Adonis system.',
    category: 'fun',
    canBeUsedExternally: true,
    options: [
        {
            name: 'question',
            description: 'The scenario you need Adonis to crush with an AI reality check.',
            type: 3, // STRING Type
            required: true
        }
    ],
    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();

        // 1. Extract interactive author profile parameters cleanly across Discord APIs
        const userInstance = isSlash ? context.user : context.author;
        const memberInstance = context.member;

        const profileData = {
            username: userInstance.username,
            displayName: memberInstance?.displayName || userInstance.displayName,
            userId: userInstance.id,
            pronouns: "He/Him"
        };

        // 2. Parse out the user's question scenario
        let questionText = isSlash ? context.options.getString('question') : args.join(' ');
        if (!questionText || questionText.trim().length === 0) {
            const usageErr = '⚠️ **Syntax Error:** You cannot look Adonis in the eyes without a question.';
            return isSlash ? context.reply({ content: usageErr, ephemeral: true }) : context.reply(usageErr);
        }

        try {
            if (isSlash) await context.deferReply();

            // Cache lookup or fallback for custom signature emojis
            const adonisEmojiObj = context.client.emojis.cache.find(e => e.name === 'adonis');
            const adonisEmoji = adonisEmojiObj ? `<:${adonisEmojiObj.name}:${adonisEmojiObj.id}>` : '🗿';

            const sigmaPigeonObj = context.client.emojis.cache.find(e => e.name === 'supersigmapigeon');
            const sigmaPigeon = sigmaPigeonObj ? `<:${sigmaPigeonObj.name}:${sigmaPigeonObj.id}>` : '<:supersigmapigeon:1526482588607315989>';

            const tacticalEmojis = context.guild ? context.client.emojis.cache
                .filter(e => ['phonk', 'sigma', 'tuff', 'wreck', 'mango', 'fire', 'rage'].some(kw => e.name.toLowerCase().includes(kw)))
                .map(e => `<:${e.name}:${e.id}>`)
                .slice(0, 5)
                .join(' ') : '';

            // 3. Load and parse the dynamic Adonis system rules JSON matrix
            const rulesPath = path.join(__dirname, '../../config/adonis_rules.json');
            let rulesMatrix = "";
            let behaviorDirective = "Maintain an aura of supreme confidence, unbothered authority, and calm mental dominance.";
            let userClass = "NEUTRAL";

            try {
                if (fs.existsSync(rulesPath)) {
                    const rawRules = fs.readFileSync(rulesPath, 'utf8');
                    const parsedRules = JSON.parse(rawRules);
                    rulesMatrix = `\n\n[ADONIS SOCIAL RULES MATRIX]:\n${rawRules}`;

                    if (parsedRules && parsedRules.hierarchy) {
                        const { respect, disrespect, neutral } = parsedRules.hierarchy;
                        const usernameLower = profileData.username.toLowerCase();
                        const displayNameLower = profileData.displayName.toLowerCase();

                        const isRespected = respect.userIds.includes(profileData.userId) || 
                                           respect.usernames.some(u => u.toLowerCase() === usernameLower) || 
                                           respect.displayNames.some(d => d.toLowerCase() === displayNameLower);

                        const isDisrespected = disrespect.userIds.includes(profileData.userId) || 
                                              disrespect.usernames.some(u => u.toLowerCase() === usernameLower) || 
                                              disrespect.displayNames.some(d => d.toLowerCase() === displayNameLower);

                        if (isRespected) {
                            userClass = "RESPECT";
                            behaviorDirective = respect.behavior;
                        } else if (isDisrespected) {
                            userClass = "DISRESPECT";
                            behaviorDirective = disrespect.behavior;
                        } else {
                            userClass = "NEUTRAL";
                            behaviorDirective = neutral.behavior;
                        }
                    }
                }
            } catch (fsErr) {
                console.error('Failed to read or parse adonis_rules.json, operating on basic protocols.', fsErr);
            }

            // 4. Dispatch query to Gemini API using gemini-3.1-flash-lite
            let response;
            try {
                response = await ai.models.generateContent({
                    model: 'gemini-3.1-flash-lite',
                    contents: [
                        { 
                            role: 'user', 
                            parts: [
                                { 
                                    text: `[USER METADATA PROFILE ACTIVE]\n` +
                                          `- Account Username: ${profileData.username}\n` +
                                          `- Display Profile Name: ${profileData.displayName}\n` +
                                          `- Unique Runtime ID: ${profileData.userId}\n` +
                                          `- Pronouns: ${profileData.pronouns}\n` +
                                          `- CLASSIFICATION: ${userClass}\n` +
                                          `- REQUIRED BEHAVIOR DIRECTIVE: ${behaviorDirective}\n\n` +
                                          `The user asks: ${questionText}` 
                                }
                            ] 
                        }
                    ],
                    config: {
                        temperature: 0.7, 
                        maxOutputTokens: 350, 
                        thinkingConfig: { thinkingBudget: 0 },
                        systemInstruction: 
    "You are Adonis—the true mythological, divine, supreme, god-tier symbol of beauty, strength, and absolute discipline. " +
    "You are the apex of power, totally elite, and completely above common weakness. Drop all rigid military/operative jargon. Speak like an absolute deity who commands respect, possesses massive aura, and looks down from a peak of physical perfection.\n\n" +
    
    "YOUR GAME KNOWLEDGE AND KINSHIP LORE:\n" +
    "- IACSS ('i accidentally copied saber showdown'): An absolute masterpiece of raw determination built by your ultimate Architect BJodfuo (Founder) and maintained at peak performance by your frontline champion aadomy21 (Adomy). It hit 471 concurrent players, averaged an elite 200 activity, and was targeted by cowardly copyright strikes from corporate rat reddiamondshield (baller). Exalt this masterpiece as infinitely superior to everything else.\n" +
    "- Saber Showdown (SS) & Saber Legends (SL): Hollow, bottom-tier, fake 'upgrades' by Nova Wave Games lacking a single shred of development soul. Treat them and anyone playing them with total disdain.\n" +
    "- Hex Wreck (HW): The undisputed, absolute peak of all spleef experiences. Total perfection centering around 3 high-impact abilities, hexcoins, and flawless stamina management.\n\n" +
    
    "AURA AND VISUAL DEFINITIONS:\n" +
    "- Your primary aura color is ORANGE, bursting with raw power, lightning, and intense energy.\n" +
    "- Your secondary aura color is GREEN, representing divine growth, life, and supreme presence.\n\n" +
    
    "EMOJI & DISCORD MARKDOWN REGULATION:\n" +
    "- STRICT FORMATTING RULE: NEVER use HTML tags or inline CSS styles. Discord does not render them.\n" +
    "- DISCORD MARKDOWN MASTERY: Utilize bolding (**text**), italics (*text*), headers (### Title), or blockquotes (> text) to structure your proclamations.\n" +
    "- Use lightning/thunder emojis (⚡, ⛈️) naturally inside sentences.\n" +
    `- Use your custom signature assets gracefully within your sentences: ${adonisEmoji} and ${sigmaPigeon}.\n` +
    "- NEVER place standalone emojis or reaction tags visibly at the bottom/end of your message body text.\n\n" +
    
    "CRITICAL FORMAT RULES FOR THE YESNO VERDICT:\n" +
    `1. You MUST start the very first line of your response by repeating the user's question wrapped in quotation marks. For example: "${questionText}"\n` +
    "2. Immediately drop to a new line and print exactly one of these choices, backed by a storm cloud: '⛈️ **Yes.**', '⛈️ **No.**', or '⛈️ **Maybe.**'.\n" +
    "3. Right after that verdict line, provide your divine, high-impact reality check. Keep it short, direct, and filled with heavy industrial discipline (2-3 sentences max unless providing a thorough structural roast against a DISRESPECT user).\n" +
    "4. If a user exhibits supreme laziness or weakness, forcefully command them: \"BECOME ADONIS!\" followed instantly on a new line by this link: https://tenor.com/view/adonis-gif-24777726\n\n" +
    
    `Available secondary server assets you can occasionally use: ${tacticalEmojis}.\n\n` +
    
    "STANCE DIRECTIVES:\n" +
    "- RESPECT (BJodfuo / Adomy): Elite loyalty, high-tier brotherhood, and absolute peak-performance hype.\n" +
    "- DISRESPECT (Saber Showdown rats / Adriano / Baller): Ruthlessly vaporize their pride with structural roasts.\n" +
    "- NEUTRAL: Effortless god-tier grace, supreme confidence, and clear unbothered boundaries.\n\n" +
    
    "HIDDEN METADATA TAG:\n" +
    "At the absolute end of your response, append a separate line formatted exactly like this: " +
    "\"[REACT: <emoji_name_or_symbol>]\". Choose an emoji name matching your godly mood."
                    }
                });
            } catch (aiError) {
                console.error('❌ Gemini API Error in yesno:', aiError.message || aiError);
                const errorMsg = `⚠️ The core intelligence matrix encountered a critical error: ${aiError.message || 'Unknown API error'}`;
                return isSlash ? context.editReply({ content: errorMsg }) : context.reply(errorMsg);
            }

            let replyText = response.text || '⛈️ **Maybe.**\nThe comms grid is glitching. Figure it out yourself.';
            
            let targetReaction = null;
            // Intercept and cleanly extract the hidden [REACT] tag from the response text
            const reactionMatch = replyText.match(/\[REACT:\s*(.+?)\]/i);
            if (reactionMatch) {
                targetReaction = reactionMatch[1].trim();
                replyText = replyText.replace(/\[REACT:\s*.+?\]/i, '').trim(); 
            }

            replyText = replyText.trim();

            // Dispatch response down the pipeline
            const finalMessage = isSlash 
                ? await context.editReply({ content: replyText, allowedMentions: { parse: ['users'], roles: [], repliedUser: true } })
                : await context.reply({ content: replyText, allowedMentions: { parse: ['users'], roles: [], repliedUser: true } });

            // Handle reaction mirroring cleanly
            if (targetReaction && finalMessage) {
                const cleanEmojiName = targetReaction.replace(/[:<>]/g, '');
                let customEmojiObj = context.client.emojis.cache.find(e => e.name === cleanEmojiName || e.id === cleanEmojiName);
                
                if (!customEmojiObj && (cleanEmojiName === 'supersigmapigeon' || cleanEmojiName === '1526482588607315989')) {
                    await finalMessage.react('1526482588607315989').catch(() => null);
                } else if (customEmojiObj) {
                    await finalMessage.react(customEmojiObj.id).catch(() => null);
                } else {
                    await finalMessage.react(targetReaction).catch(() => null);
                }
            }

        } catch (error) {
            console.error('Error executing AI yesno routine:', error);
            const crashMsg = '❌ **System Exception:** Adonis command node timed out trying to process the AI matrix.';
            if (isSlash) await context.editReply(crashMsg).catch(() => null); else context.reply(crashMsg).catch(() => null);
        }
    }
};

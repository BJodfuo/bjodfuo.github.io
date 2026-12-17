const { AttachmentBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    name: 'tts',
    description: 'Converts your text into an audio file using free, unlimited text-to-speech.',
    category: 'fun',
    canBeUsedExternally: true, // Allows user-installable global cloud app execution
    options: [
        {
            name: 'text',
            description: 'The message you want converted into speech (Max 200 characters).',
            type: 3, // STRING Type
            required: true
        }
    ],
    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();

        // 1. Parse string arguments dynamically across both runtime pipelines
        let ttsText = '';
        if (isSlash) {
            ttsText = context.options.getString('text');
        } else {
            ttsText = args.join(' ');
        }

        // Error Guard: Missing text
        if (!ttsText || ttsText.trim().length === 0) {
            const usageErr = '⚠️ **Syntax Error:** Please provide some text to convert to speech!\n• Example: `/tts text: Hello world` or `a!tts testing one two`';
            return isSlash ? context.reply({ content: usageErr, ephemeral: true }) : context.reply(usageErr);
        }

        // Error Guard: Character limit (Google Translate TTS limit)
        if (ttsText.length > 200) {
            const limitErr = `⚠️ **Length Error:** Please keep your text under 200 characters! Your text is currently **${ttsText.length}** characters long.`;
            return isSlash ? context.reply({ content: limitErr, ephemeral: true }) : context.reply(limitErr);
        }

        try {
            // Defer execution tracking cleanly to allow API response processing time limits
            if (isSlash) await context.deferReply();

            // 2. Format the Google Translate public TTS query URL
            const formattedText = encodeURIComponent(ttsText.trim());
            const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${formattedText}&tl=en&total=1&idx=0&textlen=${ttsText.length}&client=tw-ob`;

            // 3. Fetch the audio payload
            const response = await fetch(ttsUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            });

            if (!response.ok) throw new Error('TTS upstream stream payload failure.');

            // 4. Convert stream response to Buffer safely
            const arrayBuffer = await response.arrayBuffer();
            const audioBuffer = Buffer.from(arrayBuffer);

            // 5. Generate message attachment
            const audioAttachment = new AttachmentBuilder(audioBuffer, { name: 'adonis-tts.mp3' });
            const successMessage = `🔊 **TTS Generation Complete!**\n*"${ttsText.trim()}"*`;

            if (isSlash) {
                await context.editReply({ content: successMessage, files: [audioAttachment] });
            } else {
                await context.reply({ content: successMessage, files: [audioAttachment] });
            }

        } catch (error) {
            console.error('Error executing query text-to-speech conversion:', error);
            const errMsg = '❌ The text-to-speech generator engine ran into an error or timed out.';
            if (isSlash) await context.editReply({ content: errMsg }).catch(() => null); 
            else context.reply(errMsg).catch(() => null);
        }
    }
};
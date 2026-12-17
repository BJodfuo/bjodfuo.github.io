const { ApplicationCommandOptionType, AttachmentBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    name: 'generateimage',
    description: 'Generates high-quality images from text prompts (Free & Unlimited).',
    category: 'fun',
    canBeUsedExternally: true,
    options: [
        {
            name: 'prompt',
            description: 'The detailed text description of the image you want to generate.',
            type: ApplicationCommandOptionType.String,
            required: true
        },
        {
            name: 'model',
            description: 'Model architecture engine (Default: Turbo - Fastest)',
            type: ApplicationCommandOptionType.String,
            required: false,
            choices: [
                { name: 'Turbo (Fastest Rendering)', value: 'turbo' },
                { name: 'FLUX.1 (Highest Quality)', value: 'flux' }
            ]
        }
    ],
    async execute(context, args, client) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
        const user = isSlash ? context.user : (context.author || context.user);
        
        let promptText = '';
        let modelEngine = 'turbo'; // Defaulted to fastest engine

        // Extract parameters based on execution context
        if (isSlash) {
            promptText = context.options.getString('prompt');
            modelEngine = context.options.getString('model') || 'turbo';
        } else {
            if (!args || args.length === 0) {
                return context.reply('❌ Please provide a prompt! Usage: `a!generateimage <your prompt here>`');
            }
            promptText = args.join(' ');
        }

        // Defer response to allow rendering time
        if (isSlash) {
            await context.deferReply();
        } else {
            var statusMsg = await context.reply('🎨 **Adonis AI:** Rendering image, please wait...');
        }

        try {
            const seed = Math.floor(Math.random() * 1000000);
            const encodedPrompt = encodeURIComponent(promptText);
            
            // Primary & Fallback Endpoints targeting Turbo engine
            const primaryUrl = `https://gen.pollinations.ai/image/${encodedPrompt}?width=1024&height=1024&seed=${seed}&model=${modelEngine}&nologo=true`;
            const fallbackUrl = `https://image.pollinations.ai/prompt/${encodedPrompt}?width=1024&height=1024&seed=${seed}&model=${modelEngine}&nologo=true`;

            const headers = {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
            };

            let response = await fetch(primaryUrl, { headers });
            let contentType = response.headers.get('content-type') || '';

            if (!response.ok || !contentType.startsWith('image/')) {
                response = await fetch(fallbackUrl, { headers });
                contentType = response.headers.get('content-type') || '';
            }

            if (!response.ok || !contentType.startsWith('image/')) {
                throw new Error(`API returned non-image payload (Status ${response.status}).`);
            }

            const imageBuffer = Buffer.from(await response.arrayBuffer());
            const attachment = new AttachmentBuilder(imageBuffer, { name: 'generated_image.png' });

            // Rich Embed showing prompter attribution
            const embed = new EmbedBuilder()
                .setTitle('🎨 AI Image Generator')
                .setAuthor({ 
                    name: `Prompted by ${user.tag}`, 
                    iconURL: user.displayAvatarURL({ dynamic: true }) 
                })
                .setDescription(`**Prompt:** ${promptText}`)
                .addFields(
                    { name: '⚙️ Engine', value: `\`${modelEngine.toUpperCase()}\``, inline: true },
                    { name: '🎲 Seed', value: `\`${seed}\``, inline: true },
                    { name: '📐 Resolution', value: '`1024x1024`', inline: true }
                )
                .setImage('attachment://generated_image.png')
                .setColor(0x5865F2)
                .setFooter({ text: 'Adonis AI • Unlimited Free Generations', iconURL: client.user.displayAvatarURL() })
                .setTimestamp();

            const payload = {
                embeds: [embed],
                files: [attachment]
            };

            if (isSlash) {
                await context.editReply(payload);
            } else {
                await statusMsg.delete().catch(() => null);
                await context.reply(payload);
            }

        } catch (error) {
            console.error('❌ Image Generation Error:', error);
            const errorText = `❌ **Generation Failed:** ${error.message || 'API engine unreachable.'}`;
            
            if (isSlash) {
                await context.editReply({ content: errorText });
            } else if (statusMsg) {
                await statusMsg.edit(errorText);
            } else {
                await context.reply(errorText);
            }
        }
    }
};

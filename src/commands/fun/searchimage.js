const { EmbedBuilder } = require('discord.js');

module.exports = {
    name: 'searchimage',
    description: 'Pulls a completely random, live photo matching your keyword from the Wikipedia media archives.',
    category: 'fun', // Drops straight into the user-installable global cloud app configuration
    canBeUsedExternally: true,
    options: [
        {
            name: 'query',
            description: 'The topic or object keyword search string (e.g., Mango, Tokyo, Spaceship).',
            type: 3, // STRING Type
            required: true
        }
    ],
    async execute(context, args) {
        const isSlash = typeof context.isChatInputCommand === 'function' && context.isChatInputCommand();
        
        // 1. Parse search term arguments dynamically across runtime pipelines
        let queryKeyword = '';
        if (isSlash) {
            queryKeyword = context.options.getString('query');
        } else {
            queryKeyword = args.join(' ');
        }

        // Error Guard: Missing basic criteria parameter metrics
        if (!queryKeyword || queryKeyword.trim().length === 0) {
            const usageErr = '⚠️ **Syntax Error:** Please provide a valid topic string to look up!\n• Example: `/searchimage query: Mango` or `a!searchimage Tokyo`';
            return isSlash ? context.reply({ content: usageErr, ephemeral: true }) : context.reply(usageErr);
        }

        try {
            // Defer execution tracking cleanly to allow API response processing time limits
            if (isSlash) await context.deferReply();

            // Format query string correctly for Wikipedia Media API pipelines (Capitalize First Letter)
            const formattedQuery = queryKeyword.trim().charAt(0).toUpperCase() + queryKeyword.trim().slice(1);

            // 2. Fetch all image file names attached to that specific Wikipedia node page gallery
            const apiURL = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(formattedQuery)}&prop=images&imlimit=500&format=json`;
            const response = await fetch(apiURL);
            const data = await response.json();
            
            const pages = data.query?.pages;
            if (!pages) throw new Error('Invalid registry payload metadata.');
            
            const pageId = Object.keys(pages)[0];
            const imagesArray = pages[pageId]?.images;

            // Error Catching: Page doesn't exist or holds zero active media files
            if (pageId === '-1' || !imagesArray || imagesArray.length === 0) {
                const noResult = `❌ **Search Error:** No archived media databases or gallery galleries discovered for: **${formattedQuery}**`;
                return isSlash ? context.editReply(noResult) : context.reply(noResult);
            }

            // Filter out non-image files (like audio clips, SVG framework elements, or system site icons)
            const validImages = imagesArray.filter(img => 
                img.title.toLowerCase().endsWith('.jpg') || 
                img.title.toLowerCase().endsWith('.png') || 
                img.title.toLowerCase().endsWith('.jpeg') ||
                img.title.toLowerCase().endsWith('.gif')
            );

            if (validImages.length === 0) {
                const noValidMedia = `⚠️ No high-resolution photo assets found in the media cluster for **${formattedQuery}**.`;
                return isSlash ? context.editReply(noValidMedia) : context.reply(noValidMedia);
            }

            // 3. Select a completely random picture metadata token index from the filtered pool
            const randomImageFile = validImages[Math.floor(Math.random() * validImages.length)].title;

            // 4. Query the direct hotlink asset URL for that specific random file name string
            const imageInfoURL = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(randomImageFile)}&prop=imageinfo&iiprop=url&format=json`;
            const imageResponse = await fetch(imageInfoURL);
            const imageData = await imageResponse.json();
            
            const imagePages = imageData.query.pages;
            const imagePageId = Object.keys(imagePages)[0];
            const finalImageUrl = imagePages[imagePageId]?.imageinfo?.[0]?.url;

            if (!finalImageUrl) {
                throw new Error('Target source URL parsing layer failure.');
            }

            // 5. Build and deploy the dynamic media embed report block
            const mediaEmbed = new EmbedBuilder()
                .setColor(0x00aeff)
                .setTitle(`🔍 Web Archive Result: ${formattedQuery}`)
                .setDescription(`Pulled a completely random image match from the global web archive:\n**${randomImageFile.replace('File:', '')}**`)
                .setImage(finalImageUrl)
                .setFooter({ text: `Requested topic: ${formattedQuery}` })
                .setTimestamp();

            if (isSlash) {
                await context.editReply({ embeds: [mediaEmbed] });
            } else {
                await context.reply({ embeds: [mediaEmbed] });
            }

        } catch (error) {
            console.error('Error executing query image matrix pull:', error);
            const errMsg = '❌ The global media database matrix ran into an external pipeline index timeout.';
            if (isSlash) await context.editReply(errMsg).catch(() => null); else context.reply(errMsg).catch(() => null);
        }
    }
};
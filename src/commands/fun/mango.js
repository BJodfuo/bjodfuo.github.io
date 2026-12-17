const { EmbedBuilder } = require('discord.js');
const fetch = require('node-fetch');

module.exports = {
    name: 'mango',
    description: 'Pulls a completely unique, live mango photo from Wikimedia Commons.',
    category: 'fun',
    canBeUsedExternally: true,
    async execute(message, args) {
        try {
            // 1. Fetch all image file names from the Wikipedia 'Mango' page gallery
            const apiURL = 'https://en.wikipedia.org/w/api.php?action=query&titles=Mango&prop=images&imlimit=500&format=json';
            const response = await fetch(apiURL);
            const data = await response.json();
            
            // Extract the pages object
            const pages = data.query.pages;
            const pageId = Object.keys(pages)[0];
            const imagesArray = pages[pageId].images;

            // Filter out non-image files (like audio files or meta icons) if any
            const validImages = imagesArray.filter(img => 
                img.title.toLowerCase().endsWith('.jpg') || 
                img.title.toLowerCase().endsWith('.png') || 
                img.title.toLowerCase().endsWith('.jpeg')
            );

            // 2. Pick a completely random image file name from the pool
            const randomImageFile = validImages[Math.floor(Math.random() * validImages.length)].title;

            // 3. Fetch the actual direct image URL link for that specific file name
            const imageInfoURL = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(randomImageFile)}&prop=imageinfo&iiprop=url&format=json`;
            const imageResponse = await fetch(imageInfoURL);
            const imageData = await imageResponse.json();
            
            const imagePages = imageData.query.pages;
            const imagePageId = Object.keys(imagePages)[0];
            const finalImageUrl = imagePages[imagePageId].imageinfo[0].url;

            // 4. Send the completely distinct layout
            const mangoEmbed = new EmbedBuilder()
                .setColor(0xFFA500)
                .setTitle('🥭 Dynamic Mango Database Result')
                .setDescription(`Displaying a random image from the global web archive:\n**${randomImageFile.replace('File:', '')}**`)
                .setImage(finalImageUrl)
                .setTimestamp();

            await message.reply({ embeds: [mangoEmbed] });

        } catch (error) {
            console.error('Error fetching live Wikipedia mango:', error);
            message.reply('❌ The online database matrix ran into an indexing error.');
        }
    }
};
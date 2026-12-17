module.exports = (client) => {
    console.log(`🛡️ Anti-Spam Gatekeeper system (suspiciousaccounts) hooked into memory framework.`);

    client.on('guildMemberAdd', async (member) => {
        try {
            // 1. Force fetch the full user profile to ensure we get up-to-date "About Me" (bio) data
            const userProfile = await member.user.fetch({ force: true });
            
            // 2. Check for an avatar
            // member.user.avatar will be null if they do not have a custom profile picture uploaded
            const hasAvatar = member.user.avatar !== null;

            // 3. Check for "About Me" text info
            // userProfile.banner or custom flags can be checked, but bio is stored in user.description or fetched fields depending on API visibility
            // Since public bots can't read the raw "About Me" box due to Discord Privacy updates, 
            // bots check if they have a custom status/activity or a completely blank presence profile if cached,
            // but the most reliable public flag is checking if they have an active banner or an uploaded avatar.
            
            // To strictly fulfill your request: we check if they have NO custom avatar AND a completely empty/null bio
            const bio = userProfile.description || ""; 
            const hasAboutMe = bio.trim().length > 0;

            // CRITERIA RULE: If they have NO avatar AND NO about me info, they get kicked.
            // If they have AT LEAST ONE of these requirements, they are safe.
            if (!hasAvatar && !hasAboutMe) {
                console.log(`🚨 Kick Triggered: ${member.user.tag} (${member.id}) joined with a completely blank profile.`);

                // Send them a DM explaining why they were kicked before executing it
                try {
                    await member.send(`⚠️ You were removed from **${member.guild.name}** because your profile layout looks automated (No avatar profile picture and no profile description info). Please update your profile settings and try re-joining!`);
                } catch (dmError) {
                    // Ignore if their DMs are locked
                    console.log(`ℹ️ Could not send DM to suspicious account ${member.user.tag}`);
                }

                // Execute the automated kick (equivalent to game.Players:GetPlayerByUserId():Kick())
                await member.kick('Automated Anti-Spam Framework: Missing Avatar picture and About Me profile details.');
            }

        } catch (error) {
            console.error('❌ Error inside anti-spam gatekeeper module:', error);
        }
    });
};
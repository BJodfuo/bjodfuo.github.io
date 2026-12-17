const admin = require('firebase-admin');

/**
 * Fetches the plain-text password for a specific admin user from Firebase
 * Path: admins/<username>/password
 */
exports.getPasswordFromDS = async (username) => {
    try {
        const db = admin.database();
        const snapshot = await db.ref(`admins/${username}/password`).once('value');
        
        // Return the raw value (e.g., "admin") or null if it doesn't exist
        return snapshot.val(); 
    } catch (error) {
        console.error(`[DATABASE ERROR]: Failed to fetch password for ${username}:`, error);
        throw error;
    }
};
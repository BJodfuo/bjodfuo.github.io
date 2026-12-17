const system = require('./systemController');
// Change 'apps' to 'getApps'
// Change 'apps' to 'getApps'
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const loginAttempts = new Map();
const activeSessions = new Map();

// 💾 RAM: prune expired sessions & stale login-attempt records so these Maps
// can't grow forever (silent memory leak → OOM on Render).
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // matches the cookie maxAge
setInterval(() => {
    const now = Date.now();
    for (const [token, session] of activeSessions) {
        if (!session || now - (session.authenticatedAt || 0) > SESSION_TTL_MS) {
            activeSessions.delete(token);
        }
    }
    for (const [ip, record] of loginAttempts) {
        if (!record || (record.lockUntil || 0) < now) loginAttempts.delete(ip);
    }
}, 15 * 60 * 1000).unref();

exports.getSessionUser = (token) => {
    return activeSessions.get(token);
};

let authDb = null;
function getAuthDatabaseInstance() {
    if (authDb) return authDb;

    let authApp;
    const appName = 'adonisAuthSecondary';

    // Call getApps() as a function here
    const existingApp = getApps().find(app => app.name === appName);

    if (existingApp) {
        authApp = existingApp;
    } else {
        // 🛡️ Render-safe parsing: hosting dashboards inject the service account
        // with surrounding quotes and literal \n escapes in private_key, which
        // breaks cert(). Mirrors the hardened parsing used by serverConfig.js
        // and the other services so auth works identically on Render & localhost.
        const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_AUTH;
        if (!rawAccount) {
            throw new Error('FIREBASE_SERVICE_ACCOUNT_AUTH is missing from environment variables.');
        }

        let serviceAccount;
        if (typeof rawAccount === 'string') {
            let clean = rawAccount.trim();
            if ((clean.startsWith("'") && clean.endsWith("'")) ||
                (clean.startsWith('"') && clean.endsWith('"'))) {
                clean = clean.slice(1, -1);
            }
            serviceAccount = JSON.parse(clean);
        } else {
            serviceAccount = rawAccount;
        }

        if (serviceAccount && serviceAccount.private_key) {
            serviceAccount.private_key = serviceAccount.private_key.split('\\n').join('\n');
        }

        const computedDbUrl = `https://${serviceAccount.project_id}-default-rtdb.firebaseio.com/`;

        authApp = initializeApp({
            credential: cert(serviceAccount),
            databaseURL: computedDbUrl
        }, appName);
    }

    authDb = getDatabase(authApp);
    return authDb;
}

exports.login = async (req, res) => {
    const rawIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';
    const clientIp = rawIp.split(',')[0].trim();
    const now = Date.now();

    if (loginAttempts.has(clientIp)) {
        const record = loginAttempts.get(clientIp);
        if (record.lockUntil > now) {
            const minutesLeft = Math.ceil((record.lockUntil - now) / 60000);
            return res.status(429).json({
                error: `Too many failed attempts. Cooldown remaining: ${minutesLeft} minute(s).`
            });
        }
    }

    const { username, password } = req.body;

    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
        return res.status(400).json({ error: "Username and password must be valid strings." });
    }

    try {
        const searchName = username.toLowerCase().trim();
        system.log(`[AUTH CHECK]: Connecting to isolated auth database for user "${searchName}"...`);

        const db = getAuthDatabaseInstance();

        // Query the 'admins' node directly on the dynamically referenced database instance
        const snapshot = await db.ref(`/admins/${searchName}`).once('value');
        const userData = snapshot.val();

        if (!userData) {
            system.log(`[AUTH FAILED]: User "${username}" not found in auth database node.`);
            return res.status(401).json({ error: "Incorrect credentials." });
        }

        const storedPassword = userData.password;
        let isMatch = false;

        if (storedPassword && String(storedPassword).trim() === String(password).trim()) {
            isMatch = true;
        }

        if (isMatch) {
            loginAttempts.delete(clientIp);
            system.log(`[AUTH]: Admin "${username}" successfully authorized via dynamic app layer from IP ${clientIp}.`);

            const userSessionToken = Math.random().toString(36).substring(2) + Date.now().toString(36);

            activeSessions.set(userSessionToken, {
                username: searchName,
                role: 'admin',
                ip: clientIp,
                authenticatedAt: now
            });

            res.cookie('adonis_session', userSessionToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                maxAge: 2 * 60 * 60 * 1000
            });

            return res.json({ success: true });
        } else {
            let record = loginAttempts.get(clientIp) || { attempts: 0, lockUntil: 0 };
            record.attempts += 1;
            system.log(`[WARNING]: Incorrect credentials submission for user "${username}" from IP ${clientIp}.`);

            if (record.attempts >= 3) {
                record.lockUntil = now + (10 * 60 * 1000);
                record.attempts = 0;
                loginAttempts.set(clientIp, record);
                return res.status(429).json({
                    error: "Too many failed attempts. Locked out for 10 minutes."
                });
            }

            loginAttempts.set(clientIp, record);
            return res.status(401).json({ error: "Incorrect credentials." });
        }
    } catch (err) {
        system.log(`[ERROR]: Dynamic database lookup initialization fail: ${err.message}`);
        return res.status(500).json({ error: "Internal server error during authentication." });
    }
};

exports.logout = (req, res) => {
    const cookies = req.headers.cookie || '';
    const match = cookies.match(/(?:^|; )adonis_session=([^;]*)/);
    const token = match ? match[1] : null;

    if (token) {
        activeSessions.delete(token);
    }
    res.clearCookie('adonis_session');
    res.json({ success: true });
};
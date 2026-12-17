// ============================================================
// APPLICATION SUBMISSION STORE
// ============================================================
// Stores community application submissions in the project's DEDICATED
// Realtime Database (the AUTHORIZATION datastore), mirroring the
// authController.js pattern. Uses FIREBASE_SERVICE_ACCOUNT_AUTH and the
// computed CLOUD databaseURL (https://{project_id}-default-rtdb.firebaseio.com/).
//
// Storage layout:
//   applications/{guildId}/{applicationId}
//     {
//       applicantId, applicantTag, qa: [{ question, answer }],
//       status: pending|accepted|declined|ignored,
//       statusReason, createdAt, reviewedAt
//     }
// ============================================================

const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const appName = 'adonisAuthSecondary';

let db = null;

function getDatabaseInstance() {
    if (db) return db;

    try {
        const existingApp = getApps().find(app => app.name === appName);
        let app;
        if (existingApp) {
            app = existingApp;
        } else {
            const rawAccount = process.env.FIREBASE_SERVICE_ACCOUNT_AUTH;
            if (!rawAccount) {
                console.warn('⚠️ [APPLICATION_STORE]: FIREBASE_SERVICE_ACCOUNT_AUTH is missing. Applications unavailable.');
                return null;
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

            app = initializeApp({
                credential: cert(serviceAccount),
                databaseURL: computedDbUrl
            }, appName);
        }

        db = getDatabase(app);
        console.log('✅ [APPLICATION_STORE]: Authorization RTDB initialized for applications.');
    } catch (err) {
        console.error('❌ [APPLICATION_STORE]: RTDB initialization failed:', err.message);
        db = null;
    }

    return db;
}

/** Generate a short unique application id */
function genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Submit a new application to the authorization datastore.
 * @param {string} guildId
 * @param {object} payload { applicantId, applicantTag, qa }
 * @returns {Promise<{ success: boolean, application?: object, error?: string }>}
 */
async function submitApplication(guildId, payload) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const { applicantId, applicantTag, qa } = payload || {};
    if (!guildId) return { success: false, error: 'Missing guildId.' };
    if (!Array.isArray(qa) || qa.length === 0) {
        return { success: false, error: 'Application must include answers.' };
    }

    const id = genId();
    const now = Date.now();
    const application = {
        id,
        applicantId: applicantId || 'Unknown',
        applicantTag: applicantTag || 'Unknown Applicant',
        qa,
        status: 'pending',
        statusReason: '',
        createdAt: now,
        reviewedAt: 0
    };

    try {
        await storeDb.ref(`/applications/${guildId}/${id}`).set(application);
        return { success: true, application };
    } catch (err) {
        console.error('❌ [APPLICATION_STORE]: Failed to submit application:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * List applications for a guild from the authorization datastore.
 * @param {string} guildId
 * @param {string} [status] - optional filter: pending|accepted|declined|ignored
 * @returns {Promise<{ success: boolean, applications?: object[], error?: string }>}
 */
async function listApplications(guildId, status) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await storeDb.ref(`/applications/${guildId}`).once('value');
        const data = snapshot.val() || {};
        let apps = Object.values(data).map(a => ({ ...a }));

        // Sort newest first
        apps.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

        if (status) {
            apps = apps.filter(a => a.status === status);
        }

        return { success: true, applications: apps };
    } catch (err) {
        console.error('❌ [APPLICATION_STORE]: Failed to list applications:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Get a single application from the authorization datastore.
 */
async function getApplication(guildId, applicationId) {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    try {
        const snapshot = await storeDb.ref(`/applications/${guildId}/${applicationId}`).once('value');
        if (!snapshot.exists()) {
            return { success: false, error: 'Application not found.' };
        }
        return { success: true, application: snapshot.val() };
    } catch (err) {
        console.error('❌ [APPLICATION_STORE]: Failed to get application:', err.message);
        return { success: false, error: err.message };
    }
}

/**
 * Update an application's status in the authorization datastore.
 * @param {string} guildId
 * @param {string} applicationId
 * @param {string} status
 * @param {string} [reason]
 */
async function setApplicationStatus(guildId, applicationId, status, reason = '') {
    const storeDb = getDatabaseInstance();
    if (!storeDb) return { success: false, error: 'Authorization RTDB is not available.' };

    const valid = ['pending', 'accepted', 'declined', 'ignored'];
    if (!valid.includes(status)) {
        return { success: false, error: `Invalid status. Must be one of: ${valid.join(', ')}` };
    }

    try {
        await storeDb.ref(`/applications/${guildId}/${applicationId}`).update({
            status,
            statusReason: reason || '',
            reviewedAt: Date.now()
        });
        return { success: true };
    } catch (err) {
        console.error('❌ [APPLICATION_STORE]: Failed to set application status:', err.message);
        return { success: false, error: err.message };
    }
}

module.exports = {
    submitApplication,
    listApplications,
    getApplication,
    setApplicationStatus,
    getDatabaseInstance
};

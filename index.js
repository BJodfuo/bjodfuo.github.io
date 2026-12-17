require("dotenv").config();

// Node 18+ prefers IPv6 for DNS resolution by default. On Render (and several other
// cloud platforms), IPv6 routing to Discord's gateway is frequently broken/blackholed,
// which causes the WebSocket handshake to hang forever with no error — client.login()
// resolves, but "clientReady" never fires. Forcing IPv4-first avoids that.
const dns = require("dns");
dns.setDefaultResultOrder("ipv4first");

const { Client, GatewayIntentBits, Collection, Partials, ActivityType } = require("discord.js");
const { initializeApp, cert } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const path = require("path");
const fs = require("fs");

const cleanSecret = (v) => (typeof v === "string" ? v.trim().replace(/^\uFEFF/, "").replace(/^['"]|['"]$/g, "").trim() : "");
const parseServiceAccount = (raw) => {
  if (!raw) return null;
  const text = cleanSecret(raw);
  if (!text) return null;

  const parsed = typeof text === "string" ? JSON.parse(text) : raw;
  if (!parsed || typeof parsed !== "object") return null;
  if (typeof parsed.private_key === "string") parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  if (!parsed.project_id) {
    throw new Error("Service account is missing project_id.");
  }
  return parsed;
};
const mountWebGateway = require("./src/web/gateway");
const serverConfig = require("./src/services/serverConfig");

// 1. Firebase Initialization
let firebaseApp = null;
try {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const acc = parseServiceAccount(raw);
    const databaseURL = `https://${acc.project_id}-default-rtdb.firebaseio.com/`;
    firebaseApp = initializeApp({ credential: cert(acc), databaseURL });
    console.log("✅ [FIREBASE]: Initialized.");
  } else console.warn("⚠️ [FIREBASE]: FIREBASE_SERVICE_ACCOUNT missing.");
} catch (e) {
  console.error("❌ [FIREBASE ERROR]:", e.message);
}

// 2. Client Setup
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction],
});

Object.assign(client, { db: firebaseApp ? getDatabase(firebaseApp) : null, commands: new Collection(), aiAutomationActive: true, dsCache: {}, serverConfig });
client.startupState = "initializing";

// 3. Cache Hydration
async function initDataStoreCache() {
  if (!client.db) return console.warn("⚠️ [DS]: Firebase DB unavailable, skipping cache init.");
  try {
    console.log("🔄 [DS]: Syncing DataStore cache...");
    const ref = client.db.ref("accounts");
    const data = await Promise.race([
      ref.once("value").then((s) => s.val()),
      new Promise((_, r) => setTimeout(() => r(new Error("Firebase query timed out")), 8000)),
    ]);

    if (!data) {
      const defaults = { admin: { password: process.env.PASSWORD || "admin123", createdAt: Date.now() } };
      await ref.set(defaults);
      client.dsCache = defaults;
      console.log("✅ [DS]: Seeded default credentials.");
    } else {
      client.dsCache = data;
      console.log(`✅ [DS]: Loaded (${Object.keys(data).length} accounts).`);
    }

    ref.on("value", (s) => {
      client.dsCache = s.val() || {};
      console.log("⚡ [DS]: Cache auto-synced.");
    });
  } catch (e) {
    console.error("❌ [DS ERROR]:", e.message);
  }
}

// 4. Module Loaders
function loadModules(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) loadModules(fullPath);
    else if (entry.isFile() && entry.name.endsWith(".js")) {
      const cmd = require(fullPath);
      if (cmd?.name && cmd?.execute) {
        if (client.commands.has(cmd.name)) {
          console.warn(`⚠️ Duplicate command name "${cmd.name}" from ${fullPath}; replacing the previously loaded command.`);
        }
        client.commands.set(cmd.name, cmd);
        console.log(`Indexed: main.commands.${cmd.category || "unknown"}.${cmd.name}`);
      }
    }
  });
}

function loadBehaviours(dir) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).filter((f) => f.endsWith(".js")).forEach((f) => {
    const fn = require(path.join(dir, f));
    if (typeof fn === "function") {
      fn(client);
      console.log(`✅ Behaviour loaded: ${f}`);
    }
  });
}

// 5. Handlers
client.on("error", (e) => console.error("❌ Discord client error:", e));
client.on("shardDisconnect", () => console.warn("⚠️ Shard disconnected. Auto-reconnecting..."));
client.on("shardResume", () => console.log("✅ Shard resumed."));

process.on("unhandledRejection", (e) => console.error("❌ Unhandled Rejection:", e));
process.on("uncaughtException", (e) => console.error("❌ Uncaught Exception:", e));

// 6. Startup Sequence Optimized for Render
(async function startBot() {
  try {
    client.webServer = mountWebGateway(client);
    client.startupState = "web_ready";
    console.log("🌐 [WEB GATEWAY]: Mounted.");

    const token = cleanSecret(process.env.DISCORD_TOKEN);
    if (!token) throw new Error("Missing DISCORD_TOKEN");

    const missingOpt = ["FIREBASE_SERVICE_ACCOUNT", "FIREBASE_SERVICE_ACCOUNT_AUTH", "GEMINI_API_KEY"].filter((k) => !cleanSecret(process.env[k]));
    if (missingOpt.length) console.warn(`⚠️ Missing optional envs: ${missingOpt.join(", ")}`);

    loadModules(path.join(__dirname, "src", "commands"));
    loadBehaviours(path.join(__dirname, "src", "behaviours"));
    client.startupState = "modules_loaded";
    console.log(`✅ Commands loaded: ${client.commands.size}`);

    // Keepalive setup
    const pingUrl = process.env.RENDER_EXTERNAL_URL || process.env.KEEPALIVE_URL;
    if (pingUrl) {
      const target = `${pingUrl.replace(/\/$/, "")}/health`;
      setInterval(() => fetch(target).then((r) => console.log(`💓 [KEEPALIVE]: ${r.status}`)).catch((e) => console.warn(`💓 [KEEPALIVE] Failed: ${e.message}`)), 300000).unref();
      console.log(`💓 Keepalive active: ${target}`);
    }

    // Attach Discord ready handler before login
    const onReady = () => {
      if (client.__adonisReadyHandled) return;
      client.__adonisReadyHandled = true;
      client.startupState = "discord_ready";
      clearTimeout(readyWatchdog);
      console.log(`Logged in as ${client.user.tag}`);
      client.user.setPresence({
        status: "idle",
        activities: [{ name: "Custom Status", type: ActivityType.Custom, state: "⛈️ BECOME ADONIS! ⛈️" }],
      });
    };

    client.once("ready", onReady);
    client.startupState = "connecting_discord";

    // Watchdog
    const READY_TIMEOUT_MS = 45000;
    const readyWatchdog = setTimeout(() => {
      if (!client.__adonisReadyHandled) {
        console.error(`❌ [READY TIMEOUT]: 'ready' did not fire within ${READY_TIMEOUT_MS}ms — Discord gateway handshake likely stalled. Forcing restart.`);
        process.exit(1);
      }
    }, READY_TIMEOUT_MS);

    // Hydrate the dashboard account cache before Discord is online to prevent empty cache exceptions.
    await initDataStoreCache().catch((err) => {
      console.error("❌ [DS ERROR]: Background cache initialization failed:", err.message || err);
    });

    // Connect Discord
    await client.login(token);

  } catch (err) {
    client.startupState = "startup_failed";
    console.error("❌ [FATAL STARTUP ERROR]:", err.message || err);
    process.exit(1);
  }
})();
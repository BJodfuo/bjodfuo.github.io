// ============================================================
// TINY TTL CACHE WITH IN-FLIGHT DEDUPLICATION
// ============================================================
// Used to keep Firebase reads and Discord REST calls down:
//  • wrap(key, ttl, loader) returns the cached value while fresh.
//  • Concurrent callers for the same key share ONE pending loader
//    promise (no thundering herd when several tabs poll at once).
//  • Bounded size; oldest entries are evicted first (Map order).
// ============================================================

class TtlCache {
    constructor(maxEntries = 1000) {
        this.max = maxEntries;
        this.store = new Map();    // key -> { value, expiresAt }
        this.pending = new Map();  // key -> Promise
    }

    get(key) {
        const hit = this.store.get(key);
        if (!hit) return undefined;
        if (hit.expiresAt <= Date.now()) {
            this.store.delete(key);
            return undefined;
        }
        return hit.value;
    }

    set(key, value, ttlMs) {
        if (this.store.has(key)) this.store.delete(key);
        this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
        while (this.store.size > this.max) this.store.delete(this.store.keys().next().value);
        return value;
    }

    /** Drop one key, or every key starting with `prefix*`. */
    del(keyOrPrefix) {
        if (keyOrPrefix.endsWith('*')) {
            const prefix = keyOrPrefix.slice(0, -1);
            for (const k of this.store.keys()) if (k.startsWith(prefix)) this.store.delete(k);
        } else {
            this.store.delete(keyOrPrefix);
        }
    }

    async wrap(key, ttlMs, loader, { force = false } = {}) {
        if (!force) {
            const cached = this.get(key);
            if (cached !== undefined) return cached;
            if (this.pending.has(key)) return this.pending.get(key);
        }
        const p = (async () => {
            try {
                return this.set(key, await loader(), ttlMs);
            } finally {
                this.pending.delete(key);
            }
        })();
        this.pending.set(key, p);
        return p;
    }
}

// Shared instance for the whole dashboard API.
module.exports = new TtlCache(2000);
module.exports.TtlCache = TtlCache;

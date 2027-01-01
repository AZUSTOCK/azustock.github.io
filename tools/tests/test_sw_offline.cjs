'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..', '..');

function makeResponse(body, { ok = true, status = 200, type = 'basic' } = {}) {
    return {
        body,
        ok,
        status,
        type,
        clone() {
            return makeResponse(this.body, { ok: this.ok, status: this.status, type: this.type });
        },
    };
}

function createMockCaches() {
    const store = new Map();
    return {
        _store: store,
        async open(name) {
            if (!store.has(name)) store.set(name, new Map());
            const bucket = store.get(name);
            return {
                async put(req, res) {
                    const key = typeof req === 'string' ? req : req.url;
                    bucket.delete(key); // refresh insertion order for FIFO
                    bucket.set(key, res);
                },
                async match(req, opts = {}) {
                    const key = typeof req === 'string' ? req : req.url;
                    if (bucket.has(key)) return bucket.get(key);
                    if (opts && opts.ignoreSearch) {
                        const base = key.split('?')[0];
                        for (const [k, v] of bucket.entries()) {
                            if (k.split('?')[0] === base) return v;
                        }
                    }
                    return undefined;
                },
                async keys() {
                    return Array.from(bucket.keys()).map((url) => ({ url }));
                },
                async delete(req) {
                    const key = typeof req === 'string' ? req : req.url;
                    return bucket.delete(key);
                },
            };
        },
        async keys() {
            return Array.from(store.keys());
        },
        async delete(name) {
            return store.delete(name);
        },
    };
}

function loadSw(fetchImpl) {
    const listeners = {};
    const caches = createMockCaches();
    let skipWaitingCalled = false;
    let claimCalled = false;

    const selfObj = {
        location: new URL('https://azustock.com/sw.js'),
        addEventListener(type, fn) {
            listeners[type] = fn;
        },
        skipWaiting() {
            skipWaitingCalled = true;
            return Promise.resolve();
        },
        clients: {
            claim() {
                claimCalled = true;
                return Promise.resolve();
            },
        },
    };

    const sandbox = {
        self: selfObj,
        caches,
        fetch: fetchImpl,
        URL,
        Set,
        Map,
        Promise,
        console,
    };

    const swCode = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    vm.runInNewContext(swCode, sandbox, { filename: 'sw.js' });

    async function dispatchFetch(req) {
        let responded = false;
        let responsePromise = null;
        listeners.fetch({
            request: req,
            respondWith(p) {
                responded = true;
                responsePromise = p;
            },
        });
        if (!responded) return { intercepted: false, response: null };
        const response = await responsePromise;
        return { intercepted: true, response };
    }

    async function dispatchActivate() {
        let waitP = null;
        listeners.activate({ waitUntil(p) { waitP = p; } });
        if (waitP) await waitP;
    }

    async function dispatchMessage(data) {
        let waitP = null;
        let reply = null;
        listeners.message({
            data,
            ports: [{ postMessage(msg) { reply = msg; } }],
            waitUntil(p) { waitP = p; },
        });
        if (waitP) await waitP;
        return reply;
    }

    return {
        caches,
        dispatchFetch,
        dispatchActivate,
        dispatchMessage,
        triggerInstall: () => listeners.install({}),
        getFlags: () => ({ skipWaitingCalled, claimCalled }),
    };
}

async function runTests() {
    console.log('Running Stage 3 sw.js offline caching tests...');
    let online = true;
    let fetchCalls = [];
    const fetchImpl = async (req) => {
        const url = typeof req === 'string' ? req : req.url;
        fetchCalls.push(url);
        if (!online) throw new Error('Network offline');
        if (url.startsWith('https://cdn.jsdelivr.net/npm/marked/')) {
            return makeResponse('/* marked */', { type: 'cors' });
        }
        return makeResponse(`BODY:${url}`);
    };

    const sw = loadSw(fetchImpl);

    // 1. Install & Activate cleanup of old azu-* caches (preserving unrelated caches)
    sw.triggerInstall();
    await sw.caches.open('azu-shell-v0');
    await sw.caches.open('other-app-v1');
    await sw.dispatchActivate();
    assert.strictEqual(sw.getFlags().skipWaitingCalled, true);
    assert.strictEqual(sw.getFlags().claimCalled, true);
    assert.strictEqual((await sw.caches.keys()).includes('azu-shell-v0'), false);
    assert.strictEqual((await sw.caches.keys()).includes('other-app-v1'), true);
    console.log('  ok - install & activate clean obsolete azu-* caches only');

    // 2. Tier 1 Network-Only exclusions
    const bypassUrls = [
        { url: 'https://azustock.com/version.json', method: 'GET' },
        { url: 'https://azustock.com/data_version.json?t=123', method: 'GET' },
        { url: 'https://azustock.com/notifications.json', method: 'GET' },
        { url: 'https://azustock.com/all_projects.json?retry=1', method: 'GET' },
        { url: 'https://azustock.com/projects/a/video.mp4?v=1', method: 'GET' },
        { url: 'https://example.com/external.js', method: 'GET' },
        { url: 'https://azustock.com/all_projects.json?v=1', method: 'POST' },
    ];
    for (const req of bypassUrls) {
        const res = await sw.dispatchFetch(req);
        assert.strictEqual(res.intercepted, false, `Expected Network-Only bypass for ${req.method} ${req.url}`);
    }
    console.log('  ok - Tier 1 Network-Only bypasses version/notifications/?t=/?retry=/heavy/external/POST');

    // 3. Tier 2 Network-First App Shell + SPA deep-link offline fallback + marked.min.js CDN allowlist
    const nav1 = await sw.dispatchFetch({ url: 'https://azustock.com/?v=999', method: 'GET', mode: 'navigate' });
    assert.strictEqual(nav1.intercepted, true);
    assert.strictEqual(nav1.response.body, 'BODY:https://azustock.com/?v=999');

    const markedOnline = await sw.dispatchFetch({
        url: 'https://cdn.jsdelivr.net/npm/marked/marked.min.js',
        method: 'GET',
        mode: 'cors',
    });
    assert.strictEqual(markedOnline.intercepted, true);
    assert.strictEqual(markedOnline.response.body, '/* marked */');

    online = false;
    const navOffline = await sw.dispatchFetch({
        url: 'https://azustock.com/?project=diary&article=ep1',
        method: 'GET',
        mode: 'navigate',
    });
    assert.strictEqual(navOffline.intercepted, true);
    assert.strictEqual(navOffline.response.body, 'BODY:https://azustock.com/?v=999');

    const markedOffline = await sw.dispatchFetch({
        url: 'https://cdn.jsdelivr.net/npm/marked/marked.min.js',
        method: 'GET',
        mode: 'cors',
    });
    assert.strictEqual(markedOffline.response.body, '/* marked */');
    online = true;
    console.log('  ok - Tier 2 Network-First caches App Shell & marked.min.js and serves deep links offline');

    // 4. Tier 3 Cache-First for ?v= content + same-pathname old hash eviction
    fetchCalls = [];
    const md1 = await sw.dispatchFetch({ url: 'https://azustock.com/projects/diary/ep1.md?v=hash1', method: 'GET' });
    assert.strictEqual(md1.response.body, 'BODY:https://azustock.com/projects/diary/ep1.md?v=hash1');
    assert.strictEqual(fetchCalls.length, 1);

    // Second hit should come straight from cache (zero network call)
    const md1Cached = await sw.dispatchFetch({ url: 'https://azustock.com/projects/diary/ep1.md?v=hash1', method: 'GET' });
    assert.strictEqual(md1Cached.response.body, 'BODY:https://azustock.com/projects/diary/ep1.md?v=hash1');
    assert.strictEqual(fetchCalls.length, 1);

    // Newer ?v=hash2 should evict hash1 of the same pathname
    await sw.dispatchFetch({ url: 'https://azustock.com/projects/diary/ep1.md?v=hash2', method: 'GET' });
    const contentCache = await sw.caches.open('azu-content-v1');
    const contentKeys = (await contentCache.keys()).map((k) => k.url);
    assert.strictEqual(contentKeys.includes('https://azustock.com/projects/diary/ep1.md?v=hash1'), false);
    assert.strictEqual(contentKeys.includes('https://azustock.com/projects/diary/ep1.md?v=hash2'), true);
    console.log('  ok - Tier 3 Cache-First serves cached ?v= content and evicts stale ?v= on same path');

    // 5. FIFO cap (150 entries)
    for (let i = 1; i <= 155; i++) {
        await sw.dispatchFetch({ url: `https://azustock.com/projects/p/a${i}.md?v=1`, method: 'GET' });
    }
    const afterKeys = (await contentCache.keys()).map((k) => k.url);
    assert.strictEqual(afterKeys.length, 150, `Expected FIFO cap of 150, got ${afterKeys.length}`);
    assert.strictEqual(afterKeys.includes('https://azustock.com/projects/diary/ep1.md?v=hash2'), false);
    assert.strictEqual(afterKeys.includes('https://azustock.com/projects/p/a155.md?v=1'), true);
    console.log('  ok - Tier 3 FIFO cap trims oldest entries to 150');

    // 5b. Offline fallback when ?v= hash differs (e.g. data_version.json offline -> falls back to CONFIG.VERSION)
    online = true;
    const rProjOnline = await sw.dispatchFetch({ url: 'https://azustock.com/all_projects.json?v=abc12345', method: 'GET' });
    assert.strictEqual(rProjOnline.response.body, 'BODY:https://azustock.com/all_projects.json?v=abc12345');
    online = false;
    const rProjOffline = await sw.dispatchFetch({ url: 'https://azustock.com/all_projects.json?v=U1.8.3', method: 'GET' });
    assert.strictEqual(rProjOffline.response.body, 'BODY:https://azustock.com/all_projects.json?v=abc12345');
    online = true;
    console.log('  ok - Tier 3 offline ignoreSearch fallback serves cached all_projects.json across ?v= fallback');

    // 6. CLEAR_CACHES message wipes azu-* caches only
    const reply = await sw.dispatchMessage({ type: 'CLEAR_CACHES' });
    assert.strictEqual(reply.ok, true);
    assert.strictEqual(reply.deleted, 2);
    const remaining = await sw.caches.keys();
    assert.strictEqual(remaining.includes('azu-shell-v1'), false);
    assert.strictEqual(remaining.includes('azu-content-v1'), false);
    assert.strictEqual(remaining.includes('other-app-v1'), true);
    console.log('  ok - CLEAR_CACHES message wipes all azu-* caches while preserving non-azu caches');

    console.log('All 7 Stage 3 SW offline tests passed.');
}

runTests().catch((err) => {
    console.error(err);
    process.exit(1);
});

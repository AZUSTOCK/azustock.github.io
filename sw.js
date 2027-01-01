// Three-tier PWA Service Worker for offline reading without interfering with site version checks.
const CACHE_PREFIX = 'azu-';
const SHELL_CACHE = 'azu-shell-v1';
const CONTENT_CACHE = 'azu-content-v1';
const ACTIVE_CACHES = new Set([SHELL_CACHE, CONTENT_CACHE]);
const MAX_CONTENT_ENTRIES = 150;
const SHELL_INDEX_URL = new URL('./index.html', self.location.href).href;

const NETWORK_ONLY_BASENAMES = new Set([
    'version.json',
    'data_version.json',
    'notifications.json',
]);

const ALLOWED_EXTERNAL_PREFIXES = [
    'https://cdn.jsdelivr.net/npm/marked/',
];

const HEAVY_MEDIA_RE = /\.(?:zip|rar|7z|mp4|webm|mov|m4v|mp3|wav|flac|ogg|m4a)$/i;
const SHELL_ASSET_RE = /(?:^|\/)(?:index(?:_local)?\.html|style(?:\.min)?\.css|main(?:\.min)?\.js|favicon[^/]*|site\.webmanifest)$/i;
const CONTENT_EXT_RE = /\.(?:json|md|txt|html|png|jpe?g|webp|gif|svg|avif|pdf)$/i;

function isAllowedExternal(href) {
    return ALLOWED_EXTERNAL_PREFIXES.some((prefix) => href.startsWith(prefix));
}

function getBasePath(url) {
    return url.origin + url.pathname;
}

function isNetworkOnlyRequest(request, url) {
    if (request.method !== 'GET') return true;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;

    const sameOrigin = url.origin === self.location.origin;
    if (!sameOrigin && !isAllowedExternal(url.href)) return true;

    if (url.searchParams.has('t') || url.searchParams.has('retry')) return true;

    const segments = url.pathname.split('/');
    const basename = (segments[segments.length - 1] || '').toLowerCase();
    if (NETWORK_ONLY_BASENAMES.has(basename)) return true;

    return HEAVY_MEDIA_RE.test(url.pathname);
}

function isShellRequest(request, url) {
    if (request.mode === 'navigate') return true;
    if (url.origin !== self.location.origin) return isAllowedExternal(url.href);
    return SHELL_ASSET_RE.test(url.pathname) || url.pathname.includes('/assets/');
}

function isCacheFirstContentRequest(url) {
    return url.origin === self.location.origin
        && url.searchParams.has('v')
        && CONTENT_EXT_RE.test(url.pathname);
}

function isCacheableResponse(response, isExternal) {
    if (!response) return false;
    if (isExternal && response.type === 'opaque') return true;
    return response.ok && (response.type === 'basic' || response.type === 'cors');
}

async function evictSamePathname(cache, targetUrl) {
    const targetBase = getBasePath(targetUrl);
    const keys = await cache.keys();
    await Promise.all(keys.map((req) => {
        try {
            const reqUrl = new URL(req.url);
            if (getBasePath(reqUrl) === targetBase && reqUrl.href !== targetUrl.href) {
                return cache.delete(req);
            }
        } catch (_) {}
        return null;
    }));
}

async function trimCacheFifo(cache, maxEntries) {
    const keys = await cache.keys();
    const excess = keys.length - maxEntries;
    for (let i = 0; i < excess; i++) {
        await cache.delete(keys[i]);
    }
}

async function deleteMatchingCaches(predicate) {
    const keys = await caches.keys();
    const targets = keys.filter(predicate);
    await Promise.all(targets.map((k) => caches.delete(k)));
    return targets.length;
}

async function fetchAndCache(cache, request, url, options = {}) {
    const { isExternal = false, cacheKey = request, evictSamePath = false, maxEntries = 0 } = options;
    const response = await fetch(request);
    if (isCacheableResponse(response, isExternal)) {
        await cache.put(cacheKey, response.clone());
        if (evictSamePath) await evictSamePathname(cache, url);
        if (maxEntries > 0) await trimCacheFifo(cache, maxEntries);
    }
    return response;
}

async function handleShellRequest(request, url) {
    const cache = await caches.open(SHELL_CACHE);
    const isNav = request.mode === 'navigate';
    try {
        return await fetchAndCache(cache, request, url, {
            isExternal: url.origin !== self.location.origin,
            cacheKey: isNav ? SHELL_INDEX_URL : request,
            evictSamePath: !isNav,
        });
    } catch (err) {
        const cached = (await cache.match(request))
            || (isNav ? await cache.match(SHELL_INDEX_URL) : await cache.match(request, { ignoreSearch: true }));
        if (cached) return cached;
        throw err;
    }
}

async function handleContentCacheFirst(request, url) {
    const cache = await caches.open(CONTENT_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
        return await fetchAndCache(cache, request, url, {
            evictSamePath: true,
            maxEntries: MAX_CONTENT_ENTRIES,
        });
    } catch (err) {
        const fallback = await cache.match(request, { ignoreSearch: true });
        if (fallback) return fallback;
        throw err;
    }
}

async function handleNetworkFirstContent(request, url) {
    const cache = await caches.open(CONTENT_CACHE);
    try {
        return await fetchAndCache(cache, request, url, { maxEntries: MAX_CONTENT_ENTRIES });
    } catch (err) {
        const cached = await cache.match(request);
        if (cached) return cached;
        throw err;
    }
}

self.addEventListener('install', () => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        await deleteMatchingCaches((k) => k.startsWith(CACHE_PREFIX) && !ACTIVE_CACHES.has(k));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    let url;
    try {
        url = new URL(request.url);
    } catch (_) {
        return;
    }

    if (isNetworkOnlyRequest(request, url)) return;

    if (isShellRequest(request, url)) {
        event.respondWith(handleShellRequest(request, url));
    } else if (isCacheFirstContentRequest(url)) {
        event.respondWith(handleContentCacheFirst(request, url));
    } else if (url.origin === self.location.origin && CONTENT_EXT_RE.test(url.pathname)) {
        event.respondWith(handleNetworkFirstContent(request, url));
    }
});

self.addEventListener('message', (event) => {
    if (!event.data || event.data.type !== 'CLEAR_CACHES') return;
    event.waitUntil((async () => {
        const deleted = await deleteMatchingCaches((k) => k.startsWith(CACHE_PREFIX));
        if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ ok: true, deleted });
        }
    })());
});

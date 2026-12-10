/* Cloning Todo — Service Worker (v4.3.4)
 *
 * Strategy
 *  - Install  : precache the app shell, each file individually so a single
 *               missing file can never break the whole install.
 *  - Activate : delete old "cloning-todo-*" caches, take control immediately.
 *  - Navigate : network-first with a 3.5 s timeout → cached index.html offline.
 *  - Assets   : stale-while-revalidate (instant load, refresh in background).
 *  - Other    : pass straight to the network (no caching of third-party).
 *
 * Bump SW_VERSION whenever index.html changes so clients pick it up.
 */

const SW_VERSION = "4.3.4";
const CACHE_PREFIX = "cloning-todo-";
const CACHE_NAME = `${CACHE_PREFIX}v${SW_VERSION}`;
const NAV_TIMEOUT_MS = 3500;

const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./manifest.json",
  "./site.webmanifest",
  "./icon.svg",
  "./icon-maskable.svg",
  "./apple-touch-icon.png",
  "./favicon-16x16.png",
  "./favicon-32x32.png",
  "./favicon-48x48.png",
  "./favicon-96x96.png",
  "./favicon-192x192.png",
  "./favicon-512x512.png"
];

const scopeUrl = rel => new URL(rel, self.registration.scope).href;
const INDEX_URL = scopeUrl("index.html");

/* ---------- install ---------- */
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(SHELL.map(async rel => {
      const url = scopeUrl(rel);
      try {
        await cache.add(new Request(url, { cache: "reload" }));
      } catch (err) {
        // Optional file not present yet (e.g. a PNG you haven't generated)
        console.warn("[SW] Skipped precache:", url, err);
      }
    }));
    await self.skipWaiting();
  })());
});

/* ---------- activate ---------- */
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

/* ---------- fetch ---------- */
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol)) return;      // skip data:, blob:, extensions
  if (url.origin !== self.location.origin) return;  // skip third-party

  if (request.mode === "navigate") {
    event.respondWith(handleNavigate(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});

async function handleNavigate(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
    if (fresh && fresh.ok) cache.put(INDEX_URL, fresh.clone());
    return fresh;
  } catch (_) {
    const cached =
      (await cache.match(INDEX_URL)) || (await cache.match(scopeUrl("./")));
    if (cached) return cached;

    return new Response(
      "<!doctype html><meta charset='utf-8'><title>Offline</title>" +
      "<body style='font-family:system-ui;padding:2rem;text-align:center'>" +
      "<h1>You're offline</h1>" +
      "<p>Cloning Todo couldn't load. Reconnect and try again.</p>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(res => {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  return cached || (await network) || Response.error();
}

function fetchWithTimeout(request, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return fetch(request, { signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

/* ---------- messages ---------- */
self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

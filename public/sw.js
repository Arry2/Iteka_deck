/*
 * Itekadeck offline support.
 *
 * - App files (/_next/static, icons) are kept and served from this device.
 * - Dashboard pages and their data (GET /api/...) come from the server when
 *   online; the last copy is kept and shown when there is no internet.
 * - Changes made offline are queued by the page itself (IndexedDB) and sent
 *   when the connection returns; here, writes with no connection get a clear
 *   "offline" answer instead of a browser error.
 * - Signing out clears every saved page and answer from this device.
 */
const VERSION = "v3";
const STATIC = `itk-static-${VERSION}`;
const PAGES = `itk-pages-${VERSION}`;
const API = `itk-api-${VERSION}`;
const KEEP = [STATIC, PAGES, API];

// Pages worth keeping for offline use. Company websites (/shop) are left alone.
const PAGE_PREFIXES = ["/dashboard", "/invoice", "/login", "/register", "/terms", "/privacy", "/why"];
const API_SKIP = ["/api/auth", "/api/cron", "/api/health", "/api/shop", "/api/webhooks", "/api/billing"];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("itk-") && !KEEP.includes(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

const isPage = (url) => url.pathname === "/" || PAGE_PREFIXES.some((p) => url.pathname === p || url.pathname.startsWith(p + "/"));
const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/icon.svg" || url.pathname === "/manifest.webmanifest";

function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Itekadeck</title></head>
<body style="margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f1f5f9;color:#0f172a;display:grid;place-items:center;min-height:100vh">
<main style="max-width:420px;padding:32px;text-align:center">
<svg style="display:block;width:56px;height:56px;margin:0 auto 16px" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#0f766e"/><g transform="translate(32 32.5) scale(0.8) translate(-32 -32.5)"><rect x="23" y="24" width="18" height="34" rx="6" fill="#99f6e4" transform="rotate(-20 32 58)"/><rect x="23" y="24" width="18" height="34" rx="6" fill="#5eead4" transform="rotate(0 32 58)"/><rect x="23" y="24" width="18" height="34" rx="6" fill="#ffffff" transform="rotate(20 32 58)"/><circle cx="32" cy="11" r="6.5" fill="#67e8f9"/></g></svg>
<h1 style="font-size:22px;margin:0 0 8px">You're offline</h1>
<p style="color:#475569;line-height:1.5;margin:0 0 20px">This page hasn't been opened on this device yet, so there is no saved copy. Pages you opened before still work, and sales you record offline sync when the internet is back.</p>
<a href="/dashboard" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:10px">Open the dashboard</a>
</main></body></html>`;
  return new Response(html, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

const offlineJson = () =>
  new Response(JSON.stringify({ error: "You're offline. This needs the internet — try again when you're connected.", code: "offline" }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  });

async function staticFirst(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) {
    cache.put(request, response.clone());
    trim(STATIC, 800);
  }
  return response;
}

async function networkFirst(request, cacheName, fallback) {
  try {
    const response = await fetch(request);
    // Only real answers are kept: no redirects (signed out), no errors.
    if (response.ok && response.type === "basic" && !response.redirected) {
      const cache = await caches.open(cacheName);
      await cache.put(request, response.clone());
      trim(cacheName, cacheName === PAGES ? 120 : 300);
    }
    return response;
  } catch {
    const cache = await caches.open(cacheName);
    const hit = (await cache.match(request, { ignoreVary: true })) || (await cache.match(request, { ignoreSearch: true, ignoreVary: true }));
    if (hit) {
      const headers = new Headers(hit.headers);
      headers.set("X-Itekadeck-Offline", "1");
      return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
    }
    return fallback();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/api/")) {
    if (request.method !== "GET") {
      // Writes always go to the server; with no connection the page gets a clear answer.
      event.respondWith(fetch(request).catch(() => offlineJson()));
      return;
    }
    if (API_SKIP.some((p) => url.pathname.startsWith(p))) return;
    event.respondWith(networkFirst(request, API, offlineJson));
    return;
  }
  if (request.method !== "GET") return;
  if (isStatic(url)) {
    event.respondWith(staticFirst(request));
    return;
  }
  // In-app navigation data (React Server Components): online only. When it
  // fails, Next.js loads the page normally, which is answered below.
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;
  if (request.mode === "navigate" && isPage(url)) {
    event.respondWith(networkFirst(request, PAGES, offlinePage));
  }
});

/** Saves a page and the app files it needs, so it opens offline even if never visited. */
async function warm(path) {
  const url = new URL(path, self.location.origin);
  if (!isPage(url)) return;
  const response = await fetch(url, { credentials: "same-origin", headers: { Accept: "text/html" } });
  if (!response.ok || response.redirected) return;
  const html = await response.clone().text();
  await (await caches.open(PAGES)).put(new Request(url.href, { headers: { Accept: "text/html" } }), response);
  const assets = new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []);
  const cache = await caches.open(STATIC);
  for (const asset of assets) {
    if (await cache.match(asset, { ignoreVary: true })) continue;
    try {
      const r = await fetch(asset);
      if (r.ok) await cache.put(asset, r);
    } catch {
      /* next time */
    }
  }
}

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "warm" && Array.isArray(data.urls)) {
    event.waitUntil(
      (async () => {
        for (const u of data.urls.slice(0, 40)) {
          try {
            await warm(u);
          } catch {
            /* offline or signed out: skip */
          }
        }
        event.source && event.source.postMessage({ type: "warmed" });
      })(),
    );
  }
  if (data.type === "clear") {
    event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(API)]));
  }
});

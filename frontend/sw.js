/* DAVID Kabine — Offline App Shell Service Worker
 * Caches ONLY the lightweight Kabinen-App shell.
 * NEVER intercepts /stream, Range requests, or /api/ pack downloads.
 */
"use strict";

const CACHE_NAME = "david-kabine-shell-v3";
const SHELL_ASSETS = [
  "/session",
  "/live-tag",
  "/static/css/session.css",
  "/static/css/live-tag.css",
  "/static/js/i18n.js",
  "/static/js/draw-renderer.js",
  "/static/js/session-canvas.js",
  "/static/js/session.js",
  "/static/js/live-tag.js",
  "/i18n/glossary/de.json",
  "/i18n/glossary/en.json",
  "/i18n/glossary/pt-PT.json",
  "/i18n/glossary/pt-BR.json",
  "/i18n/locales/de.json",
  "/i18n/locales/en.json",
  "/i18n/locales/pt-PT.json",
  "/i18n/locales/pt-BR.json",
  "/manifest.webmanifest",
  "/static/icons/icon-192.png",
  "/static/icons/icon-512.png",
  "/static/icons/apple-touch-icon-180.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("david-kabine-shell-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Only handle GET requests
  if (req.method !== "GET") return;

  // NEVER intercept Range requests or video streams
  if (req.headers.has("range")) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only same-origin requests
  if (url.origin !== self.location.origin) return;

  const p = url.pathname;

  // NEVER intercept streaming, pack downloads, or media
  if (
    p.includes("/stream") ||
    p.includes("/pack") ||
    p.includes("/session-exports/") ||
    p.includes("/api/exports/") ||
    p.includes("/api/videos/")
  ) {
    return;
  }

  // API requests: pure network (do not cache dynamic session API responses in SW)
  if (p.startsWith("/api/")) return;

  // Navigation requests to /session, /session/<token>, or /live-tag: network-first with shell fallback
  if (req.mode === "navigate" && (p === "/session" || p.startsWith("/session/") || p === "/live-tag")) {
    const cacheKey = p === "/live-tag" ? "/live-tag" : "/session";
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(cacheKey))
    );
    return;
  }

  // Known static shell assets: stale-while-revalidate / cache fallback
  if (SHELL_ASSETS.includes(p)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});

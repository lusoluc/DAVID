/* DAVID Kabine & Live-Tag — Static Offline PWA Service Worker */
"use strict";

const CACHE_NAME = "david-kabine-static-v4";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./tablet.html",
  "./phone.html",
  "./live-tag.html",
  "./static/css/session.css",
  "./static/css/live-tag.css",
  "./static/js/i18n.js",
  "./static/js/draw-renderer.js",
  "./static/js/session-canvas.js",
  "./static/js/session.js",
  "./static/js/live-tag.js",
  "./i18n/glossary/de.json",
  "./i18n/glossary/en.json",
  "./i18n/glossary/pt-PT.json",
  "./i18n/glossary/pt-BR.json",
  "./i18n/locales/de.json",
  "./i18n/locales/en.json",
  "./i18n/locales/pt-PT.json",
  "./i18n/locales/pt-BR.json",
  "./manifest.webmanifest",
  "./manifest-tablet.webmanifest",
  "./manifest-phone.webmanifest",
  "./static/icons/icon-192.png",
  "./static/icons/icon-512.png",
  "./static/icons/icon-tablet-192.png",
  "./static/icons/icon-tablet-512.png",
  "./static/icons/icon-phone-192.png",
  "./static/icons/icon-phone-512.png",
  "./static/icons/apple-touch-icon-180.png",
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
          .filter((k) => k.startsWith("david-kabine-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("range")) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    let fallbackKey = "./index.html";
    if (url.pathname.endsWith("/phone.html")) {
      fallbackKey = "./phone.html";
    } else if (url.pathname.endsWith("/tablet.html")) {
      fallbackKey = "./tablet.html";
    } else if (url.pathname.endsWith("/live-tag.html") || url.pathname.endsWith("/live-tag")) {
      fallbackKey = "./live-tag.html";
    }
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(fallbackKey, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(fallbackKey).then((m) => m || caches.match("./index.html")))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || net;
    })
  );
});

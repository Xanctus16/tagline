// Tag Line service worker: network first, saved copy when offline, friendly offline page.
const CACHE = "tagline-v1";
const OFFLINE_URL = "./offline.html";
const PRECACHE = [
  OFFLINE_URL,
  "./index.html",
  "./index.css",
  "./tagline.css",
  "./tagline-picker.css",
  "./index.js",
  "./tagline-picker.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Only handle same-origin GET requests. Supabase, Paystack and Brevo calls pass straight through.
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(req);
      if (fresh.ok) {
        const copy = fresh.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return fresh;
    } catch (err) {
      const saved = await caches.match(req);
      if (saved) return saved;
      if (req.mode === "navigate") {
        const offline = await caches.match(OFFLINE_URL);
        if (offline) return offline;
      }
      return new Response("You're offline. Connect to get this.", { status: 503, headers: { "Content-Type": "text/plain" } });
    }
  })());
});

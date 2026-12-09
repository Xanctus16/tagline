// Tag Line service worker: network first, saved copy when offline, friendly offline page.
const CACHE = "tagline-v1";
const OFFLINE_URL = "./offline.html";
// If the network is slower than this, show the saved copy (when there is one) and keep the network request going.
const SLOW_NETWORK_MS = 3000;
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
    // The network request keeps going, and refreshes the saved copy when it arrives.
    const network = fetch(req).then((fresh) => {
      if (fresh.ok) {
        const copy = fresh.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return fresh;
    });
    network.catch(() => {});
    const slow = new Promise((resolve) => setTimeout(() => resolve(null), SLOW_NETWORK_MS));
    try {
      const first = await Promise.race([network, slow]);
      if (first) return first;
      // Slow network: use the saved copy if there is one, otherwise keep waiting for the network.
      const saved = await caches.match(req);
      if (saved) return saved;
      return await network;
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

// Pop-up alerts for upcoming events. The payload comes from send-event-alerts.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (err) {
    data = { title: "Tag Line", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Tag Line", {
      body: data.body || "",
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      data: { url: data.url || "./index.html" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "./index.html";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});

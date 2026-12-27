self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Network-first passthrough: menjaga PWA ringan di HP kentang tanpa menyimpan foto/API sensitif di cache.
self.addEventListener("fetch", () => {});

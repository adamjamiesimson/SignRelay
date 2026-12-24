// Written to out/sw.js when a build has the service worker switched off: it removes itself and what it stored.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("signrelay-")) await caches.delete(name);
  await self.registration.unregister();
})()));

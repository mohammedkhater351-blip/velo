// A service worker with a fetch handler is what lets the browser offer "install
// this app" for the system and for the shop.
//
// It caches nothing on purpose: every request still goes to the network, so a
// deploy can never be served as a stale copy, and there is no cache to clear
// when something looks wrong.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Intentionally empty: the browser passes the request through to the network.
});

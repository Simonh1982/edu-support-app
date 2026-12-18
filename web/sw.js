// WP-167 (A-043): the service worker. Its only job is to receive screenshots shared from Android's
// share menu (the manifest's share_target posts them here), keep them in Cache Storage and open the
// app. It caches nothing else, so every page and script still comes fresh from the network.
// These names match web/shared/share.js (a test checks); a service worker can't import modules.
const SHARE_CACHE = "shared-files";
const SHARE_FIELD = "shots";
const SHARE_ACTION = "share-target";
const SHARE_KEEP = 10; // kept on the phone; the page uses the first 3 and says if there were more

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || !url.pathname.endsWith(`/${SHARE_ACTION}`)) return;
  event.respondWith(receive(event.request));
});

async function receive(request) {
  try {
    const form = await request.formData();
    const files = form.getAll(SHARE_FIELD).filter((f) => f && typeof f === "object" && /^image\//.test(f.type || ""));
    if (files.length) {
      // a new share replaces one that hasn't been sent yet
      await caches.delete(SHARE_CACHE);
      const cache = await caches.open(SHARE_CACHE);
      const base = new URL("./shared/", self.registration.scope);
      const stamp = Date.now();
      const kept = files.slice(0, SHARE_KEEP);
      await Promise.all(kept.map((f, i) => cache.put(new URL(`${stamp}-${String(i).padStart(2, "0")}`, base).href,
        new Response(f, { headers: { "Content-Type": f.type } }))));
      await cache.put(new URL("meta", base).href, new Response(JSON.stringify({ count: files.length }), { headers: { "Content-Type": "application/json" } }));
    }
  } catch {
    // the page opens anyway; nothing was kept
  }
  return Response.redirect(new URL("./?shared=1", self.registration.scope).href, 303);
}

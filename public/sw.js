const CACHE = "deck-shell-v7";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api") || url.pathname === "/ws" || url.pathname.startsWith("/deckly")) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || (e.request.mode === "navigate" ? caches.match("/") : Response.error())))
  );
});

const safeUrl = (u) => (typeof u === "string" && /^\/(\?open=[a-z]+)?$/.test(u) ? u : "/");

function setBadge(n) {
  const nav = self.navigator;
  if (!nav || !("setAppBadge" in nav)) return Promise.resolve();
  return (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => {});
}

self.addEventListener("push", (e) => {
  let m = {};
  try {
    m = e.data ? e.data.json() : {};
  } catch {
    m = { title: "Deckly", body: e.data ? e.data.text() : "" };
  }
  const title = String(m.title || "Deckly").slice(0, 80);
  const badge = Math.max(0, Math.min(99, Number(m.badge) || 0));
  e.waitUntil(
    Promise.all([
      self.registration.showNotification(title, {
        body: String(m.body || "").slice(0, 180),
        tag: String(m.tag || "deckly").slice(0, 40),
        renotify: Boolean(m.urgent),
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        data: { url: safeUrl(m.url) },
      }),
      setBadge(badge),
    ])
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = safeUrl(e.notification.data && e.notification.data.url);
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => new URL(c.url).origin === location.origin);
      if (win) {
        win.postMessage({ type: "deckly-open", url });
        return win.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});

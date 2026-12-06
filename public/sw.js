const STATIC_ASSET_CACHE = "chatsphere-static-v2";
const PRECACHE_ASSETS = [
  "/icons/logo.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_ASSET_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
      .finally(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_ASSET_CACHE)
            .map((k) => caches.delete(k))
        )
      ),
      self.registration.navigationPreload
        ? self.registration.navigationPreload.enable().catch(() => {})
        : Promise.resolve(),
      self.clients.claim(),
    ])
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === "GET" &&
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/icons/") || url.pathname === "/favicon.ico")
  ) {
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ||
          fetch(event.request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_ASSET_CACHE).then((c) => c.put(event.request, copy));
            }
            return res;
          })
      )
    );
    return;
  }

  if (event.request.mode === "navigate" && event.preloadResponse) {
    event.respondWith(
      event.preloadResponse.then((res) => res || fetch(event.request)).catch(() => fetch(event.request))
    );
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { body: event.data.text() };
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        const isForegroundFocused = clientList.some(
          (client) => client.visibilityState === "visible" && client.focused
        );
        const isTest = typeof data.tag === "string" && data.tag.startsWith("test-");
        if (isForegroundFocused && !isTest) return;

        const options = {
          body: data.body || "New message received",
          icon: data.icon || "/icons/icon-192x192.png",
          badge: data.badge || "/icons/icon-192x192.png",
          tag: data.tag || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          renotify: true,
          silent: false,
          requireInteraction: true,
          vibrate: [250, 100, 250, 100, 250],
          timestamp: data.timestamp || Date.now(),
          actions: [
            { action: "open", title: "Open Chat" },
            { action: "dismiss", title: "Dismiss" },
          ],
          data: {
            url: data.url || "/chat",
            conversationId: data.conversationId || null,
          },
        };

        return self.registration.showNotification(data.title || "ChatSphere", options);
      })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "dismiss") return;

  const targetUrl = event.notification.data?.url || "/chat";
  const conversationId = event.notification.data?.conversationId || null;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.includes("/chat") && "focus" in client) {
            if (conversationId) {
              client.postMessage({ type: "open_conversation", conversationId });
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
      })
  );
});

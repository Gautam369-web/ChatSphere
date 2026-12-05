self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Keeps all network requests live while satisfying Android WebAPK install checks.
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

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
        // Avoid duplicating OS alerts when the user already has the app focused in foreground.
        const isForegroundFocused = clientList.some(
          (client) => client.visibilityState === "visible" && client.focused
        );
        if (isForegroundFocused) return;

        const options = {
          body: data.body || "New message received",
          icon: data.icon || "/icons/icon-192x192.png",
          badge: data.badge || "/icons/icon-192x192.png",
          tag: data.tag || "chatsphere-message",
          renotify: true,
          vibrate: [200, 100, 200],
          timestamp: data.timestamp || Date.now(),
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

const STATIC_ASSET_CACHE = "chatsphere-static-v6";
const PRECACHE_ASSETS = [
  "/icons/logo.png",
  "/icons/badge-96x96.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/favicon.ico",
];

self.addEventListener("install", (event) => {
  const isFirstInstall = !self.registration.active;
  event.waitUntil(
    caches
      .open(STATIC_ASSET_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
      .finally(() => {
        if (isFirstInstall) {
          return self.skipWaiting();
        }
      })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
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

const RECENT_PUSH_TTL_MS = 120_000;
const recentPushKeys = new Map();
const tagLocks = new Map();

function withTagLock(tag, task) {
  const prev = tagLocks.get(tag) || Promise.resolve();
  const next = prev.then(task, task).finally(() => {
    if (tagLocks.get(tag) === next) {
      tagLocks.delete(tag);
    }
  });
  tagLocks.set(tag, next);
  return next;
}

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { body: event.data.text() };
  }

  const convId = data.conversationId || null;
  const tag = convId ? `conv-${convId}` : data.tag || `msg-${Date.now()}`;

  event.waitUntil(
    withTagLock(tag, async () => {
      const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const isForegroundFocused = clientList.some(
        (client) => client.visibilityState === "visible" && client.focused
      );
      const isTest = typeof data.tag === "string" && data.tag.startsWith("test-");
      if (isForegroundFocused && !isTest) return;

      const dedupeKey = data.messageId ? `id:${data.messageId}` : "";
      const incomingLine = data.lineText || data.body || "New message received";
      const baseTitle = data.baseTitle || data.title || "ChatSphere";

      // Stack unread messages from the same chat inside a single WhatsApp-style notification card
      let prevLines = [];
      let prevCount = 0;
      let prevSeenIds = [];
      if (self.registration.getNotifications) {
        try {
          const existing = await self.registration.getNotifications({ tag });
          if (existing.length > 0 && existing[0].data) {
            prevLines = Array.isArray(existing[0].data.lines) ? existing[0].data.lines : [];
            prevCount = typeof existing[0].data.totalCount === "number" ? existing[0].data.totalCount : prevLines.length;
            prevSeenIds = Array.isArray(existing[0].data.seenIds) ? existing[0].data.seenIds : [];
          }
        } catch {}
      }

      const now = Date.now();
      for (const [k, ts] of recentPushKeys) {
        if (now - ts > RECENT_PUSH_TTL_MS) recentPushKeys.delete(k);
      }
      if (dedupeKey && (recentPushKeys.has(dedupeKey) || prevSeenIds.includes(dedupeKey))) {
        return;
      }
      if (dedupeKey) {
        recentPushKeys.set(dedupeKey, now);
      }

      const nextLines = [...prevLines, incomingLine].slice(-6);
      const totalCount = prevCount + 1;
      const seenIds = dedupeKey ? [...prevSeenIds, dedupeKey].slice(-20) : prevSeenIds;
      const displayTitle = totalCount > 1 ? `${baseTitle} (${totalCount} messages)` : data.title || baseTitle;
      const displayBody = totalCount > 1 ? nextLines.join("\n") : data.body || incomingLine;

      const options = {
        body: displayBody,
        icon: data.icon || "/icons/icon-192x192.png",
        badge: data.badge || "/icons/badge-96x96.png",
        tag,
        renotify: true,
        silent: false,
        requireInteraction: true,
        vibrate: [250, 100, 250, 100, 250],
        timestamp: data.timestamp || now,
        actions: convId
          ? [
              { action: "open", title: "Open Chat" },
              { action: "mark_read", title: "Mark as read" },
            ]
          : [{ action: "open", title: "Open Chat" }],
        data: {
          url: data.url || "/chat",
          conversationId: convId,
          lines: nextLines,
          totalCount,
          seenIds,
        },
      };

      const ackPromise =
        !isTest && data.messageId
          ? fetch("/api/messages/delivered", {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                messageIds: [data.messageId],
                ...(data.recipientId && data.ackToken
                  ? { recipientId: data.recipientId, ackToken: data.ackToken }
                  : {}),
              }),
              keepalive: true,
            }).catch(() => {})
          : Promise.resolve();

      await Promise.all([
        self.registration.showNotification(displayTitle, options),
        ackPromise,
      ]);
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/chat";
  const conversationId = event.notification.data?.conversationId || null;

  if (event.action === "mark_read") {
    if (conversationId) {
      event.waitUntil(
        fetch(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
          method: "POST",
          credentials: "include",
        }).catch(() => {})
      );
    }
    return;
  }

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

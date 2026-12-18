const STATIC_ASSET_CACHE = "chatsphere-static-v9";
const RUNTIME_CACHE = "chatsphere-runtime-v5";
const PRECACHE_ASSETS = [
  "/icons/logo.png",
  "/icons/badge-96x96.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/favicon.ico",
  "/manifest.json",
];

function isCacheableStaticPath(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico" ||
    pathname === "/manifest.json"
  );
}

function isCacheablePagePath(pathname) {
  return (
    pathname === "/chat" ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/instant"
  );
}

function isCacheableApiPath(pathname) {
  return (
    pathname === "/api/auth/session" ||
    pathname === "/api/user/profile" ||
    pathname === "/api/conversations" ||
    pathname === "/api/contacts" ||
    /^\/api\/conversations\/[^/]+\/messages$/.test(pathname)
  );
}

async function toNonRedirectedResponse(res) {
  if (!res.redirected) return res;
  const body = await res.arrayBuffer();
  const headers = new Headers(res.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function extractStaticAssetPaths(html) {
  if (!html) return [];
  const rawMatches = html.match(/\/_next\/static\/[^"'\s<>)]+/g) || [];
  const cleaned = rawMatches.map((item) =>
    item.replace(/\\u0026/g, "&").replace(/&amp;/g, "&")
  );
  return Array.from(new Set(cleaned));
}

async function cacheNextStaticFromHtml(html) {
  const uniqueUrls = extractStaticAssetPaths(html);
  if (uniqueUrls.length === 0) return;

  const cache = await caches.open(STATIC_ASSET_CACHE);
  await Promise.all(
    uniqueUrls.map(async (assetUrl) => {
      try {
        const existing = await cache.match(assetUrl);
        if (existing) return;
        const assetRes = await fetch(assetUrl, { credentials: "same-origin" });
        if (assetRes.ok) {
          await cache.put(assetUrl, assetRes);
        }
      } catch {}
    })
  );
}

async function notifyAuthRequired() {
  try {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      client.postMessage({ type: "AUTH_REQUIRED" });
    }
  } catch {}
}

async function clearAuthCaches() {
  try {
    const runtimeCache = await caches.open(RUNTIME_CACHE);
    await Promise.all([
      runtimeCache.delete("/chat"),
      runtimeCache.delete("/api/auth/session"),
      runtimeCache.delete("/api/conversations"),
    ]);
  } catch {}
}

async function warmAppShell(extraUrls = []) {
  try {
    const staticCache = await caches.open(STATIC_ASSET_CACHE);
    await Promise.all(
      extraUrls.map(async (rawUrl) => {
        try {
          const parsed = new URL(rawUrl, self.location.origin);
          if (parsed.origin !== self.location.origin || !isCacheableStaticPath(parsed.pathname)) {
            return;
          }
          const existing = await staticCache.match(parsed.href);
          if (existing) return;
          const res = await fetch(parsed.href, { credentials: "same-origin" });
          if (res.ok) {
            await staticCache.put(parsed.href, res);
          }
        } catch {}
      })
    );

    const runtimeCache = await caches.open(RUNTIME_CACHE);

    const chatRes = await fetch("/chat", {
      credentials: "same-origin",
      redirect: "follow",
    });
    const chatFinalUrl = new URL(chatRes.url);
    if (chatRes.ok && chatFinalUrl.pathname === "/chat") {
      const clean = await toNonRedirectedResponse(chatRes);
      const html = await clean.clone().text();
      await cacheNextStaticFromHtml(html);
      await runtimeCache.put("/chat", clean);
    } else if (chatFinalUrl.pathname === "/login") {
      await clearAuthCaches();
    }

    const loginRes = await fetch("/login", {
      credentials: "same-origin",
      redirect: "follow",
    }).catch(() => null);
    if (loginRes && loginRes.ok) {
      const loginFinalPath = new URL(loginRes.url || "/login", self.location.origin).pathname;
      if (loginFinalPath === "/login") {
        const cleanLogin = await toNonRedirectedResponse(loginRes);
        const loginHtml = await cleanLogin.clone().text();
        await cacheNextStaticFromHtml(loginHtml);
        await runtimeCache.put("/login", cleanLogin);
      }
    }

    const sessionRes = await fetch("/api/auth/session", { credentials: "same-origin" });
    if (sessionRes.ok) {
      try {
        const sessionJson = await sessionRes.clone().json();
        if (sessionJson && sessionJson.user && sessionJson.user.id) {
          await runtimeCache.put("/api/auth/session", sessionRes);
        } else {
          await runtimeCache.delete("/api/auth/session");
        }
      } catch {}
    }
  } catch {}
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_ASSET_CACHE)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || !msg.type) return;

  if (msg.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (msg.type === "WARM_APP_SHELL") {
    event.waitUntil(warmAppShell(Array.isArray(msg.urls) ? msg.urls : []));
    return;
  }

  if (msg.type === "CLEAR_USER_CACHE") {
    event.waitUntil(caches.delete(RUNTIME_CACHE));
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_ASSET_CACHE && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      ),
      self.registration.navigationPreload
        ? self.registration.navigationPreload.disable().catch(() => {})
        : Promise.resolve(),
      self.clients.claim(),
    ])
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Local Next.js development reuses chunk URLs after code changes.
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      url.pathname.startsWith("/_next/static/")) return;

  // Never intercept OAuth / mobile handoff navigations
  if (
    url.pathname.startsWith("/mobile-auth/") ||
    (url.pathname.startsWith("/api/auth/") && url.pathname !== "/api/auth/session")
  ) {
    return;
  }

  // 1. Static assets & Next.js hashed JS/CSS chunks -> Cache-First
  if (isCacheableStaticPath(url.pathname)) {
    event.respondWith(
      caches.open(STATIC_ASSET_CACHE).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) return cached;
        const res = await fetch(event.request);
        if (res.ok) {
          await cache.put(event.request, res.clone());
        }
        return res;
      })
    );
    return;
  }

  // 2. HTML Navigations -> Network-First with fast timeout fallback to warmed /chat so online users never run stale chunk hashes
  if (event.request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const runtimeCache = await caches.open(RUNTIME_CACHE);

        const isExplicitOffline =
          typeof self.navigator !== "undefined" && self.navigator.onLine === false;
        if (isExplicitOffline && (url.pathname === "/" || url.pathname === "/chat" || url.pathname === "/login")) {
          const [cachedChat, cachedLogin] = await Promise.all([
            runtimeCache.match("/chat"),
            runtimeCache.match("/login"),
          ]);
          const offlinePage =
            url.pathname === "/login"
              ? cachedLogin || cachedChat
              : cachedChat || cachedLogin;
          if (offlinePage) {
            return toNonRedirectedResponse(offlinePage);
          }
        }

        const networkFetch = (async () => {
          const res = await fetch(event.request);
          if (res && res.ok) {
            const finalPath = new URL(res.url || event.request.url).pathname;
            if (url.pathname === "/chat" && finalPath === "/login") {
              await clearAuthCaches();
              await notifyAuthRequired();
              return res;
            }
            if (isCacheablePagePath(finalPath)) {
              const clean = await toNonRedirectedResponse(res.clone());
              const html = await clean.clone().text();
              event.waitUntil(
                cacheNextStaticFromHtml(html).then(() => runtimeCache.put(finalPath, clean))
              );
            }
          }
          return res;
        })();

        if (url.pathname === "/chat") {
          const cachedChat = await runtimeCache.match("/chat");
          if (cachedChat) {
            try {
              return await Promise.race([
                networkFetch,
                new Promise((_, reject) =>
                  setTimeout(() => reject(new Error("nav-timeout")), 1800)
                ),
              ]);
            } catch {
              // Let the already-running networkFetch finish refreshing cache without issuing a duplicate /chat request
              event.waitUntil(networkFetch.catch(() => {}));
              return toNonRedirectedResponse(cachedChat);
            }
          }
        }

        try {
          return await networkFetch;
        } catch {
          if (url.pathname === "/") {
            const chatHit = await runtimeCache.match("/chat");
            if (chatHit) {
              return new Response(
                "<!doctype html><html><head><meta charset='utf-8'></head><body style='background:#0E0916'><script>location.replace('/chat')</script></body></html>",
                { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
              );
            }
            const loginHit = await runtimeCache.match("/login");
            if (loginHit) {
              return new Response(
                "<!doctype html><html><head><meta charset='utf-8'></head><body style='background:#0E0916'><script>location.replace('/login')</script></body></html>",
                { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
              );
            }
          }
          const directHit =
            (await runtimeCache.match(event.request)) ||
            (await runtimeCache.match(url.pathname)) ||
            (url.pathname === "/chat" ? await runtimeCache.match("/chat") : null) ||
            (await runtimeCache.match("/login"));
          if (directHit) {
            return toNonRedirectedResponse(directHit);
          }
          return new Response(
            "<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'></head><body style='background:#0E0916;color:#FAFAFB;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100dvh;margin:0;padding:24px;text-align:center'><div style='max-width:340px;padding:28px 22px;border-radius:28px;background:rgba(145,2,224,0.12);border:1px solid rgba(192,194,208,0.18)'><h2 style='margin:0 0 8px;font-size:20px'>ChatSphere Offline</h2><p style='margin:0 0 18px;font-size:13px;line-height:1.5;color:#C0C2D0'>Open ChatSphere once while online to cache Login and Chats for full offline access.</p><button onclick=\"location.replace('/login')\" style='border:0;border-radius:999px;padding:10px 22px;font-size:14px;font-weight:600;background:#9102E0;color:#FAFAFB;cursor:pointer'>Open Login</button></div><script>window.addEventListener('online',function(){location.replace('/chat')})</script></body></html>",
            { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      })()
    );
    return;
  }

  // 3. Authenticated Read APIs -> Network-First (with fast offline/timeout fallback)
  if (isCacheableApiPath(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(RUNTIME_CACHE);
        const cached = await cache.match(event.request);
        try {
          const networkPromise = fetch(event.request);
          const res = cached
            ? await Promise.race([
                networkPromise,
                new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 6500)),
              ])
            : await networkPromise;
          if (res && res.ok && !res.redirected) {
            await cache.put(event.request, res.clone());
          }
          return res;
        } catch {
          if (cached) return cached;
          return new Response(JSON.stringify({ offline: true }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
      })()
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
  const pushType = data.type || "message";
  const callId = data.callId || null;
  const tag =
    (pushType === "incoming_call" || pushType === "call_ended") && callId
      ? `call-${callId}`
      : convId
      ? `conv-${convId}`
      : data.tag || `msg-${Date.now()}`;

  event.waitUntil(
    withTagLock(tag, async () => {
      const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      if (pushType === "call_ended") {
        let hadActiveRing = false;
        if (self.registration.getNotifications && callId) {
          try {
            const active = await self.registration.getNotifications({ tag: `call-${callId}` });
            hadActiveRing = active.length > 0;
            active.forEach((n) => n.close());
          } catch {}
        }
        if (hadActiveRing && data.reason === "missed") {
          const callerTitle = data.baseTitle || "ChatSphere";
          const isVideo = data.callType === "video";
          await self.registration.showNotification(
            `${callerTitle} · Missed ${isVideo ? "video" : "voice"} call`,
            {
              body: `${callerTitle} called you`,
              icon: data.icon || "/icons/icon-192x192.png",
              badge: data.badge || "/icons/badge-96x96.png",
              tag: convId ? `conv-${convId}` : `missed-${callId}`,
              data: { url: convId ? `/chat?c=${encodeURIComponent(convId)}` : "/chat", conversationId: convId },
            }
          );
        }
        return;
      }

      if (pushType === "incoming_call") {
        const isForegroundFocused = clientList.some(
          (client) => client.visibilityState === "visible" && client.focused
        );
        if (isForegroundFocused) return;

        const isVideo = data.callType === "video";
        const callerTitle = data.baseTitle || "ChatSphere";
        await self.registration.showNotification(
          data.title || `${callerTitle} · Incoming ${isVideo ? "video" : "voice"} call`,
          {
            body: data.body || (isVideo ? "Tap to answer video call" : "Tap to answer voice call"),
            icon: data.icon || "/icons/icon-192x192.png",
            badge: data.badge || "/icons/badge-96x96.png",
            tag,
            renotify: true,
            requireInteraction: true,
            vibrate: [500, 300, 500, 300, 500, 300, 500],
            timestamp: data.timestamp || Date.now(),
            actions: [
              { action: "answer_call", title: "Answer" },
              { action: "decline_call", title: "Decline" },
            ],
            data: {
              type: "incoming_call",
              url: data.url || "/chat",
              conversationId: convId,
              callId,
              callerId: data.callerId || "",
              callerName: callerTitle,
              callerUsername: data.callerUsername || "",
              callerImage: data.callerImage || "",
              callType: data.callType || "audio",
              recipientId: data.recipientId || "",
              callToken: data.callToken || "",
            },
          }
        );
        return;
      }

      // Wake any open ChatSphere tab immediately so messages/chat panel update even if Socket is offline
      for (const client of clientList) {
        try {
          client.postMessage({
            type: "push_message_sync",
            conversationId: convId,
            messageId: data.messageId || null,
          });
        } catch {}
      }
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
          recipientId: data.recipientId || null,
          readToken: data.readToken || null,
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
  const notifData = event.notification.data || {};

  if (event.action === "decline_call") {
    if (notifData.callId && notifData.callerId && notifData.recipientId) {
      event.waitUntil(
        fetch("/api/calls/signal", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "decline",
            callId: notifData.callId,
            callerId: notifData.callerId,
            recipientId: notifData.recipientId,
            conversationId: conversationId || "",
            callToken: notifData.callToken || undefined,
          }),
          keepalive: true,
        }).catch(() => {})
      );
    }
    return;
  }

  if (notifData.type === "incoming_call") {
    const callAction = event.action === "answer_call" ? "answer" : "open";
    const callUrl = new URL(targetUrl, self.location.origin);
    callUrl.searchParams.set("callAction", callAction);
    event.waitUntil(
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((clientList) => {
          for (const client of clientList) {
            if (client.url.includes("/chat") && "focus" in client) {
              client.postMessage({
                type: "incoming_call_action",
                payload: {
                  callId: notifData.callId,
                  callerId: notifData.callerId,
                  callerName: notifData.callerName,
                  callerUsername: notifData.callerUsername,
                  callerImage: notifData.callerImage,
                  callType: notifData.callType,
                  conversationId,
                  action: callAction,
                  receivedAt: Date.now(),
                },
              });
              return client.focus();
            }
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(callUrl.pathname + callUrl.search);
          }
        })
    );
    return;
  }

  if (event.action === "mark_read") {
    if (conversationId) {
      const recipientId = event.notification.data?.recipientId;
      const readToken = event.notification.data?.readToken;
      event.waitUntil(
        fetch(`/api/conversations/${encodeURIComponent(conversationId)}/read`, {
          method: "POST",
          credentials: "include",
          ...(recipientId && readToken
            ? {
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ recipientId, readToken }),
              }
            : {}),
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

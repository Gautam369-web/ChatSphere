"use client";

import {
  buildGroupedNotificationContent,
  claimNotificationSlot,
  createKeyedDebouncer,
  fetchWithTimeout,
} from "@/lib/utils";

const PUSH_ENDPOINT_STORAGE_KEY = "chatsphere_push_endpoint";
const PUSH_SYNC_AT_KEY = "chatsphere_push_sync_at";
const PUSH_RESYNC_TTL_MS = 12 * 60 * 60 * 1000;
let pushSubscriptionActive: boolean | null = null;
const recentNotificationKeys = new Map<string, number>();
const notificationTagLocks = new Map<string, Promise<void>>();

interface AndroidNotificationBridge {
  hasPermission?: () => boolean;
  requestPermission?: () => void;
  isAppInForeground?: () => boolean;
  show?: (title: string, body: string, conversationId: string) => boolean | void;
  showRich?: (payloadJson: string) => boolean | void;
  clear?: (conversationId: string) => void;
  setActiveConversation?: (conversationId: string) => void;
  getFcmToken?: () => string;
}

function getAndroidNotificationBridge(): AndroidNotificationBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as { AndroidNotifications?: AndroidNotificationBridge }).AndroidNotifications;
  return bridge && typeof bridge.show === "function" ? bridge : null;
}

export function isNativeAndroidApp(): boolean {
  return Boolean(getAndroidNotificationBridge());
}

export function isAndroidFcmReady(): boolean {
  const token = getAndroidNotificationBridge()?.getFcmToken?.()?.trim();
  return Boolean(token);
}

export function syncActiveAndroidConversation(conversationId?: string | null): void {
  try {
    getAndroidNotificationBridge()?.setActiveConversation?.(conversationId || "");
  } catch {}
}

export function isDeviceAppInForeground(): boolean {
  if (typeof document === "undefined") return true;
  if (document.hidden) return false;
  const bridge = getAndroidNotificationBridge();
  if (bridge && typeof bridge.isAppInForeground === "function") {
    try {
      return bridge.isAppInForeground() !== false;
    } catch {}
  }
  return true;
}

export interface NotificationDiagnosticsSnapshot {
  apkVersion: string;
  androidBridge: boolean;
  appBridge: boolean;
  foregroundHook: boolean;
  inForegroundNow: boolean | null;
  osPermission: NotificationPermission | "unsupported";
  fcmTokenPresent: boolean;
  fcmTokenLength: number;
  swActive: boolean;
  isWebViewUa: boolean;
}

export function collectNotificationDiagnostics(): NotificationDiagnosticsSnapshot {
  if (typeof window === "undefined") {
    return {
      apkVersion: "SSR",
      androidBridge: false,
      appBridge: false,
      foregroundHook: false,
      inForegroundNow: null,
      osPermission: "unsupported",
      fcmTokenPresent: false,
      fcmTokenLength: 0,
      swActive: false,
      isWebViewUa: false,
    };
  }

  const win = window as {
    AndroidNotifications?: AndroidNotificationBridge;
    AndroidAuth?: unknown;
    AndroidApp?: {
      getVersionCode?: () => number;
      getVersionName?: () => string;
    };
  };
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isWebViewUa = /\bAndroid\b/i.test(ua) && /\bwv\b/i.test(ua);
  const notifBridge = getAndroidNotificationBridge();
  const appBridge = Boolean(win.AndroidApp);
  const versionName = win.AndroidApp?.getVersionName?.();
  const versionCode = win.AndroidApp?.getVersionCode?.();

  let apkVersion = "Web Browser";
  if (versionName && typeof versionCode === "number" && versionCode > 0) {
    apkVersion = `v${versionName} (b${versionCode})`;
  } else if (notifBridge || Boolean(win.AndroidAuth)) {
    apkVersion = "<= v1.0.4 (legacy bridge)";
  } else if (isWebViewUa) {
    apkVersion = "Android WebView (no bridge)";
  }

  const rawToken = notifBridge?.getFcmToken?.()?.trim() || "";
  const foregroundHook = typeof notifBridge?.isAppInForeground === "function";
  let inForegroundNow: boolean | null = null;
  if (foregroundHook) {
    try {
      inForegroundNow = notifBridge!.isAppInForeground!() !== false;
    } catch {}
  }

  return {
    apkVersion,
    androidBridge: Boolean(notifBridge),
    appBridge,
    foregroundHook,
    inForegroundNow,
    osPermission: getDeviceNotificationPermission(),
    fcmTokenPresent: rawToken.length > 0,
    fcmTokenLength: rawToken.length,
    swActive: Boolean(typeof navigator !== "undefined" && navigator.serviceWorker?.controller),
    isWebViewUa,
  };
}

export function getDeviceNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined") return "unsupported";
  const androidBridge = getAndroidNotificationBridge();
  if (androidBridge) {
    return androidBridge.hasPermission?.() ? "granted" : "default";
  }
  if ("Notification" in window) {
    return Notification.permission;
  }
  return "unsupported";
}

function withDeviceTagLock(tag: string, task: () => Promise<void>): Promise<void> {
  const prev = notificationTagLocks.get(tag) || Promise.resolve();
  const next = prev.then(task, task).finally(() => {
    if (notificationTagLocks.get(tag) === next) {
      notificationTagLocks.delete(tag);
    }
  });
  notificationTagLocks.set(tag, next);
  return next;
}

export async function hasActivePushSubscription(): Promise<boolean> {
  if (getAndroidNotificationBridge()) {
    // Allow instant socket-driven tray notifications while APK is backgrounded in memory;
    // ChatSphereNotificationHelper deduplicates by messageId across Socket and FCM pushes.
    return false;
  }
  if (pushSubscriptionActive === true) return true;
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }
  try {
    const registration = await registerNotificationServiceWorker();
    const subscription = await registration?.pushManager?.getSubscription();
    pushSubscriptionActive = Boolean(subscription);
    return pushSubscriptionActive;
  } catch {
    return false;
  }
}

const pendingDeliveredIds = new Map<string, Set<string>>();
const pendingReadSyncIds = new Set<string>();
let deliveredFlushTimer: ReturnType<typeof setTimeout> | null = null;
let ackOnlineListenerBound = false;

function requeueDeliveredIds(entries: Array<[string, string[]]>) {
  let total = 0;
  for (const s of pendingDeliveredIds.values()) total += s.size;
  for (const [convId, ids] of entries) {
    if (total >= 500) break;
    let set = pendingDeliveredIds.get(convId);
    if (!set) {
      set = new Set<string>();
      pendingDeliveredIds.set(convId, set);
    }
    for (const id of ids) {
      if (total >= 500) break;
      if (!set.has(id)) {
        set.add(id);
        total += 1;
      }
    }
  }
}

function flushPendingReadSyncs() {
  if (typeof window === "undefined" || pendingReadSyncIds.size === 0) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const ids = Array.from(pendingReadSyncIds);
  pendingReadSyncIds.clear();
  for (const convId of ids) {
    void sendReadSync(convId);
  }
}

function ensureAckOnlineListener() {
  if (ackOnlineListenerBound || typeof window === "undefined") return;
  ackOnlineListenerBound = true;
  window.addEventListener("online", () => {
    flushDeliveredAcks();
    flushPendingReadSyncs();
  });
}

function flushDeliveredAcks() {
  deliveredFlushTimer = null;
  if (typeof window === "undefined" || pendingDeliveredIds.size === 0) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const groupedEntries: Array<[string, string[]]> = [];
  const allIds: string[] = [];
  for (const [convId, idSet] of pendingDeliveredIds.entries()) {
    const ids = Array.from(idSet);
    if (ids.length > 0) {
      groupedEntries.push([convId, ids]);
      for (const id of ids) allIds.push(id);
    }
  }
  pendingDeliveredIds.clear();
  if (allIds.length === 0) return;
  for (let i = 0; i < allIds.length; i += 100) {
    const batch = allIds.slice(i, i + 100);
    const batchSet = new Set(batch);
    const batchEntries: Array<[string, string[]]> = groupedEntries
      .map(([convId, ids]) => [convId, ids.filter((id) => batchSet.has(id))] as [string, string[]])
      .filter(([, ids]) => ids.length > 0);
    fetchWithTimeout(
      "/api/messages/delivered",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageIds: batch }),
      },
      12000
    )
      .then((res) => {
        if (!res.ok && (res.status >= 500 || res.status === 429)) {
          requeueDeliveredIds(batchEntries);
        }
      })
      .catch(() => {
        requeueDeliveredIds(batchEntries);
      });
  }
}

function sendReadSync(conversationId: string) {
  if (!conversationId) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    if (pendingReadSyncIds.size < 200) pendingReadSyncIds.add(conversationId);
    return;
  }
  return fetchWithTimeout(`/api/conversations/${conversationId}/read`, { method: "POST" }, 12000)
    .then((res) => {
      if (!res.ok && (res.status >= 500 || res.status === 429) && pendingReadSyncIds.size < 200) {
        pendingReadSyncIds.add(conversationId);
      }
    })
    .catch(() => {
      if (pendingReadSyncIds.size < 200) pendingReadSyncIds.add(conversationId);
    });
}

/** Coalesces delivery ACKs into one batch POST unless cancelled quickly by reading the chat. */
export function scheduleDeliveredAck(
  conversationId: string,
  messageId: string,
  delayMs = 500
) {
  if (typeof window === "undefined" || !conversationId || !messageId) return;
  ensureAckOnlineListener();
  let set = pendingDeliveredIds.get(conversationId);
  if (!set) {
    set = new Set<string>();
    pendingDeliveredIds.set(conversationId, set);
  }
  set.add(messageId);
  if (deliveredFlushTimer) clearTimeout(deliveredFlushTimer);
  deliveredFlushTimer = setTimeout(flushDeliveredAcks, delayMs);
}

/** Cancels any pending /delivered batch for a conversation about to be marked SEEN via /read. */
export function cancelDeliveredAck(conversationId: string) {
  if (!conversationId) return;
  pendingDeliveredIds.delete(conversationId);
  if (pendingDeliveredIds.size === 0 && deliveredFlushTimer) {
    clearTimeout(deliveredFlushTimer);
    deliveredFlushTimer = null;
  }
}

const readSyncDebouncer = createKeyedDebouncer((conversationId) => {
  cancelDeliveredAck(conversationId);
  void sendReadSync(conversationId);
}, 600);

/** Debounces /read POSTs per conversation so message bursts and focus switches trigger one server write. */
export function markConversationReadOnServer(conversationId: string, delayMs = 600) {
  if (typeof window === "undefined" || !conversationId) return;
  ensureAckOnlineListener();
  cancelDeliveredAck(conversationId);
  readSyncDebouncer.trigger(conversationId, delayMs);
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let autoPermissionRequested = false;
let syncListenersBound = false;
let lastPushResyncAt = 0;
let didWarmShell = false;
const PUSH_RESYNC_COOLDOWN_MS = 15 * 60 * 1000;

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function keysMatch(existing: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!existing) return false;
  const view = new Uint8Array(existing);
  if (view.length !== expected.length) return false;
  for (let i = 0; i < view.length; i++) {
    if (view[i] !== expected[i]) return false;
  }
  return true;
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then(() => navigator.serviceWorker.ready)
      .catch(() => {
        swRegistrationPromise = null;
        return null;
      });
  }
  return swRegistrationPromise;
}

export async function subscribeToDevicePush(forceSync = false): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission !== "granted") {
    return Notification.permission;
  }

  try {
    const registration = await registerNotificationServiceWorker();
    if (!registration?.pushManager) return "granted";

    let subscription = await registration.pushManager.getSubscription();
    if (!forceSync && subscription) {
      try {
        const lastEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY);
        const lastSyncAt = Number(localStorage.getItem(PUSH_SYNC_AT_KEY) || "0");
        if (
          lastEndpoint === subscription.endpoint &&
          Number.isFinite(lastSyncAt) &&
          Date.now() - lastSyncAt < PUSH_RESYNC_TTL_MS
        ) {
          pushSubscriptionActive = true;
          return "granted";
        }
      } catch {}
    }

    const keyRes = await fetch("/api/push/public-key");
    if (!keyRes.ok) return "granted";
    const { publicKey } = await keyRes.json();
    if (!publicKey) return "granted";

    const expectedKey = urlBase64ToUint8Array(publicKey);

    if (subscription && !keysMatch(subscription.options?.applicationServerKey, expectedKey)) {
      await subscription.unsubscribe().catch(() => {});
      subscription = null;
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKey,
      });
    }

    const subJson = subscription.toJSON();
    if (subJson.endpoint && subJson.keys?.p256dh && subJson.keys?.auth) {
      let prevEndpoint: string | null = null;
      try {
        prevEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY);
      } catch {}

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          ...(prevEndpoint && prevEndpoint !== subJson.endpoint
            ? { previousEndpoint: prevEndpoint }
            : {}),
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
        }),
      });
      if (res.ok) {
        pushSubscriptionActive = true;
        try {
          localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, subJson.endpoint);
          localStorage.setItem(PUSH_SYNC_AT_KEY, String(Date.now()));
        } catch {}
      }
    }
  } catch (err) {
    console.warn("Push subscription sync skipped:", err);
  }
  return Notification.permission;
}

export async function unsubscribeFromDevicePush(): Promise<void> {
  pushSubscriptionActive = false;
  if (typeof window === "undefined") return;
  let storedEndpoint: string | null = null;
  try {
    storedEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY);
    localStorage.removeItem(PUSH_ENDPOINT_STORAGE_KEY);
    localStorage.removeItem(PUSH_SYNC_AT_KEY);
  } catch {}
  try {
    if (storedEndpoint && storedEndpoint.startsWith("fcm://")) {
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: storedEndpoint }),
      }).catch(() => {});
      return;
    }
    if (!("serviceWorker" in navigator)) return;
    const registration = await registerNotificationServiceWorker();
    const subscription = await registration?.pushManager?.getSubscription();
    if (!subscription) return;
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    }).catch(() => {});
    await subscription.unsubscribe().catch(() => {});
  } catch {}
}

async function syncAndroidFcmToken(rawToken?: string | null, forceSync = false): Promise<void> {
  if (typeof window === "undefined") return;
  const token = rawToken?.trim() || getAndroidNotificationBridge()?.getFcmToken?.()?.trim() || "";
  if (!token) return;

  const endpoint = `fcm://${token}`;
  try {
    const lastEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY);
    const lastSyncAt = Number(localStorage.getItem(PUSH_SYNC_AT_KEY) || "0");
    if (
      !forceSync &&
      lastEndpoint === endpoint &&
      Number.isFinite(lastSyncAt) &&
      Date.now() - lastSyncAt < PUSH_RESYNC_TTL_MS
    ) {
      return;
    }

    const prevEndpoint = lastEndpoint && lastEndpoint !== endpoint ? lastEndpoint : undefined;
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint,
        ...(prevEndpoint ? { previousEndpoint: prevEndpoint } : {}),
        keys: { p256dh: "fcm-native-android", auth: "fcm-v1" },
      }),
    });
    if (res.ok) {
      localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, endpoint);
      localStorage.setItem(PUSH_SYNC_AT_KEY, String(Date.now()));
    }
  } catch {}
}

let fcmListenerBound = false;

export async function syncPushSubscriptionOnLoad(): Promise<void> {
  await registerNotificationServiceWorker();
  const androidBridge = getAndroidNotificationBridge();
  if (androidBridge) {
    if (!fcmListenerBound && typeof window !== "undefined") {
      fcmListenerBound = true;
      window.addEventListener("chatsphere:fcm_token", (evt: Event) => {
        const detailToken = (evt as CustomEvent<{ token?: string }>).detail?.token;
        void syncAndroidFcmToken(detailToken, true);
      });
    }
    await syncAndroidFcmToken(androidBridge.getFcmToken?.(), false);
    window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    return;
  }
  if (typeof window === "undefined" || !("Notification" in window)) return;

  if (!syncListenersBound) {
    syncListenersBound = true;
    const resync = () => {
      const now = Date.now();
      if (now - lastPushResyncAt < PUSH_RESYNC_COOLDOWN_MS) return;
      lastPushResyncAt = now;
      if (Notification.permission === "granted") {
        subscribeToDevicePush().catch(() => {});
      }
      window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    };
    window.addEventListener("focus", resync);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) resync();
    });
  }

  lastPushResyncAt = Date.now();
  if (Notification.permission === "granted") {
    await subscribeToDevicePush();
    window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    return;
  }

  if (Notification.permission === "default" && !autoPermissionRequested) {
    autoPermissionRequested = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        await subscribeToDevicePush();
      }
      window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    } catch {}
  }
}

export async function requestAndEnableDeviceNotifications(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined") {
    return "unsupported";
  }
  const androidBridge = getAndroidNotificationBridge();
  if (androidBridge) {
    androidBridge.requestPermission?.();
    const perm = getDeviceNotificationPermission();
    await syncAndroidFcmToken(androidBridge.getFcmToken?.(), true);
    window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    return perm;
  }
  if (!("Notification" in window)) {
    return "unsupported";
  }
  try {
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm === "granted") {
      await subscribeToDevicePush();
    }
    window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
    return perm;
  } catch {
    return Notification.permission;
  }
}

export async function clearConversationNotifications(conversationId: string): Promise<void> {
  if (typeof window === "undefined") return;
  const androidBridge = getAndroidNotificationBridge();
  if (androidBridge && conversationId) {
    try {
      androidBridge.clear?.(conversationId);
    } catch {}
  }
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await registerNotificationServiceWorker();
    if (!registration?.getNotifications) return;
    const list = await registration.getNotifications({ tag: `conv-${conversationId}` });
    list.forEach((n) => n.close());
  } catch {}
}

export async function showDeviceNotification(params: {
  title: string;
  baseTitle?: string;
  body: string;
  lineText?: string;
  icon?: string | null;
  tag?: string;
  url?: string;
  conversationId?: string;
  messageId?: string;
}): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const androidBridge = getAndroidNotificationBridge();
  const dedupeKey = params.messageId ? `id:${params.messageId}` : "";

  if (androidBridge) {
    if (!androidBridge.hasPermission?.()) {
      window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
      return false;
    }
    if (!claimNotificationSlot(recentNotificationKeys, dedupeKey)) return false;
    try {
      let shown: boolean | void = undefined;
      if (typeof androidBridge.showRich === "function") {
        shown = androidBridge.showRich(
          JSON.stringify({
            title: params.title,
            baseTitle: params.baseTitle || params.title,
            lineText: params.lineText || params.body,
            body: params.body,
            conversationId: params.conversationId || "",
            messageId: params.messageId || "",
          })
        );
      } else {
        shown = androidBridge.show?.(params.title, params.body, params.conversationId || "");
      }
      if (shown === false) {
        if (dedupeKey) recentNotificationKeys.delete(dedupeKey);
        window.dispatchEvent(new CustomEvent("chatsphere:push_status"));
        return false;
      }
      return true;
    } catch {
      if (dedupeKey) recentNotificationKeys.delete(dedupeKey);
      return false;
    }
  }

  if (!("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const icon = params.icon || "/icons/icon-192x192.png";
  const uniqueTag = params.conversationId
    ? `conv-${params.conversationId}`
    : params.tag || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    const registration = await registerNotificationServiceWorker();
    if (registration) {
      let showed = false;
      await withDeviceTagLock(uniqueTag, async () => {
        let prevLines: string[] = [];
        let prevCount = 0;
        let prevSeenIds: string[] = [];
        if (registration.getNotifications) {
          const existing = await registration.getNotifications({ tag: uniqueTag });
          if (existing.length > 0 && existing[0].data) {
            prevLines = Array.isArray(existing[0].data.lines) ? existing[0].data.lines : [];
            prevCount =
              typeof existing[0].data.totalCount === "number"
                ? existing[0].data.totalCount
                : prevLines.length;
            prevSeenIds = Array.isArray(existing[0].data.seenIds) ? existing[0].data.seenIds : [];
          }
        }

        if (!claimNotificationSlot(recentNotificationKeys, dedupeKey, prevSeenIds)) {
          return;
        }

        const grouped = buildGroupedNotificationContent({
          baseTitle: params.baseTitle || params.title,
          incomingLine: params.lineText || params.body,
          previousLines: prevLines,
          previousCount: prevCount,
        });
        const seenIds = dedupeKey ? [...prevSeenIds, dedupeKey].slice(-20) : prevSeenIds;

        await registration.showNotification(
          grouped.totalCount > 1 ? grouped.title : params.title,
          {
            body: grouped.totalCount > 1 ? grouped.body : params.body,
            icon,
            badge: "/icons/badge-96x96.png",
            tag: uniqueTag,
            requireInteraction: true,
            silent: false,
            renotify: true,
            vibrate: [250, 100, 250, 100, 250],
            actions: params.conversationId
              ? [
                  { action: "open", title: "Open Chat" },
                  { action: "mark_read", title: "Mark as read" },
                ]
              : [{ action: "open", title: "Open Chat" }],
            data: {
              url: params.url || "/chat",
              conversationId: params.conversationId || null,
              lines: grouped.lines,
              totalCount: grouped.totalCount,
              seenIds,
            },
          } as NotificationOptions
        );
        showed = true;
      });
      return showed;
    }
  } catch {}

  if (!claimNotificationSlot(recentNotificationKeys, dedupeKey)) {
    return false;
  }

  try {
    new Notification(params.title, {
      body: params.body,
      icon,
      badge: "/icons/badge-96x96.png",
      tag: uniqueTag,
      requireInteraction: true,
      silent: false,
      data: {
        url: params.url || "/chat",
        conversationId: params.conversationId || null,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function warmOfflineAppShell(force = false): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (typeof navigator.onLine === "boolean" && !navigator.onLine) return;
  if (didWarmShell && !force) return;

  try {
    const reg =
      (await registerNotificationServiceWorker()) ||
      (await navigator.serviceWorker.getRegistration());
    const worker = navigator.serviceWorker.controller || reg?.active;
    if (!worker) {
      const pending = reg?.installing || reg?.waiting;
      if (pending) {
        const onState = () => {
          if (pending.state === "activated") {
            pending.removeEventListener("statechange", onState);
            void warmOfflineAppShell(true);
          }
        };
        pending.addEventListener("statechange", onState);
      }
      return;
    }

    didWarmShell = true;
    const collected = new Set<string>();
    if (typeof performance !== "undefined" && performance.getEntriesByType) {
      performance
        .getEntriesByType("resource")
        .map((r) => r.name)
        .filter((n) => n.includes("/_next/static/"))
        .forEach((n) => collected.add(n));
    }
    if (typeof document !== "undefined") {
      document.querySelectorAll("script[src], link[href]").forEach((el) => {
        const url = (el as HTMLScriptElement).src || (el as HTMLLinkElement).href || "";
        if (url.includes("/_next/static/")) {
          collected.add(url);
        }
      });
    }

    worker.postMessage({ type: "WARM_APP_SHELL", urls: Array.from(collected) });
  } catch {}
}

export async function clearOfflineServiceWorkerCache(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("caches" in window) {
      await Promise.all([
        caches.delete("chatsphere-runtime-v5"),
        caches.delete("chatsphere-runtime-v4"),
        caches.delete("chatsphere-runtime-v3"),
      ]).catch(() => {});
    }
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const worker = navigator.serviceWorker.controller || reg?.active;
      worker?.postMessage({ type: "CLEAR_USER_CACHE" });
    }
  } catch {}
}

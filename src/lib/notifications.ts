"use client";

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let autoPermissionRequested = false;
let syncListenersBound = false;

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
      .then((reg) => {
        reg.update().catch(() => {});
        return navigator.serviceWorker.ready;
      })
      .catch(() => {
        swRegistrationPromise = null;
        return null;
      });
  }
  return swRegistrationPromise;
}

export async function subscribeToDevicePush(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  if (Notification.permission !== "granted") {
    return Notification.permission;
  }

  try {
    const registration = await registerNotificationServiceWorker();
    if (!registration?.pushManager) return "granted";

    const keyRes = await fetch("/api/push/public-key", { cache: "no-store" });
    if (!keyRes.ok) return "granted";
    const { publicKey } = await keyRes.json();
    if (!publicKey) return "granted";

    const expectedKey = urlBase64ToUint8Array(publicKey);
    let subscription = await registration.pushManager.getSubscription();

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
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: {
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
          },
        }),
      });
    }
  } catch (err) {
    console.warn("Push subscription sync skipped:", err);
  }
  return Notification.permission;
}

export async function unsubscribeFromDevicePush(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  try {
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

export async function syncPushSubscriptionOnLoad(): Promise<void> {
  await registerNotificationServiceWorker();
  if (typeof window === "undefined" || !("Notification" in window)) return;

  if (!syncListenersBound) {
    syncListenersBound = true;
    const resync = () => {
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
  if (typeof window === "undefined" || !("Notification" in window)) {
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

export async function showDeviceNotification(params: {
  title: string;
  body: string;
  icon?: string | null;
  tag?: string;
  url?: string;
  conversationId?: string;
}): Promise<void> {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  const icon = params.icon || "/icons/icon-192x192.png";
  const uniqueTag = params.tag || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const baseOptions: NotificationOptions = {
    body: params.body,
    icon,
    badge: "/icons/icon-192x192.png",
    tag: uniqueTag,
    requireInteraction: true,
    silent: false,
    data: {
      url: params.url || "/chat",
      conversationId: params.conversationId || null,
    },
  };

  try {
    const registration = await registerNotificationServiceWorker();
    if (registration) {
      await registration.showNotification(params.title, {
        ...baseOptions,
        renotify: true,
        vibrate: [250, 100, 250, 100, 250],
        actions: [
          { action: "open", title: "Open Chat" },
          { action: "dismiss", title: "Dismiss" },
        ],
      } as NotificationOptions);
      return;
    }
  } catch {}

  try {
    new Notification(params.title, baseOptions);
  } catch {}
}

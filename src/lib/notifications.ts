"use client";

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let autoPermissionRequested = false;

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

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register("/sw.js")
      .then(() => navigator.serviceWorker.ready)
      .catch(() => null);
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

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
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
      }).catch(() => {});
    }
  } catch {
    // Graceful noop if Push API is restricted by browser privacy mode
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

  if (Notification.permission === "granted") {
    await subscribeToDevicePush();
    return;
  }

  if (Notification.permission === "default" && !autoPermissionRequested) {
    autoPermissionRequested = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        await subscribeToDevicePush();
      }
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
  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: params.body,
    icon,
    badge: "/icons/icon-192x192.png",
    tag: params.tag || "chatsphere-message",
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      url: params.url || "/chat",
      conversationId: params.conversationId || null,
    },
  };

  try {
    // Mobile Android Chrome rejects new Notification() and requires ServiceWorkerRegistration.showNotification()
    const registration = await registerNotificationServiceWorker();
    if (registration) {
      await registration.showNotification(params.title, options);
      return;
    }
  } catch {}

  try {
    new Notification(params.title, options);
  } catch {}
}

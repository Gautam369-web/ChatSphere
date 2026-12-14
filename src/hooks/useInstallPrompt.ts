"use client";

import { useCallback, useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let cachedInstallEvent: BeforeInstallPromptEvent | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    cachedInstallEvent = e as BeforeInstallPromptEvent;
  });
}

export function useInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => cachedInstallEvent
  );
  // Default true until client mount so installed PWAs and APK WebViews never flash an install banner
  const [isStandalone, setIsStandalone] = useState(true);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop">("desktop");

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = window.navigator.userAgent;
    const isCapacitorNative = Boolean(
      (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
    );
    const hasAndroidBridge = Boolean(
      (window as { AndroidNotifications?: unknown; AndroidAuth?: unknown }).AndroidNotifications ||
        (window as { AndroidAuth?: unknown }).AndroidAuth
    );
    const isAndroidWebView = /\bAndroid\b/i.test(ua) && /\bwv\b/i.test(ua);
    const standalone =
      isCapacitorNative ||
      hasAndroidBridge ||
      isAndroidWebView ||
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);

    if (/iPad|iPhone|iPod/.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1)) {
      setPlatform("ios");
    } else if (/Android/i.test(ua)) {
      setPlatform("android");
    } else {
      setPlatform("desktop");
    }

    if (cachedInstallEvent) {
      setDeferredPrompt(cachedInstallEvent);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvt = e as BeforeInstallPromptEvent;
      cachedInstallEvent = promptEvt;
      setDeferredPrompt(promptEvt);
    };

    const handleInstalled = () => {
      cachedInstallEvent = null;
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "manual"> => {
    const promptEvt = deferredPrompt || cachedInstallEvent;
    if (!promptEvt) return "manual";

    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice.outcome === "accepted") {
        cachedInstallEvent = null;
        setDeferredPrompt(null);
      }
      return choice.outcome;
    } catch {
      return "manual";
    }
  }, [deferredPrompt]);

  return {
    isStandalone,
    platform,
    canNativeInstall: Boolean(deferredPrompt),
    triggerInstall,
  };
}

"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Sparkles, X } from "lucide-react";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { sweepFrom, sweepPage } from "@/components/liquid-glass/glass-sweep";
import { registerNotificationServiceWorker } from "@/lib/notifications";
import {
  formatAppVersionLabel,
  shouldOfferAndroidApkUpdate,
  shouldOfferAppUpdate,
} from "@/lib/utils";

const UPDATE_WAVE_VIOLET = ["#2E0260", "#6002A1", "#9102E0", "#BC25FA"] as const;

const DISMISSED_VERSION_KEY = "chatsphere_dismissed_update_id";
const DISMISSED_APK_KEY = "chatsphere_dismissed_apk_code";
const VERSION_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const MIN_RECHECK_GAP_MS = 10 * 60 * 1000;

const CLIENT_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID || "";
const CLIENT_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "1.0.11";

interface AndroidAppBridge {
  getVersionCode?: () => number;
  getVersionName?: () => string;
  downloadApkUpdate?: (url: string, versionLabel?: string) => boolean;
  uninstallSelf?: () => boolean;
}

interface AndroidBridgeWindow {
  AndroidApp?: AndroidAppBridge;
  AndroidNotifications?: unknown;
  AndroidAuth?: unknown;
}

interface AndroidApkUpdatePayload {
  versionCode: number;
  versionName: string;
  apkUrl: string;
}

export function AppUpdatePrompt() {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [latestVersion, setLatestVersion] = useState<string>(CLIENT_VERSION);
  const [latestBuildId, setLatestBuildId] = useState<string>("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [apkUpdate, setApkUpdate] = useState<AndroidApkUpdatePayload | null>(null);
  const [isDownloadingApk, setIsDownloadingApk] = useState(false);
  const [apkDownloadHint, setApkDownloadHint] = useState<string | null>(null);
  const [apkHasConflict, setApkHasConflict] = useState(false);
  const [apkCanUninstallSelf, setApkCanUninstallSelf] = useState(false);

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const latestBuildIdRef = useRef<string>("");

  const readDismissedId = (): string | null => {
    try {
      return typeof window !== "undefined"
        ? sessionStorage.getItem(DISMISSED_VERSION_KEY)
        : null;
    } catch {
      return null;
    }
  };

  const readDismissedApkCode = (): string | null => {
    try {
      return typeof window !== "undefined"
        ? sessionStorage.getItem(DISMISSED_APK_KEY)
        : null;
    } catch {
      return null;
    }
  };

  const evaluateUpdate = useCallback(
    (serverBuildId?: string | null, swWaiting?: ServiceWorker | null) => {
      if (swWaiting) {
        waitingWorkerRef.current = swWaiting;
      }
      const hasWaitingSw = Boolean(swWaiting || waitingWorkerRef.current);
      const show = shouldOfferAppUpdate({
        clientBuildId: CLIENT_BUILD_ID,
        serverBuildId,
        hasWaitingSw,
        dismissedBuildId: readDismissedId(),
      });
      if (show) {
        setUpdateAvailable(true);
      } else if (
        !hasWaitingSw &&
        CLIENT_BUILD_ID &&
        serverBuildId &&
        CLIENT_BUILD_ID === serverBuildId
      ) {
        setUpdateAvailable(false);
      }
    },
    []
  );

  const checkForUpdates = useCallback(
    async (force = false) => {
      if (typeof window === "undefined") return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < MIN_RECHECK_GAP_MS) {
        return;
      }
      lastCheckAtRef.current = now;

      let fetchedBuildId: string | null = null;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          if (typeof data?.version === "string" && data.version) {
            setLatestVersion(data.version);
          }
          if (typeof data?.buildId === "string" && data.buildId) {
            fetchedBuildId = data.buildId;
            latestBuildIdRef.current = data.buildId;
            setLatestBuildId(data.buildId);
          }
          const androidPayload = data?.android;
          if (
            androidPayload &&
            typeof androidPayload.versionCode === "number" &&
            typeof androidPayload.versionName === "string" &&
            typeof androidPayload.apkUrl === "string"
          ) {
            const win = window as AndroidBridgeWindow;
            const isAndroidApp = Boolean(
              win.AndroidApp || win.AndroidNotifications || win.AndroidAuth
            );
            const installedVersionCode =
              typeof win.AndroidApp?.getVersionCode === "function"
                ? win.AndroidApp.getVersionCode()
                : null;
            const showApk = shouldOfferAndroidApkUpdate({
              isAndroidApp,
              installedVersionCode,
              latestVersionCode: androidPayload.versionCode,
              dismissedApkCode: readDismissedApkCode(),
            });
            if (showApk) {
              setApkUpdate({
                versionCode: androidPayload.versionCode,
                versionName: androidPayload.versionName,
                apkUrl: androidPayload.apkUrl,
              });
            }
          }
        }
      } catch {
        // Ignore transient offline/network failures
      }

      if ("serviceWorker" in navigator) {
        try {
          const reg =
            (await navigator.serviceWorker.getRegistration()) ||
            (await registerNotificationServiceWorker());
          if (reg) {
            reg.update().catch(() => {});
            if (reg.waiting) {
              evaluateUpdate(fetchedBuildId, reg.waiting);
              return;
            }
          }
        } catch {
          // Ignore SW lookup failures
        }
      }

      evaluateUpdate(fetchedBuildId, null);
    },
    [evaluateUpdate]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    let trackedReg: ServiceWorkerRegistration | null = null;
    let swConfirmTimer: number | null = null;
    let disposed = false;

    const bindServiceWorkerWatcher = async () => {
      if (!("serviceWorker" in navigator)) return;
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration()) ||
          (await registerNotificationServiceWorker());
        if (!reg || disposed) return;
        trackedReg = reg;

        if (reg.waiting) {
          if (!latestBuildIdRef.current) {
            void checkForUpdates(true);
          }
          evaluateUpdate(latestBuildIdRef.current || null, reg.waiting);
        }

        const handleUpdateFound = () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (
              installing.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              if (swConfirmTimer !== null) {
                window.clearTimeout(swConfirmTimer);
              }
              swConfirmTimer = window.setTimeout(() => {
                swConfirmTimer = null;
                if (!disposed && reg.waiting === installing) {
                  if (!latestBuildIdRef.current) {
                    void checkForUpdates(true);
                  }
                  evaluateUpdate(latestBuildIdRef.current || null, installing);
                }
              }, 150);
            }
          });
        };

        reg.addEventListener("updatefound", handleUpdateFound);
        (reg as ServiceWorkerRegistration & { __chatsphereUpdateHandler?: () => void }).__chatsphereUpdateHandler =
          handleUpdateFound;
      } catch {
        // Non-blocking SW watcher
      }
    };

    void bindServiceWorkerWatcher();

    // Defer initial version check slightly; skips repeat hits across route changes within 30 min
    const initialTimer = window.setTimeout(() => {
      void checkForUpdates(false);
    }, 3000);

    const intervalId = window.setInterval(() => {
      if (!document.hidden) {
        void checkForUpdates(false);
      }
    }, VERSION_CHECK_INTERVAL_MS);

    const handleVisibleOrFocus = () => {
      if (!document.hidden) {
        void checkForUpdates(false);
      }
    };

    window.addEventListener("focus", handleVisibleOrFocus);
    document.addEventListener("visibilitychange", handleVisibleOrFocus);

    const handleApkConflict = (event: Event) => {
      const detail = (event as CustomEvent<{ fileName?: string }>).detail;
      const savedFile = detail?.fileName?.trim() || "";
      setApkHasConflict(true);
      setApkCanUninstallSelf(
        typeof (window as AndroidBridgeWindow).AndroidApp?.uninstallSelf === "function"
      );
      setApkDownloadHint(
        savedFile
          ? `Package conflict detected. Confirm Uninstall, then open Downloads/${savedFile}.`
          : "Package conflict detected. Confirm Uninstall, then open Downloads to install."
      );
    };
    window.addEventListener("chatsphere:apk_install_conflict", handleApkConflict);

    return () => {
      disposed = true;
      if (swConfirmTimer !== null) {
        window.clearTimeout(swConfirmTimer);
      }
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibleOrFocus);
      document.removeEventListener("visibilitychange", handleVisibleOrFocus);
      window.removeEventListener("chatsphere:apk_install_conflict", handleApkConflict);
      if (trackedReg) {
        const handler = (
          trackedReg as ServiceWorkerRegistration & {
            __chatsphereUpdateHandler?: () => void;
          }
        ).__chatsphereUpdateHandler;
        if (handler) {
          trackedReg.removeEventListener("updatefound", handler);
        }
      }
    };
  }, [checkForUpdates, evaluateUpdate]);

  const handleApplyUpdate = async () => {
    if (isUpdating) return;
    setIsUpdating(true);

    try {
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch {
      // Ignore Cache Storage errors
    }

    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await Promise.race([
            reg.update().catch(() => {}),
            new Promise((resolve) => window.setTimeout(resolve, 700)),
          ]);
        }
        const waiting = waitingWorkerRef.current || reg?.waiting;
        if (waiting) {
          waiting.postMessage({ type: "SKIP_WAITING" });
          await new Promise<void>((resolve) => {
            const onCtrl = () => {
              navigator.serviceWorker.removeEventListener("controllerchange", onCtrl);
              resolve();
            };
            navigator.serviceWorker.addEventListener("controllerchange", onCtrl);
            window.setTimeout(onCtrl, 700);
          });
        }
      } catch {
        // Fall through smoothly into reload sweep
      }
    }
  };

  const triggerReloadAfterWave = () => {
    window.setTimeout(() => {
      window.location.reload();
    }, 950);
  };

  const handleDismiss = () => {
    const key =
      latestBuildId && latestBuildId !== "dev" ? latestBuildId : "sw-waiting";
    try {
      sessionStorage.setItem(DISMISSED_VERSION_KEY, key);
    } catch {}
    setUpdateAvailable(false);
  };

  const handleDownloadApk = async () => {
    if (!apkUpdate || isDownloadingApk) return;
    setIsDownloadingApk(true);
    try {
      const bridge = (window as AndroidBridgeWindow).AndroidApp;
      const canUninstall = typeof bridge?.uninstallSelf === "function";
      setApkCanUninstallSelf(canUninstall);
      const installedCode =
        typeof bridge?.getVersionCode === "function" ? bridge.getVersionCode() : 0;
      const startedNative =
        typeof bridge?.downloadApkUpdate === "function" &&
        bridge.downloadApkUpdate(apkUpdate.apkUrl, apkUpdate.versionName);

      if (!startedNative) {
        const popup = window.open(apkUpdate.apkUrl, "_blank", "noopener,noreferrer");
        if (!popup) {
          window.location.assign(apkUpdate.apkUrl);
        }
        setApkDownloadHint(
          "Saved in browser Downloads. If Android says package conflicts, uninstall ChatSphere once, then tap the APK in Downloads."
        );
      } else if (canUninstall) {
        setApkDownloadHint(
          "Saving to Downloads — if keys differ, uninstall will prompt automatically."
        );
      } else if (installedCode >= 10) {
        setApkDownloadHint(
          "Installer opening. If Android shows 'package conflicts', tap Save APK, uninstall old ChatSphere once, then install from Downloads."
        );
      } else {
        setApkDownloadHint(
          "Saved in Downloads. If Android shows package conflicts, tap Save APK, uninstall old ChatSphere once, then install from Downloads."
        );
      }
    } finally {
      window.setTimeout(() => {
        setIsDownloadingApk(false);
      }, 1800);
    }
  };

  const handleSaveApkPublic = () => {
    if (!apkUpdate) return;
    const popup = window.open(apkUpdate.apkUrl, "_blank", "noopener,noreferrer");
    if (!popup) {
      window.location.assign(apkUpdate.apkUrl);
    }
    setApkDownloadHint(
      "Downloading in browser to Downloads/. Uninstall old ChatSphere once, then tap chatsphere-android.apk in Downloads."
    );
  };

  const handleUninstallOld = () => {
    const bridge = (window as AndroidBridgeWindow).AndroidApp;
    if (typeof bridge?.uninstallSelf === "function") {
      bridge.uninstallSelf();
    }
  };

  const handleDismissApk = () => {
    if (apkUpdate) {
      try {
        sessionStorage.setItem(DISMISSED_APK_KEY, String(apkUpdate.versionCode));
      } catch {}
    }
    setApkDownloadHint(null);
    setApkHasConflict(false);
    setApkUpdate(null);
  };

  if (!apkUpdate && !updateAvailable) return null;

  const versionLabel = formatAppVersionLabel(latestVersion, latestBuildId);

  if (apkUpdate) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[440px] z-[120] animate-in slide-in-from-top-3 fade-in duration-150"
      >
        <SurfaceCard
          variant="elevated"
          className="rounded-2xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="size-9 rounded-xl bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
                    {apkHasConflict ? "Update needs reinstall" : "Android update"}
                  </p>
                  <span className="px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/10 text-[10px] font-mono text-slate-700 dark:text-slate-200 shrink-0 whitespace-nowrap">
                    v{apkUpdate.versionName}
                  </span>
                </div>
                {!apkDownloadHint && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                    Tap Update APK to install
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isDownloadingApk}
                onClick={handleDownloadApk}
                className="h-8 px-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-xs font-semibold flex items-center gap-1.5 shadow-sm transition active:scale-95 shrink-0 cursor-pointer disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isDownloadingApk
                    ? "Starting..."
                    : apkDownloadHint
                    ? "Redownload"
                    : "Update APK"}
                </span>
              </button>

              <button
                type="button"
                aria-label="Dismiss Android update notification"
                onClick={handleDismissApk}
                className="size-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {apkDownloadHint && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
              <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 text-pretty flex-1 min-w-[180px]">
                {apkDownloadHint}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                {apkCanUninstallSelf && (
                  <button
                    type="button"
                    onClick={handleUninstallOld}
                    className="h-7 px-2.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 border border-rose-500/25 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Uninstall Old
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveApkPublic}
                  className="h-7 px-2.5 rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 text-slate-800 dark:text-white text-[11px] font-semibold cursor-pointer transition-colors"
                >
                  Save APK
                </button>
              </div>
            </div>
          )}
        </SurfaceCard>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[440px] z-[120] animate-in slide-in-from-top-3 fade-in duration-150"
    >
      <SurfaceCard
        variant="elevated"
        className="rounded-2xl p-3 flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="size-9 rounded-xl bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <p className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
                Update available
              </p>
              {versionLabel && (
                <span className="px-1.5 py-0.5 rounded-full bg-black/[0.06] dark:bg-white/10 text-[10px] font-mono text-slate-700 dark:text-slate-200 shrink-0 whitespace-nowrap">
                  {versionLabel}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
              Tap Update to apply latest build
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isUpdating}
            onClick={(e) => {
              const origin = sweepFrom(e.currentTarget, "center");
              const work = handleApplyUpdate();
              const started = sweepPage({
                ...origin,
                from: "center",
                colors: [...UPDATE_WAVE_VIOLET],
                under: null,
                work,
                change: triggerReloadAfterWave,
                tune: { gather: 0, snap: 80, run: 420, wave: { anticipation: 0.02 } },
              });
              if (!started) {
                work.finally(() => window.location.reload());
              }
            }}
            className="h-8 px-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-xs font-semibold flex items-center gap-1.5 shadow-sm transition active:scale-95 shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? "animate-spin" : ""}`} aria-hidden="true" />
            <span>{isUpdating ? "Updating..." : "Update"}</span>
          </button>

          <button
            type="button"
            aria-label="Dismiss update notification"
            onClick={handleDismiss}
            className="size-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </SurfaceCard>
    </div>
  );
}

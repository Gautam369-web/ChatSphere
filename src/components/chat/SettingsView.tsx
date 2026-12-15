"use client";

import React, { useState, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { fastLogout } from "@/lib/logout";
import { saveOfflinePinVerifier } from "@/lib/offlinePin";
import {
  getDeviceNotificationPermission,
  requestAndEnableDeviceNotifications,
  subscribeToDevicePush,
  unsubscribeFromDevicePush,
  showDeviceNotification,
  isNativeAndroidApp,
  isAndroidFcmReady,
  collectNotificationDiagnostics,
  NotificationDiagnosticsSnapshot,
} from "@/lib/notifications";
import { getSocket } from "@/hooks/useSocket";
import { SettingsSkeleton } from "@/components/ui/Skeleton";
import { InstallAppPrompt } from "@/components/ui/InstallAppPrompt";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import {
  AdaptiveGlassButton,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassSelect,
  AdaptiveGlassSwitch,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import {
  User,
  Moon,
  Sun,
  Laptop,
  Shield,
  CheckCircle,
  AlertCircle,
  Save,
  LogOut,
  Trash2,
  Bell,
  Lock,
  Copy,
  RefreshCw,
} from "lucide-react";

export function SettingsView() {
  const { data: session, update } = useSession();
  const { theme, setTheme } = useTheme();
  const adaptiveGlass = useAdaptiveGlass();
  const appearanceTabsRef = useRef<HTMLDivElement>(null);

  const [formData, setFormData] = useState({
    name: "",
    username: "",
    bio: "",
    statusMessage: "",
    image: "",
    soundEnabled: true,
    notificationsEnabled: true,
    privacyLastSeen: "everyone",
    privacyReadReceipts: true,
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingProfile, setIsFetchingProfile] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deviceNotifPerm, setDeviceNotifPerm] = useState<string>("default");
  const [isAndroidApk, setIsAndroidApk] = useState(false);
  const [androidFcmReady, setAndroidFcmReady] = useState(false);
  const [diagSnapshot, setDiagSnapshot] = useState<NotificationDiagnosticsSnapshot | null>(null);
  const [serverPushDiag, setServerPushDiag] = useState<{
    serverFcmConfigured: boolean;
    fcmCount: number;
    webPushCount: number;
  } | null>(null);
  const [socketConnectedDiag, setSocketConnectedDiag] = useState(false);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [isUpdatingPin, setIsUpdatingPin] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const refreshDiagnostics = async (fetchServer = false) => {
    setDeviceNotifPerm(getDeviceNotificationPermission());
    setIsAndroidApk(isNativeAndroidApp());
    setAndroidFcmReady(isAndroidFcmReady());
    setDiagSnapshot(collectNotificationDiagnostics());
    setSocketConnectedDiag(Boolean(getSocket()?.connected));
    if (fetchServer) {
      try {
        const res = await fetch("/api/push/subscribe");
        if (res.ok) {
          const data = await res.json();
          setServerPushDiag({
            serverFcmConfigured: Boolean(data.serverFcmConfigured),
            fcmCount: Number(data.fcmCount || 0),
            webPushCount: Number(data.webPushCount || 0),
          });
        }
      } catch {}
    }
  };

  useEffect(() => {
    void refreshDiagnostics(true);
    const syncPerm = () => {
      void refreshDiagnostics(false);
    };
    window.addEventListener("chatsphere:push_status", syncPerm);
    window.addEventListener("chatsphere:fcm_token", syncPerm);
    return () => {
      window.removeEventListener("chatsphere:push_status", syncPerm);
      window.removeEventListener("chatsphere:fcm_token", syncPerm);
    };
  }, []);

  useEffect(() => {
    // Load initial profile data
    const fetchProfile = async () => {
      try {
        const res = await fetch("/api/user/profile");
        if (res.ok) {
          const data = await res.json();
          const u = data.user;
          setFormData({
            name: u.name || "",
            username: u.username || "",
            bio: u.bio || "",
            statusMessage: u.statusMessage || "",
            image: u.image || "",
            soundEnabled: u.profile?.soundEnabled ?? true,
            notificationsEnabled: u.profile?.notificationsEnabled ?? true,
            privacyLastSeen: u.profile?.privacyLastSeen || "everyone",
            privacyReadReceipts: u.profile?.privacyReadReceipts ?? true,
          });
        }
      } catch (err) {
        console.error("Failed to load profile:", err);
      } finally {
        setIsFetchingProfile(false);
      }
    };

    fetchProfile();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setStatus(null);

    try {
      const payload = {
        ...formData,
        name: formData.name.trim(),
        username: formData.username.trim(),
        bio: formData.bio.trim(),
        statusMessage: formData.statusMessage.trim(),
        image: formData.image.trim(),
      };

      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setStatus({ type: "error", message: data.error || "Failed to update settings" });
      } else {
        setStatus({ type: "success", message: "Settings and profile updated successfully!" });
        // Update NextAuth session in background
        await update({
          name: payload.name,
          username: payload.username,
          image: payload.image,
        });
      }
    } catch {
      setStatus({ type: "error", message: "An unexpected error occurred" });
    } finally {
      setIsLoading(false);
    }
  };

  const handleFastLogout = async () => {
    setIsLoggingOut(true);
    await fastLogout(session?.user?.id);
  };

  const handleDeleteAccount = async () => {
    try {
      setIsDeletingAccount(true);
      const res = await fetch("/api/user/profile", { method: "DELETE" });
      if (res.ok) {
        setShowDeleteAccountModal(false);
        await fastLogout(session?.user?.id);
      } else {
        const data = await res.json().catch(() => ({}));
        setStatus({ type: "error", message: data.error || "Failed to delete account" });
        setShowDeleteAccountModal(false);
      }
    } catch {
      setStatus({ type: "error", message: "Failed to delete account" });
      setShowDeleteAccountModal(false);
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="flex-1 w-full h-full overflow-y-auto overflow-x-hidden bg-slate-50/70 dark:bg-slate-950/60 p-4 sm:p-6 md:p-10 max-w-4xl mx-auto pb-28 md:pb-10 transition-colors duration-200">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Settings & Preferences</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Customize your profile, privacy, themes, and notification preferences
        </p>
      </div>

      {status && (
        <div
          className={`mb-6 p-4 rounded-2xl flex items-center gap-3 text-sm ${
            status.type === "success"
              ? "bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/30 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB]"
              : "bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300"
          }`}
        >
          {status.type === "success" ? (
            <CheckCircle className="w-5 h-5 shrink-0 text-[#9102E0] dark:text-[#BC25FA]" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 text-rose-500" />
          )}
          <span>{status.message}</span>
        </div>
      )}

      {isFetchingProfile ? (
        <SettingsSkeleton />
      ) : (
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Profile Details Card */}
        <SurfaceCard className="p-4 sm:p-6 rounded-3xl space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
            <User className="w-4 h-4" />
            <span>Public Profile</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full bg-[#F5F6F9] dark:bg-[#0E0916] border border-[#E3E5EB] dark:border-white/[0.1] rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={formData.username}
                onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                className="w-full bg-[#F5F6F9] dark:bg-[#0E0916] border border-[#E3E5EB] dark:border-white/[0.1] rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                About / Bio
              </label>
              <textarea
                rows={2}
                value={formData.bio}
                onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                placeholder="Share a short bio..."
                className="w-full bg-[#F5F6F9] dark:bg-[#0E0916] border border-[#E3E5EB] dark:border-white/[0.1] rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#9102E0] resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Status Message
              </label>
              <input
                type="text"
                value={formData.statusMessage}
                onChange={(e) => setFormData({ ...formData, statusMessage: e.target.value })}
                placeholder="e.g. Working remotely, In a meeting"
                className="w-full bg-[#F5F6F9] dark:bg-[#0E0916] border border-[#E3E5EB] dark:border-white/[0.1] rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                Avatar Image URL
              </label>
              <input
                type="text"
                value={formData.image}
                onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                placeholder="https://..."
                className="w-full bg-[#F5F6F9] dark:bg-[#0E0916] border border-[#E3E5EB] dark:border-white/[0.1] rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
              />
            </div>
          </div>
        </SurfaceCard>

        {/* Theme & Display Section */}
        <SurfaceCard className="p-4 sm:p-6 rounded-3xl space-y-4 overflow-hidden">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
            <Sun className="w-4 h-4" />
            <span>Appearance & Theme</span>
          </h2>

          <div ref={appearanceTabsRef} className="w-full max-w-full">
            <AdaptiveGlassTabs
              size="sm"
              aria-label="Theme appearance mode"
              value={theme}
              onValueChange={(value) =>
                setTheme(value as "dark" | "light" | "system", appearanceTabsRef.current)
              }
              className="w-full max-w-full [&_[role=tab]]:flex-1 [&_[role=radio]]:flex-1 [&_[role=tab]]:min-w-0 [&_[role=radio]]:min-w-0 [&_[role=tab]]:px-2 sm:[&_[role=tab]]:px-3.5 [&_[role=radio]]:px-2 sm:[&_[role=radio]]:px-3.5"
              options={[
                { value: "dark", label: "Dark", "aria-label": "Dark Mode", icon: <Moon className="w-3.5 h-3.5" /> },
                { value: "light", label: "Light", "aria-label": "Light Mode", icon: <Sun className="w-3.5 h-3.5" /> },
                { value: "system", label: "System", "aria-label": "System Sync", icon: <Laptop className="w-3.5 h-3.5" /> },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200/80 dark:border-white/10 text-xs">
            <div className="min-w-0">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                macOS Clear Liquid Glass
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {adaptiveGlass.tier === "full"
                  ? "Full WebGL2 optical glass enabled for your display"
                  : adaptiveGlass.enableWebGL
                  ? "WebGL2 optical glass enabled (static snapshotting to save RAM/battery)"
                  : adaptiveGlass.reason === "low-battery"
                  ? "Low battery detected — adapted glass to save battery"
                  : adaptiveGlass.reason === "low-memory"
                  ? "Low device memory detected — running 60 FPS lightweight mode"
                  : adaptiveGlass.reason === "reduced-motion"
                  ? "Reduced motion enabled — static clear surface active"
                  : "Mobile Liquid Glass active on bottom dock + frosted surfaces"}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
              {adaptiveGlass.memoryGb !== null && (
                <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-white/10 border border-slate-200/80 dark:border-white/10">
                  {adaptiveGlass.memoryGb}GB RAM
                </span>
              )}
              {adaptiveGlass.batteryLevel !== null && (
                <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-white/10 border border-slate-200/80 dark:border-white/10">
                  {Math.round(adaptiveGlass.batteryLevel * 100)}%
                  {adaptiveGlass.batteryCharging ? " ⚡" : ""}
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full font-semibold ${
                  adaptiveGlass.enableWebGL
                    ? "bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#BC25FA]"
                    : adaptiveGlass.tier === "frosted"
                    ? "bg-[#F1DFFD] dark:bg-[#430281]/60 text-[#430281] dark:text-[#FAFAFB]"
                    : "bg-[#E3E5EB] dark:bg-[#1E1530] text-[#240251] dark:text-[#D0D2DC]"
                }`}
              >
                {adaptiveGlass.tier === "full"
                  ? "WebGL Clear"
                  : adaptiveGlass.enableWebGL
                  ? "WebGL Eco"
                  : adaptiveGlass.tier === "frosted"
                  ? "Frosted"
                  : "Eco Mode"}
              </span>
            </div>
          </div>
        </SurfaceCard>

        {/* Privacy & Security Section */}
        <SurfaceCard className="p-4 sm:p-6 rounded-3xl space-y-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#9102E0] dark:text-[#BC25FA] flex items-center gap-2">
            <Shield className="w-4 h-4" />
            <span>Notifications &amp; Privacy</span>
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08]">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Bell className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                <span>Device OS Notifications</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty">
                {deviceNotifPerm === "granted"
                  ? isAndroidApk && !androidFcmReady
                    ? "Android tray alerts are active while open or in background (Firebase FCM keys required for closed-app push)"
                    : "Show alerts in your mobile/desktop notification tray even when ChatSphere is closed"
                  : deviceNotifPerm === "denied"
                  ? "Blocked by browser settings — allow notifications for this site to get OS alerts"
                  : isAndroidApk
                  ? "Allow Android notifications to get status-bar alerts, sound, and vibration"
                  : "Enable outside-app alerts and hardware vibration for new messages"}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {deviceNotifPerm === "granted" && (
                <AdaptiveGlassButton
                  size="sm"
                  material="tinted"
                  onClick={async () => {
                    if (isNativeAndroidApp()) {
                      const shown = await showDeviceNotification({
                        title: "ChatSphere Alerts Active",
                        body: "Android notification bar & vibration are working.",
                      });
                      if (!shown) {
                        setStatus({
                          type: "error",
                          message: "Android blocked the test notification — check App Notification Settings.",
                        });
                        return;
                      }
                      setStatus({
                        type: "success",
                        message: androidFcmReady
                          ? "Test alert sent to your Android notification tray!"
                          : "Test alert sent to your Android tray! (Live alerts work while open/backgrounded; add Firebase FCM for closed-app push.)",
                      });
                      return;
                    }
                    await subscribeToDevicePush();
                    const res = await fetch("/api/push/subscribe", { method: "PUT" }).catch(() => null);
                    if (res?.ok) {
                      setStatus({ type: "success", message: "Test push sent to your device notification bar!" });
                    } else {
                      await showDeviceNotification({
                        title: "ChatSphere Alerts Active",
                        body: "Device notification bar & vibration are working.",
                      });
                      setStatus({ type: "success", message: "Triggered local device alert check!" });
                    }
                  }}
                >
                  Test Push
                </AdaptiveGlassButton>
              )}
              {deviceNotifPerm !== "granted" && deviceNotifPerm !== "unsupported" && (
                <AdaptiveGlassButton
                  size="sm"
                  material="tinted"
                  onClick={async () => {
                    const perm = await requestAndEnableDeviceNotifications();
                    setDeviceNotifPerm(perm);
                  }}
                  className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                >
                  Enable Device Alerts
                </AdaptiveGlassButton>
              )}
              <AdaptiveGlassSwitch
                label=""
                color="#9102E0"
                checked={formData.notificationsEnabled}
                onChange={async (next) => {
                  setFormData({ ...formData, notificationsEnabled: next });
                  if (next) {
                    const perm = await requestAndEnableDeviceNotifications();
                    setDeviceNotifPerm(perm);
                  } else {
                    await unsubscribeFromDevicePush();
                  }
                }}
              />
            </div>
          </div>

          <InstallAppPrompt alwaysShow />

          {diagSnapshot && (
            <div className="p-3.5 rounded-2xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider text-[#7C02C0] dark:text-[#BC25FA]">
                  Notification Diagnostics
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void refreshDiagnostics(true)}
                    className="macos-glass-pill px-2.5 py-1 rounded-full text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const lines = [
                        `APK: ${diagSnapshot.apkVersion}`,
                        `Bridge: ${diagSnapshot.androidBridge ? "Attached" : "Missing"}${diagSnapshot.isWebViewUa ? " (Android WebView)" : ""}`,
                        `Permission: ${diagSnapshot.osPermission}`,
                        `ForegroundHook: ${diagSnapshot.foregroundHook ? String(diagSnapshot.inForegroundNow) : "N/A"}`,
                        `Socket: ${socketConnectedDiag ? "Connected" : "Disconnected"}`,
                        `DeviceFCM: ${diagSnapshot.fcmTokenPresent ? `Ready (${diagSnapshot.fcmTokenLength})` : "Missing"}`,
                        `ServerFCM: ${serverPushDiag ? (serverPushDiag.serverFcmConfigured ? "Configured" : "Not Configured") : "Unknown"}`,
                        `SavedSubs: ${serverPushDiag ? `FCM=${serverPushDiag.fcmCount}, Web=${serverPushDiag.webPushCount}` : "Unknown"}`,
                        `SW: ${diagSnapshot.swActive ? "Active" : "None"}`,
                      ].join("\n");
                      navigator.clipboard?.writeText(lines).catch(() => {});
                      setCopiedDiag(true);
                      setTimeout(() => setCopiedDiag(false), 1800);
                    }}
                    className="px-2.5 py-1 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" aria-hidden="true" />
                    <span>{copiedDiag ? "Copied" : "Copy Report"}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                <div className="p-2 rounded-xl bg-white/80 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.06]">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">APK Build</span>
                  <span className="font-semibold text-slate-900 dark:text-white break-words">{diagSnapshot.apkVersion}</span>
                </div>
                <div className="p-2 rounded-xl bg-white/80 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.06]">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">Android Bridge</span>
                  <span className={`font-semibold ${diagSnapshot.androidBridge ? "text-[#7C02C0] dark:text-[#BC25FA]" : "text-rose-600 dark:text-rose-400"}`}>
                    {diagSnapshot.androidBridge ? "Attached" : diagSnapshot.isWebViewUa ? "Missing (WebView)" : "Browser"}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white/80 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.06]">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">Permission / Socket</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {diagSnapshot.osPermission} / {socketConnectedDiag ? "Live" : "Offline"}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white/80 dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.06]">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">FCM (Dev / Srv)</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {diagSnapshot.fcmTokenPresent ? "Dev:OK" : "Dev:No"} /{" "}
                    {serverPushDiag ? (serverPushDiag.serverFcmConfigured ? "Srv:OK" : "Srv:No") : "..."}
                  </span>
                </div>
              </div>
              {serverPushDiag && (
                <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  Saved Subscriptions — FCM: {serverPushDiag.fcmCount} • WebPush: {serverPushDiag.webPushCount} • SW: {diagSnapshot.swActive ? "Active" : "None"}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08]">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Send Read Receipts (Double Blue Tick)</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Let contacts know when you have read their messages</p>
            </div>
            <AdaptiveGlassSwitch
              label=""
              color="#9102E0"
              checked={formData.privacyReadReceipts}
              onChange={(next) => setFormData({ ...formData, privacyReadReceipts: next })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08]">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Who Can See My Last Seen Status</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Control presence visibility across the platform</p>
            </div>
            <AdaptiveGlassSelect
              label={<span className="sr-only">Last seen visibility</span>}
              value={formData.privacyLastSeen}
              onValueChange={(val) =>
                setFormData({ ...formData, privacyLastSeen: val || "everyone" })
              }
              className="!w-40"
              options={[
                { value: "everyone", label: "Everyone" },
                { value: "contacts", label: "Contacts Only" },
                { value: "nobody", label: "Nobody" },
              ]}
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08] space-y-3">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                <span>4-Digit Security PIN</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Change the 4-digit passcode used after login and when reopening ChatSphere
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="Current PIN"
                className="w-28 min-h-[38px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] text-xs font-mono text-center tracking-widest text-slate-900 dark:text-white focus:outline-none focus:border-[#9102E0]"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="New 4 digits"
                className="w-28 min-h-[38px] px-3 rounded-xl bg-white/80 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] text-xs font-mono text-center tracking-widest text-slate-900 dark:text-white focus:outline-none focus:border-[#9102E0]"
              />
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                disabled={isUpdatingPin}
                onClick={async () => {
                  if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
                    setStatus({ type: "error", message: "Enter 4 digits for both Current and New PIN." });
                    return;
                  }
                  setIsUpdatingPin(true);
                  setStatus(null);
                  try {
                    const res = await fetch("/api/auth/passcode", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        action: "setup",
                        currentPasscode: currentPin,
                        passcode: newPin,
                      }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok) {
                      if (session?.user?.id) {
                        void saveOfflinePinVerifier(session.user.id, newPin);
                      }
                      setCurrentPin("");
                      setNewPin("");
                      setStatus({ type: "success", message: "4-digit security PIN updated!" });
                    } else {
                      setStatus({ type: "error", message: data.error || "Failed to update PIN" });
                    }
                  } catch {
                    setStatus({ type: "error", message: "Network error while updating PIN" });
                  } finally {
                    setIsUpdatingPin(false);
                  }
                }}
                className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
              >
                {isUpdatingPin ? "Updating..." : "Update PIN"}
              </AdaptiveGlassButton>
            </div>
          </div>
        </SurfaceCard>

        {/* Save Preferences Button */}
        <div className="flex justify-end">
          <AdaptiveGlassButton
            type="submit"
            size="lg"
            material="tinted"
            disabled={isLoading}
            className="w-full sm:w-auto bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
          >
            {isLoading ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>Save Preferences</span>
          </AdaptiveGlassButton>
        </div>

        {/* Account, Fast Logout & Delete Account Section */}
        <div className="p-6 rounded-3xl bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                <LogOut className="w-4 h-4" />
                <span>Account & Session</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Signed in as <strong>{session?.user?.email}</strong> (Direct ID: {session?.user?.connectCode})
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <AdaptiveGlassButton
                size="md"
                material="tinted"
                onClick={handleFastLogout}
                disabled={isLoggingOut}
                className="w-full sm:w-auto"
              >
                <LogOut className="w-4 h-4 text-rose-500" />
                <span>{isLoggingOut ? "Logging out..." : "Log Out"}</span>
              </AdaptiveGlassButton>

              <AdaptiveGlassButton
                size="md"
                material="tinted"
                onClick={() => setShowDeleteAccountModal(true)}
                className="w-full sm:w-auto bg-rose-600 hover:bg-rose-500 text-white"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Account</span>
              </AdaptiveGlassButton>
            </div>
          </div>
        </div>
      </form>
      )}

      {/* Apple-Style LiquidGlass Delete Account Alert */}
      <AdaptiveGlassDialog
        alert
        open={showDeleteAccountModal}
        onOpenChange={(open) => {
          if (!open && !isDeletingAccount) setShowDeleteAccountModal(false);
        }}
      >
        <AdaptiveGlassDialogContent>
          <AdaptiveGlassDialogIcon className="bg-rose-500/12 text-rose-500">
            <Trash2 className="w-5 h-5" />
          </AdaptiveGlassDialogIcon>
          <AdaptiveGlassDialogTitle>Delete your account?</AdaptiveGlassDialogTitle>
          <AdaptiveGlassDialogDescription>
            Your account, profile, contacts, and all direct chats will be{" "}
            <span className="font-semibold text-rose-500">permanently deleted</span>. This action cannot be undone.
          </AdaptiveGlassDialogDescription>
          <AdaptiveGlassDialogFooter>
            <AdaptiveGlassDialogClose disabled={isDeletingAccount}>Cancel</AdaptiveGlassDialogClose>
            <AdaptiveGlassDialogClose
              variant="destructive"
              action={handleDeleteAccount}
              disabled={isDeletingAccount}
            >
              {isDeletingAccount ? "Deleting..." : "Delete Account"}
            </AdaptiveGlassDialogClose>
          </AdaptiveGlassDialogFooter>
        </AdaptiveGlassDialogContent>
      </AdaptiveGlassDialog>
    </div>
  );
}

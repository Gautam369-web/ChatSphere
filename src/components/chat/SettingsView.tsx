"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { fastLogout } from "@/lib/logout";
import { saveOfflinePinVerifier } from "@/lib/offlinePin";
import { clearOfflineCacheOnly } from "@/lib/offlineDb";
import { sounds } from "@/lib/sound";
import { useChatStore } from "@/store/useChatStore";
import { useSocket, getSocket, getSocketLastError } from "@/hooks/useSocket";
import {
  MAX_AVATAR_DATA_URI_LENGTH,
  isSafeAvatarImageValue,
} from "@/lib/validations/auth";
import type { UserSummary } from "@/types";
import { sanitizeJwtAvatarUrl, type LastSeenPrivacy } from "@/lib/privacy";
import {
  getDeviceNotificationPermission,
  requestAndEnableDeviceNotifications,
  subscribeToDevicePush,
  unsubscribeFromDevicePush,
  showDeviceNotification,
  isNativeAndroidApp,
  isAndroidFcmReady,
  clearOfflineServiceWorkerCache,
  collectNotificationDiagnostics,
  NotificationDiagnosticsSnapshot,
} from "@/lib/notifications";
import { SettingsSkeleton } from "@/components/ui/Skeleton";
import { InstallAppPrompt } from "@/components/ui/InstallAppPrompt";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { AvatarImage } from "@/components/ui/AvatarImage";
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
import { formatAppVersionLabel } from "@/lib/utils";
import {
  User,
  Bell,
  Shield,
  Palette,
  LogOut,
  Trash2,
  Check,
  Loader2,
  Camera,
  KeyRound,
  Ban,
  ChevronDown,
  ChevronRight,
  Volume2,
  HardDrive,
  Copy,
  RefreshCw,
  AlertTriangle,
  X,
  Lock,
} from "lucide-react";

interface BlockedContactRecord {
  id: string;
  blockedId: string;
  createdAt: string;
  blocked: {
    id: string;
    name: string | null;
    username: string;
    image: string | null;
    bio?: string | null;
    statusMessage?: string | null;
    connectCode?: string | null;
  };
}

/** Compresses a device image file into a <= 160 KB 256x256 WebP/JPEG data URI for avatar storage. */
async function compressAvatarFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read selected image"));
      el.src = objectUrl;
    });

    const maxEdge = 192;
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas image encoder unavailable");
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.8, 0.65, 0.5, 0.35];
    const mimes = ["image/webp", "image/jpeg"];
    for (const mime of mimes) {
      for (const q of qualities) {
        const dataUrl = canvas.toDataURL(mime, q);
        if (
          dataUrl.startsWith(`data:${mime};base64,`) &&
          dataUrl.length <= Math.min(48_000, MAX_AVATAR_DATA_URI_LENGTH - 10_000)
        ) {
          return dataUrl;
        }
      }
    }
    throw new Error("Image is still too large after compression. Choose a smaller photo.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

const PROFILE_CACHE_PREFIX = "chatsphere_profile_";

interface CachedProfileSnapshot {
  name?: string;
  username?: string;
  bio?: string;
  statusMessage?: string;
  image?: string;
  theme?: string;
  soundEnabled?: boolean;
  notificationsEnabled?: boolean;
  privacyLastSeen?: LastSeenPrivacy;
  privacyReadReceipts?: boolean;
}

function readCachedProfile(userId?: string): CachedProfileSnapshot | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as CachedProfileSnapshot) : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(userId: string | undefined, snapshot: CachedProfileSnapshot) {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PROFILE_CACHE_PREFIX}${userId}`, JSON.stringify(snapshot));
  } catch {}
}

export function SettingsView({ fallbackUser, privateChats }: { fallbackUser?: UserSummary; privateChats?: () => void } = {}) {
  const sections = ["Profile", "Privacy", "Alerts", "Appearance", "Account"] as const;
  const [category, changeCategory] = useState<(typeof sections)[number]>("Profile");
  const { data: session, update } = useSession();
  const { theme, setTheme } = useTheme();
  const adaptiveGlass = useAdaptiveGlass();
  const { emitPrivacyUpdated } = useSocket(fallbackUser);
  const appearanceTabsRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dirtyProfileRef = useRef(false);

  const privacySettings = useChatStore((s) => s.privacySettings);
  const setPrivacySettings = useChatStore((s) => s.setPrivacySettings);
  const setCurrentUserAvatar = useChatStore((s) => s.setCurrentUserAvatar);
  const blockedUserIds = useChatStore((s) => s.blockedUserIds);
  const setBlockedUserIds = useChatStore((s) => s.setBlockedUserIds);
  const removeBlockedUser = useChatStore((s) => s.removeBlockedUser);

  const activeUserId = session?.user?.id || fallbackUser?.id;
  const cachedSeed = readCachedProfile(activeUserId);
  const seedName = cachedSeed?.name ?? session?.user?.name ?? fallbackUser?.name ?? "";
  const seedUsername =
    cachedSeed?.username ?? session?.user?.username ?? fallbackUser?.username ?? "";
  const seedImage = cachedSeed?.image ?? session?.user?.image ?? fallbackUser?.image ?? "";
  const seedConnectCode = session?.user?.connectCode ?? fallbackUser?.connectCode ?? null;
  const seedEmail = session?.user?.email ?? fallbackUser?.email ?? "";

  const [formData, setFormData] = useState({
    name: seedName,
    username: seedUsername,
    bio: cachedSeed?.bio || "",
    statusMessage: cachedSeed?.statusMessage || "",
    image: seedImage,
    theme: cachedSeed?.theme || theme || "system",
    soundEnabled: cachedSeed?.soundEnabled ?? privacySettings.soundEnabled,
    notificationsEnabled: cachedSeed?.notificationsEnabled ?? privacySettings.notificationsEnabled,
    privacyLastSeen: (cachedSeed?.privacyLastSeen || privacySettings.privacyLastSeen) as LastSeenPrivacy,
    privacyReadReceipts: cachedSeed?.privacyReadReceipts ?? privacySettings.privacyReadReceipts,
  });

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isCompressingPhoto, setIsCompressingPhoto] = useState(false);
  const [savingPrefKey, setSavingPrefKey] = useState<string | null>(null);
  const [isFetchingProfile, setIsFetchingProfile] = useState(
    () => !Boolean(seedName || seedUsername)
  );
  const [profileLoadError, setProfileLoadError] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  const [showBlockedModal, setShowBlockedModal] = useState(false);
  const [blockedList, setBlockedList] = useState<BlockedContactRecord[]>([]);
  const [isLoadingBlocks, setIsLoadingBlocks] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const [showPinSection, setShowPinSection] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [isUpdatingPin, setIsUpdatingPin] = useState(false);

  const [copiedConnectId, setCopiedConnectId] = useState(false);
  const [isClearingCache, setIsClearingCache] = useState(false);

  const [deviceNotifPerm, setDeviceNotifPerm] = useState<string>("default");
  const [isAndroidApk, setIsAndroidApk] = useState(false);
  const [androidFcmReady, setAndroidFcmReady] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [diagSnapshot, setDiagSnapshot] = useState<NotificationDiagnosticsSnapshot | null>(null);
  const [serverPushDiag, setServerPushDiag] = useState<{
    serverFcmConfigured: boolean;
    fcmCount: number;
    webPushCount: number;
  } | null>(null);
  const [socketConnectedDiag, setSocketConnectedDiag] = useState(false);
  const [socketErrorDiag, setSocketErrorDiag] = useState<string | null>(null);
  const [copiedDiag, setCopiedDiag] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setStatus({ type, message });
    setTimeout(() => {
      setStatus((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  const refreshDiagnostics = useCallback(async (fetchServer = false) => {
    setDiagSnapshot(collectNotificationDiagnostics());
    const liveSock = getSocket();
    setSocketConnectedDiag(Boolean(liveSock?.connected));
    setSocketErrorDiag(liveSock?.connected ? null : getSocketLastError());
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
  }, []);

  useEffect(() => {
    if (!showDiagnostics) return;
    const sock = getSocket();
    if (!sock) return;
    const syncSocketDiag = () => {
      setSocketConnectedDiag(Boolean(sock.connected));
      setSocketErrorDiag(sock.connected ? null : getSocketLastError());
    };
    syncSocketDiag();
    sock.on("connect", syncSocketDiag);
    sock.on("disconnect", syncSocketDiag);
    sock.on("connect_error", syncSocketDiag);
    return () => {
      sock.off("connect", syncSocketDiag);
      sock.off("disconnect", syncSocketDiag);
      sock.off("connect_error", syncSocketDiag);
    };
  }, [showDiagnostics]);

  const fetchProfile = useCallback(async () => {
    setProfileLoadError(false);
    try {
      const res = await fetch("/api/user/profile");
      if (res.ok) {
        const data = await res.json();
        const u = data.user;
        if (!u) return;

        const nextPrivacy = {
          soundEnabled: u.profile?.soundEnabled ?? true,
          notificationsEnabled: u.profile?.notificationsEnabled ?? true,
          privacyLastSeen: (u.profile?.privacyLastSeen || "everyone") as LastSeenPrivacy,
          privacyReadReceipts: u.profile?.privacyReadReceipts ?? true,
        };

        const loaded = {
          name: u.name || fallbackUser?.name || "",
          username: u.username || fallbackUser?.username || "",
          bio: u.bio || "",
          statusMessage: u.statusMessage || "",
          image: u.image || "",
          theme: u.profile?.theme || theme || "system",
          ...nextPrivacy,
        };

        dirtyProfileRef.current = false;
        setFormData(loaded);
        setPrivacySettings(nextPrivacy);
        setCurrentUserAvatar(u.image || null);
        sounds.setEnabled(nextPrivacy.soundEnabled);
        writeCachedProfile(u.id || activeUserId, loaded);
      } else {
        setProfileLoadError(true);
      }
    } catch (err) {
      console.error("Failed to fetch profile:", err);
      setProfileLoadError(true);
    } finally {
      setIsFetchingProfile(false);
    }
  }, [activeUserId, fallbackUser?.name, fallbackUser?.username, setPrivacySettings, theme]);

  useEffect(() => {
    if (dirtyProfileRef.current) return;
    const fallbackName = session?.user?.name || fallbackUser?.name;
    const fallbackUsername = session?.user?.username || fallbackUser?.username;
    const fallbackImage = session?.user?.image || fallbackUser?.image;
    if (!fallbackName && !fallbackUsername && !fallbackImage) return;
    setFormData((prev) => ({
      ...prev,
      name: prev.name || fallbackName || "",
      username: prev.username || fallbackUsername || "",
      image: prev.image || fallbackImage || "",
    }));
  }, [
    fallbackUser?.image,
    fallbackUser?.name,
    fallbackUser?.username,
    session?.user?.image,
    session?.user?.name,
    session?.user?.username,
  ]);

  useEffect(() => {
    const syncPerm = () => {
      setDeviceNotifPerm(getDeviceNotificationPermission());
      setIsAndroidApk(isNativeAndroidApp());
      setAndroidFcmReady(isAndroidFcmReady());
    };
    syncPerm();
    void fetchProfile();

    window.addEventListener("focus", syncPerm);
    window.addEventListener("chatsphere:push_status", syncPerm);
    window.addEventListener("chatsphere:fcm_token", syncPerm);
    return () => {
      window.removeEventListener("focus", syncPerm);
      window.removeEventListener("chatsphere:push_status", syncPerm);
      window.removeEventListener("chatsphere:fcm_token", syncPerm);
    };
  }, [activeUserId, setPrivacySettings]);

  const loadBlockedContacts = useCallback(async () => {
    setIsLoadingBlocks(true);
    try {
      const res = await fetch("/api/blocks");
      if (res.ok) {
        const data = await res.json();
        setBlockedList(data.blocks || []);
        if (Array.isArray(data.blockedUserIds)) {
          setBlockedUserIds(data.blockedUserIds);
        }
      }
    } catch (err) {
      console.error("Failed to load blocked contacts:", err);
    } finally {
      setIsLoadingBlocks(false);
    }
  }, [setBlockedUserIds]);

  /** Persists a partial profile/preference change immediately with optimistic rollback on error. */
  const persistPreferencePatch = useCallback(
    async (
      patch: Partial<typeof formData>,
      successMessage: string,
      prefKey: string,
      onRollback?: () => void
    ) => {
      setSavingPrefKey(prefKey);
      try {
        const res = await fetch("/api/user/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onRollback?.();
          showToast("error", data.error || "Failed to save setting");
          return false;
        }
        showToast("success", successMessage);
        return true;
      } catch {
        onRollback?.();
        showToast("error", "Network error while saving setting");
        return false;
      } finally {
        setSavingPrefKey(null);
      }
    },
    [showToast]
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSafeAvatarImageValue(formData.image)) {
      showToast("error", "Avatar must be a valid image URL or PNG/JPEG/WebP upload.");
      return;
    }

    setIsSavingProfile(true);
    setStatus(null);
    try {
      const payload = {
        name: formData.name.trim(),
        username: formData.username.trim(),
        bio: formData.bio,
        statusMessage: formData.statusMessage || formData.bio,
        image: formData.image ? formData.image.trim() : "",
      };

      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const detailError =
          data?.details?.fieldErrors?.image?.[0] ||
          data?.details?.fieldErrors?.username?.[0] ||
          data?.details?.fieldErrors?.name?.[0];
        showToast("error", detailError || data.error || "Failed to save profile");
      } else {
        dirtyProfileRef.current = false;
        setCurrentUserAvatar(payload.image || null);
        writeCachedProfile(activeUserId, { ...formData, ...payload });
        await update({
          name: formData.name.trim(),
          username: formData.username.trim(),
          image: sanitizeJwtAvatarUrl(payload.image),
        });
        showToast("success", "Profile updated!");
      }
    } catch {
      showToast("error", "Failed to save profile changes.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("error", "Please choose an image file (PNG, JPEG, or WebP).");
      return;
    }

    setIsCompressingPhoto(true);
    const prevImage = formData.image;
    try {
      const compressed = await compressAvatarFile(file);
      setFormData((prev) => ({ ...prev, image: compressed }));
      const ok = await persistPreferencePatch(
        { image: compressed },
        "Profile photo updated!",
        "image",
        () => setFormData((prev) => ({ ...prev, image: prevImage }))
      );
      if (ok) {
        setCurrentUserAvatar(compressed);
        writeCachedProfile(activeUserId, { ...formData, image: compressed });
        await update({
          name: formData.name.trim() || seedName || undefined,
          image: null,
        });
      }
    } catch (err: any) {
      showToast("error", err?.message || "Could not process selected photo.");
    } finally {
      setIsCompressingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    const prevImage = formData.image;
    setFormData((prev) => ({ ...prev, image: "" }));
    const ok = await persistPreferencePatch(
      { image: "" },
      "Profile photo removed",
      "image",
      () => setFormData((prev) => ({ ...prev, image: prevImage }))
    );
    if (ok) {
      setCurrentUserAvatar(null);
      writeCachedProfile(activeUserId, { ...formData, image: "" });
      await update({ image: null });
    }
  };

  const handleLastSeenChange = async (val: string) => {
    const nextPrivacy = (val || "everyone") as LastSeenPrivacy;
    const prevPrivacy = formData.privacyLastSeen;
    if (nextPrivacy === prevPrivacy) return;

    setFormData((prev) => ({ ...prev, privacyLastSeen: nextPrivacy }));
    setPrivacySettings({ privacyLastSeen: nextPrivacy });
    const ok = await persistPreferencePatch(
      { privacyLastSeen: nextPrivacy },
      `Last Seen set to ${nextPrivacy === "everyone" ? "Everyone" : nextPrivacy === "contacts" ? "My Contacts" : "Nobody"}`,
      "privacyLastSeen",
      () => {
        setFormData((prev) => ({ ...prev, privacyLastSeen: prevPrivacy }));
        setPrivacySettings({ privacyLastSeen: prevPrivacy });
      }
    );
    if (ok) {
      emitPrivacyUpdated(nextPrivacy);
    }
  };

  const handleReadReceiptsToggle = async (next: boolean) => {
    const prev = formData.privacyReadReceipts;
    setFormData((state) => ({ ...state, privacyReadReceipts: next }));
    setPrivacySettings({ privacyReadReceipts: next });

    await persistPreferencePatch(
      { privacyReadReceipts: next },
      next ? "Read receipts turned on" : "Read receipts turned off for 1-on-1 chats",
      "privacyReadReceipts",
      () => {
        setFormData((state) => ({ ...state, privacyReadReceipts: prev }));
        setPrivacySettings({ privacyReadReceipts: prev });
      }
    );
  };

  const handleNotificationsToggle = async (next: boolean) => {
    const prev = formData.notificationsEnabled;
    setFormData((state) => ({ ...state, notificationsEnabled: next }));
    setPrivacySettings({ notificationsEnabled: next });
    try {
      localStorage.setItem("chatsphere_notifications_enabled", String(next));
    } catch {}

    if (next) {
      const perm = await requestAndEnableDeviceNotifications();
      setDeviceNotifPerm(perm);
      setAndroidFcmReady(isAndroidFcmReady());
    } else {
      await unsubscribeFromDevicePush().catch(() => {});
    }

    await persistPreferencePatch(
      { notificationsEnabled: next },
      next ? "Message alerts enabled in ChatSphere. Check device permission below." : "Message notifications muted",
      "notificationsEnabled",
      () => {
        setFormData((state) => ({ ...state, notificationsEnabled: prev }));
        setPrivacySettings({ notificationsEnabled: prev });
        try {
          localStorage.setItem("chatsphere_notifications_enabled", String(prev));
        } catch {}
      }
    );
  };

  const handleSoundsToggle = async (next: boolean) => {
    const prev = formData.soundEnabled;
    setFormData((state) => ({ ...state, soundEnabled: next }));
    setPrivacySettings({ soundEnabled: next });
    sounds.setEnabled(next);
    if (next) {
      sounds.playSent();
    }

    await persistPreferencePatch(
      { soundEnabled: next },
      next ? "Chat sounds enabled" : "Chat sounds muted",
      "soundEnabled",
      () => {
        setFormData((state) => ({ ...state, soundEnabled: prev }));
        setPrivacySettings({ soundEnabled: prev });
        sounds.setEnabled(prev);
      }
    );
  };

  const handleThemeChange = async (value: string) => {
    const nextTheme = value as "system" | "light" | "dark";
    const prevTheme = formData.theme;
    setFormData((prev) => ({ ...prev, theme: nextTheme }));
    setTheme(nextTheme, { currentTarget: appearanceTabsRef.current });
    await persistPreferencePatch(
      { theme: nextTheme },
      `Appearance set to ${nextTheme}`,
      "theme",
      () => setFormData((prev) => ({ ...prev, theme: prevTheme }))
    );
  };

  const handleUnblockUser = async (targetUserId: string) => {
    setUnblockingId(targetUserId);
    try {
      const res = await fetch(`/api/blocks?targetUserId=${encodeURIComponent(targetUserId)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        removeBlockedUser(targetUserId);
        setBlockedList((prev) => prev.filter((item) => item.blockedId !== targetUserId));
        showToast("success", "Contact unblocked");
      } else {
        showToast("error", "Could not unblock contact");
      }
    } catch {
      showToast("error", "Network error while unblocking");
    } finally {
      setUnblockingId(null);
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin)) {
      showToast("error", "New PIN must be exactly 4 digits.");
      return;
    }
    setIsUpdatingPin(true);
    try {
      const res = await fetch("/api/auth/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "setup",
          currentPasscode: currentPin || undefined,
          passcode: newPin,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast("error", data.error || "Could not update PIN.");
      } else {
        if (session?.user?.id) {
          await saveOfflinePinVerifier(session.user.id, newPin).catch(() => {});
        }
        setCurrentPin("");
        setNewPin("");
        setShowPinSection(false);
        showToast("success", "4-digit Security PIN updated!");
      }
    } catch {
      showToast("error", "Network error while updating PIN.");
    } finally {
      setIsUpdatingPin(false);
    }
  };

  const handleClearOfflineCache = async () => {
    setIsClearingCache(true);
    try {
      const userId = session?.user?.id;
      await Promise.all([
        clearOfflineCacheOnly(userId),
        clearOfflineServiceWorkerCache(),
      ]);
      if (typeof window !== "undefined") {
        Object.keys(localStorage).forEach((key) => {
          if (key.startsWith("chatsphere_cache_")) {
            localStorage.removeItem(key);
          }
        });
      }
      showToast("success", "Offline cache cleared (unsent messages kept safely).");
    } catch {
      showToast("error", "Failed to clear offline cache.");
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleCopyConnectId = async () => {
    const code = seedConnectCode;
    if (!code || typeof navigator === "undefined") return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedConnectId(true);
      setTimeout(() => setCopiedConnectId(false), 1800);
    } catch {}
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
        await fastLogout(session?.user?.id);
      } else {
        const data = await res.json().catch(() => ({}));
        showToast("error", data.error || "Failed to delete account.");
        setIsDeletingAccount(false);
        setShowDeleteAccountModal(false);
      }
    } catch {
      showToast("error", "Network error while deleting account.");
      setIsDeletingAccount(false);
      setShowDeleteAccountModal(false);
    }
  };

  if (isFetchingProfile) {
    return (
      <div className="flex-1 h-full overflow-y-auto p-4 md:p-10 max-w-4xl mx-auto">
        <SettingsSkeleton />
      </div>
    );
  }

  return (
    <div
      className="flex-1 h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] p-4 md:p-8 max-w-3xl mx-auto space-y-5 pb-36 md:pb-14"
      style={{ paddingBottom: "calc(8.5rem + env(safe-area-inset-bottom))" }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#FAFAFB] tracking-tight">
            Settings
          </h1>
          <p className="text-sm text-slate-500 dark:text-[#C0C2D0] mt-0.5">
            Choose a section to manage your preferences.
          </p>
        </div>
        <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-slate-600 dark:text-[#C0C2D0] shrink-0">
          {formatAppVersionLabel(
            process.env.NEXT_PUBLIC_APP_VERSION,
            process.env.NEXT_PUBLIC_APP_BUILD_ID
          )}
        </span>
      </div>

      <div className="w-full max-w-full">
        <AdaptiveGlassTabs
          size="sm"
          fullWidth
          aria-label="Settings sections"
          value={category}
          onValueChange={(value) => changeCategory(value)}
          options={sections.map((name) => ({
            value: name,
            label: name === "Appearance" ? "Theme" : name,
          }))}
        />
      </div>
      <div key={category} className="cs-section-enter space-y-5">
      {category === "Appearance" && <InstallAppPrompt />}

      {profileLoadError && (
        <div
          role="status"
          className="p-3 rounded-2xl text-xs flex items-center justify-between gap-2 bg-[#F1DFFD]/70 dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB]"
        >
          <span>Showing saved profile details. Could not refresh latest server settings.</span>
          <AdaptiveGlassButton
            type="button"
            size="sm"
            material="tinted"
            onClick={() => void fetchProfile()}
            className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shrink-0"
          >
            Retry
          </AdaptiveGlassButton>
        </div>
      )}

      {/* Floating feedback toast avoids shifting settings controls vertically */}
      {status && (
        <div
          role="status"
          className={`fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[90] w-[min(26rem,calc(100%-2rem))] p-3.5 rounded-2xl text-sm flex items-center justify-between gap-2 border shadow-xl backdrop-blur-xl cs-sheet-down ${
            status.type === "success"
              ? "bg-[#F1DFFD]/95 dark:bg-[#430281]/95 border-[#9102E0]/35 dark:border-[#BC25FA]/45 text-[#430281] dark:text-[#FAFAFB]"
              : "bg-rose-50/95 dark:bg-rose-950/95 border-rose-500/40 text-rose-700 dark:text-rose-200"
          }`}
        >
          <span className="flex items-center gap-2 font-medium">
            {status.type === "success" ? (
              <Check className="w-4 h-4 shrink-0 text-[#9102E0] dark:text-[#BC25FA]" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {status.message}
          </span>
          <button
            type="button"
            onClick={() => setStatus(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {category === "Profile" && (
      <form onSubmit={handleSaveProfile}>
        <SurfaceCard className="p-5 md:p-6 space-y-5">
          <div className="flex items-center gap-2 text-[#9102E0] dark:text-[#BC25FA]">
            <User className="w-4 h-4" />
            <h2 className="font-semibold text-base text-slate-900 dark:text-white">Profile</h2>
          </div>

          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            <div className="relative group shrink-0">
              <div className="w-20 h-20 rounded-3xl overflow-hidden bg-slate-200 dark:bg-[#171024] ring-2 ring-[#9102E0]/25 dark:ring-[#BC25FA]/35 shadow-sm">
                <AvatarImage
                  src={formData.image}
                  alt={formData.name || formData.username || "User"}
                  fallbackName={formData.name || formData.username || "User"}
                  className="w-full h-full object-cover"
                />
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressingPhoto}
                title="Upload photo from device"
                className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shadow-md flex items-center justify-center ring-2 ring-white dark:ring-[#0E0916] cursor-pointer disabled:opacity-60"
              >
                {isCompressingPhoto ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoFileChange}
                className="hidden"
              />
            </div>

            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2 w-full">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="font-bold text-lg text-slate-900 dark:text-white truncate">
                  {formData.name || seedName || "Your Name"}
                </span>
                <span className="text-xs text-slate-500 dark:text-[#C0C2D0]">
                  @{formData.username || seedUsername || "user"}
                </span>
              </div>

              {seedConnectCode && (
                <button
                  type="button"
                  onClick={handleCopyConnectId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium bg-[#F1DFFD]/80 dark:bg-[#430281]/50 text-[#430281] dark:text-[#F1DFFD] border border-[#9102E0]/25 hover:brightness-95 transition cursor-pointer"
                >
                  <span>Connect ID: {seedConnectCode}</span>
                  {copiedConnectId ? (
                    <Check className="w-3 h-3 text-[#9102E0] dark:text-[#BC25FA]" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-75" />
                  )}
                </button>
              )}

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <AdaptiveGlassButton
                  type="button"
                  size="sm"
                  material="tinted"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompressingPhoto}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{isCompressingPhoto ? "Uploading..." : "Upload Photo"}</span>
                </AdaptiveGlassButton>
                {formData.image && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="px-3 py-1.5 rounded-full text-xs font-medium text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer"
                  >
                    Remove Photo
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => {
                  dirtyProfileRef.current = true;
                  setFormData({ ...formData, name: e.target.value });
                }}
                placeholder="Your name"
                className="w-full min-h-[42px] bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.1] rounded-2xl px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                Username
              </label>
              <input
                type="text"
                value={formData.username}
                onChange={(e) => {
                  dirtyProfileRef.current = true;
                  setFormData({ ...formData, username: e.target.value });
                }}
                placeholder="username"
                className="w-full min-h-[42px] bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.1] rounded-2xl px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                About / Status Message
              </label>
              <input
                type="text"
                maxLength={200}
                value={formData.bio}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    bio: e.target.value,
                    statusMessage: e.target.value.slice(0, 100),
                  })
                }
                placeholder="Hey there! I am using ChatSphere."
                className="w-full min-h-[42px] bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.1] rounded-2xl px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 block mb-1.5">
                Avatar Image URL <span className="font-normal text-slate-400">(optional if uploaded above)</span>
              </label>
              <input
                type="text"
                value={formData.image.startsWith("data:") ? "" : formData.image}
                onChange={(e) => setFormData({ ...formData, image: e.target.value })}
                placeholder={
                  formData.image.startsWith("data:")
                    ? "Custom photo uploaded from device"
                    : "https://example.com/avatar.jpg"
                }
                className="w-full min-h-[42px] bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.1] rounded-2xl px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <AdaptiveGlassButton
              type="submit"
              size="md"
              material="tinted"
              disabled={isSavingProfile}
              className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold px-5"
            >
              {isSavingProfile ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>{isSavingProfile ? "Saving..." : "Save Profile"}</span>
            </AdaptiveGlassButton>
          </div>
        </SurfaceCard>
      </form>
      )}

      {category === "Privacy" && (
      <SurfaceCard className="p-5 md:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#9102E0] dark:text-[#BC25FA]">
            <Shield className="w-4 h-4" />
            <h2 className="font-semibold text-base text-slate-900 dark:text-white">
              Account &amp; Privacy
            </h2>
          </div>
          {savingPrefKey?.startsWith("privacy") && (
            <span className="text-[11px] text-[#9102E0] dark:text-[#BC25FA] flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Saving...
            </span>
          )}
        </div>

        <SurfaceCard variant="flat" className="p-3.5 rounded-2xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
              <span>Private chats</span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unlock or unhide chats with your PIN. To hide one, open its chat list options.
            </p>
          </div>
          <AdaptiveGlassButton
            type="button"
            size="sm"
            material="tinted"
            onClick={privateChats}
            className="shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Open</span>
          </AdaptiveGlassButton>
        </SurfaceCard>
        {/* Last Seen & Online */}
        <div className="flex items-center justify-between gap-4 py-2">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white">
              Last Seen &amp; Online
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              If set to Nobody, you also won&apos;t see others&apos; Last Seen or Online status.
            </p>
          </div>
          <AdaptiveGlassSelect
            label={<span className="sr-only">Last seen visibility</span>}
            value={formData.privacyLastSeen}
            onValueChange={(val) => {
              if (val) void handleLastSeenChange(val);
            }}
            options={[
              { value: "everyone", label: "Everyone" },
              { value: "contacts", label: "My Contacts" },
              { value: "nobody", label: "Nobody" },
            ]}
          />
        </div>

        {/* Read Receipts */}
        <div className="flex items-center justify-between gap-4 py-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white">Read Receipts</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              If turned off, you won&apos;t send or see violet read ticks in 1-on-1 chats. Always on for groups.
            </p>
          </div>
          <AdaptiveGlassSwitch
            label=""
            color="#9102E0"
            checked={formData.privacyReadReceipts}
            onChange={handleReadReceiptsToggle}
          />
        </div>

        {/* Blocked Contacts Manager */}
        <div className="flex items-center justify-between gap-4 py-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white">Blocked Contacts</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {blockedUserIds.size === 0
                ? "No blocked contacts"
                : `${blockedUserIds.size} contact${blockedUserIds.size > 1 ? "s" : ""} blocked`}
            </p>
          </div>
          <AdaptiveGlassButton
            type="button"
            size="sm"
            material="tinted"
            onClick={() => {
              setShowBlockedModal(true);
              void loadBlockedContacts();
            }}
          >
            <Ban className="w-3.5 h-3.5" />
            <span>Manage</span>
          </AdaptiveGlassButton>
        </div>

        {/* 4-Digit Security PIN */}
        <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-800 dark:text-white flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
                <span>4-Digit Security PIN</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Required on sign-in verification and offline unlock.
              </p>
            </div>
            <AdaptiveGlassButton
              type="button"
              size="sm"
              material="tinted"
              onClick={() => setShowPinSection((prev) => !prev)}
            >
              <span>{showPinSection ? "Close" : "Change PIN"}</span>
            </AdaptiveGlassButton>
          </div>

          {showPinSection && (
            <form onSubmit={handleUpdatePin} className="mt-3 pt-3 flex flex-wrap items-end gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  Current PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="••••"
                  className="w-28 min-h-[38px] px-3 rounded-xl bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] text-xs font-mono text-center tracking-[0.25em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  New PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="••••"
                  className="w-28 min-h-[38px] px-3 rounded-xl bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] text-xs font-mono text-center tracking-[0.25em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
                />
              </div>
              <AdaptiveGlassButton
                type="submit"
                size="sm"
                material="tinted"
                disabled={isUpdatingPin || newPin.length !== 4}
                className="bg-[#9102E0] text-[#FAFAFB]"
              >
                {isUpdatingPin ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Update PIN"}
              </AdaptiveGlassButton>
            </form>
          )}
        </div>
      </SurfaceCard>
      )}

      {category === "Alerts" && (
      <SurfaceCard className="p-5 md:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#9102E0] dark:text-[#BC25FA]">
            <Bell className="w-4 h-4" />
            <h2 className="font-semibold text-base text-slate-900 dark:text-white">
              Notifications &amp; Sounds
            </h2>
          </div>
          {(savingPrefKey === "notificationsEnabled" || savingPrefKey === "soundEnabled") && (
            <span className="text-[11px] text-[#9102E0] dark:text-[#BC25FA] flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Saving...
            </span>
          )}
        </div>

        {deviceNotifPerm === "granted" && formData.notificationsEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">Send a test to all your subscribed devices.</p>
            <AdaptiveGlassButton type="button" size="sm" material="tinted" onClick={async () => {
              try {
                const response = await fetch("/api/push/subscribe", { method: "PUT" });
                const data = await response.json();
                if (!response.ok || !data.sent) {
                  showToast("error", data.error || "No push accepted. Check device registration.");
                  return;
                }
                showToast("success", `Push accepted for ${data.sent} device(s). Failed: ${data.failed}.`);
              } catch {
                showToast("error", "Cannot reach the notification service.");
              }
            }}>Test Push</AdaptiveGlassButton>
          </div>
        )}

        {/* Message Notifications */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-800 dark:text-white">
              Message Notifications
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAndroidApk
                ? serverPushDiag?.serverFcmConfigured === false
                  ? "Android background push needs Firebase credentials on the server."
                  : androidFcmReady
                  ? "Android push token available. Test delivery below."
                  : "Check Android notification permission and Firebase configuration."
                : deviceNotifPerm === "denied"
                ? "Blocked in browser settings — allow notifications in site permissions."
                : "Show in-app alerts, OS banners, and background push alerts."}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {deviceNotifPerm === "granted" && (
              <AdaptiveGlassButton
                type="button"
                size="sm"
                material="tinted"
                onClick={async () => {
                  const shown = await showDeviceNotification({
                    title: "ChatSphere Notifications Active",
                    baseTitle: "ChatSphere",
                    lineText: "Test alert succeeded.",
                    body: "Test alert succeeded.",
                    tag: `test-${Date.now()}`,
                    url: "/chat",
                  });
                  showToast(shown ? "success" : "error", shown ? "Local alert requested." : "Unable to display a local alert.");
                }}
              >
                Test Alert
              </AdaptiveGlassButton>
            )}
            {deviceNotifPerm !== "granted" && deviceNotifPerm !== "unsupported" && (
              <AdaptiveGlassButton
                type="button"
                size="sm"
                material="tinted"
                onClick={async () => {
                  const perm = await requestAndEnableDeviceNotifications();
                  setDeviceNotifPerm(perm);
                  setAndroidFcmReady(isAndroidFcmReady());
                  if (perm === "granted") {
                    if (!isAndroidApk) await subscribeToDevicePush().catch(() => {});
                    showToast("success", "Device alerts enabled!");
                  }
                }}
              >
                Enable Alerts
              </AdaptiveGlassButton>
            )}
            <AdaptiveGlassSwitch
              label=""
              color="#9102E0"
              checked={formData.notificationsEnabled}
              onChange={handleNotificationsToggle}
            />
          </div>
        </div>

        {/* Chat Sounds */}
        <div className="flex items-center justify-between gap-4 py-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white flex items-center gap-1.5">
              <Volume2 className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
              <span>Chat Sounds</span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Play soft send and incoming message chimes inside the app.
            </p>
          </div>
          <AdaptiveGlassSwitch
            label=""
            color="#9102E0"
            checked={formData.soundEnabled}
            onChange={handleSoundsToggle}
          />
        </div>

        {/* Collapsible Notification Diagnostics */}
        <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => {
              const next = !showDiagnostics;
              setShowDiagnostics(next);
              if (next) void refreshDiagnostics(true);
            }}
            className="w-full flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1 cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              {showDiagnostics ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Notification Diagnostics</span>
            </span>
            <span className="text-[11px] text-slate-400">
              {isAndroidApk ? (androidFcmReady ? "FCM Ready" : "Check Bridge") : deviceNotifPerm}
            </span>
          </button>

          {showDiagnostics && (
            <div className="mt-3 p-3.5 rounded-2xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <span className="text-[10px] text-slate-400 block">Client</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {diagSnapshot?.apkVersion && diagSnapshot.apkVersion !== "Web Browser"
                      ? diagSnapshot.apkVersion
                      : `Web · ${formatAppVersionLabel(
                          process.env.NEXT_PUBLIC_APP_VERSION,
                          process.env.NEXT_PUBLIC_APP_BUILD_ID
                        )}`}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Permission</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {diagSnapshot?.osPermission || deviceNotifPerm}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">FCM Bridge</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {diagSnapshot?.fcmTokenPresent ? `Ready (${diagSnapshot.fcmTokenLength})` : "None"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Socket</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {socketConnectedDiag
                      ? "Connected"
                      : socketErrorDiag
                      ? `Offline (${socketErrorDiag})`
                      : "Offline"}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Server Push Subs</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {serverPushDiag
                      ? `FCM:${serverPushDiag.fcmCount} Web:${serverPushDiag.webPushCount}`
                      : "Checking..."}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block">Service Worker</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-100">
                    {diagSnapshot?.swActive ? "Active" : "Inactive"}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void refreshDiagnostics(true)}
                  className="px-2.5 py-1 rounded-full bg-white dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const summary = [
                      `client=${diagSnapshot?.apkVersion || "web"}`,
                      `perm=${diagSnapshot?.osPermission || deviceNotifPerm}`,
                      `fcm=${diagSnapshot?.fcmTokenPresent}`,
                      `socket=${socketConnectedDiag}`,
                      ...(socketErrorDiag ? [`socketErr=${socketErrorDiag}`] : []),
                      `serverFcm=${serverPushDiag?.serverFcmConfigured}`,
                      `subs=FCM:${serverPushDiag?.fcmCount ?? "?"}/Web:${serverPushDiag?.webPushCount ?? "?"}`,
                    ].join(" | ");
                    await navigator.clipboard?.writeText(summary).catch(() => {});
                    setCopiedDiag(true);
                    setTimeout(() => setCopiedDiag(false), 1800);
                  }}
                  className="px-2.5 py-1 rounded-full bg-white dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  {copiedDiag ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedDiag ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </SurfaceCard>
      )}

      {category === "Appearance" && (
      <SurfaceCard className="p-5 md:p-6 space-y-4">
        <div className="flex items-center gap-2 text-[#9102E0] dark:text-[#BC25FA]">
          <Palette className="w-4 h-4" />
          <h2 className="font-semibold text-base text-slate-900 dark:text-white">
            Appearance &amp; Storage
          </h2>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-800 dark:text-white">Theme Mode</span>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#F1DFFD]/80 dark:bg-[#430281]/50 text-[#430281] dark:text-[#F1DFFD] font-medium">
              Glass: {adaptiveGlass.tier}
              {adaptiveGlass.memoryGb ? ` · ${adaptiveGlass.memoryGb} GB RAM` : ""}
            </span>
          </div>
          <div ref={appearanceTabsRef} className="w-full max-w-full">
            <AdaptiveGlassTabs
              size="sm"
              fullWidth
              aria-label="Theme appearance mode"
              value={formData.theme}
              onValueChange={handleThemeChange}
              options={[
                { value: "system", label: "System" },
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-3 border-t border-black/[0.06] dark:border-white/[0.08]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-800 dark:text-white flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
              <span>Offline Cache</span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clear cached chat snapshots &amp; assets while keeping unsent offline messages safe.
            </p>
          </div>
          <AdaptiveGlassButton
            type="button"
            size="sm"
            material="tinted"
            disabled={isClearingCache}
            onClick={handleClearOfflineCache}
          >
            {isClearingCache ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Clear Cache"}
          </AdaptiveGlassButton>
        </div>
      </SurfaceCard>
      )}

      {category === "Account" && (
      <SurfaceCard className="p-5 md:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-semibold text-base text-slate-900 dark:text-white">
              Account &amp; Session
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
              Signed in as <strong>{seedEmail}</strong>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            <AdaptiveGlassButton
              type="button"
              size="md"
              material="tinted"
              onClick={handleFastLogout}
              disabled={isLoggingOut}
            >
              <LogOut className="w-4 h-4 text-rose-500" />
              <span>{isLoggingOut ? "Logging out..." : "Log Out"}</span>
            </AdaptiveGlassButton>

            <AdaptiveGlassButton
              type="button"
              size="md"
              material="tinted"
              onClick={() => setShowDeleteAccountModal(true)}
              className="bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/25"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete Account</span>
            </AdaptiveGlassButton>
          </div>
        </div>
      </SurfaceCard>
      )}
      </div>
      {/* Blocked Contacts Dialog */}
      <AdaptiveGlassDialog
        open={showBlockedModal}
        onOpenChange={setShowBlockedModal}
      >
        <AdaptiveGlassDialogContent>
          <AdaptiveGlassDialogIcon className="bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA]">
            <Ban className="w-5 h-5" />
          </AdaptiveGlassDialogIcon>
          <AdaptiveGlassDialogTitle>Blocked Contacts</AdaptiveGlassDialogTitle>
          <AdaptiveGlassDialogDescription>
            Blocked users cannot message, call, or see your Last Seen status.
          </AdaptiveGlassDialogDescription>

          <div className="mt-3 max-h-64 overflow-y-auto space-y-2 text-left">
            {isLoadingBlocks ? (
              <div className="flex items-center justify-center py-6 text-slate-400 text-xs gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading blocked contacts...</span>
              </div>
            ) : blockedList.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                You haven&apos;t blocked any contacts.
              </p>
            ) : (
              blockedList.map((entry) => {
                const u = entry.blocked;
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.08]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 bg-slate-200 dark:bg-slate-800">
                        <AvatarImage
                          src={u.image}
                          alt={u.name || u.username}
                          fallbackName={u.name || u.username}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {u.name || u.username}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          @{u.username}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={unblockingId === entry.blockedId}
                      onClick={() => handleUnblockUser(entry.blockedId)}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {unblockingId === entry.blockedId ? "Unblocking..." : "Unblock"}
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <AdaptiveGlassDialogFooter>
            <AdaptiveGlassDialogClose>Done</AdaptiveGlassDialogClose>
          </AdaptiveGlassDialogFooter>
        </AdaptiveGlassDialogContent>
      </AdaptiveGlassDialog>

      {/* Delete Account Dialog */}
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

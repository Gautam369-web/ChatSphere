"use client";

import { signOut } from "next-auth/react";
import { resetSocket } from "@/hooks/useSocket";
import { useChatStore } from "@/store/useChatStore";
import { clearOfflinePinVerifiers } from "@/lib/offlinePin";
import { clearOfflineUserData } from "@/lib/offlineDb";
import { clearOfflineServiceWorkerCache, unsubscribeFromDevicePush } from "@/lib/notifications";

export const PASSCODE_UNLOCK_PREFIX = "chatsphere_pin_unlocked_";

export function clearPasscodeSessionLock() {
  if (typeof window === "undefined") return;
  try {
    Object.keys(sessionStorage).forEach((key) => {
      if (key.startsWith(PASSCODE_UNLOCK_PREFIX) || key === "chatsphere_pin_just_signed_up" || key === "chatsphere_pin_just_signed_up_pin") {
        sessionStorage.removeItem(key);
      }
    });
  } catch {}
}

export async function fastLogout(userId?: string) {
  try {
    clearPasscodeSessionLock();
    clearOfflinePinVerifiers(userId);
    // 1. Disconnect & reset socket singleton so next login creates a fresh user socket
    resetSocket();

    // 2. Clear Zustand store and localStorage/IndexedDB/SW caches immediately
    useChatStore.setState({
      currentUserId: null,
      currentUserAvatar: undefined,
      conversations: [],
      activeConversationId: null,
      messages: {},
      onlineUsers: new Set(),
      userLastSeen: {},
      presenceSynced: false,
      privacySettings: {
        notificationsEnabled: true,
        soundEnabled: true,
        privacyLastSeen: "everyone",
        privacyReadReceipts: true,
      },
      blockedUserIds: new Set(),
      typingUsers: {},
      infoPanelOpen: false,
      replyingTo: null,
      activeCall: null,
      liveNotification: null,
    });

    if (typeof window !== "undefined") {
      localStorage.removeItem("chatsphere_sound_enabled");
      localStorage.removeItem("chatsphere_notifications_enabled");
      if (userId) {
        localStorage.removeItem(`chatsphere_cache_${userId}`);
        localStorage.removeItem(`chatsphere_outbox_${userId}`);
      }
      Object.keys(localStorage).forEach((key) => {
        if (
          key.startsWith("chatsphere_cache_") ||
          key.startsWith("chatsphere_outbox_") ||
          key.startsWith("chatsphere_profile_")
        ) {
          localStorage.removeItem(key);
        }
      });
      await Promise.all([
        unsubscribeFromDevicePush().catch(() => {}),
        clearOfflineUserData(userId).catch(() => {}),
        clearOfflineServiceWorkerCache().catch(() => {}),
      ]);
    }

    // 3. Await NextAuth signOut so the HTTP-only session cookie is guaranteed cleared
    await signOut({ redirect: false });
  } catch {
    // Proceed to login page regardless
  } finally {
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    }
  }
}

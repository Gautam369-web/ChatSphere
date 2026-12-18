"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useChatStore } from "@/store/useChatStore";
import { useSocket, getSocket } from "@/hooks/useSocket";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { useBackHandler } from "@/hooks/useBackHandler";
import {
  BACK_PRIORITY,
  clearBackHistoryMarker,
  closeOpenPopupWithEscape,
  dispatchBackNavigation,
} from "@/lib/backNavigation";
import { prefersReducedMotion, useAnimatedPresence } from "@/hooks/useAnimatedPresence";
import { SidebarNav } from "./SidebarNav";
import { PrivateChats, usePrivateChats } from "./PrivateChats";
import { ConversationList } from "./ConversationList";
import { ChatHeader } from "./ChatHeader";
import { MessageList } from "./MessageList";
import { ChatInput } from "./ChatInput";
import { MessageItem, UserSummary } from "@/types";
import { MessageSquare, Sparkles, X, Bell, Forward, Copy, Trash2, Check, Search, Send, Users, WifiOff, RefreshCw } from "lucide-react";
import { AdaptiveGlassButton, AdaptiveGlassCard } from "@/components/ui/AdaptiveGlass";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import {
  enqueueOutboxEntry,
  removeOutboxEntry,
  OfflineOutboxEntry,
  createMessageId,
  compactMessagesForCache,
  shouldPrefetchConversationMessages,
  resolveNetworkProfile,
  computeRetryDelayMs,
  fetchWithTimeout,
} from "@/lib/utils";
import { sounds } from "@/lib/sound";
import { shouldEmitReadReceipt } from "@/lib/privacy";
import { fastLogout } from "@/lib/logout";
import {
  getDeviceNotificationPermission,
  requestAndEnableDeviceNotifications,
  clearConversationNotifications,
  markConversationReadOnServer,
  syncActiveAndroidConversation,
  warmOfflineAppShell,
  isDeviceAppInForeground,
} from "@/lib/notifications";
import {
  loadAllOfflineMessagesForUser,
  loadOfflineConversationsSnapshot,
  loadOfflineOutbox,
  saveOfflineConversationsSnapshot,
  saveOfflineMessagesBatch,
  saveOfflineOutbox,
} from "@/lib/offlineDb";
import { DropzoneOverlay } from "./DropzoneOverlay";
import {
  AttachmentPrepProgress,
  extractAttachmentsFromDataTransfer,
  ExtractResult,
  postJsonWithProgress,
} from "@/lib/fileSharing";
import {
  ContactsSkeleton,
  SettingsSkeleton,
  AdminSkeleton,
} from "@/components/ui/Skeleton";

// Lazy-load secondary panels & modals with sleek Skeleton fallbacks
const InfoPanel = dynamic(() => import("./InfoPanel").then((m) => m.InfoPanel), { ssr: false });
const CallModal = dynamic(() => import("./CallModal").then((m) => m.CallModal), { ssr: false });
const CommandPalette = dynamic(() => import("./CommandPalette").then((m) => m.CommandPalette), { ssr: false });
const NewChatModal = dynamic(() => import("./NewChatModal").then((m) => m.NewChatModal), { ssr: false });
const SettingsView = dynamic(() => import("./SettingsView").then((m) => m.SettingsView), {
  ssr: false,
  loading: () => (
    <div className="flex-1 h-full overflow-y-auto p-4 md:p-10 max-w-4xl mx-auto">
      <SettingsSkeleton />
    </div>
  ),
});
const ContactsView = dynamic(() => import("./ContactsView").then((m) => m.ContactsView), {
  ssr: false,
  loading: () => (
    <div className="flex-1 h-full overflow-y-auto p-4 md:p-10 max-w-4xl mx-auto">
      <ContactsSkeleton />
    </div>
  ),
});
const AdminView = dynamic(() => import("./AdminView").then((m) => m.AdminView), {
  ssr: false,
  loading: () => (
    <div className="flex-1 h-full overflow-y-auto p-4 md:p-10 max-w-5xl mx-auto">
      <AdminSkeleton />
    </div>
  ),
});

let lastLocalCacheSig = "";

export function ChatLayout({ initialUser }: { initialUser?: UserSummary }) {
  const { data: session } = useSession();
  const currentUserAvatar = useChatStore((s) => s.currentUserAvatar);
  const currentUser = useMemo<UserSummary>(() => {
    const sessUser = session?.user as unknown as Partial<UserSummary> | undefined;
    const base = (initialUser || sessUser || {}) as UserSummary;
    const mergedImage =
      currentUserAvatar !== undefined
        ? currentUserAvatar
        : initialUser?.image || sessUser?.image || null;
    return {
      ...base,
      ...(sessUser || {}),
      image: mergedImage,
    };
  }, [initialUser, session?.user, currentUserAvatar]);

  const conversations = useChatStore((s) => s.conversations);
  const setConversations = useChatStore((s) => s.setConversations);
  const upsertConversation = useChatStore((s) => s.upsertConversation);
  const rawActive = useChatStore((s) => s.activeConversationId);
  const setActiveConversationId = useChatStore((s) => s.setActiveConversationId);
  const setIsChatVisible = useChatStore((s) => s.setIsChatVisible);
  const gate = usePrivateChats(currentUser.id, rawActive, setActiveConversationId);
  const activeConversationId = gate.unavailable ? null : rawActive && gate.ids.includes(rawActive) && gate.allowed!==rawActive ? null : rawActive;
  useEffect(()=>{
    if(rawActive && !activeConversationId)setActiveConversationId(null);
  },[rawActive,activeConversationId,setActiveConversationId]);
  const messages = useChatStore((s) => s.messages);
  const hasMoreMessages = useChatStore((s) => s.hasMoreMessages);
  const setMessages = useChatStore((s) => s.setMessages);
  const syncMessages = useChatStore((s) => s.syncMessages);
  const addMessage = useChatStore((s) => s.addMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const removeMessage = useChatStore((s) => s.removeMessage);
  const infoPanelOpen = useChatStore((s) => s.infoPanelOpen);
  const setInfoPanelOpen = useChatStore((s) => s.setInfoPanelOpen);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const markConversationAsRead = useChatStore((s) => s.markConversationAsRead);
  const typingUsers = useChatStore((s) => s.typingUsers);
  const recordingUsers = useChatStore((s) => s.recordingUsers);
  const liveNotification = useChatStore((s) => s.liveNotification);
  const setLiveNotification = useChatStore((s) => s.setLiveNotification);
  const setPrivacySettings = useChatStore((s) => s.setPrivacySettings);
  const blockedUserIds = useChatStore((s) => s.blockedUserIds);
  const setBlockedUserIds = useChatStore((s) => s.setBlockedUserIds);
  const removeBlockedUser = useChatStore((s) => s.removeBlockedUser);
  const setCurrentUserId = useChatStore((s) => s.setCurrentUserId);

  const {
    socket,
    isConnected: isSocketConnected,
    joinConversation,
    leaveConversation,
    startTyping,
    stopTyping,
    emitSendMessage,
    markAsRead,
    emitDeliveredBatch,
    emitReaction,
    emitMessageEdit,
    emitMessageDelete,
    emitCall,
  } = useSocket(currentUser);

  useEffect(() => {
    if (currentUser?.id) {
      setCurrentUserId(currentUser.id);
    }
  }, [currentUser?.id, setCurrentUserId]);

  const [currentTab, setCurrentTab] = useState<"chats" | "groups" | "contacts" | "settings" | "admin">("chats");
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [newChatModalTab, setNewChatModalTab] = useState<"direct" | "group" | "code" | "incognito">("direct");
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isInitialConversationsLoading, setIsInitialConversationsLoading] = useState(true);
  const [isLoadingActiveMessages, setIsLoadingActiveMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MessageItem[] | null>(null);
  const [editingMessage, setEditingMessage] = useState<MessageItem | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isDroppingFiles, setIsDroppingFiles] = useState(false);
  const [dropProgress, setDropProgress] = useState<AttachmentPrepProgress | null>(null);
  const [droppedBatch, setDroppedBatch] = useState<{ id: number; result: ExtractResult } | null>(null);
  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set());
  const [forwardModalMessages, setForwardModalMessages] = useState<MessageItem[] | null>(null);
  const [isSharePicker, setIsSharePicker] = useState(false);
  const [forwardTargetIds, setForwardTargetIds] = useState<Set<string>>(() => new Set());
  const [forwardSearch, setForwardSearch] = useState("");
  const [isBrowserOnline, setIsBrowserOnline] = useState(true);
  const [outboxCount, setOutboxCount] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const outboxFlushInFlightRef = React.useRef(false);
  const dragDepthRef = React.useRef(0);
  const lastMessageFetchRef = React.useRef<Record<string, number>>({});
  const pendingDeliveredAcksRef = React.useRef<
    Array<{ conversationId: string; messageId: string; senderId: string }>
  >([]);
  const hadConnectedOnceRef = React.useRef(false);
  const outboxRef = React.useRef<OfflineOutboxEntry[]>([]);
  const lastSavedMsgSigRef = React.useRef<Record<string, string>>({});
  const prefetchInFlightRef = React.useRef(false);
  const loadConversationsInFlightRef = React.useRef<Promise<boolean> | null>(null);
  const msgSyncInFlightRef = React.useRef<Set<string>>(new Set());
  const outboxRetryAttemptRef = React.useRef(0);
  const inFlightSendsRef = React.useRef<Map<string, OfflineOutboxEntry>>(new Map());
  const wasOfflineRef = React.useRef(false);

  // Open deep-linked conversation (?c=...) or incoming call notification when launched from OS/SW tray
  useEffect(() => {
    if (typeof window === "undefined") return;
    setSelectedMessageIds(new Set());

    const hydrateIncomingCall = (raw: {
      callId?: string;
      callerId?: string;
      callerName?: string;
      callerUsername?: string;
      callerImage?: string;
      caller?: { id?: string; name?: string | null; username?: string; image?: string | null };
      callType?: string;
      conversationId?: string;
      action?: string;
      callAction?: string;
      receivedAt?: number;
    } | null | undefined) => {
      if (!raw) return;
      if (typeof raw.receivedAt === "number" && Date.now() - raw.receivedAt > 65000) return;
      const callerId = raw.caller?.id || raw.callerId || "";
      const convId = raw.conversationId || "";
      if (!callerId || !convId) return;
      const store = useChatStore.getState();
      if (store.blockedUserIds.has(callerId)) return;

      setActiveConversationId(convId);
      setCurrentTab("chats");

      const action = raw.action || raw.callAction || "open";
      const existing = store.activeCall;
      if (existing && existing.status === "connected") return;

      store.setActiveCall({
        callId: raw.callId || existing?.callId,
        autoAnswer: action === "answer" || Boolean(existing?.autoAnswer),
        caller: {
          id: callerId,
          name: raw.caller?.name || raw.callerName || raw.callerUsername || "Caller",
          username: raw.caller?.username || raw.callerUsername || "",
          image: raw.caller?.image || raw.callerImage || null,
        },
        callType: raw.callType === "video" ? "video" : "audio",
        conversationId: convId,
        status: "incoming",
        offer: existing?.offer,
      });
    };

    const params = new URLSearchParams(window.location.search);
    const convParam = params.get("c");
    const callActionParam = params.get("callAction");
    if (convParam) {
      setActiveConversationId(convParam);
      setCurrentTab("chats");
    }
    if (callActionParam && params.get("callerId")) {
      hydrateIncomingCall({
        callId: params.get("callId") || undefined,
        callerId: params.get("callerId") || undefined,
        callerName: params.get("callerName") || undefined,
        callerUsername: params.get("callerUsername") || undefined,
        callerImage: params.get("callerImage") || undefined,
        callType: params.get("callType") || "audio",
        conversationId: convParam || "",
        callAction: callActionParam,
      });
    }
    if (convParam || callActionParam) {
      window.history.replaceState(window.history.state, "", "/chat");
    }

    const winWithCall = window as Window & {
      __chatspherePendingCall?: Parameters<typeof hydrateIncomingCall>[0];
    };
    if (winWithCall.__chatspherePendingCall) {
      const pending = winWithCall.__chatspherePendingCall;
      winWithCall.__chatspherePendingCall = undefined;
      hydrateIncomingCall(pending);
    }

    const updatePrompt = () => {
      setShowNotifPrompt(
        getDeviceNotificationPermission() === "default" &&
          !localStorage.getItem("chatsphere_notif_prompt_dismissed")
      );
    };
    const handleOpenConversation = (e: Event) => {
      const convId = (e as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (convId) {
        setActiveConversationId(convId);
        setCurrentTab("chats");
      }
    };
    const handleIncomingCallAction = (e: Event) => {
      hydrateIncomingCall((e as CustomEvent).detail);
    };
    const handleNativeCallEnded = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const current = useChatStore.getState().activeCall;
      if (!current) return;
      // Legacy APKs forward FCM "answered_elsewhere" without a reason; never let it kill an active or outgoing call.
      if (current.status !== "incoming") return;
      if (detail.callId && current.callId && detail.callId !== current.callId) return;
      window.dispatchEvent(new CustomEvent("chatsphere:call_ended", { detail }));
    };
    const consumeSharePayload = (raw: unknown) => {
      if (!raw || typeof raw !== "object") return;
      const payload = raw as {
        text?: string;
        files?: Array<{ name?: string; mimeType?: string; size?: number; dataUrl?: string }>;
      };
      const items: MessageItem[] = [];
      const sharedText = typeof payload.text === "string" ? payload.text.trim() : "";
      const sharedFiles = Array.isArray(payload.files) ? payload.files : [];
      const nowIso = new Date().toISOString();
      if (sharedFiles.length > 0) {
        sharedFiles.forEach((file, idx) => {
          if (typeof file?.dataUrl !== "string" || !file.dataUrl.startsWith("data:")) return;
          const mime = typeof file.mimeType === "string" ? file.mimeType : "";
          const msgType: MessageItem["type"] = mime.startsWith("image/")
            ? "IMAGE"
            : mime.startsWith("video/")
            ? "VIDEO"
            : mime.startsWith("audio/")
            ? "AUDIO"
            : "FILE";
          items.push({
            id: `share-${Date.now()}-${idx}`,
            conversationId: "",
            senderId: currentUser?.id || "",
            type: msgType,
            content: idx === 0 && sharedText ? sharedText : `Sent ${file.name || "shared file"}`,
            mediaUrl: file.dataUrl,
            fileName: file.name || "shared_file",
            fileSize: typeof file.size === "number" ? file.size : null,
            createdAt: nowIso,
          } as MessageItem);
        });
      } else if (sharedText) {
        items.push({
          id: `share-${Date.now()}`,
          conversationId: "",
          senderId: currentUser?.id || "",
          type: "TEXT",
          content: sharedText,
          createdAt: nowIso,
        } as MessageItem);
      }
      if (items.length > 0) {
        setIsSharePicker(true);
        setForwardTargetIds(new Set());
        setForwardSearch("");
        setForwardModalMessages(items);
      }
    };
    const handleShareTarget = (e: Event) => {
      consumeSharePayload((e as CustomEvent).detail);
    };
    updatePrompt();
    const pendingShare = (window as unknown as { __chatspherePendingShare?: unknown }).__chatspherePendingShare;
    if (pendingShare) {
      delete (window as unknown as { __chatspherePendingShare?: unknown }).__chatspherePendingShare;
      consumeSharePayload(pendingShare);
    }
    window.addEventListener("chatsphere:push_status", updatePrompt);
    window.addEventListener("chatsphere:open_conversation", handleOpenConversation);
    window.addEventListener("chatsphere:incoming_call_action", handleIncomingCallAction);
    window.addEventListener("chatsphere:native_call_ended", handleNativeCallEnded);
    window.addEventListener("chatsphere:share_target", handleShareTarget);
    return () => {
      window.removeEventListener("chatsphere:push_status", updatePrompt);
      window.removeEventListener("chatsphere:open_conversation", handleOpenConversation);
      window.removeEventListener("chatsphere:incoming_call_action", handleIncomingCallAction);
      window.removeEventListener("chatsphere:native_call_ended", handleNativeCallEnded);
      window.removeEventListener("chatsphere:share_target", handleShareTarget);
    };
  }, [setActiveConversationId, currentUser?.id]);

  const isPopStateRef = React.useRef(false);
  const ignoreNextPopStateRef = React.useRef(false);

  const handleChatDragEnter = (e: React.DragEvent<HTMLElement>) => {
    if (!activeConversation) return;
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleChatDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!activeConversation) return;
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleChatDragLeave = (e: React.DragEvent<HTMLElement>) => {
    if (!activeConversation) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleChatDrop = async (e: React.DragEvent<HTMLElement>) => {
    if (!activeConversation) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    if (!e.dataTransfer) return;

    setIsDroppingFiles(true);
    try {
      const result = await extractAttachmentsFromDataTransfer(e.dataTransfer, setDropProgress);
      if (result.attachments.length > 0 || result.errors.length > 0) {
        setDroppedBatch({ id: Date.now(), result });
      }
    } finally {
      setDropProgress(null);
      setIsDroppingFiles(false);
    }
  };

  // Initialize base history state on mount
  useEffect(() => {
    if (typeof window !== "undefined" && !window.history.state?.chatsphere) {
      window.history.replaceState({ chatsphere: "root" }, "");
    }
  }, []);

  // Sync mobile chat screen with browser history stack
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isPopStateRef.current) return;

    const isMobile = window.innerWidth < 768;
    if (isMobile && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0);
    }
    if (!isMobile) return;

    if (activeConversationId) {
      if (window.history.state?.chatsphere === "chat") {
        window.history.replaceState({ chatsphere: "chat", id: activeConversationId }, "");
      } else {
        window.history.pushState({ chatsphere: "chat", id: activeConversationId }, "");
      }
    }
  }, [activeConversationId]);

  // Sync mobile tab changes with browser history
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isPopStateRef.current) return;

    const isMobile = window.innerWidth < 768;
    if (!isMobile) return;

    if (currentTab !== "chats") {
      if (window.history.state?.chatsphere === "tab") {
        window.history.replaceState({ chatsphere: "tab", tab: currentTab }, "");
      } else if (window.history.state?.chatsphere !== "chat" && window.history.state?.chatsphere !== "modal") {
        window.history.pushState({ chatsphere: "tab", tab: currentTab }, "");
      }
    }
  }, [currentTab]);

  // Sync mobile new chat modal with browser history
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isPopStateRef.current) return;

    const isMobile = window.innerWidth < 768;
    if (!isMobile) return;

    if (isNewChatModalOpen) {
      if (window.history.state?.chatsphere !== "modal") {
        window.history.pushState({ chatsphere: "modal" }, "");
      }
    }
  }, [isNewChatModalOpen]);

  // Sync mobile command palette with browser history
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isPopStateRef.current) return;

    const isMobile = window.innerWidth < 768;
    if (!isMobile) return;

    if (isCommandPaletteOpen) {
      if (window.history.state?.chatsphere !== "command") {
        window.history.pushState({ chatsphere: "command" }, "");
      }
    }
  }, [isCommandPaletteOpen]);

  // Handle browser Back button (popstate) via the same priority LIFO stack as Android hardware Back
  useEffect(() => {
    const handleIgnoreNextPopState = () => {
      ignoreNextPopStateRef.current = true;
      setTimeout(() => {
        ignoreNextPopStateRef.current = false;
      }, 200);
    };

    const handlePopState = () => {
      if (ignoreNextPopStateRef.current) {
        ignoreNextPopStateRef.current = false;
        setTimeout(() => {
          isPopStateRef.current = false;
        }, 80);
        return;
      }

      isPopStateRef.current = true;
      dispatchBackNavigation();
      setTimeout(() => {
        isPopStateRef.current = false;
      }, 80);
    };

    window.addEventListener("chatsphere:ignore_next_popstate", handleIgnoreNextPopState);
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("chatsphere:ignore_next_popstate", handleIgnoreNextPopState);
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  // Mobile In-app & hardware Back handlers (update state synchronously and clear marker without async popstate races)
  const handleBackMobile = useCallback(() => {
    clearBackHistoryMarker(["chat"]);
    setActiveConversationId(null);
  }, [setActiveConversationId]);

  const handleCloseNewChatModal = useCallback(() => {
    clearBackHistoryMarker(["modal"]);
    setIsNewChatModalOpen(false);
  }, []);

  const handleCloseCommandPalette = useCallback(() => {
    clearBackHistoryMarker(["command"]);
    setIsCommandPaletteOpen(false);
  }, []);

  useBackHandler(true, closeOpenPopupWithEscape, BACK_PRIORITY.MENU);
  useBackHandler(
    Boolean(forwardModalMessages && forwardModalMessages.length > 0),
    () => {
      setForwardModalMessages(null);
      return true;
    },
    BACK_PRIORITY.OVERLAY
  );
  useBackHandler(
    selectedMessageIds.size > 0,
    () => {
      setSelectedMessageIds(new Set());
      return true;
    },
    BACK_PRIORITY.CHAT_MODE
  );
  useBackHandler(
    infoPanelOpen,
    () => {
      setInfoPanelOpen(false);
      return true;
    },
    BACK_PRIORITY.INFO_PANEL
  );
  useBackHandler(
    Boolean(activeConversationId),
    () => {
      handleBackMobile();
      return true;
    },
    BACK_PRIORITY.CHAT
  );
  useBackHandler(
    currentTab !== "chats",
    () => {
      clearBackHistoryMarker(["tab"]);
      setCurrentTab("chats");
      return true;
    },
    BACK_PRIORITY.TAB
  );

  // Global Ctrl+K / Cmd+K Quick Jump toggle
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isCommandPaletteOpen) {
          handleCloseCommandPalette();
        } else {
          setIsCommandPaletteOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isCommandPaletteOpen, handleCloseCommandPalette]);

  // 1. Instant 0ms SWR hydration from localStorage + full IndexedDB restore + SW shell warmup
  useEffect(() => {
    if (!currentUser?.id || typeof window === "undefined") return;
    let cancelled = false;

    try {
      const cached = localStorage.getItem(`chatsphere_cache_${currentUser.id}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed.conversations) && parsed.conversations.length > 0 && useChatStore.getState().conversations.length === 0) {
          setConversations(parsed.conversations);
          if (parsed.messages && typeof parsed.messages === "object") {
            Object.entries(parsed.messages).forEach(([convId, msgs]) => {
              if (Array.isArray(msgs) && !useChatStore.getState().messages[convId]) {
                setMessages(convId, msgs as MessageItem[]);
              }
            });
          }
          if (!useChatStore.getState().activeConversationId && window.innerWidth > 768) {
            setActiveConversationId(parsed.conversations[0].id);
          }
          setIsInitialConversationsLoading(false);
        }
      }
    } catch {}

    // Hydrate full conversations + offline photos/voice/docs from IndexedDB
    (async () => {
      const [idbConvs, idbMsgs] = await Promise.all([
        loadOfflineConversationsSnapshot(currentUser.id),
        loadAllOfflineMessagesForUser(currentUser.id),
      ]);
      if (cancelled) return;

      if (idbConvs && idbConvs.length > 0 && useChatStore.getState().conversations.length === 0) {
        setConversations(idbConvs);
        if (!useChatStore.getState().activeConversationId && window.innerWidth > 768) {
          setActiveConversationId(idbConvs[0].id);
        }
        setIsInitialConversationsLoading(false);
      }

      const entries = Object.entries(idbMsgs);
      for (const [convId, bucket] of entries) {
        if (Array.isArray(bucket.messages) && bucket.messages.length > 0) {
          syncMessages(convId, bucket.messages, bucket.nextCursor ?? null);
        }
      }
    })();

    void warmOfflineAppShell(true);
    const dynamicWarmTimer =
      typeof navigator === "undefined" || navigator.onLine
        ? setTimeout(() => {
            if (typeof navigator !== "undefined" && !navigator.onLine) return;
            Promise.allSettled([
              import("./InfoPanel"),
              import("./NewChatModal"),
              import("./SettingsView"),
              import("./ContactsView"),
            ]).then(() => {
              void warmOfflineAppShell(true);
            });
          }, 4500)
        : null;
    const onControllerChange = () => void warmOfflineAppShell(true);
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "AUTH_REQUIRED") {
        void fastLogout(currentUser?.id);
      }
    };
    navigator.serviceWorker?.addEventListener?.("controllerchange", onControllerChange);
    navigator.serviceWorker?.addEventListener?.("message", onSwMessage);

    return () => {
      cancelled = true;
      if (dynamicWarmTimer) clearTimeout(dynamicWarmTimer);
      navigator.serviceWorker?.removeEventListener?.("controllerchange", onControllerChange);
      navigator.serviceWorker?.removeEventListener?.("message", onSwMessage);
    };
  }, [currentUser?.id, setConversations, setMessages, syncMessages, setActiveConversationId]);

  // Persist compact localStorage snapshot + full IndexedDB conversations & chat media
  useEffect(() => {
    if (!currentUser?.id || typeof window === "undefined" || conversations.length === 0) return;
    let idleHandle: number | null = null;
    const winWithIdle = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const persistSnapshots = () => {
      const topIds = conversations.slice(0, 6).map((c) => c.id);
      const cacheSig = [
        currentUser.id,
        conversations
          .slice(0, 25)
          .map(
            (c) =>
              `${c.id}:${c.unreadCount || 0}:${c.updatedAt || ""}:${c.messages[0]?.id || ""}:${c.messages[0]?.status || ""}`
          )
          .join("|"),
        topIds
          .map((id) => {
            const list = messages[id];
            if (!list?.length) return "";
            const tail = list[list.length - 1];
            return `${id}:${list.length}:${tail?.id || ""}:${tail?.status || ""}:${tail?.updatedAt || ""}`;
          })
          .join(";"),
      ].join("#");

      const messageCursorsMap = useChatStore.getState().messageCursors;
      let anyMsgUpdated = false;
      Object.entries(messages).forEach(([convId, list]) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const tail = list[list.length - 1];
        const sig = `${list.length}:${tail?.id || ""}:${tail?.status || ""}:${tail?.updatedAt || ""}:${tail?.deletedAt || ""}`;
        if (lastSavedMsgSigRef.current[convId] !== sig) {
          lastSavedMsgSigRef.current[convId] = sig;
          anyMsgUpdated = true;
          void saveOfflineMessagesBatch(
            currentUser.id,
            convId,
            list,
            messageCursorsMap[convId] ?? null
          );
        }
      });

      if (lastLocalCacheSig === cacheSig && !anyMsgUpdated) {
        return;
      }
      lastLocalCacheSig = cacheSig;

      void saveOfflineConversationsSnapshot(currentUser.id, conversations);

      try {
        const cachedMessages: Record<string, MessageItem[]> = {};
        topIds.forEach((id) => {
          if (messages[id]?.length) {
            cachedMessages[id] = compactMessagesForCache(messages[id], 25);
          }
        });
        localStorage.setItem(
          `chatsphere_cache_${currentUser.id}`,
          JSON.stringify({ conversations: conversations.slice(0, 25), messages: cachedMessages })
        );
      } catch {}
    };

    const timer = setTimeout(() => {
      if (typeof winWithIdle.requestIdleCallback === "function") {
        idleHandle = winWithIdle.requestIdleCallback(persistSnapshots, { timeout: 1500 });
      } else {
        persistSnapshots();
      }
    }, 1200);

    return () => {
      clearTimeout(timer);
      if (idleHandle !== null && typeof winWithIdle.cancelIdleCallback === "function") {
        winWithIdle.cancelIdleCallback(idleHandle);
      }
    };
  }, [currentUser?.id, conversations, messages]);

  const flushPendingDeliveredAcks = useCallback(() => {
    const liveSock = getSocket() || socket;
    if (!liveSock?.connected || pendingDeliveredAcksRef.current.length === 0) return;
    const acks = pendingDeliveredAcksRef.current;
    pendingDeliveredAcksRef.current = [];
    emitDeliveredBatch(acks);
  }, [socket, isSocketConnected, emitDeliveredBatch]);

  const loadConversations = useCallback(async (): Promise<boolean> => {
    if (loadConversationsInFlightRef.current) {
      return loadConversationsInFlightRef.current;
    }
    const task = (async (): Promise<boolean> => {
      const net = resolveNetworkProfile();
      try {
        const res = await fetchWithTimeout("/api/conversations", {}, net.requestTimeoutMs);
        if (res.status === 401) {
          void fastLogout(currentUser?.id);
          return false;
        }
        if (res.ok) {
          const data = await res.json();
          if (data.myPrivacy) {
            setPrivacySettings(data.myPrivacy);
            sounds.setEnabled(data.myPrivacy.soundEnabled !== false);
            if (typeof window !== "undefined") {
              try {
                localStorage.setItem(
                  "chatsphere_notifications_enabled",
                  String(data.myPrivacy.notificationsEnabled !== false)
                );
              } catch {}
            }
          }
          if (Array.isArray(data.blockedUserIds)) {
            setBlockedUserIds(data.blockedUserIds);
          }
          const convs = data.conversations || [];
          setConversations(convs);
          if (Array.isArray(data.deliveredAcks) && data.deliveredAcks.length > 0) {
            if ((getSocket() || socket)?.connected) {
              emitDeliveredBatch(data.deliveredAcks);
            } else {
              pendingDeliveredAcksRef.current.push(...data.deliveredAcks);
            }
          }
          // Select first conversation if none selected on desktop
          const currentActive = useChatStore.getState().activeConversationId;
          if (convs.length > 0 && !currentActive && typeof window !== "undefined" && window.innerWidth > 768) {
            setActiveConversationId(convs[0].id);
          }

          // Adaptive background delta prefetch: skips on Save-Data/2G, trims on 3G, full on Wi-Fi/4G
          if (
            net.prefetchLimit > 0 &&
            currentUser?.id &&
            !prefetchInFlightRef.current &&
            (typeof navigator === "undefined" || navigator.onLine)
          ) {
            prefetchInFlightRef.current = true;
            (async () => {
              try {
                const targets = convs.slice(0, net.prefetchLimit);
                const cachedMessagesMap = useChatStore.getState().messages;
                for (const conv of targets) {
                  if (typeof navigator !== "undefined" && !navigator.onLine) break;
                  if (lastMessageFetchRef.current[conv.id]) continue;
                  const needsFetch = shouldPrefetchConversationMessages({
                    cachedMessages: cachedMessagesMap[conv.id],
                    latestServerMessageId: conv.messages?.[0]?.id,
                    unreadCount: conv.unreadCount,
                  });
                  if (!needsFetch) {
                    lastMessageFetchRef.current[conv.id] = Date.now();
                    continue;
                  }
                  try {
                    const mRes = await fetchWithTimeout(
                      `/api/conversations/${conv.id}/messages?limit=20`,
                      {},
                      net.requestTimeoutMs
                    );
                    if (mRes.ok) {
                      const mData = await mRes.json();
                      if (Array.isArray(mData?.messages)) {
                        lastMessageFetchRef.current[conv.id] = Date.now();
                        syncMessages(conv.id, mData.messages, mData.nextCursor ?? null);
                      }
                    }
                  } catch {}
                  await new Promise((r) => setTimeout(r, net.isSlow ? 450 : 180));
                }
              } finally {
                prefetchInFlightRef.current = false;
              }
            })();
          }
          return true;
        }
        return false;
      } catch (err) {
        console.error("Failed to load conversations:", err);
        return false;
      } finally {
        setIsInitialConversationsLoading(false);
        loadConversationsInFlightRef.current = null;
      }
    })();
    loadConversationsInFlightRef.current = task;
    return task;
  }, [currentUser?.id, setConversations, setActiveConversationId, socket, emitDeliveredBatch, syncMessages, setPrivacySettings, setBlockedUserIds]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(()=>{if(currentTab!=="chats" && gate.allowed)gate.lock();},[currentTab,gate.allowed,gate.lock]);
  useEffect(()=>{
    if(!activeConversationId){
      setReplyingTo(null);
      setChatSearchQuery("");
      setInfoPanelOpen(false);
    }
  },[activeConversationId,setReplyingTo,setInfoPanelOpen]);
  const isChatTabVisible = currentTab === "chats" || currentTab === "groups";
  useEffect(() => {
    setIsChatVisible(isChatTabVisible);
  }, [isChatTabVisible, setIsChatVisible]);

  const syncReadStateIfNeeded = useCallback(
    (convId: string) => {
      if (!convId || !currentUser?.id) return;
      if (!isDeviceAppInForeground()) return;
      if (!useChatStore.getState().isChatVisible) return;

      const latestState = useChatStore.getState();
      const conv = latestState.conversations.find((c) => c.id === convId);
      const msgs = latestState.messages[convId] || [];
      const myMember = conv?.members.find((m) => m.userId === currentUser.id);

      const unseenIds: string[] = [];
      let latestIncomingId: string | undefined;
      for (const m of msgs) {
        if (m.senderId !== currentUser.id) {
          latestIncomingId = m.id;
          if (m.status !== "SEEN") unseenIds.push(m.id);
        }
      }
      const hasPreviewUnread = Boolean(
        conv?.messages?.some((m) => m.senderId !== currentUser.id && m.status !== "SEEN")
      );
      const hasUnread =
        (conv?.unreadCount || 0) > 0 ||
        Boolean(myMember?.unreadMarked) ||
        unseenIds.length > 0 ||
        hasPreviewUnread;

      if (!hasUnread) return;

      if (
        shouldEmitReadReceipt({
          isGroup: Boolean(conv?.isGroup),
          myReadReceiptsEnabled: latestState.privacySettings.privacyReadReceipts,
        })
      ) {
        const memberIds = conv?.members.map((m) => m.userId);
        markAsRead(convId, {
          memberIds,
          ...(unseenIds.length > 0 && { messageIds: unseenIds }),
          ...(latestIncomingId && { upToMessageId: latestIncomingId }),
        });
      }
      markConversationAsRead(convId);
      clearConversationNotifications(convId);
      markConversationReadOnServer(convId, 300);
    },
    [currentUser?.id, markAsRead, markConversationAsRead]
  );

  const syncConversationMessages = useCallback(
    async (convId: string): Promise<boolean> => {
      if (!convId || msgSyncInFlightRef.current.has(convId)) return false;
      msgSyncInFlightRef.current.add(convId);
      const net = resolveNetworkProfile();
      try {
        const res = await fetchWithTimeout(
          `/api/conversations/${convId}/messages?limit=25`,
          {},
          net.requestTimeoutMs
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.messages) {
            lastMessageFetchRef.current[convId] = Date.now();
            syncMessages(convId, data.messages, data.nextCursor ?? null);
            syncReadStateIfNeeded(convId);
          }
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        msgSyncInFlightRef.current.delete(convId);
      }
    },
    [syncMessages, syncReadStateIfNeeded]
  );

  useEffect(() => {
    if (!socket) return;
    if (isSocketConnected) {
      flushPendingDeliveredAcks();
    }
    const handleReconnectSync = () => {
      flushPendingDeliveredAcks();
      if (!hadConnectedOnceRef.current) {
        hadConnectedOnceRef.current = true;
        return;
      }
      void loadConversations();
      const activeId = useChatStore.getState().activeConversationId;
      if (activeId) {
        void syncConversationMessages(activeId);
      }
    };
    if (socket.connected) {
      hadConnectedOnceRef.current = true;
    }
    socket.on("connect", handleReconnectSync);
    return () => {
      socket.off("connect", handleReconnectSync);
    };
  }, [socket, isSocketConnected, flushPendingDeliveredAcks, loadConversations, syncConversationMessages]);

  // Immediate push-triggered sync + sequential adaptive fallback polling ONLY while Socket is disconnected
  useEffect(() => {
    if (!currentUser?.id || typeof window === "undefined") return;
    let cancelled = false;
    let fallbackTimer: number | null = null;
    let pollAttempt = 0;

    const runFallbackSync = async (): Promise<boolean> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      if (document.visibilityState !== "visible") return false;
      const activeId = useChatStore.getState().activeConversationId;
      const convOk = await loadConversations();
      const msgOk = activeId ? await syncConversationMessages(activeId) : true;
      return convOk && msgOk;
    };

    const handlePushSync = (e: Event) => {
      const convId = (e as CustomEvent<{ conversationId?: string | null }>).detail?.conversationId;
      pollAttempt = 0;
      void loadConversations();
      const activeId = useChatStore.getState().activeConversationId;
      if (activeId && (!convId || convId === activeId)) {
        void syncConversationMessages(activeId);
      }
    };

    window.addEventListener("chatsphere:push_message_sync", handlePushSync);

    if (isSocketConnected) {
      return () => {
        window.removeEventListener("chatsphere:push_message_sync", handlePushSync);
      };
    }

    const scheduleNextPoll = () => {
      if (cancelled) return;
      const net = resolveNetworkProfile();
      const baseMs = activeConversationId
        ? Math.max(2500, net.pollBaseMs - 500)
        : net.pollBaseMs;
      const delay = computeRetryDelayMs(pollAttempt, baseMs, 30000);
      fallbackTimer = window.setTimeout(async () => {
        const ok = await runFallbackSync();
        pollAttempt = ok ? 0 : Math.min(pollAttempt + 1, 5);
        scheduleNextPoll();
      }, delay);
    };

    const handleWake = () => {
      if (document.visibilityState === "visible") {
        pollAttempt = 0;
        if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
        void runFallbackSync().then((ok) => {
          pollAttempt = ok ? 0 : 1;
          scheduleNextPoll();
        });
      }
    };

    window.addEventListener("focus", handleWake);
    window.addEventListener("online", handleWake);
    document.addEventListener("visibilitychange", handleWake);
    scheduleNextPoll();

    return () => {
      cancelled = true;
      window.removeEventListener("chatsphere:push_message_sync", handlePushSync);
      window.removeEventListener("focus", handleWake);
      window.removeEventListener("online", handleWake);
      document.removeEventListener("visibilitychange", handleWake);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
    };
  }, [currentUser?.id, isSocketConnected, activeConversationId, loadConversations, syncConversationMessages]);

  useEffect(() => {
    syncActiveAndroidConversation(
      activeConversationId && isChatTabVisible ? activeConversationId : ""
    );
  }, [activeConversationId, isChatTabVisible]);

  // 2. Fetch messages strictly when active conversation ID changes (merges safely without dropping optimistic/socket msgs)
  useEffect(() => {
    if (!activeConversationId) return;

    setChatSearchQuery("");
    setSearchResults(null);
    joinConversation(activeConversationId);
    syncReadStateIfNeeded(activeConversationId);

    let isMounted = true;
    const latestState = useChatStore.getState();
    const cachedMsgs = latestState.messages[activeConversationId] || [];
    const hasCachedMsgs = cachedMsgs.length > 0;
    const latestServerMsgId = latestState.conversations.find(
      (c) => c.id === activeConversationId
    )?.messages?.[0]?.id;
    const hasLatestFromServer = Boolean(
      latestServerMsgId && cachedMsgs.some((m) => m.id === latestServerMsgId)
    );
    const lastFetchedAt = lastMessageFetchRef.current[activeConversationId] || 0;
    const freshnessWindow = socket?.connected ? 5 * 60_000 : 15_000;
    const isFresh =
      hasCachedMsgs &&
      (Date.now() - lastFetchedAt < freshnessWindow ||
        (Boolean(socket?.connected) && hasLatestFromServer));

    if (!isFresh) {
      if (!hasCachedMsgs) {
        setIsLoadingActiveMessages(true);
      }
      const net = resolveNetworkProfile();
      fetchWithTimeout(
        `/api/conversations/${activeConversationId}/messages?limit=25`,
        {},
        net.requestTimeoutMs
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (isMounted && data) {
            lastMessageFetchRef.current[activeConversationId] = Date.now();
            syncMessages(activeConversationId, data.messages || [], data.nextCursor ?? null);
            setIsLoadingActiveMessages(false);
            syncReadStateIfNeeded(activeConversationId);
          } else if (isMounted) {
            setIsLoadingActiveMessages(false);
          }
        })
        .catch((err) => {
          console.error("Failed to load messages:", err);
          if (isMounted) setIsLoadingActiveMessages(false);
        });
    }

    // When tab regains focus/visibility while viewing this chat, mark new messages as read
    const handleFocusOrVisible = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        syncReadStateIfNeeded(activeConversationId);
      }
    };
    window.addEventListener("focus", handleFocusOrVisible);
    document.addEventListener("visibilitychange", handleFocusOrVisible);

    return () => {
      isMounted = false;
      window.removeEventListener("focus", handleFocusOrVisible);
      document.removeEventListener("visibilitychange", handleFocusOrVisible);
      leaveConversation(activeConversationId);
    };
  }, [activeConversationId, isChatTabVisible]);

  // Offline message outbox storage helpers & automatic retry flush
  const outboxStorageKey = currentUser?.id ? `chatsphere_outbox_${currentUser.id}` : null;

  const readOutbox = useCallback((): OfflineOutboxEntry[] => {
    if (outboxRef.current.length > 0) return outboxRef.current;
    if (typeof window === "undefined" || !outboxStorageKey) return [];
    try {
      const raw = localStorage.getItem(outboxStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        outboxRef.current = parsed;
        return parsed;
      }
      return [];
    } catch {
      return [];
    }
  }, [outboxStorageKey]);

  const writeOutbox = useCallback(
    (entries: OfflineOutboxEntry[]) => {
      outboxRef.current = entries;
      setOutboxCount(entries.length);
      if (typeof window === "undefined") return;
      if (currentUser?.id) {
        void saveOfflineOutbox(currentUser.id, entries);
      }
      if (!outboxStorageKey) return;
      try {
        if (entries.length === 0) {
          localStorage.removeItem(outboxStorageKey);
        } else {
          localStorage.setItem(outboxStorageKey, JSON.stringify(entries));
        }
      } catch {
        // Large offline media queues stay safely persisted inside IndexedDB even if localStorage is full
      }
    },
    [currentUser?.id, outboxStorageKey]
  );

  const postMessagePayload = useCallback(
    async (
      targetConvId: string,
      clientId: string,
      payload: OfflineOutboxEntry["payload"],
      replyTo?: MessageItem | null,
      emitOnSuccess = false
    ): Promise<"ok" | "retryable" | "fatal"> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return "retryable";
      }
      const hasMediaUpload = Boolean(payload.mediaUrl);
      const net = resolveNetworkProfile();
      try {
        const res = await postJsonWithProgress(
          `/api/conversations/${targetConvId}/messages`,
          { id: clientId, ...payload },
          {
            trackProgress: hasMediaUpload,
            timeoutMs: net.requestTimeoutMs,
            stallTimeoutMs: net.uploadStallTimeoutMs,
            onProgress: (pct) => {
              updateMessage(targetConvId, clientId, { uploadProgress: pct });
            },
          }
        );
        if (res.ok && res.data?.message) {
          writeOutbox(removeOutboxEntry(readOutbox(), clientId));
          updateMessage(targetConvId, clientId, {
            id: res.data.message.id,
            isOptimistic: false,
            uploadProgress: undefined,
            replyTo: res.data.message.replyTo || replyTo || undefined,
          });
          if (emitOnSuccess) {
            const conv = useChatStore
              .getState()
              .conversations.find((c) => c.id === targetConvId);
            const memberIds = conv?.members.map((m) => m.userId) || [];
            emitSendMessage(res.data.message, memberIds);
          }
          return "ok";
        }
        if (res.status === 401) {
          void fastLogout(currentUser?.id);
          return "fatal";
        }
        if (res.status >= 500 || res.status === 429) {
          if (hasMediaUpload) {
            updateMessage(targetConvId, clientId, { uploadProgress: undefined });
          }
          return "retryable";
        }
        writeOutbox(removeOutboxEntry(readOutbox(), clientId));
        removeMessage(targetConvId, clientId);
        const errMsg =
          (typeof res.data?.error === "string" && res.data.error) ||
          "Message could not be sent.";
        setSendError(errMsg);
        setTimeout(() => {
          setSendError((prev) => (prev === errMsg ? null : prev));
        }, 4500);
        return "fatal";
      } catch {
        if (hasMediaUpload) {
          updateMessage(targetConvId, clientId, { uploadProgress: undefined });
        }
        return "retryable";
      }
    },
    [currentUser?.id, emitSendMessage, readOutbox, removeMessage, updateMessage, writeOutbox]
  );

  const flushOutbox = useCallback(async () => {
    if (outboxFlushInFlightRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    const queue = readOutbox();
    setOutboxCount(queue.length);
    if (queue.length === 0) return;

    outboxFlushInFlightRef.current = true;
    let hadRetryableFailure = false;
    const blockedConvIds = new Set<string>();
    try {
      for (const entry of queue) {
        if (blockedConvIds.has(entry.conversationId)) continue;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          hadRetryableFailure = true;
          break;
        }
        const outcome = await postMessagePayload(
          entry.conversationId,
          entry.clientId,
          entry.payload,
          undefined,
          true
        );
        if (outcome === "retryable") {
          hadRetryableFailure = true;
          blockedConvIds.add(entry.conversationId);
        }
      }
      if (hadRetryableFailure) {
        outboxRetryAttemptRef.current = Math.min(outboxRetryAttemptRef.current + 1, 5);
      } else if (outboxRef.current.length === 0) {
        outboxRetryAttemptRef.current = 0;
      }
    } finally {
      outboxFlushInFlightRef.current = false;
    }
  }, [postMessagePayload, readOutbox]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let mounted = true;
    setIsBrowserOnline(navigator.onLine);

    const hydrateAndRenderOutbox = (pending: OfflineOutboxEntry[]) => {
      setOutboxCount(pending.length);
      if (!currentUser?.id || pending.length === 0) return;
      const currentMessagesMap = useChatStore.getState().messages;
      for (const entry of pending) {
        const convMsgs = currentMessagesMap[entry.conversationId] || [];
        if (!convMsgs.some((m) => m.id === entry.clientId)) {
          addMessage(entry.conversationId, {
            id: entry.clientId,
            conversationId: entry.conversationId,
            senderId: currentUser.id,
            content: entry.payload.content || null,
            type: (entry.payload.type as any) || "TEXT",
            replyToId: entry.payload.replyToId || null,
            mediaUrl: entry.payload.mediaUrl || null,
            fileName: entry.payload.fileName || null,
            fileSize: entry.payload.fileSize || null,
            voiceDuration: entry.payload.voiceDuration || null,
            voiceWaveform: entry.payload.voiceWaveform || null,
            isPinned: false,
            isStarred: false,
            isForwarded: Boolean(entry.payload.isForwarded),
            isOptimistic: true,
            createdAt: entry.createdAt,
            updatedAt: entry.createdAt,
            sender: currentUser,
            reactions: [],
            status: "SENT" as any,
          });
        }
      }
      if (navigator.onLine) {
        void flushOutbox();
      }
    };

    if (currentUser?.id) {
      hydrateAndRenderOutbox(readOutbox());
      void loadOfflineOutbox(currentUser.id).then((idbEntries) => {
        if (!mounted || !idbEntries || idbEntries.length === 0) return;
        let merged = readOutbox();
        for (const entry of idbEntries) {
          merged = enqueueOutboxEntry(merged, entry, 200);
        }
        outboxRef.current = merged;
        hydrateAndRenderOutbox(merged);
      });
    }

    const handleNetworkRestored = () => {
      const recoveredFromOffline = wasOfflineRef.current;
      wasOfflineRef.current = false;
      setIsBrowserOnline(true);
      if (outboxRef.current.length > 0) {
        void flushOutbox();
      }
      if (recoveredFromOffline) {
        void loadConversations();
      }
    };
    const handleSocketReconnect = () => {
      if (outboxRef.current.length > 0) {
        void flushOutbox();
      }
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setIsBrowserOnline(true);
        void loadConversations();
      }
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsBrowserOnline(false);
    };
    if (!navigator.onLine) {
      wasOfflineRef.current = true;
    }
    window.addEventListener("online", handleNetworkRestored);
    window.addEventListener("offline", handleOffline);
    socket?.on("connect", handleSocketReconnect);

    return () => {
      mounted = false;
      window.removeEventListener("online", handleNetworkRestored);
      window.removeEventListener("offline", handleOffline);
      socket?.off("connect", handleSocketReconnect);
    };
  }, [addMessage, currentUser, flushOutbox, loadConversations, readOutbox, socket]);

  // Persist any in-flight slow sends before tab hide/close so no message is lost mid-request
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handlePageHide = () => {
      if (inFlightSendsRef.current.size === 0) return;
      let merged = readOutbox();
      for (const entry of inFlightSendsRef.current.values()) {
        merged = enqueueOutboxEntry(merged, entry, 200);
      }
      writeOutbox(merged);
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
  }, [readOutbox, writeOutbox]);

  // Auto-flush queued outbox sends with capped exponential backoff so slow cellular never hammers the server
  useEffect(() => {
    if (outboxCount === 0 || !isBrowserOnline || typeof window === "undefined") return;
    let cancelled = false;
    let timer: number | null = null;

    const scheduleRetry = () => {
      if (cancelled || outboxRef.current.length === 0) return;
      const delay = computeRetryDelayMs(outboxRetryAttemptRef.current, 2000, 30000);
      timer = window.setTimeout(async () => {
        if (cancelled) return;
        if (navigator.onLine && outboxRef.current.length > 0) {
          await flushOutbox();
        }
        scheduleRetry();
      }, delay);
    };

    const retryNow = () => {
      outboxRetryAttemptRef.current = 0;
      if (timer !== null) window.clearTimeout(timer);
      if (navigator.onLine && outboxRef.current.length > 0) {
        void flushOutbox().then(scheduleRetry);
      }
    };

    window.addEventListener("focus", retryNow);
    document.addEventListener("visibilitychange", retryNow);
    scheduleRetry();
    return () => {
      cancelled = true;
      window.removeEventListener("focus", retryNow);
      document.removeEventListener("visibilitychange", retryNow);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [outboxCount, isBrowserOnline, flushOutbox]);

  // 3. Shared message sender (used by ChatInput, CallModal call logs, Forward, and Outbox retry)
  const sendMessageToConversation = useCallback(
    (
      targetConvId: string,
      payload: {
        content?: string;
        type?: any;
        replyToId?: string | null;
        replyTo?: MessageItem | null;
        mediaUrl?: string | null;
        fileName?: string | null;
        fileSize?: number | null;
        voiceDuration?: number | null;
        voiceWaveform?: string | null;
        isForwarded?: boolean;
      }
    ) => {
      if (!targetConvId || !currentUser) return;

      const latestState = useChatStore.getState();
      const targetConv = latestState.conversations.find((c) => c.id === targetConvId);
      const memberIds = targetConv?.members.map((m) => m.userId) || [];

      const nowIso = new Date().toISOString();
      const instantId = createMessageId();
      const instantMessage: MessageItem = {
        id: instantId,
        conversationId: targetConvId,
        senderId: currentUser.id,
        content: payload.content || null,
        type: payload.type || "TEXT",
        replyToId: payload.replyToId || null,
        replyTo: payload.replyTo || undefined,
        mediaUrl: payload.mediaUrl || null,
        fileName: payload.fileName || null,
        fileSize: payload.fileSize || null,
        voiceDuration: payload.voiceDuration || null,
        voiceWaveform: payload.voiceWaveform || null,
        isPinned: false,
        isStarred: false,
        isForwarded: Boolean(payload.isForwarded),
        isOptimistic: true,
        ...(payload.mediaUrl ? { uploadProgress: 2 } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
        sender: currentUser,
        reactions: [],
        status: "SENT" as any,
      };

      // 1. Instantly render on screen & play sent chime (0ms latency!)
      addMessage(targetConvId, instantMessage);
      if (payload.type !== "CALL") {
        sounds.playSent();
      }

      // 2. Push to WebSocket room immediately when online + connected (<15ms!)
      const socketConnectedNow = Boolean((getSocket() || socket)?.connected);
      if (socketConnectedNow && (typeof navigator === "undefined" || navigator.onLine)) {
        emitSendMessage(instantMessage, memberIds);
      }

      // 3. Persist to DB cleanly, queuing in offline outbox on network failure for auto-retry
      const bodyPayload: OfflineOutboxEntry["payload"] = {
        content: payload.content,
        type: payload.type,
        replyToId: payload.replyToId,
        mediaUrl: payload.mediaUrl,
        fileName: payload.fileName,
        fileSize: payload.fileSize,
        voiceDuration: payload.voiceDuration,
        voiceWaveform: payload.voiceWaveform,
        isForwarded: Boolean(payload.isForwarded),
      };

      const outboxEntry: OfflineOutboxEntry = {
        clientId: instantId,
        conversationId: targetConvId,
        payload: bodyPayload,
        createdAt: nowIso,
      };
      const enqueueForRetry = () => {
        outboxRetryAttemptRef.current = 0;
        writeOutbox(enqueueOutboxEntry(readOutbox(), outboxEntry));
      };

      const runPersist = async () => {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          enqueueForRetry();
          return;
        }
        inFlightSendsRef.current.set(instantId, outboxEntry);
        try {
          const outcome = await postMessagePayload(
            targetConvId,
            instantId,
            bodyPayload,
            payload.replyTo,
            !socketConnectedNow
          );
          if (outcome === "retryable") {
            enqueueForRetry();
          }
        } finally {
          inFlightSendsRef.current.delete(instantId);
        }
      };
      void runPersist();
    },
    [currentUser, addMessage, emitSendMessage, isSocketConnected, postMessagePayload, readOutbox, socket, writeOutbox]
  );

  const handleSendMessage = useCallback(
    (payload: {
      content?: string;
      type?: any;
      replyToId?: string | null;
      replyTo?: MessageItem | null;
      mediaUrl?: string | null;
      fileName?: string | null;
      fileSize?: number | null;
      voiceDuration?: number | null;
      voiceWaveform?: string | null;
      isForwarded?: boolean;
    }) => {
      const convId = useChatStore.getState().activeConversationId;
      if (!convId) return;
      sendMessageToConversation(convId, payload);
    },
    [sendMessageToConversation]
  );

  // Load older message history cleanly via cursor pagination
  const handleLoadMoreMessages = useCallback(async () => {
    const convId = useChatStore.getState().activeConversationId;
    if (!convId || isLoadingMoreMessages) return;
    const cursor = useChatStore.getState().messageCursors[convId];
    if (!cursor) return;

    setIsLoadingMoreMessages(true);
    try {
      const res = await fetch(
        `/api/conversations/${convId}/messages?limit=40&cursor=${encodeURIComponent(cursor)}`
      );
      if (res.ok) {
        const data = await res.json();
        syncMessages(convId, data.messages || [], data.nextCursor ?? null, true);
      }
    } catch (err) {
      console.error("Failed to load older messages:", err);
    } finally {
      setIsLoadingMoreMessages(false);
    }
  }, [isLoadingMoreMessages, syncMessages]);

  // Search messages inside the active conversation via DB + local match
  useEffect(() => {
    const q = chatSearchQuery.trim();
    if (!activeConversationId || !q) {
      setSearchResults(null);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/conversations/${activeConversationId}/messages?limit=50&q=${encodeURIComponent(q)}`
        );
        if (res.ok && active) {
          const data = await res.json();
          setSearchResults(data.messages || []);
        }
      } catch {}
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeConversationId, chatSearchQuery]);

  // 4. Reactions
  const handleReact = useCallback(
    async (messageId: string, emoji: string) => {
      const convId = useChatStore.getState().activeConversationId;
      if (!convId || !currentUser?.id) return;

      try {
        const res = await fetch(`/api/messages/${messageId}/reactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emoji }),
        });

        if (res.ok) {
          const data = await res.json();
          emitReaction({
            conversationId: convId,
            messageId,
            emoji,
            action: data.action,
            reaction: data.reaction,
            userId: currentUser.id,
          });
        }
      } catch (err) {
        console.error("Reaction error:", err);
      }
    },
    [currentUser?.id, emitReaction]
  );

  // 5. Pin / Unpin
  const handlePin = useCallback(
    async (messageId: string) => {
      if (!useChatStore.getState().activeConversationId) return;
      try {
        const res = await fetch(`/api/messages/${messageId}/pin`, { method: "POST" });
        if (res.ok) {
          loadConversations();
        }
      } catch (err) {
        console.error("Pin error:", err);
      }
    },
    [loadConversations]
  );

  const handleUnpin = useCallback(
    async (messageId: string) => {
      if (!useChatStore.getState().activeConversationId) return;
      try {
        const res = await fetch(`/api/messages/${messageId}/pin`, { method: "DELETE" });
        if (res.ok) {
          loadConversations();
        }
      } catch (err) {
        console.error("Unpin error:", err);
      }
    },
    [loadConversations]
  );

  // 6. Star
  const handleStar = useCallback(
    async (messageId: string) => {
      try {
        const res = await fetch(`/api/messages/${messageId}/star`, { method: "POST" });
        if (res.ok) {
          const data = await res.json();
          const convId = useChatStore.getState().activeConversationId;
          if (convId) {
            updateMessage(convId, messageId, { isStarred: data.isStarred });
          }
        }
      } catch (err) {
        console.error("Star error:", err);
      }
    },
    [updateMessage]
  );

  // 7. Edit message
  const handleEdit = useCallback(
    async (message: MessageItem) => {
      const newContent = prompt("Edit message:", message.content || "");
      if (!newContent || newContent === message.content) return;

      try {
        const res = await fetch(`/api/messages/${message.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: newContent }),
        });

        if (res.ok) {
          const data = await res.json();
          const convId = useChatStore.getState().activeConversationId;
          if (convId) {
            updateMessage(convId, message.id, {
              content: data.message.content,
              editedAt: data.message.editedAt,
            });
            emitMessageEdit(
              convId,
              message.id,
              data.message.content,
              data.message.editedAt
            );
          }
        }
      } catch (err) {
        console.error("Edit error:", err);
      }
    },
    [updateMessage, emitMessageEdit]
  );

  useEffect(() => {
    setSelectedMessageIds(new Set());
  }, [activeConversationId]);

  // 8. Delete message
  const handleDelete = useCallback(
    async (messageId: string, everyone: boolean) => {
      try {
        const res = await fetch(`/api/messages/${messageId}?everyone=${everyone}`, {
          method: "DELETE",
        });

        if (res.ok) {
          const convId = useChatStore.getState().activeConversationId;
          if (convId) {
            if (everyone) {
              updateMessage(convId, messageId, {
                content: "This message was deleted",
                deletedAt: new Date().toISOString(),
                mediaUrl: null,
                fileName: null,
              });
              emitMessageDelete(convId, messageId, true);
            } else {
              removeMessage(convId, messageId);
            }
          }
        }
      } catch (err) {
        console.error("Delete error:", err);
      }
    },
    [updateMessage, emitMessageDelete, removeMessage]
  );

  const handleReplyMessage = useCallback((msg: MessageItem) => {
    setReplyingTo(msg);
  }, [setReplyingTo]);

  const handleToggleSelectMessage = useCallback((msgId: string) => {
    setSelectedMessageIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  }, []);

  const handleForwardMessage = useCallback((msg: MessageItem) => {
    setForwardModalMessages([msg]);
    setForwardTargetIds(new Set());
    setForwardSearch("");
  }, []);

  // 9. Create 1-to-1 conversation
  const handleCreateDirectChat = async (recipientId: string) => {
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientId, isGroup: false }),
      });

      if (res.ok) {
        const data = await res.json();
        upsertConversation(data.conversation);
        setActiveConversationId(data.conversation.id);
        setCurrentTab("chats");
      }
    } catch (err) {
      console.error("Failed to create chat:", err);
    }
  };

  // 10. Create Group
  const handleCreateGroupChat = async (payload: {
    name: string;
    description?: string;
    memberIds: string[];
    isPublic: boolean;
  }) => {
    try {
      const res = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, isGroup: true }),
      });

      if (res.ok) {
        const data = await res.json();
        upsertConversation(data.conversation);
        setActiveConversationId(data.conversation.id);
        setCurrentTab("chats");
      }
    } catch (err) {
      console.error("Failed to create group:", err);
    }
  };

  // 11. Call trigger
  const handleInitiateCall = (callType: "audio" | "video") => {
    const activeConv = conversations.find((c) => c.id === activeConversationId);
    if (!activeConv || activeConv.isGroup) return;

    const otherMember = activeConv.members.find((m) => m.userId !== currentUser.id);
    if (otherMember) {
      emitCall(otherMember.userId, callType, activeConv.id, otherMember.user);
    }
  };

  const { isMobileViewport } = useAdaptiveGlass();
  const mobileViewport = useMobileViewport();
  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const [closingConversation, setClosingConversation] = useState<typeof activeConversation | null>(null);

  // Retain the closing conversation synchronously across Frame 0 so Back slides out without unmounting or flashing empty.
  if (activeConversation && closingConversation?.id !== activeConversation.id) {
    setClosingConversation(activeConversation);
  }

  useEffect(() => {
    if (activeConversation || !closingConversation) return;
    if (
      typeof window !== "undefined" &&
      window.innerWidth < 768 &&
      !prefersReducedMotion()
    ) {
      const timer = window.setTimeout(() => {
        setClosingConversation(null);
      }, 280);
      return () => window.clearTimeout(timer);
    }
    setClosingConversation(null);
  }, [activeConversation, closingConversation]);

  const displayConversation = activeConversation || closingConversation;
  const hasLoadedDisplayMessages = Boolean(
    displayConversation?.id && messages[displayConversation.id] !== undefined
  );
  const displayMessages =
    (displayConversation?.id && messages[displayConversation.id]) || [];
  const infoPresence = useAnimatedPresence(
    Boolean(displayConversation && infoPanelOpen),
    220
  );
  const lastForwardRef = React.useRef<MessageItem[] | null>(null);
  if (forwardModalMessages && forwardModalMessages.length > 0) {
    lastForwardRef.current = forwardModalMessages;
  }
  const forwardPresence = useAnimatedPresence(
    Boolean(forwardModalMessages && forwardModalMessages.length > 0),
    190
  );
  const displayedForwardMessages =
    forwardModalMessages && forwardModalMessages.length > 0
      ? forwardModalMessages
      : lastForwardRef.current;
  useEffect(() => {
    if (!forwardPresence.mounted) {
      lastForwardRef.current = null;
      setIsSharePicker(false);
    }
  }, [forwardPresence.mounted]);

  if (gate.unavailable) {
    return (
      <SurfaceCard className="m-6 p-6 rounded-[28px] max-w-md mx-auto space-y-3 text-sm">
        <p className="font-medium">
          Device privacy settings unavailable. Allow local storage and reload to view chats.
        </p>
        <AdaptiveGlassButton
          type="button"
          size="sm"
          material="tinted"
          onClick={() => location.reload()}
          className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
        >
          Reload
        </AdaptiveGlassButton>
      </SurfaceCard>
    );
  }
  const unreadTotal = conversations.filter(c=>!gate.ids.includes(c.id)).reduce((acc, c) => acc + (c.unreadCount || 0), 0);

  return (
    <div
      style={
        mobileViewport.height
          ? {
              height: `${mobileViewport.height}px`,
              top: `${mobileViewport.offsetTop}px`,
              bottom: "auto",
            }
          : undefined
      }
      className="fixed inset-0 isolate flex w-full overflow-clip bg-transparent text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200 select-none cs-app-enter"
    >
      <div className="liquid-backdrop" data-glass-skip="" aria-hidden="true" />
      {/* 1-Tap Device Notification Prompt (when inside a chat on mobile or desktop) */}
      {showNotifPrompt && !liveNotification && activeConversationId && (
        <SurfaceCard
          variant="elevated"
          className="!fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5 right-3 left-3 sm:left-auto sm:w-80 z-50 !rounded-2xl p-3 h-auto flex items-center gap-2.5 shadow-lg"
        >
          <div className="size-9 rounded-full bg-[#F1DFFD] dark:bg-[#430281]/75 text-[#7C02C0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
            <Bell className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              Enable device alerts
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Get notifications outside the app
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await requestAndEnableDeviceNotifications();
              setShowNotifPrompt(false);
            }}
            className="min-h-[32px] px-3 py-1 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-xs font-semibold shrink-0 cursor-pointer transition-colors"
          >
            Allow
          </button>
          <button
            type="button"
            aria-label="Dismiss notification prompt"
            onClick={() => {
              localStorage.setItem("chatsphere_notif_prompt_dismissed", "1");
              setShowNotifPrompt(false);
            }}
            className="size-7 flex items-center justify-center rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10 text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </SurfaceCard>
      )}

      {/* WhatsApp-Style Crisp Live In-App Banner (z-60 above headers, opaque-frosted mobile pill) */}
      {liveNotification && !gate.ids.includes(liveNotification.conversationId) && (
        <SurfaceCard
          variant="elevated"
          role="status"
          className="!fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[420px] z-[60] !rounded-2xl px-3 py-2.5 h-auto max-h-20 flex items-center justify-between gap-2.5 shadow-xl cursor-pointer animate-in slide-in-from-top-4 duration-200"
          onClick={() => {
            setActiveConversationId(liveNotification.conversationId);
            setCurrentTab("chats");
            setLiveNotification(null);
          }}
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="relative shrink-0">
              <div className="size-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 ring-2 ring-[#9102E0]/60">
                <AvatarImage
                  src={liveNotification.sender?.image}
                  alt={liveNotification.sender?.name || "User"}
                  fallbackName={liveNotification.sender?.name || liveNotification.sender?.username || "User"}
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full bg-[#9102E0] ring-2 ring-white dark:ring-[#171024]" />
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <span className="text-xs font-bold text-slate-950 dark:text-white truncate">
                  {liveNotification.sender?.name || liveNotification.sender?.username || "Chat"}
                </span>
                <span className="text-[10px] text-[#7C02C0] dark:text-[#BC25FA] font-semibold shrink-0">
                  Now
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                {liveNotification.content || (liveNotification.type === "IMAGE" ? "Photo" : "Attachment")}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={(e) => {
              e.stopPropagation();
              setLiveNotification(null);
            }}
            className="size-8 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/10 rounded-full transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </SurfaceCard>
      )}

      {/* 1. Primary Left Navigation Bar */}
      <SidebarNav
        currentTab={currentTab}
        onTabChange={(tab) => {
          setCurrentTab(tab);
          if (tab !== "chats") {
            setInfoPanelOpen(false);
          }
        }}
        unreadTotal={unreadTotal}
        isChatOpen={(currentTab === "chats" || currentTab === "groups") && Boolean(activeConversationId)}
        fallbackUser={currentUser}
      />

      {/* 2. Middle Views based on tab */}
      {currentTab === "settings" ? (
        <div key="tab-settings" className="flex-1 h-full min-w-0 cs-view-enter">
          <SettingsView privateChats={()=>gate.ask("")} fallbackUser={currentUser} />
        </div>
      ) : currentTab === "contacts" ? (
        <div key="tab-contacts" className="flex-1 h-full min-w-0 cs-view-enter">
          <ContactsView onStartChat={handleCreateDirectChat} />
        </div>
      ) : currentTab === "admin" ? (
        <div key="tab-admin" className="flex-1 h-full min-w-0 cs-view-enter">
          <AdminView />
        </div>
      ) : (
        <div
          key="tab-conversations"
          className="relative flex-1 flex h-full min-h-0 min-w-0 overflow-hidden cs-view-enter"
        >
          {/* Conversation List (keep GPU layer intact without visibility teardown; single transform fast-path for flicker-free Android slides) */}
          <div
            inert={isMobileViewport && Boolean(activeConversationId)}
            aria-hidden={isMobileViewport && Boolean(activeConversationId)}
            className={`max-md:absolute max-md:inset-0 max-md:z-10 max-md:w-full max-md:will-change-transform max-md:[backface-visibility:hidden] max-md:transition-transform max-md:duration-[220ms] max-md:ease-[cubic-bezier(0.22,1,0.36,1)] md:transition-none md:[transform:none] ${
              activeConversationId
                ? "max-md:[transform:translate3d(-24%,0,0)] max-md:pointer-events-none"
                : "max-md:[transform:translate3d(0,0,0)] max-md:pointer-events-auto"
            } flex md:static md:w-auto h-full shrink-0`}
          >
            <ConversationList hiddenIds={gate.ids} hideChat={gate.ask}
              onBroadcast={(id,content)=>sendMessageToConversation(id,{content,type:'TEXT'})}
              isLoading={isInitialConversationsLoading}
              onSelectConversation={(id) => setActiveConversationId(id)}
              onOpenNewChatModal={() => {
                setNewChatModalTab("direct");
                setIsNewChatModalOpen(true);
              }}
              onOpenIncognitoModal={() => {
                setNewChatModalTab("incognito");
                setIsNewChatModalOpen(true);
              }}
              onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
            />
            <div
              aria-hidden="true"
              className={`md:hidden pointer-events-none absolute inset-0 z-30 bg-[#0E0916]/16 dark:bg-black/45 transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                activeConversationId ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>

          {/* Chat Window Panel (single transform hardware slide without visibility teardown or toggled shadow bounds) */}
          <main
            inert={isMobileViewport && !activeConversationId && !closingConversation}
            aria-hidden={isMobileViewport && !activeConversationId && !closingConversation}
            onDragEnter={handleChatDragEnter}
            onDragOver={handleChatDragOver}
            onDragLeave={handleChatDragLeave}
            onDrop={handleChatDrop}
            className={`max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-full max-md:will-change-transform max-md:[backface-visibility:hidden] max-md:transition-transform max-md:duration-[220ms] max-md:ease-[cubic-bezier(0.22,1,0.36,1)] md:transition-none md:[transform:none] ${
              activeConversationId
                ? "max-md:[transform:translate3d(0,0,0)] max-md:pointer-events-auto"
                : "max-md:[transform:translate3d(100%,0,0)] max-md:pointer-events-none"
            } flex flex-1 flex-col h-full min-h-0 overflow-clip bg-[#F5F6F9] dark:bg-[#0E0916] md:bg-transparent md:dark:bg-transparent md:static max-md:border-l max-md:border-black/[0.06] dark:max-md:border-white/[0.08] md:border-l-0 min-w-0 relative`}
          >
            <DropzoneOverlay visible={isDragOver} accent="indigo" />
            {displayConversation ? (
              <div
                key={displayConversation.id}
                className={`flex-1 flex flex-col min-h-0 min-w-0 ${
                  activeConversation ? "md:cs-thread-enter" : ""
                }`}
              >
                <ChatHeader
                  conversation={displayConversation}
                  onBackMobile={handleBackMobile}
                  onInitiateCall={handleInitiateCall}
                  searchQuery={chatSearchQuery}
                  onSearchQueryChange={setChatSearchQuery}
                />

                {(!isBrowserOnline || outboxCount > 0) && (
                  <div
                    role="status"
                    className={`px-3 py-1.5 text-xs font-medium flex items-center justify-between gap-2 border-b shrink-0 ${
                      !isBrowserOnline
                        ? "bg-[#F5F6F9] dark:bg-[#2E0260]/60 border-[#D0D2DC] dark:border-[#6002A1]/60 text-[#240251] dark:text-[#FAFAFB]"
                        : "bg-[#F3E6FE] dark:bg-[#2E0260]/45 border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB]"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <WifiOff className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {!isBrowserOnline
                          ? `Offline — ${outboxCount > 0 ? `${outboxCount} message${outboxCount > 1 ? "s" : ""} queued to send automatically` : "messages will queue until back online"}`
                          : `Sending ${outboxCount} queued message${outboxCount > 1 ? "s" : ""}...`}
                      </span>
                    </span>
                    {isBrowserOnline && outboxCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void flushOutbox()}
                        className="px-2.5 py-0.5 rounded-full bg-[#9102E0]/15 hover:bg-[#9102E0]/25 text-[#7C02C0] dark:text-[#BC25FA] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry now</span>
                      </button>
                    )}
                  </div>
                )}

                {sendError && (
                  <div
                    role="alert"
                    className="px-3 py-2 text-xs font-medium flex items-center justify-between gap-2 bg-rose-50 dark:bg-rose-950/60 border-b border-rose-500/30 text-rose-700 dark:text-rose-200 shrink-0"
                  >
                    <span className="truncate">{sendError}</span>
                    <button
                      type="button"
                      onClick={() => setSendError(null)}
                      className="p-0.5 rounded-full hover:bg-rose-500/15 shrink-0"
                      aria-label="Dismiss error"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <MessageList
                  conversationId={displayConversation.id}
                  messages={searchResults !== null ? searchResults : displayMessages}
                  isLoading={isLoadingActiveMessages || (Boolean(activeConversation) && !hasLoadedDisplayMessages)}
                  isLoadingMore={isLoadingMoreMessages}
                  hasMore={Boolean(searchResults === null && hasMoreMessages[displayConversation.id])}
                  onLoadMore={handleLoadMoreMessages}
                  currentUser={currentUser}
                  isGroup={displayConversation.isGroup}
                  typingNames={Array.from(typingUsers[displayConversation.id] || [])}
                  recordingNames={Array.from(recordingUsers[displayConversation.id] || [])}
                  onReply={handleReplyMessage}
                  onReact={handleReact}
                  onPin={handlePin}
                  onStar={handleStar}
                  onEdit={handleEdit}
                  onDelete={handleDelete}
                  selectedMessageIds={selectedMessageIds}
                  onToggleSelect={handleToggleSelectMessage}
                  onForward={handleForwardMessage}
                />

                {selectedMessageIds.size > 0 ? (
                  <div className="glass-panel px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0 z-20 cs-sheet-up">
                    <div className="flex items-center gap-2.5">
                      <AdaptiveGlassButton
                        size="sm"
                        material="tinted"
                        aria-label="Clear selected messages"
                        onClick={() => setSelectedMessageIds(new Set())}
                        className="size-8 !px-0"
                      >
                        <X className="w-4 h-4" />
                      </AdaptiveGlassButton>
                      <span className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                        {selectedMessageIds.size} selected
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <AdaptiveGlassButton
                        size="sm"
                        material="tinted"
                        onClick={() => {
                          const selected = displayMessages.filter((m) => selectedMessageIds.has(m.id));
                          const text = selected
                            .map((m) => m.content || "")
                            .filter(Boolean)
                            .join("\n");
                          if (text) {
                            navigator.clipboard?.writeText(text).catch(() => {});
                          }
                          setSelectedMessageIds(new Set());
                        }}
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </AdaptiveGlassButton>

                      <AdaptiveGlassButton
                        size="sm"
                        material="tinted"
                        onClick={() => {
                          const ids = Array.from(selectedMessageIds);
                          setSelectedMessageIds(new Set());
                          for (const id of ids) {
                            void handleDelete(id, false);
                          }
                        }}
                        className="bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/25"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </AdaptiveGlassButton>

                      <AdaptiveGlassButton
                        size="sm"
                        material="tinted"
                        onClick={() => {
                          const selected = displayMessages.filter(
                            (m) =>
                              selectedMessageIds.has(m.id) &&
                              !m.deletedAt &&
                              m.type !== "CALL" &&
                              m.type !== "SYSTEM"
                          );
                          if (selected.length === 0) return;
                          setForwardModalMessages(selected);
                          setForwardTargetIds(new Set());
                          setForwardSearch("");
                        }}
                        className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                      >
                        <Forward className="w-3.5 h-3.5" />
                        <span>Forward</span>
                      </AdaptiveGlassButton>
                    </div>
                  </div>
                ) : !displayConversation.isGroup &&
                  (() => {
                    const otherMember = displayConversation.members.find(
                      (m) => m.userId !== currentUser.id
                    );
                    return Boolean(otherMember && blockedUserIds.has(otherMember.userId));
                  })() ? (
                  <div className="px-4 py-3 border-t border-[#E3E5EB] dark:border-white/[0.08] bg-[#F5F6F9]/95 dark:bg-[#0E0916]/95 md:backdrop-blur-md flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      You blocked this contact. Unblock them to send messages or calls.
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        const otherMember = displayConversation.members.find(
                          (m) => m.userId !== currentUser.id
                        );
                        if (!otherMember) return;
                        try {
                          const res = await fetch(
                            `/api/blocks?targetUserId=${encodeURIComponent(otherMember.userId)}`,
                            { method: "DELETE" }
                          );
                          if (res.ok) {
                            removeBlockedUser(otherMember.userId);
                            void loadConversations();
                          }
                        } catch {}
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Unblock
                    </button>
                  </div>
                ) : (
                <ChatInput
                  key={displayConversation.id}
                  userId={currentUser.id}
                  conversationId={displayConversation.id}
                  onSendMessage={handleSendMessage}
                  onStartTyping={() =>
                    startTyping(
                      displayConversation.id,
                      displayConversation.members.map((m) => m.userId)
                    )
                  }
                  onStopTyping={() =>
                    stopTyping(
                      displayConversation.id,
                      displayConversation.members.map((m) => m.userId)
                    )
                  }
                  onRecordingChange={(recording) => {
                    const memberIds = displayConversation.members.map((m) => m.userId);
                    if (recording) {
                      startTyping(displayConversation.id, memberIds, "recording");
                    } else {
                      stopTyping(displayConversation.id, memberIds, "recording");
                    }
                  }}
                  droppedBatch={droppedBatch}
                  isDroppingFiles={isDroppingFiles}
                  dropProgress={dropProgress}
                />
                )}
              </div>
            ) : (
              <div key="empty-chat" className="hidden md:flex relative isolate flex-1 flex-col items-center justify-center text-center p-6 overflow-hidden cs-view-enter">
                <div className="liquid-backdrop" aria-hidden="true" />
                <AdaptiveGlassCard
                  live
                  tint={0.16}
                  blur={0}
                  className="relative z-10 w-full max-w-sm rounded-3xl p-7 flex flex-col items-center text-center"
                >
                  <img
                    src="/icons/logo.png"
                    alt="ChatSphere"
                    className="size-16 object-contain mb-4 !outline-none"
                  />
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">Select a conversation</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 max-w-sm">
                    Choose a chat from the sidebar or click the plus button to start a new direct message or group channel.
                  </p>
                  <AdaptiveGlassButton
                    material="tinted"
                    size="md"
                    onClick={() => {
                      setNewChatModalTab("direct");
                      setIsNewChatModalOpen(true);
                    }}
                    className="mt-5 px-5 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                    icon={<Sparkles className="w-4 h-4" />}
                    iconPosition="start"
                  >
                    Start a New Chat
                  </AdaptiveGlassButton>
                </AdaptiveGlassCard>
              </div>
            )}
          </main>

          {/* 3. Profile / Contact Info Panel (glides in from right and back out on close) */}
          {infoPresence.mounted && displayConversation && (
            <div
              onClick={() => setInfoPanelOpen(false)}
              className={`fixed inset-0 z-40 flex justify-end lg:static lg:inset-auto lg:z-auto lg:h-full transition-[background-color,opacity] duration-200 ${
                infoPresence.phase === "entered"
                  ? "bg-black/25 dark:bg-black/45 lg:bg-transparent opacity-100"
                  : "bg-black/0 opacity-0 pointer-events-none"
              }`}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className={`h-full w-full lg:w-auto transform-gpu transition-[translate,opacity] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  infoPresence.phase === "entered"
                    ? "translate-x-0 opacity-100"
                    : "translate-x-full opacity-0"
                }`}
              >
                <InfoPanel
                  conversation={displayConversation}
                  messages={displayMessages}
                  onClose={() => setInfoPanelOpen(false)}
                  onUnpin={handleUnpin}
                  onLeaveGroup={() => {
                    fetch(`/api/conversations/${displayConversation.id}`, { method: "DELETE" }).then(() => {
                      setActiveConversationId(null);
                      loadConversations();
                    });
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Forward Messages Modal */}
      {forwardPresence.mounted && displayedForwardMessages && displayedForwardMessages.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Forward messages"
          className={`fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 transition-opacity duration-190 ${
            forwardPresence.phase === "entered" ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}
          onClick={() => setForwardModalMessages(null)}
        >
          <SurfaceCard
            variant="elevated"
            className={`w-full sm:max-w-md rounded-t-3xl rounded-b-none sm:rounded-[28px] overflow-hidden flex flex-col max-h-[82dvh] transform-gpu transition-[translate,scale,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              forwardPresence.phase === "entered"
                ? "translate-y-0 sm:scale-100 opacity-100"
                : "translate-y-6 sm:translate-y-2 sm:scale-95 opacity-0"
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isSharePicker
                    ? `Share ${displayedForwardMessages.length > 1 ? `${displayedForwardMessages.length} items` : "to chat"}`
                    : `Forward ${displayedForwardMessages.length > 1 ? `${displayedForwardMessages.length} messages` : "message"}`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSharePicker ? "Choose chats to send to" : "Choose chats to forward to"}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close forward modal"
                onClick={() => setForwardModalMessages(null)}
                className="size-8 rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-black/[0.06] dark:border-white/[0.08]">
              <div className="flex items-center gap-2 rounded-full bg-white/75 dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.12] px-3 py-1.5">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={forwardSearch}
                  onChange={(e) => setForwardSearch(e.target.value)}
                  placeholder="Search chats..."
                  className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {conversations.filter(c=>!gate.ids.includes(c.id))
                .filter((c) => {
                  const q = forwardSearch.trim().toLowerCase();
                  if (!q) return true;
                  if (c.isGroup) return (c.name || "").toLowerCase().includes(q);
                  const other = c.members.find((m) => m.userId !== currentUser?.id)?.user;
                  return (
                    (other?.name || "").toLowerCase().includes(q) ||
                    (other?.username || "").toLowerCase().includes(q)
                  );
                })
                .map((c) => {
                  const other = c.members.find((m) => m.userId !== currentUser?.id)?.user;
                  const label = c.isGroup ? c.name || "Group Chat" : other?.name || other?.username || "Direct Chat";
                  const avatar = c.isGroup
                    ? c.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${c.id}`
                    : other?.image || `https://api.dicebear.com/7.x/initials/svg?seed=${other?.name || "U"}`;
                  const checked = forwardTargetIds.has(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setForwardTargetIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(c.id)) next.delete(c.id);
                          else next.add(c.id);
                          return next;
                        });
                      }}
                      className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        checked ? "bg-[#9102E0]/12 dark:bg-[#9102E0]/20" : "hover:bg-slate-100 dark:hover:bg-white/5"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="size-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0 flex items-center justify-center">
                          {c.isGroup && !c.avatar ? (
                            <Users className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />
                          ) : (
                            <AvatarImage src={avatar} alt={label} className="w-full h-full object-cover" />
                          )}
                        </div>
                        <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {label}
                        </span>
                      </div>
                      <span
                        className={`size-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          checked
                            ? "bg-[#9102E0] border-[#9102E0] text-[#FAFAFB]"
                            : "border-slate-300 dark:border-slate-600"
                        }`}
                      >
                        {checked && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
            </div>

            <div className="p-3 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setForwardModalMessages(null)}
                className="px-4 py-2 rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={forwardTargetIds.size === 0}
                onClick={() => {
                  const targets = Array.from(forwardTargetIds);
                  const msgs = displayedForwardMessages;
                  const fromShare = isSharePicker;
                  setForwardModalMessages(null);
                  setIsSharePicker(false);
                  setSelectedMessageIds(new Set());
                  for (const convId of targets) {
                    for (const msg of msgs) {
                      sendMessageToConversation(convId, {
                        type: msg.type,
                        content: msg.content || undefined,
                        mediaUrl: msg.mediaUrl,
                        fileName: msg.fileName,
                        fileSize: msg.fileSize,
                        voiceDuration: msg.voiceDuration,
                        voiceWaveform: msg.voiceWaveform,
                        isForwarded: !fromShare,
                      });
                    }
                  }
                  if (fromShare && targets.length === 1) {
                    setActiveConversationId(targets[0]);
                    setCurrentTab("chats");
                  }
                }}
                className="px-4 py-2 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] disabled:opacity-40 text-[#FAFAFB] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSharePicker ? `Send (${forwardTargetIds.size})` : `Forward (${forwardTargetIds.size})`}</span>
              </button>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* Modals & Dialogs */}
      <CallModal
        onCallLog={(convId, payload) => {
          sendMessageToConversation(convId, payload);
        }}
      />
      <NewChatModal
        isOpen={isNewChatModalOpen}
        initialTab={newChatModalTab}
        onClose={handleCloseNewChatModal}
        onCreateDirectChat={handleCreateDirectChat}
        onConnectByCode={(conv) => {
          upsertConversation(conv);
          setActiveConversationId(conv.id);
        }}
        onCreateGroupChat={handleCreateGroupChat}
      />
      {gate.request!==null && <PrivateChats gate={gate} onEnter={()=>setCurrentTab("chats")} items={conversations.filter(c=>gate.ids.includes(c.id)).map(c=>({id:c.id,title:c.name||c.members.find(m=>m.userId!==currentUser.id)?.user?.name||"Private chat"}))}/>}
      <CommandPalette hiddenIds={gate.ids}
        isOpen={isCommandPaletteOpen}
        onClose={handleCloseCommandPalette}
        onOpenNewChat={() => {
          setNewChatModalTab("direct");
          setIsNewChatModalOpen(true);
        }}
      />
    </div>
  );
}

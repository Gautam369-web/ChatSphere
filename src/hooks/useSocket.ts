"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { io, Socket } from "socket.io-client";
import { useChatStore } from "@/store/useChatStore";
import { MessageItem } from "@/types";
import { sounds } from "@/lib/sound";
import {
  formatPushPreview,
  createKeyedDebouncer,
  isMutedUntilActive,
  buildSlimSocketMessage,
  createMessageId,
  fetchWithTimeout,
} from "@/lib/utils";
import { shouldEmitReadReceipt } from "@/lib/privacy";
import {
  showDeviceNotification,
  syncPushSubscriptionOnLoad,
  markConversationReadOnServer,
  scheduleDeliveredAck,
  hasActivePushSubscription,
  isNativeAndroidApp,
  isDeviceAppInForeground,
} from "@/lib/notifications";

let socketInstance: Socket | null = null;
let socketUserId: string | null = null;
let boundSocketInstance: Socket | null = null;
let convListFetchInFlight: Promise<void> | null = null;
let lastSocketError: string | null = null;
const socketStateListeners = new Set<() => void>();

function notifySocketStateListeners() {
  socketStateListeners.forEach((listener) => listener());
}

function fetchSocketTicket(attempt = 0): Promise<Record<string, unknown>> {
  return fetchWithTimeout("/api/socket-ticket", { cache: "no-store" }, 12000)
    .then((res) => {
      if (res.ok) return res.json();
      if ((res.status >= 500 || res.status === 429) && attempt === 0) {
        return new Promise<Record<string, unknown>>((resolve) =>
          setTimeout(() => resolve(fetchSocketTicket(1)), 800)
        );
      }
      return {};
    })
    .catch(() => {
      if (attempt === 0) {
        return new Promise<Record<string, unknown>>((resolve) =>
          setTimeout(() => resolve(fetchSocketTicket(1)), 800)
        );
      }
      return {};
    });
}

function refreshConversationsIfMissing(conversationId: string) {
  const state = useChatStore.getState();
  if (state.conversations.some((c) => c.id === conversationId) || convListFetchInFlight) {
    return;
  }
  convListFetchInFlight = fetchWithTimeout("/api/conversations", {}, 15000)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d?.conversations) {
        useChatStore.getState().setConversations(d.conversations);
      }
    })
    .catch(() => {})
    .finally(() => {
      convListFetchInFlight = null;
    });
}

export function getSocket(): Socket | null {
  return socketInstance;
}

export function getSocketLastError(): string | null {
  return lastSocketError;
}

export function resetSocket() {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
  boundSocketInstance = null;
  socketUserId = null;
  lastSocketError = null;
  notifySocketStateListeners();
}

export interface SocketFallbackUser {
  id?: string;
  name?: string | null;
  username?: string | null;
  image?: string | null;
}

export function useSocket(fallbackUser?: SocketFallbackUser | null) {
  const { data: session } = useSession();
  const storeUserId = useChatStore((s) => s.currentUserId);
  const activeUserId = session?.user?.id || fallbackUser?.id || storeUserId || "";
  const activeUsername =
    session?.user?.username ||
    session?.user?.name ||
    fallbackUser?.username ||
    fallbackUser?.name ||
    "User";
  const activeUserName = session?.user?.name || fallbackUser?.name || activeUsername;
  const activeUserImage = session?.user?.image || fallbackUser?.image || null;

  const [socket, setSocket] = useState<Socket | null>(socketInstance);
  const [isConnected, setIsConnected] = useState<boolean>(Boolean(socketInstance?.connected));
  const socketRef = useRef<Socket | null>(socketInstance);

  useEffect(() => {
    const syncState = () => {
      setSocket(socketInstance);
      setIsConnected(Boolean(socketInstance?.connected));
    };
    socketStateListeners.add(syncState);
    syncState();
    return () => {
      socketStateListeners.delete(syncState);
    };
  }, []);

  const addMessage = useChatStore((s) => s.addMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const removeMessage = useChatStore((s) => s.removeMessage);
  const setOnlineUsers = useChatStore((s) => s.setOnlineUsers);
  const setUserLastSeenMap = useChatStore((s) => s.setUserLastSeenMap);
  const setUserPresence = useChatStore((s) => s.setUserPresence);
  const setUserTyping = useChatStore((s) => s.setUserTyping);
  const setActiveCall = useChatStore((s) => s.setActiveCall);

  useEffect(() => {
    if (!activeUserId) return;

    const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";

    if (socketInstance && socketUserId && socketUserId !== activeUserId) {
      resetSocket();
    }

    if (!socketInstance) {
      socketUserId = activeUserId;
      socketInstance = io(socketUrl, {
        auth: (done) => {
          void fetchSocketTicket(0).then(done, () => done({}));
        },
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 8000,
        randomizationFactor: 0.4,
        timeout: 30000,
        transports: ["websocket", "polling"],
        tryAllTransports: true,
      });
    }

    const socket = socketInstance;
    if (!socket) return;

    socketRef.current = socket;
    setSocket(socket);
    setIsConnected(Boolean(socket.connected));

    // Ensure singleton listeners are registered ONLY ONCE per socket instance
    // (multiple components like ChatLayout, ChatHeader, and CallModal call useSocket()).
    if (boundSocketInstance === socket) {
      return;
    }
    boundSocketInstance = socket;

    const kickReconnect = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (socketInstance === socket && !socket.connected && !socket.active) {
        socket.connect();
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("online", kickReconnect);
      window.addEventListener("focus", kickReconnect);
      document.addEventListener("visibilitychange", kickReconnect);
    }

    socket.on("connect", () => {
      console.log("[Client Socket] Connected to server, ID:", socket.id);
      lastSocketError = null;
      notifySocketStateListeners();
      // Re-join currently active conversation after reconnect (e.g. mobile network switch)
      const store = useChatStore.getState();
      if (store.activeConversationId) {
        socket.emit("join_conversation", store.activeConversationId);
      }
      if (store.activeCall?.status === "incoming" && !store.activeCall.offer && store.activeCall.caller?.id) {
        socket.emit("call_request_pending", { callerId: store.activeCall.caller.id });
      }
    });

    socket.on("connect_error", (err: Error) => {
      lastSocketError = err?.message || "Connection failed";
      console.warn("[Client Socket] Connect error:", lastSocketError);
      notifySocketStateListeners();
    });

    socket.on("disconnect", (reason: string) => {
      if (reason && reason !== "io client disconnect") {
        lastSocketError = reason;
      }
      notifySocketStateListeners();
    });

    socket.on("online_users_list", (users: string[]) => {
      setOnlineUsers(users);
    });

    socket.on("user_last_seen_map", (lastSeenMap: Record<string, string>) => {
      setUserLastSeenMap(lastSeenMap || {});
    });

    socket.on(
      "presence_update",
      ({ userId, isOnline, lastSeen }: { userId: string; isOnline: boolean; lastSeen?: string }) => {
        setUserPresence(userId, isOnline, lastSeen);
      }
    );

    const typingAutoExpire = createKeyedDebouncer((key) => {
      const sep = key.indexOf("::");
      if (sep <= 0) return;
      const convId = key.slice(0, sep);
      const rest = key.slice(sep + 2);
      const modeSep = rest.indexOf("::");
      if (modeSep > 0 && rest.slice(modeSep + 2) === "recording") {
        useChatStore.getState().setUserRecording(convId, rest.slice(0, modeSep), false);
      } else {
        useChatStore.getState().setUserTyping(convId, rest, false);
      }
    }, 4500);

    socket.on(
      "user_typing",
      ({
        conversationId,
        userId: typerId,
        username,
        isTyping,
        mode,
      }: {
        conversationId: string;
        userId?: string;
        username: string;
        isTyping: boolean;
        mode?: "typing" | "recording" | "all";
      }) => {
        if (typerId && useChatStore.getState().blockedUserIds.has(typerId)) return;
        if (mode === "recording") {
          const recKey = `${conversationId}::${username}::recording`;
          if (isTyping) {
            typingAutoExpire.trigger(recKey, 45000);
          } else {
            typingAutoExpire.cancel(recKey);
          }
          useChatStore.getState().setUserRecording(conversationId, username, isTyping);
          return;
        }
        if (!isTyping && mode === "all") {
          typingAutoExpire.cancel(`${conversationId}::${username}`);
          typingAutoExpire.cancel(`${conversationId}::${username}::recording`);
          setUserTyping(conversationId, username, false);
          useChatStore.getState().setUserRecording(conversationId, username, false);
          return;
        }
        const recKey = `${conversationId}::${username}::recording`;
        const key = `${conversationId}::${username}`;
        if (isTyping) {
          typingAutoExpire.cancel(recKey);
          useChatStore.getState().setUserRecording(conversationId, username, false);
          typingAutoExpire.trigger(key, 4500);
        } else {
          typingAutoExpire.cancel(key);
        }
        setUserTyping(conversationId, username, isTyping);
      }
    );

    // Register Service Worker & sync hardware/OS Web Push subscription
    syncPushSubscriptionOnLoad().catch(() => {});

    const isConversationMuted = (conversationId: string) => {
      const conv = useChatStore.getState().conversations.find((c) => c.id === conversationId);
      const myMember = conv?.members.find((m) => m.userId === activeUserId);
      return isMutedUntilActive(myMember?.mutedUntil);
    };

    const notifiedSocketIds = new Set<string>();
    const maybeShowSocketDeviceNotification = async (message: MessageItem) => {
      if (!message?.id || typeof document === "undefined") return;
      if (!useChatStore.getState().privacySettings.notificationsEnabled) return;
      if (isDeviceAppInForeground()) return;
      if (isConversationMuted(message.conversationId)) return;
      if (notifiedSocketIds.has(message.id)) return;
      if (notifiedSocketIds.size > 500) notifiedSocketIds.clear();
      notifiedSocketIds.add(message.id);

      // Web Push (/sw.js) owns OS notifications when subscribed on this device; avoid socket duplicate
      if (await hasActivePushSubscription()) return;

      const latestState = useChatStore.getState();
      const conv = latestState.conversations.find((c) => c.id === message.conversationId);
      const senderName = message.sender?.name || message.sender?.username || "New Message";
      const preview = formatPushPreview(message.type, message.content, message.fileName);
      const isGroup = Boolean(conv?.isGroup && conv.name);
      showDeviceNotification({
        title: isGroup ? `${senderName} • ${conv!.name}` : senderName,
        baseTitle: isGroup ? conv!.name! : senderName,
        lineText: isGroup ? `${senderName}: ${preview}` : preview,
        body: preview,
        icon: message.sender?.image,
        tag: `conv-${message.conversationId}`,
        url: `/chat?c=${encodeURIComponent(message.conversationId)}`,
        conversationId: message.conversationId,
        messageId: message.id,
      });
    };

    const ackedDeliveredIds = new Set<string>();
    const markDeliveredAcked = (msgId: string) => {
      if (ackedDeliveredIds.has(msgId)) return false;
      if (ackedDeliveredIds.size > 500) ackedDeliveredIds.clear();
      ackedDeliveredIds.add(msgId);
      return true;
    };

    socket.on("receive_message", (message: MessageItem) => {
      const state = useChatStore.getState();
      if (state.blockedUserIds.has(message.senderId)) return;
      const muted = isConversationMuted(message.conversationId);
      const notificationsAllowed = state.privacySettings.notificationsEnabled;
      const alreadyInStore = (state.messages[message.conversationId] || []).some((m) => m.id === message.id);
      if (!alreadyInStore && !muted && notificationsAllowed && message.senderId !== activeUserId) {
        sounds.playReceived();
      }
      addMessage(message.conversationId, message, activeUserId);
      refreshConversationsIfMissing(message.conversationId);
      const senderHandle = message.sender?.username || message.sender?.name;
      if (senderHandle) {
        typingAutoExpire.cancel(`${message.conversationId}::${senderHandle}`);
        typingAutoExpire.cancel(`${message.conversationId}::${senderHandle}::recording`);
        setUserTyping(message.conversationId, senderHandle, false);
        useChatStore.getState().setUserRecording(message.conversationId, senderHandle, false);
      }

      if (message.senderId === activeUserId) {
        return;
      }

      const isViewing =
        state.activeConversationId === message.conversationId &&
        state.isChatVisible &&
        isDeviceAppInForeground();

      if (isViewing) {
        const conv = state.conversations.find((c) => c.id === message.conversationId);
        if (
          shouldEmitReadReceipt({
            isGroup: Boolean(conv?.isGroup),
            myReadReceiptsEnabled: state.privacySettings.privacyReadReceipts,
          })
        ) {
          const memberIds = conv?.members.map((m) => m.userId);
          socket.emit("mark_messages_read", {
            conversationId: message.conversationId,
            readerId: activeUserId,
            memberIds,
            messageIds: [message.id],
            upToMessageId: message.id,
          });
        }
        // Single debounced /read sync clears own unread count and respects privacyReadReceipts on server
        markConversationReadOnServer(message.conversationId, 500);
      } else {
        if (markDeliveredAcked(message.id)) {
          socket.emit("message_delivered", {
            conversationId: message.conversationId,
            messageId: message.id,
            senderId: message.senderId,
          });
          scheduleDeliveredAck(message.conversationId, message.id, 500);
        }

        // WhatsApp-style live in-app dropdown banner (suppressed when muted or notifications disabled)
        if (!muted && notificationsAllowed) {
          state.setLiveNotification(message);
          setTimeout(() => {
            if (useChatStore.getState().liveNotification?.id === message.id) {
              useChatStore.getState().setLiveNotification(null);
            }
          }, 4500);
        }

        // OS / Hardware-level tray notification fallback when Web Push is not active
        if (!alreadyInStore && notificationsAllowed) {
          void maybeShowSocketDeviceNotification(message);
        }
      }
    });

    socket.on("new_message_notification", (message: MessageItem) => {
      if (!message?.conversationId || message.senderId === activeUserId) return;
      const state = useChatStore.getState();
      if (state.blockedUserIds.has(message.senderId)) return;
      const muted = isConversationMuted(message.conversationId);
      const notificationsAllowed = state.privacySettings.notificationsEnabled;
      const alreadyInStore = (state.messages[message.conversationId] || []).some((m) => m.id === message.id);

      // Persist message and update conversation preview immediately even when viewing another chat or list
      addMessage(message.conversationId, message, activeUserId);
      refreshConversationsIfMissing(message.conversationId);

      if (
        state.activeConversationId !== message.conversationId ||
        !state.isChatVisible ||
        !isDeviceAppInForeground()
      ) {
        if (!alreadyInStore) {
          if (!muted && notificationsAllowed) sounds.playReceived();
          if (markDeliveredAcked(message.id)) {
            socket.emit("message_delivered", {
              conversationId: message.conversationId,
              messageId: message.id,
              senderId: message.senderId,
            });
            scheduleDeliveredAck(message.conversationId, message.id, 500);
          }
        }
        if (!muted && notificationsAllowed) {
          state.setLiveNotification(message);
          setTimeout(() => {
            if (useChatStore.getState().liveNotification?.id === message.id) {
              useChatStore.getState().setLiveNotification(null);
            }
          }, 4500);
        }
        if (!alreadyInStore && notificationsAllowed) {
          void maybeShowSocketDeviceNotification(message);
        }
      } else {
        const conv = state.conversations.find((c) => c.id === message.conversationId);
        if (
          shouldEmitReadReceipt({
            isGroup: Boolean(conv?.isGroup),
            myReadReceiptsEnabled: state.privacySettings.privacyReadReceipts,
          })
        ) {
          const memberIds = conv?.members.map((m) => m.userId);
          socket.emit("mark_messages_read", {
            conversationId: message.conversationId,
            readerId: activeUserId,
            memberIds,
            messageIds: [message.id],
            upToMessageId: message.id,
          });
        }
        markConversationReadOnServer(message.conversationId, 500);
      }
    });

    // Real-time status update (single & batched, monotonic, strictly matched by messageId)
    socket.on("message_status_update", ({ conversationId, messageId, status }: { conversationId: string; messageId: string; status: any }) => {
      useChatStore.getState().applyMessageStatusUpdates([
        { conversationId, messageId, status },
      ]);
    });

    socket.on("message_status_batch_update", ({ updates }: { updates: Array<{ conversationId: string; messageId: string; status: any }> }) => {
      if (Array.isArray(updates) && updates.length > 0) {
        useChatStore.getState().applyMessageStatusUpdates(updates);
      }
    });

    socket.on(
      "messages_seen",
      ({
        conversationId,
        readerId,
        messageIds,
        upToMessageId,
      }: {
        conversationId: string;
        readerId: string;
        messageIds?: string[];
        upToMessageId?: string;
      }) => {
        useChatStore.getState().markMessagesAsSeen(conversationId, readerId, {
          messageIds,
          upToMessageId,
        });
      }
    );

    socket.on("reaction_updated", ({ messageId, conversationId, action, reaction, emoji, userId }: any) => {
      const state = useChatStore.getState();
      const currentMessages = state.messages[conversationId] || [];
      const updated = currentMessages.map((msg) => {
        if (msg.id === messageId) {
          let reactions = [...msg.reactions];
          if (action === "added" && reaction) {
            reactions = reactions.filter((r) => !(r.userId === reaction.userId && r.emoji === reaction.emoji));
            reactions.push(reaction);
          } else if (action === "removed") {
            reactions = reactions.filter((r) => !(r.userId === userId && r.emoji === emoji));
          }
          return { ...msg, reactions };
        }
        return msg;
      });
      state.setMessages(conversationId, updated);
    });

    socket.on("message_edited", ({ conversationId, messageId, content, editedAt }: any) => {
      updateMessage(conversationId, messageId, { content, editedAt });
    });

    socket.on("message_deleted", ({ conversationId, messageId, deletedForEveryone }: any) => {
      if (deletedForEveryone) {
        updateMessage(conversationId, messageId, {
          content: "This message was deleted",
          deletedAt: new Date().toISOString(),
          mediaUrl: null,
          fileName: null,
        });
      } else {
        removeMessage(conversationId, messageId);
      }
    });

    socket.on("chat_cleared", ({ conversationId }: { conversationId: string }) => {
      const state = useChatStore.getState();
      state.setMessages(conversationId, []);
      state.setConversations(
        state.conversations.map((conv) =>
          conv.id === conversationId
            ? { ...conv, messages: [], pinnedMessages: [], unreadCount: 0 }
            : conv
        )
      );
      if (state.activeConversationId === conversationId) {
        state.setReplyingTo(null);
      }
    });

    socket.on("conversation_deleted", ({ conversationId }: { conversationId: string }) => {
      useChatStore.getState().removeConversation(conversationId);
    });

    // Call signaling events
    socket.on("incoming_call", ({ callId, caller, callType, conversationId, offer }: any) => {
      const store = useChatStore.getState();
      if (caller?.id && store.blockedUserIds.has(caller.id)) return;
      const existing = store.activeCall;
      const sameCall =
        Boolean(existing) &&
        ((callId && existing?.callId && existing.callId === callId) ||
          (!callId && caller?.id && existing?.caller?.id === caller.id));
      setActiveCall({
        callId: callId || existing?.callId,
        autoAnswer: sameCall ? Boolean(existing?.autoAnswer) : false,
        caller,
        callType: callType || existing?.callType || "audio",
        conversationId: conversationId || existing?.conversationId || "",
        status: existing?.status === "connected" && sameCall ? "connected" : "incoming",
        offer: offer || (sameCall ? existing?.offer : undefined),
      });
    });

    socket.on("peer_presence_policy_changed", ({ userId: changedUserId }: { userId?: string }) => {
      if (!changedUserId || changedUserId === activeUserId) return;
      const sharesChat = useChatStore
        .getState()
        .conversations.some((c) => c.members.some((m) => m.userId === changedUserId));
      if (!sharesChat || convListFetchInFlight) return;
      convListFetchInFlight = fetchWithTimeout("/api/conversations", {}, 15000)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.conversations) {
            useChatStore.getState().setConversations(d.conversations);
          }
        })
        .catch(() => {})
        .finally(() => {
          convListFetchInFlight = null;
        });
    });

    socket.on("call_accepted", ({ from, answer }: any) => {
      const current = useChatStore.getState().activeCall;
      if (current) {
        setActiveCall({ ...current, status: "connected" });
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chatsphere:call_accepted", { detail: { from, answer } }));
      }
    });

    socket.on("call_signal", ({ from, signal }: any) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chatsphere:call_signal", { detail: { from, signal } }));
      }
    });

    socket.on("call_rejected", () => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chatsphere:call_rejected"));
      }
    });

    socket.on("call_unavailable", ({ recipientId, reason }: any) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("chatsphere:call_unavailable", { detail: { recipientId, reason } })
        );
      }
    });

    socket.on("call_ended", (payload: any) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("chatsphere:call_ended", { detail: payload || {} })
        );
      }
    });

    socket.on("call_media_relay", (payload: any) => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chatsphere:call_media_relay", { detail: payload }));
      }
    });

    return () => {
      // Keep persistent singleton across page switches unless unauthenticated
    };
  }, [
    activeUserId,
    activeUsername,
    addMessage,
    updateMessage,
    removeMessage,
    setOnlineUsers,
    setUserLastSeenMap,
    setUserPresence,
    setUserTyping,
    setActiveCall,
  ]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "open_conversation" && event.data.conversationId) {
        useChatStore.getState().setActiveConversationId(event.data.conversationId);
        return;
      }
      if (event.data?.type === "incoming_call_action" && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("chatsphere:incoming_call_action", {
            detail: event.data.payload || {},
          })
        );
        return;
      }
      if (event.data?.type === "push_message_sync" && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("chatsphere:push_message_sync", {
            detail: { conversationId: event.data.conversationId || null },
          })
        );
      }
    };
    navigator.serviceWorker.addEventListener("message", handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", handleSwMessage);
    };
  }, []);

  const joinConversation = useCallback((conversationId: string) => {
    (socketInstance || socketRef.current)?.emit("join_conversation", conversationId);
  }, []);

  const leaveConversation = useCallback((conversationId: string) => {
    (socketInstance || socketRef.current)?.emit("leave_conversation", conversationId);
  }, []);

  const startTyping = useCallback(
    (conversationId: string, memberIds?: string[], mode: "typing" | "recording" = "typing") => {
      (socketInstance || socketRef.current)?.emit("typing_start", { conversationId, memberIds, mode });
    },
    []
  );

  const stopTyping = useCallback(
    (conversationId: string, memberIds?: string[], mode: "typing" | "recording" = "typing") => {
      (socketInstance || socketRef.current)?.emit("typing_stop", { conversationId, memberIds, mode });
    },
    []
  );

  const emitSendMessage = useCallback((message: MessageItem, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("send_message", {
      ...buildSlimSocketMessage(message),
      conversationMembers: memberIds,
    });
  }, []);

  const markAsRead = useCallback(
    (
      conversationId: string,
      options?: { memberIds?: string[]; messageIds?: string[]; upToMessageId?: string }
    ) => {
      (socketInstance || socketRef.current)?.emit("mark_messages_read", {
        conversationId,
        readerId: socketUserId,
        ...options,
      });
    },
    []
  );

  const emitDeliveredBatch = useCallback(
    (acks: Array<{ conversationId: string; messageId: string; senderId: string }>) => {
      if (!acks || acks.length === 0) return;
      (socketInstance || socketRef.current)?.emit("messages_delivered_batch", { acks });
    },
    []
  );

  const emitReaction = useCallback((payload: any) => {
    (socketInstance || socketRef.current)?.emit("reaction_update", payload);
  }, []);

  const emitClearChat = useCallback((conversationId: string, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("clear_chat", {
      conversationId,
      memberIds,
    });
  }, []);

  const emitDeleteConversation = useCallback((conversationId: string, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("delete_conversation", {
      conversationId,
      memberIds,
    });
  }, []);

  const emitPrivacyUpdated = useCallback((privacyLastSeen?: string) => {
    (socketInstance || socketRef.current)?.emit("privacy_updated", {
      privacyLastSeen,
    });
  }, []);

  const emitMessageEdit = useCallback(
    (conversationId: string, messageId: string, content: string, editedAt: string) => {
      (socketInstance || socketRef.current)?.emit("message_edit", {
        conversationId,
        messageId,
        content,
        editedAt,
      });
    },
    []
  );

  const emitMessageDelete = useCallback(
    (conversationId: string, messageId: string, deletedForEveryone: boolean) => {
      (socketInstance || socketRef.current)?.emit("message_delete", {
        conversationId,
        messageId,
        deletedForEveryone,
      });
    },
    []
  );

  const emitCall = useCallback(
    (
      recipientId: string,
      callType: "audio" | "video",
      conversationId: string,
      recipientUser?: { name?: string | null; username?: string; image?: string | null }
    ) => {
      const activeSock = socketInstance || socketRef.current;
      if (!activeUserId) return;

      if (!activeSock || !activeSock.connected) {
        activeSock?.connect();
      }

      const emitInitiate = () => {
        const callId = `call_${createMessageId()}`;
        activeSock?.emit("call_initiate", {
          callId,
          recipientId,
          callType,
          conversationId,
          caller: {
            id: activeUserId,
            name: activeUserName,
            username: session?.user?.username || fallbackUser?.username || "",
            image: activeUserImage,
          },
        });
        const curr = useChatStore.getState().activeCall;
        if (curr && !curr.callId && curr.status === "outgoing" && curr.caller?.id === recipientId) {
          setActiveCall({ ...curr, callId });
        }
      };

      if (activeSock?.connected) {
        emitInitiate();
      } else {
        activeSock?.once("connect", emitInitiate);
      }

      setActiveCall({
        caller: {
          id: recipientId,
          name: recipientUser?.name || recipientUser?.username || "Contact",
          username: recipientUser?.username || "",
          image: recipientUser?.image || null,
        },
        callType,
        conversationId,
        status: "outgoing",
      });
    },
    [
      activeUserId,
      activeUserName,
      activeUserImage,
      session?.user?.username,
      fallbackUser?.username,
      setActiveCall,
    ]
  );

  const sendCallSignal = useCallback((to: string, signal: any) => {
    (socketInstance || socketRef.current)?.emit("call_signal", { to, signal });
  }, []);

  const endCall = useCallback((recipientId: string, conversationId: string) => {
    (socketInstance || socketRef.current)?.emit("call_end", { to: recipientId, conversationId });
    setActiveCall(null);
  }, [setActiveCall]);

  const acceptCall = useCallback((recipientId: string, answer?: any) => {
    (socketInstance || socketRef.current)?.emit("call_accept", { to: recipientId, answer });
    const current = useChatStore.getState().activeCall;
    if (current) {
      setActiveCall({ ...current, status: "connected" });
    }
  }, [setActiveCall]);

  const rejectCall = useCallback((recipientId: string) => {
    (socketInstance || socketRef.current)?.emit("call_reject", { to: recipientId });
    setActiveCall(null);
  }, [setActiveCall]);

  const requestPendingCallSignals = useCallback((callerId: string) => {
    (socketInstance || socketRef.current)?.emit("call_request_pending", { callerId });
  }, []);

  const sendCallMediaRelay = useCallback(
    (to: string, kind: "relay_start" | "audio" | "video", data?: ArrayBuffer | null, sampleRate?: number) => {
      (socketInstance || socketRef.current)?.volatile.emit("call_media_relay", {
        to,
        kind,
        data: data || null,
        sampleRate,
      });
    },
    []
  );

  return useMemo(
    () => ({
      socket: socket || socketInstance || socketRef.current,
      isConnected,
      joinConversation,
      leaveConversation,
      startTyping,
      stopTyping,
      emitSendMessage,
      markAsRead,
      emitDeliveredBatch,
      emitReaction,
      emitClearChat,
      emitDeleteConversation,
      emitPrivacyUpdated,
      emitMessageEdit,
      emitMessageDelete,
      emitCall,
      sendCallSignal,
      endCall,
      acceptCall,
      rejectCall,
      requestPendingCallSignals,
      sendCallMediaRelay,
    }),
    [
      socket,
      isConnected,
      joinConversation,
      leaveConversation,
      startTyping,
      stopTyping,
      emitSendMessage,
      markAsRead,
      emitDeliveredBatch,
      emitReaction,
      emitClearChat,
      emitDeleteConversation,
      emitPrivacyUpdated,
      emitMessageEdit,
      emitMessageDelete,
      emitCall,
      sendCallSignal,
      endCall,
      acceptCall,
      rejectCall,
      requestPendingCallSignals,
      sendCallMediaRelay,
    ]
  );
}

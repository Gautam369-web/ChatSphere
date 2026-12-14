"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { io, Socket } from "socket.io-client";
import { useChatStore } from "@/store/useChatStore";
import { MessageItem } from "@/types";
import { sounds } from "@/lib/sound";
import { formatPushPreview, createKeyedDebouncer } from "@/lib/utils";
import {
  showDeviceNotification,
  syncPushSubscriptionOnLoad,
  markConversationReadOnServer,
  hasActivePushSubscription,
} from "@/lib/notifications";

let socketInstance: Socket | null = null;
let socketUserId: string | null = null;
let boundSocketInstance: Socket | null = null;
let convListFetchInFlight: Promise<void> | null = null;

export function getSocket(): Socket | null {
  return socketInstance;
}

export function resetSocket() {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
  boundSocketInstance = null;
  socketUserId = null;
}

export function useSocket() {
  const { data: session } = useSession();
  const [socket, setSocket] = useState<Socket | null>(socketInstance);
  const socketRef = useRef<Socket | null>(socketInstance);

  const {
    addMessage,
    updateMessage,
    removeMessage,
    setOnlineUsers,
    setUserLastSeenMap,
    setUserPresence,
    setUserTyping,
    setActiveCall,
  } = useChatStore();

  useEffect(() => {
    if (!session?.user?.id) return;

    const isNonLocal =
      typeof window !== "undefined" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1";

    const socketUrl =
      process.env.NEXT_PUBLIC_SOCKET_URL &&
      process.env.NEXT_PUBLIC_SOCKET_URL !== "http://localhost:3001"
        ? process.env.NEXT_PUBLIC_SOCKET_URL
        : isNonLocal
        ? "https://chatsphere-socket-fbcz.onrender.com"
        : process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";

    if (socketInstance && socketUserId && socketUserId !== session.user.id) {
      resetSocket();
    }

    if (!socketInstance) {
      socketUserId = session.user.id;
      socketInstance = io(socketUrl, {
        auth: {
          userId: session.user.id,
          username: session.user.username || session.user.name || "User",
        },
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        timeout: 20000,
        transports: ["polling", "websocket"],
      });
    }

    const socket = socketInstance;
    if (!socket) return;

    socketRef.current = socket;
    setSocket(socket);

    // Ensure singleton listeners are registered ONLY ONCE per socket instance
    // (multiple components like ChatLayout, ChatHeader, and CallModal call useSocket()).
    if (boundSocketInstance === socket) {
      return;
    }
    boundSocketInstance = socket;

    socket.on("connect", () => {
      console.log("[Client Socket] Connected to server, ID:", socket.id);
      setSocket(socket);
      // Re-join currently active conversation after reconnect (e.g. mobile network switch)
      const activeConvId = useChatStore.getState().activeConversationId;
      if (activeConvId) {
        socket.emit("join_conversation", activeConvId);
      }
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
      useChatStore.getState().setUserTyping(key.slice(0, sep), key.slice(sep + 2), false);
    }, 4500);

    socket.on("user_typing", ({ conversationId, username, isTyping }: { conversationId: string; username: string; isTyping: boolean }) => {
      const key = `${conversationId}::${username}`;
      if (isTyping) {
        typingAutoExpire.trigger(key, 4500);
      } else {
        typingAutoExpire.cancel(key);
      }
      setUserTyping(conversationId, username, isTyping);
    });

    // Register Service Worker & sync hardware/OS Web Push subscription
    syncPushSubscriptionOnLoad().catch(() => {});

    const notifiedSocketIds = new Set<string>();
    const maybeShowSocketDeviceNotification = async (message: MessageItem) => {
      if (!message?.id || typeof document === "undefined" || !document.hidden) return;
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

    socket.on("receive_message", (message: MessageItem) => {
      const state = useChatStore.getState();
      const alreadyInStore = (state.messages[message.conversationId] || []).some((m) => m.id === message.id);
      if (!alreadyInStore) {
        sounds.playReceived();
      }
      addMessage(message.conversationId, message, session.user.id);
      const senderHandle = message.sender?.username || message.sender?.name;
      if (senderHandle) {
        typingAutoExpire.cancel(`${message.conversationId}::${senderHandle}`);
        setUserTyping(message.conversationId, senderHandle, false);
      }

      const isViewing =
        state.activeConversationId === message.conversationId &&
        typeof document !== "undefined" &&
        !document.hidden;

      if (isViewing) {
        socket.emit("mark_messages_read", {
          conversationId: message.conversationId,
          readerId: session.user.id,
        });
        // Single debounced /read sync handles 0ms socket timing and collapses burst messages into 1 POST
        markConversationReadOnServer(message.conversationId, 600);
      } else {
        socket.emit("message_delivered", {
          conversationId: message.conversationId,
          messageId: message.id,
          senderId: message.senderId,
        });

        // WhatsApp-style live in-app dropdown banner
        state.setLiveNotification(message);
        setTimeout(() => {
          if (useChatStore.getState().liveNotification?.id === message.id) {
            useChatStore.getState().setLiveNotification(null);
          }
        }, 4500);

        // OS / Hardware-level tray notification fallback when Web Push is not active
        if (!alreadyInStore) {
          void maybeShowSocketDeviceNotification(message);
        }
      }
    });

    socket.on("new_message_notification", (message: MessageItem) => {
      if (!message?.conversationId || message.senderId === session.user.id) return;
      const state = useChatStore.getState();
      const alreadyInStore = (state.messages[message.conversationId] || []).some((m) => m.id === message.id);

      // Persist message and update conversation preview immediately even when viewing another chat or list
      addMessage(message.conversationId, message, session.user.id);

      if (!state.conversations.some((c) => c.id === message.conversationId) && !convListFetchInFlight) {
        convListFetchInFlight = fetch("/api/conversations")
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

      if (state.activeConversationId !== message.conversationId) {
        if (!alreadyInStore) {
          sounds.playReceived();
          socket.emit("message_delivered", {
            conversationId: message.conversationId,
            messageId: message.id,
            senderId: message.senderId,
          });
        }
        state.setLiveNotification(message);
        setTimeout(() => {
          if (useChatStore.getState().liveNotification?.id === message.id) {
            useChatStore.getState().setLiveNotification(null);
          }
        }, 4500);
      }
      if (!alreadyInStore) {
        void maybeShowSocketDeviceNotification(message);
      }
    });

    // Real-time status update (Instant double tick & blue tick feedback)
    socket.on("message_status_update", ({ conversationId, messageId, status }: { conversationId: string; messageId: string; status: any }) => {
      const state = useChatStore.getState();
      const rank: Record<string, number> = { SENT: 1, DELIVERED: 2, SEEN: 3 };
      const applyUpdate = (msg: MessageItem) => {
        if (msg.id === messageId || (msg.isOptimistic && msg.senderId === session?.user?.id)) {
          const currentRank = rank[msg.status || "SENT"] || 1;
          const nextRank = rank[status] || 1;
          return {
            ...msg,
            status: nextRank >= currentRank ? status : msg.status,
            isOptimistic: false,
          };
        }
        return msg;
      };

      const currentMessages = state.messages[conversationId] || [];
      state.setMessages(conversationId, currentMessages.map(applyUpdate));

      const updatedConvs = state.conversations.map((conv) =>
        conv.id === conversationId
          ? { ...conv, messages: conv.messages.map(applyUpdate) }
          : conv
      );
      state.setConversations(updatedConvs);
    });

    socket.on("messages_seen", ({ conversationId, readerId }: { conversationId: string; readerId: string }) => {
      const state = useChatStore.getState();
      const markSeen = (msg: MessageItem) =>
        msg.senderId !== readerId
          ? { ...msg, status: "SEEN" as any, isOptimistic: false }
          : msg;

      const currentMessages = state.messages[conversationId] || [];
      state.setMessages(conversationId, currentMessages.map(markSeen));

      const updatedConvs = state.conversations.map((conv) =>
        conv.id === conversationId
          ? { ...conv, messages: conv.messages.map(markSeen) }
          : conv
      );
      state.setConversations(updatedConvs);
    });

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
    socket.on("incoming_call", ({ caller, callType, conversationId, offer }: any) => {
      setActiveCall({
        caller,
        callType,
        conversationId,
        status: "incoming",
        offer,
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

    socket.on("call_ended", () => {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("chatsphere:call_ended"));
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
    session?.user?.id,
    session?.user?.name,
    session?.user?.username,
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

  const startTyping = useCallback((conversationId: string, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("typing_start", { conversationId, memberIds });
  }, []);

  const stopTyping = useCallback((conversationId: string, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("typing_stop", { conversationId, memberIds });
  }, []);

  const emitSendMessage = useCallback((message: MessageItem, memberIds?: string[]) => {
    (socketInstance || socketRef.current)?.emit("send_message", {
      ...message,
      conversationMembers: memberIds,
    });
  }, []);

  const markAsRead = useCallback((conversationId: string) => {
    (socketInstance || socketRef.current)?.emit("mark_messages_read", { conversationId });
  }, []);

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
      if (!session?.user?.id) return;

      if (!activeSock || !activeSock.connected) {
        activeSock?.connect();
      }

      const emitInitiate = () => {
        activeSock?.emit("call_initiate", {
          recipientId,
          callType,
          conversationId,
          caller: {
            id: session.user.id,
            name: session.user.name || session.user.username || "User",
            username: session.user.username || "",
            image: session.user.image || null,
          },
        });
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
    [session?.user, setActiveCall]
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
      joinConversation,
      leaveConversation,
      startTyping,
      stopTyping,
      emitSendMessage,
      markAsRead,
      emitReaction,
      emitClearChat,
      emitDeleteConversation,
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
      joinConversation,
      leaveConversation,
      startTyping,
      stopTyping,
      emitSendMessage,
      markAsRead,
      emitReaction,
      emitClearChat,
      emitDeleteConversation,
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

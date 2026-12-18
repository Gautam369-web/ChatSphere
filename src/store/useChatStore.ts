import { DeliveryStatus } from "@prisma/client";
import { create } from "zustand";
import { ConversationItem, ConversationMemberItem, MessageItem } from "@/types";
import {
  mergeChronologicalMessages,
  mergeMonotonicStatus,
  sortConversationsForSidebar,
  syncConversationPreviewFromMessages,
} from "@/lib/utils";
import {
  capStatusForReadReceiptPrivacy,
  DEFAULT_PRIVACY_PREFERENCES,
  shouldEmitReadReceipt,
  type PrivacyPreferences,
} from "@/lib/privacy";

export interface ActiveCallState {
  callId?: string;
  autoAnswer?: boolean;
  caller: {
    id: string;
    name: string | null;
    username: string;
    image: string | null;
  };
  callType: "audio" | "video";
  conversationId: string;
  status: "incoming" | "outgoing" | "connected";
  offer?: any;
}

interface ChatStore {
  currentUserId: string | null;
  currentUserAvatar: string | null | undefined;
  conversations: ConversationItem[];
  activeConversationId: string | null;
  isChatVisible: boolean;
  messages: Record<string, MessageItem[]>; // conversationId -> messages
  messageCursors: Record<string, string | null>;
  hasMoreMessages: Record<string, boolean>;
  onlineUsers: Set<string>;
  userLastSeen: Record<string, string>;
  presenceSynced: boolean;
  privacySettings: PrivacyPreferences;
  blockedUserIds: Set<string>;
  typingUsers: Record<string, Set<string>>; // conversationId -> Set<username>
  recordingUsers: Record<string, Set<string>>; // conversationId -> Set<username>
  infoPanelOpen: boolean;
  replyingTo: MessageItem | null;
  activeCall: ActiveCallState | null;
  searchQuery: string;
  liveNotification: MessageItem | null;

  setConversations: (conversations: ConversationItem[]) => void;
  upsertConversation: (conversation: ConversationItem) => void;
  setActiveConversationId: (id: string | null) => void;
  setIsChatVisible: (visible: boolean) => void;
  setMessages: (conversationId: string, messages: MessageItem[]) => void;
  syncMessages: (
    conversationId: string,
    messages: MessageItem[],
    nextCursor?: string | null,
    prepend?: boolean
  ) => void;
  addMessage: (conversationId: string, message: MessageItem, currentUserId?: string) => void;
  updateMessage: (conversationId: string, messageId: string, updates: Partial<MessageItem>) => void;
  applyMessageStatusUpdates: (
    updates: Array<{ conversationId: string; messageId: string; status: DeliveryStatus }>
  ) => void;
  markMessagesAsSeen: (
    conversationId: string,
    readerId: string,
    options?: { messageIds?: string[]; upToMessageId?: string }
  ) => void;
  removeMessage: (conversationId: string, messageId: string) => void;
  setOnlineUsers: (userIds: string[]) => void;
  setUserLastSeenMap: (lastSeenMap: Record<string, string>) => void;
  setUserPresence: (userId: string, isOnline: boolean, lastSeen?: string) => void;
  setUserTyping: (conversationId: string, username: string, isTyping: boolean) => void;
  setUserRecording: (conversationId: string, username: string, isRecording: boolean) => void;
  setInfoPanelOpen: (open: boolean) => void;
  toggleInfoPanel: () => void;
  setReplyingTo: (message: MessageItem | null) => void;
  setActiveCall: (call: ActiveCallState | null) => void;
  setCurrentUserId: (id: string | null) => void;
  setCurrentUserAvatar: (image: string | null | undefined) => void;
  setSearchQuery: (query: string) => void;
  markConversationAsRead: (conversationId: string) => void;
  updateMyMemberPrefs: (
    conversationId: string,
    userId: string,
    prefs: Partial<
      Pick<ConversationMemberItem, "isPinned" | "pinnedAt" | "isArchived" | "mutedUntil" | "unreadMarked">
    >
  ) => void;
  removeConversation: (conversationId: string) => void;
  setLiveNotification: (notification: MessageItem | null) => void;
  setPrivacySettings: (patch: Partial<PrivacyPreferences>) => void;
  setBlockedUserIds: (ids: string[] | Set<string>) => void;
  addBlockedUser: (userId: string) => void;
  removeBlockedUser: (userId: string) => void;
}

const toggleUserActivitySet = (
  map: Record<string, Set<string>>,
  conversationId: string,
  username: string,
  active: boolean
): Record<string, Set<string>> => {
  const next = new Set(map[conversationId] || []);
  if (active) {
    next.add(username);
  } else {
    next.delete(username);
  }
  return { ...map, [conversationId]: next };
};

export const useChatStore = create<ChatStore>((set, get) => ({
  currentUserId: null,
  currentUserAvatar: undefined,
  conversations: [],
  activeConversationId: null,
  isChatVisible: true,
  messages: {},
  messageCursors: {},
  hasMoreMessages: {},
  onlineUsers: new Set(),
  userLastSeen: {},
  presenceSynced: false,
  privacySettings: { ...DEFAULT_PRIVACY_PREFERENCES },
  blockedUserIds: new Set(),
  typingUsers: {},
  recordingUsers: {},
  infoPanelOpen: false,
  replyingTo: null,
  activeCall: null,
  searchQuery: "",
  liveNotification: null,

  setCurrentUserId: (id) => set({ currentUserId: id }),

  setCurrentUserAvatar: (image) => set({ currentUserAvatar: image }),

  setPrivacySettings: (patch) =>
    set((state) => ({
      privacySettings: { ...state.privacySettings, ...patch },
    })),

  setBlockedUserIds: (ids) =>
    set({ blockedUserIds: ids instanceof Set ? new Set(ids) : new Set(ids) }),

  addBlockedUser: (userId) =>
    set((state) => {
      const next = new Set(state.blockedUserIds);
      next.add(userId);
      return { blockedUserIds: next };
    }),

  removeBlockedUser: (userId) =>
    set((state) => {
      if (!state.blockedUserIds.has(userId)) return state;
      const next = new Set(state.blockedUserIds);
      next.delete(userId);
      return { blockedUserIds: next };
    }),

  setLiveNotification: (notification) => set({ liveNotification: notification }),

  setConversations: (conversations) =>
    set({ conversations: sortConversationsForSidebar(conversations, get().currentUserId || undefined) }),

  upsertConversation: (conv) =>
    set((state) => {
      const index = state.conversations.findIndex((c) => c.id === conv.id);
      const nextConvs =
        index >= 0
          ? state.conversations.map((c, idx) => (idx === index ? { ...c, ...conv } : c))
          : [conv, ...state.conversations];
      return {
        conversations: sortConversationsForSidebar(nextConvs, state.currentUserId || undefined),
      };
    }),

  setActiveConversationId: (id) =>
    set(() => {
      // Clear replying to when switching conversations
      return { activeConversationId: id, replyingTo: null };
    }),

  setIsChatVisible: (visible) => set({ isChatVisible: visible }),

  setMessages: (conversationId, messages) =>
    set((state) => ({
      messages: {
        ...state.messages,
        [conversationId]: messages,
      },
    })),

  syncMessages: (conversationId, incoming, nextCursor, prepend = false) =>
    set((state) => {
      const existing = state.messages[conversationId] || [];
      const merged = mergeChronologicalMessages(existing, incoming, {
        mode: prepend ? "prepend" : "sync",
      });
      const updatedConvs = !prepend
        ? syncConversationPreviewFromMessages(state.conversations, conversationId, merged)
        : null;
      return {
        messages: {
          ...state.messages,
          [conversationId]: merged,
        },
        ...(updatedConvs && {
          conversations: sortConversationsForSidebar(
            updatedConvs,
            state.currentUserId || undefined
          ),
        }),
        ...(nextCursor !== undefined && {
          messageCursors: {
            ...state.messageCursors,
            [conversationId]: nextCursor,
          },
          hasMoreMessages: {
            ...state.hasMoreMessages,
            [conversationId]: Boolean(nextCursor),
          },
        }),
      };
    }),

  addMessage: (conversationId, message, currentUserId) =>
    set((state) => {
      const targetConv = state.conversations.find((c) => c.id === conversationId);
      const effectiveStatus = capStatusForReadReceiptPrivacy(message.status, {
        isGroup: Boolean(targetConv?.isGroup),
        myReadReceiptsEnabled: state.privacySettings.privacyReadReceipts,
      }) as DeliveryStatus | undefined;
      const normalizedMessage =
        effectiveStatus !== message.status ? { ...message, status: effectiveStatus } : message;

      const currentMessages = state.messages[conversationId] || [];
      // Prevent duplicates by checking if message with same id or optimistic content already exists
      const existingIndex = currentMessages.findIndex(
        (m) =>
          m.id === normalizedMessage.id ||
          (m.isOptimistic &&
            m.content === normalizedMessage.content &&
            m.senderId === normalizedMessage.senderId)
      );

      const isDuplicate = existingIndex >= 0;
      let updatedMessages: MessageItem[];
      if (isDuplicate) {
        const existing = currentMessages[existingIndex];
        updatedMessages = [...currentMessages];
        updatedMessages[existingIndex] = {
          ...existing,
          ...normalizedMessage,
          status: mergeMonotonicStatus(existing.status, normalizedMessage.status) as DeliveryStatus,
          isOptimistic:
            existing.isOptimistic === false && normalizedMessage.isOptimistic
              ? false
              : normalizedMessage.isOptimistic,
        };
      } else {
        updatedMessages = [...currentMessages, normalizedMessage];
      }

      const shouldIncrementUnread =
        !isDuplicate &&
        (state.activeConversationId !== conversationId || !state.isChatVisible) &&
        (!currentUserId || normalizedMessage.senderId !== currentUserId);

      // Also update conversation preview in list
      const updatedConvs = state.conversations.map((c) => {
        if (c.id === conversationId) {
          const prevLast = c.messages[0];
          const nextPreview =
            prevLast && prevLast.id === normalizedMessage.id
              ? {
                  ...prevLast,
                  ...normalizedMessage,
                  status: mergeMonotonicStatus(
                    prevLast.status,
                    normalizedMessage.status
                  ) as DeliveryStatus,
                }
              : normalizedMessage;
          return {
            ...c,
            updatedAt: normalizedMessage.createdAt,
            messages: [nextPreview],
            unreadCount:
              state.activeConversationId === conversationId && state.isChatVisible
                ? 0
                : shouldIncrementUnread
                ? (c.unreadCount || 0) + 1
                : c.unreadCount || 0,
          };
        }
        return c;
      });

      return {
        messages: {
          ...state.messages,
          [conversationId]: updatedMessages,
        },
        conversations: sortConversationsForSidebar(
          updatedConvs,
          currentUserId || state.currentUserId || undefined
        ),
      };
    }),

  updateMessage: (conversationId, messageId, updates) =>
    set((state) => {
      const currentMessages = state.messages[conversationId] || [];
      const mergePatch = (m: MessageItem): MessageItem => ({
        ...m,
        ...updates,
        ...(updates.status !== undefined && {
          status: mergeMonotonicStatus(m.status, updates.status) as DeliveryStatus,
        }),
      });
      const updatedMessages = currentMessages.map((m) => (m.id === messageId ? mergePatch(m) : m));

      let convsChanged = false;
      const updatedConvs = state.conversations.map((c) => {
        if (c.id !== conversationId || c.messages[0]?.id !== messageId) return c;
        convsChanged = true;
        return { ...c, messages: [mergePatch(c.messages[0]), ...c.messages.slice(1)] };
      });

      const patch: Partial<ChatStore> = {
        messages: {
          ...state.messages,
          [conversationId]: updatedMessages,
        },
      };
      if (convsChanged) patch.conversations = updatedConvs;
      return patch;
    }),

  applyMessageStatusUpdates: (updates) =>
    set((state) => {
      if (!updates || updates.length === 0) return state;
      const byConv = new Map<string, Map<string, DeliveryStatus>>();
      for (const u of updates) {
        if (!u?.conversationId || !u?.messageId || !u?.status) continue;
        const conv = state.conversations.find((c) => c.id === u.conversationId);
        const capped = capStatusForReadReceiptPrivacy(u.status, {
          isGroup: Boolean(conv?.isGroup),
          myReadReceiptsEnabled: state.privacySettings.privacyReadReceipts,
        }) as DeliveryStatus;
        let map = byConv.get(u.conversationId);
        if (!map) {
          map = new Map<string, DeliveryStatus>();
          byConv.set(u.conversationId, map);
        }
        map.set(u.messageId, mergeMonotonicStatus(map.get(u.messageId), capped) as DeliveryStatus);
      }
      if (byConv.size === 0) return state;

      let messagesChanged = false;
      const nextMessages = { ...state.messages };
      for (const [convId, idToStatus] of byConv.entries()) {
        const list = state.messages[convId];
        if (!list) continue;
        let listDirty = false;
        const mapped = list.map((msg) => {
          const target = idToStatus.get(msg.id);
          if (!target) return msg;
          const nextStatus = mergeMonotonicStatus(msg.status, target) as DeliveryStatus;
          if (nextStatus === msg.status) return msg;
          listDirty = true;
          return { ...msg, status: nextStatus };
        });
        if (listDirty) {
          messagesChanged = true;
          nextMessages[convId] = mapped;
        }
      }

      let convsChanged = false;
      const nextConvs = state.conversations.map((conv) => {
        const idToStatus = byConv.get(conv.id);
        const last = conv.messages[0];
        if (!idToStatus || !last) return conv;
        const target = idToStatus.get(last.id);
        if (!target) return conv;
        const nextStatus = mergeMonotonicStatus(last.status, target) as DeliveryStatus;
        if (nextStatus === last.status) return conv;
        convsChanged = true;
        return { ...conv, messages: [{ ...last, status: nextStatus }, ...conv.messages.slice(1)] };
      });

      if (!messagesChanged && !convsChanged) return state;
      const patch: Partial<ChatStore> = {};
      if (messagesChanged) patch.messages = nextMessages;
      if (convsChanged) patch.conversations = nextConvs;
      return patch;
    }),

  markMessagesAsSeen: (conversationId, readerId, options) =>
    set((state) => {
      if (!conversationId || !readerId) return state;
      const targetConv = state.conversations.find((c) => c.id === conversationId);
      if (
        !shouldEmitReadReceipt({
          isGroup: Boolean(targetConv?.isGroup),
          myReadReceiptsEnabled: state.privacySettings.privacyReadReceipts,
        })
      ) {
        return state;
      }
      const idSet =
        options?.messageIds && options.messageIds.length > 0
          ? new Set(options.messageIds)
          : null;
      const currentMessages = state.messages[conversationId] || [];

      let cutoffIndex = currentMessages.length - 1;
      if (options?.upToMessageId) {
        const foundIdx = currentMessages.findIndex((m) => m.id === options.upToMessageId);
        if (foundIdx >= 0) {
          cutoffIndex = foundIdx;
        } else if (idSet) {
          cutoffIndex = -1;
        }
      }

      let messagesChanged = false;
      const updatedMessages = currentMessages.map((msg, idx) => {
        if (msg.senderId === readerId || msg.status === "SEEN") return msg;
        const matchByCutoff = options?.upToMessageId
          ? idx <= cutoffIndex
          : !idSet;
        const matchById = idSet ? idSet.has(msg.id) : false;
        // Never blindly mark an unsent/brand-new optimistic message unless explicitly matched by ID
        if (msg.isOptimistic && !matchById) return msg;
        if (matchByCutoff || matchById) {
          messagesChanged = true;
          return { ...msg, status: "SEEN" as DeliveryStatus };
        }
        return msg;
      });

      let convsChanged = false;
      const updatedConvs = state.conversations.map((conv) => {
        if (conv.id !== conversationId) return conv;
        const last = conv.messages[0];
        if (!last || last.senderId === readerId || last.status === "SEEN") return conv;
        const matchLast =
          (!last.isOptimistic || Boolean(idSet?.has(last.id))) &&
          ((!idSet && !options?.upToMessageId) ||
            (idSet && idSet.has(last.id)) ||
            (options?.upToMessageId &&
              (last.id === options.upToMessageId ||
                currentMessages.some((m, idx) => idx <= cutoffIndex && m.id === last.id))));
        if (!matchLast) return conv;
        convsChanged = true;
        return { ...conv, messages: [{ ...last, status: "SEEN" as DeliveryStatus }, ...conv.messages.slice(1)] };
      });

      if (!messagesChanged && !convsChanged) return state;
      const patch: Partial<ChatStore> = {};
      if (messagesChanged) {
        patch.messages = {
          ...state.messages,
          [conversationId]: updatedMessages,
        };
      }
      if (convsChanged) patch.conversations = updatedConvs;
      return patch;
    }),

  removeMessage: (conversationId, messageId) =>
    set((state) => {
      const currentMessages = state.messages[conversationId] || [];
      return {
        messages: {
          ...state.messages,
          [conversationId]: currentMessages.filter((m) => m.id !== messageId),
        },
      };
    }),

  setOnlineUsers: (userIds) =>
    set((state) => {
      const onlineSet = new Set(userIds);
      const updatedConvs = state.conversations.map((conv) => ({
        ...conv,
        members: conv.members.map((m) => ({
          ...m,
          user: {
            ...m.user,
            isOnline: onlineSet.has(m.userId),
          },
        })),
      }));
      return {
        onlineUsers: onlineSet,
        presenceSynced: true,
        conversations: updatedConvs,
      };
    }),

  setUserLastSeenMap: (lastSeenMap) =>
    set((state) => ({
      userLastSeen: { ...state.userLastSeen, ...lastSeenMap },
    })),

  setUserPresence: (userId, isOnline, lastSeen) =>
    set((state) => {
      const nextOnline = new Set(state.onlineUsers);
      if (isOnline) {
        nextOnline.add(userId);
      } else {
        nextOnline.delete(userId);
      }

      const nextLastSeen = { ...state.userLastSeen };
      const effectiveLastSeen = lastSeen || (!isOnline ? new Date().toISOString() : undefined);
      if (effectiveLastSeen) {
        nextLastSeen[userId] = effectiveLastSeen;
      }

      const updatedConvs = state.conversations.map((conv) => ({
        ...conv,
        members: conv.members.map((m) =>
          m.userId === userId
            ? {
                ...m,
                user: {
                  ...m.user,
                  isOnline,
                  lastSeen: effectiveLastSeen || m.user.lastSeen,
                },
              }
            : m
        ),
      }));

      return {
        onlineUsers: nextOnline,
        userLastSeen: nextLastSeen,
        conversations: updatedConvs,
      };
    }),

  setUserTyping: (conversationId, username, isTyping) =>
    set((state) => ({
      typingUsers: toggleUserActivitySet(state.typingUsers, conversationId, username, isTyping),
    })),

  setUserRecording: (conversationId, username, isRecording) =>
    set((state) => ({
      recordingUsers: toggleUserActivitySet(state.recordingUsers, conversationId, username, isRecording),
    })),

  setInfoPanelOpen: (open) => set({ infoPanelOpen: open }),
  toggleInfoPanel: () => set((state) => ({ infoPanelOpen: !state.infoPanelOpen })),
  setReplyingTo: (message) => set({ replyingTo: message }),
  setActiveCall: (call) => set({ activeCall: call }),
  setSearchQuery: (query) => set({ searchQuery: query }),

  markConversationAsRead: (conversationId) =>
    set((state) => {
      const uid = state.currentUserId;
      const updatedConvs = state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              unreadCount: 0,
              members: uid
                ? c.members.map((m) => (m.userId === uid ? { ...m, unreadMarked: false } : m))
                : c.members,
            }
          : c
      );
      return { conversations: updatedConvs };
    }),

  updateMyMemberPrefs: (conversationId, userId, prefs) =>
    set((state) => {
      const updated = state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const members = c.members.map((m) => (m.userId === userId ? { ...m, ...prefs } : m));
        let unreadCount = c.unreadCount || 0;
        if (prefs.unreadMarked === true) {
          unreadCount = Math.max(unreadCount, 1);
        } else if (prefs.unreadMarked === false) {
          unreadCount = 0;
        }
        return { ...c, members, unreadCount };
      });
      return {
        conversations: sortConversationsForSidebar(updated, userId || state.currentUserId || undefined),
      };
    }),

  removeConversation: (conversationId) =>
    set((state) => {
      const nextConvs = state.conversations.filter((c) => c.id !== conversationId);
      const nextMessages = { ...state.messages };
      delete nextMessages[conversationId];
      return {
        conversations: nextConvs,
        messages: nextMessages,
        activeConversationId:
          state.activeConversationId === conversationId ? null : state.activeConversationId,
      };
    }),
}));

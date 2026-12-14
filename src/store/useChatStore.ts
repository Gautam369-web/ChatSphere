import { create } from "zustand";
import { ConversationItem, ConversationMemberItem, MessageItem, UserSummary } from "@/types";
import { mergeChronologicalMessages, sortConversationsForSidebar } from "@/lib/utils";

export interface ActiveCallState {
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
  conversations: ConversationItem[];
  activeConversationId: string | null;
  messages: Record<string, MessageItem[]>; // conversationId -> messages
  messageCursors: Record<string, string | null>;
  hasMoreMessages: Record<string, boolean>;
  onlineUsers: Set<string>;
  userLastSeen: Record<string, string>;
  presenceSynced: boolean;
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
  setMessages: (conversationId: string, messages: MessageItem[]) => void;
  syncMessages: (
    conversationId: string,
    messages: MessageItem[],
    nextCursor?: string | null,
    prepend?: boolean
  ) => void;
  addMessage: (conversationId: string, message: MessageItem, currentUserId?: string) => void;
  updateMessage: (conversationId: string, messageId: string, updates: Partial<MessageItem>) => void;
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
  conversations: [],
  activeConversationId: null,
  messages: {},
  messageCursors: {},
  hasMoreMessages: {},
  onlineUsers: new Set(),
  userLastSeen: {},
  presenceSynced: false,
  typingUsers: {},
  recordingUsers: {},
  infoPanelOpen: false,
  replyingTo: null,
  activeCall: null,
  searchQuery: "",
  liveNotification: null,

  setCurrentUserId: (id) => set({ currentUserId: id }),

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
    set((state) => {
      // Clear replying to when switching conversations
      return { activeConversationId: id, replyingTo: null };
    }),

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
      return {
        messages: {
          ...state.messages,
          [conversationId]: merged,
        },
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
      const currentMessages = state.messages[conversationId] || [];
      // Prevent duplicates by checking if message with same id or optimistic content already exists
      const existingIndex = currentMessages.findIndex(
        (m) => m.id === message.id || (m.isOptimistic && m.content === message.content && m.senderId === message.senderId)
      );

      const isDuplicate = existingIndex >= 0;
      let updatedMessages: MessageItem[];
      if (isDuplicate) {
        updatedMessages = [...currentMessages];
        updatedMessages[existingIndex] = message;
      } else {
        updatedMessages = [...currentMessages, message];
      }

      const shouldIncrementUnread =
        !isDuplicate &&
        state.activeConversationId !== conversationId &&
        (!currentUserId || message.senderId !== currentUserId);

      // Also update conversation preview in list
      const updatedConvs = state.conversations.map((c) => {
        if (c.id === conversationId) {
          return {
            ...c,
            updatedAt: message.createdAt,
            messages: [message],
            unreadCount:
              state.activeConversationId === conversationId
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
      const updatedMessages = currentMessages.map((m) =>
        m.id === messageId ? { ...m, ...updates } : m
      );
      return {
        messages: {
          ...state.messages,
          [conversationId]: updatedMessages,
        },
      };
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

"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { useSession, signOut } from "next-auth/react";
import { formatTime, formatDateDivider } from "@/lib/utils";
import { requestAndEnableDeviceNotifications } from "@/lib/notifications";
import { useChatStore } from "@/store/useChatStore";
import { ConversationItem } from "@/types";
import { InstallAppPrompt } from "@/components/ui/InstallAppPrompt";
import {
  Search,
  Plus,
  Pin,
  CheckCheck,
  Check,
  VolumeX,
  Users,
  Image as ImageIcon,
  Mic,
  FileText,
  KeyRound,
  Copy,
  Zap,
  RotateCw,
  Trash2,
  MoreVertical,
  BellOff,
  Bell,
  Mail,
  X,
  AlertTriangle,
} from "lucide-react";
import { ConversationListSkeleton } from "@/components/ui/Skeleton";

interface ConversationListProps {
  isLoading?: boolean;
  onSelectConversation: (id: string) => void;
  onOpenNewChatModal: () => void;
}

export function ConversationList({
  isLoading = false,
  onSelectConversation,
  onOpenNewChatModal,
}: ConversationListProps) {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;

  const {
    conversations,
    setConversations,
    syncMessages,
    upsertConversation,
    removeConversation,
    setActiveConversationId,
    activeConversationId,
    onlineUsers,
    presenceSynced,
    typingUsers,
    searchQuery,
    setSearchQuery,
  } = useChatStore();

  const [activeFilter, setActiveFilter] = useState<"all" | "direct" | "groups" | "unread">("all");
  const [connectInput, setConnectInput] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [connectStatus, setConnectStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>("granted");

  useEffect(() => {
    const syncPerm = () => {
      if (typeof window !== "undefined" && "Notification" in window) {
        setNotifPerm(Notification.permission);
      } else {
        setNotifPerm("unsupported");
      }
    };
    syncPerm();
    window.addEventListener("chatsphere:push_status", syncPerm);
    return () => {
      window.removeEventListener("chatsphere:push_status", syncPerm);
    };
  }, []);

  // WhatsApp-style long-press context menu & delete dialog state
  const [selectedConvForMenu, setSelectedConvForMenu] = useState<ConversationItem | null>(null);
  const [convToDelete, setConvToDelete] = useState<ConversationItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressRef = useRef(false);
  const touchStartPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const handleItemTouchStart = (conv: ConversationItem, e: React.TouchEvent) => {
    isLongPressRef.current = false;
    touchStartPosRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(40); } catch {}
      }
      setSelectedConvForMenu(conv);
    }, 450);
  };

  const handleItemTouchMove = (e: React.TouchEvent) => {
    const diffX = Math.abs(e.touches[0].clientX - touchStartPosRef.current.x);
    const diffY = Math.abs(e.touches[0].clientY - touchStartPosRef.current.y);
    if (diffX > 10 || diffY > 10) {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    }
  };

  const handleItemTouchEnd = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  };

  const handleConfirmDelete = async () => {
    if (!convToDelete) return;
    try {
      setIsDeleting(true);
      const res = await fetch(`/api/conversations/${convToDelete.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        removeConversation(convToDelete.id);
        if (activeConversationId === convToDelete.id) {
          setActiveConversationId(null);
        }
        setConvToDelete(null);
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          try { navigator.vibrate(30); } catch {}
        }
      }
    } catch (err) {
      console.error("Failed to delete chat:", err);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRefresh = async () => {
    try {
      setIsRefreshing(true);
      const res = await fetch("/api/conversations");
      if (res.ok) {
        const data = await res.json();
        setConversations(data.conversations || []);
      }
      if (activeConversationId) {
        const msgRes = await fetch(`/api/conversations/${activeConversationId}/messages?limit=50`);
        if (msgRes.ok) {
          const msgData = await msgRes.json();
          syncMessages(activeConversationId, msgData.messages || [], msgData.nextCursor ?? null);
        }
      }
    } catch (err) {
      console.error("Refresh error:", err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const myConnectCode = session?.user?.connectCode || "45632";

  const handleConnectByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectInput.trim()) return;

    try {
      setIsConnecting(true);
      setConnectStatus(null);

      const res = await fetch("/api/conversations/connect-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: connectInput.trim() }),
      });

      const data = await res.json();

      if (!res.ok) {
        setConnectStatus(data.error || "Could not connect with this ID");
        return;
      }

      if (data.conversation) {
        upsertConversation(data.conversation);
        setActiveConversationId(data.conversation.id);
        setConnectInput("");
        setConnectStatus("Connected successfully!");
        setTimeout(() => setConnectStatus(null), 3000);
      }
    } catch {
      setConnectStatus("Failed to connect via Direct ID");
    } finally {
      setIsConnecting(false);
    }
  };

  const copyMyCode = () => {
    navigator.clipboard.writeText(myConnectCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Filter conversations
  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      // Tab filter
      if (activeFilter === "direct" && c.isGroup) return false;
      if (activeFilter === "groups" && !c.isGroup) return false;
      if (activeFilter === "unread" && (!c.unreadCount || c.unreadCount === 0)) return false;

      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (c.isGroup) {
          return c.name?.toLowerCase().includes(q);
        }
        const otherMember = c.members.find((m) => m.userId !== currentUserId);
        const nameMatch = otherMember?.user?.name?.toLowerCase().includes(q);
        const usernameMatch = otherMember?.user?.username?.toLowerCase().includes(q);
        const lastMsgMatch = c.messages[0]?.content?.toLowerCase().includes(q);
        return nameMatch || usernameMatch || lastMsgMatch;
      }

      return true;
    });
  }, [conversations, activeFilter, searchQuery, currentUserId]);

  const getConversationDetails = (conv: ConversationItem) => {
    if (conv.isGroup) {
      return {
        title: conv.name || "Group Chat",
        avatar: conv.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${conv.id}`,
        isOnline: false,
        statusText: `${conv.members.length} members`,
      };
    }

    const otherMember = conv.members.find((m) => m.userId !== currentUserId);
    const otherUser = otherMember?.user;
    const isOnline = otherUser
      ? presenceSynced
        ? onlineUsers.has(otherUser.id)
        : onlineUsers.has(otherUser.id) || otherUser.isOnline
      : false;

    return {
      title: otherUser?.name || otherUser?.username || "Direct Chat",
      avatar: otherUser?.image || `https://api.dicebear.com/7.x/initials/svg?seed=${otherUser?.name || "U"}`,
      isOnline,
      statusText: isOnline ? "online" : "offline",
    };
  };

  const renderLastMessagePreview = (conv: ConversationItem) => {
    const isTyping = typingUsers[conv.id] && typingUsers[conv.id].size > 0;
    if (isTyping) {
      const typers = Array.from(typingUsers[conv.id]).join(", ");
      return (
        <span className="text-indigo-500 dark:text-indigo-400 font-medium italic animate-pulse">
          {typers} {typingUsers[conv.id].size > 1 ? "are" : "is"} typing...
        </span>
      );
    }

    const lastMsg = conv.messages[0];
    if (!lastMsg) {
      return <span className="text-slate-400 dark:text-slate-500 italic">No messages yet</span>;
    }

    const isMine = lastMsg.senderId === currentUserId;

    return (
      <div className="flex items-center gap-1.5 truncate text-slate-500 dark:text-slate-400">
        {isMine && (
          <span className="text-slate-400 dark:text-slate-500 shrink-0">
            {lastMsg.status === "SEEN" ? (
              <CheckCheck className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
            ) : lastMsg.status === "DELIVERED" ? (
              <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
            ) : (
              <Check className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
            )}
          </span>
        )}

        {lastMsg.type === "IMAGE" ? (
          <span className="flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
            <span>Photo</span>
          </span>
        ) : lastMsg.type === "VOICE" ? (
          <span className="flex items-center gap-1">
            <Mic className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>Voice message ({lastMsg.voiceDuration || 0}s)</span>
          </span>
        ) : lastMsg.type === "FILE" ? (
          <span className="flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
            <span className="truncate">{lastMsg.fileName || "File"}</span>
          </span>
        ) : (
          <span className="truncate">{lastMsg.content}</span>
        )}
      </div>
    );
  };

  return (
    <div className="w-full md:w-80 lg:w-96 h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800/70 flex flex-col shrink-0 pb-[max(4rem,calc(4rem+env(safe-area-inset-bottom)))] md:pb-0 transition-colors duration-200">
      {/* Header & Search */}
      <div className="p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800/70 flex flex-col gap-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2 text-balance">
            <img src="/icons/logo.png" alt="ChatSphere" className="size-6 object-contain shrink-0 !outline-none" />
            <span>Messages</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium tabular-nums">
              {conversations.length}
            </span>
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="Refresh conversations and messages"
              className="size-10 sm:size-9 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
              title="Refresh messages and status"
            >
              <RotateCw className={`w-4 h-4 ${isRefreshing ? "animate-spin text-indigo-500" : ""}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenNewChatModal}
              aria-label="Start new chat or group"
              className="size-10 sm:size-9 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center transition-colors shadow-sm active:scale-95 cursor-pointer"
              title="Start New Chat or Group"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Direct Connect ID Card */}
        <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <span>Your Direct ID</span>
            </span>
            <button
              type="button"
              onClick={copyMyCode}
              aria-label={`Copy your Direct ID ${myConnectCode}`}
              className="min-h-[30px] flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 text-xs font-mono font-bold tabular-nums transition-colors active:scale-95 cursor-pointer"
              title="Click to copy your Direct ID"
            >
              <span>{myConnectCode}</span>
              <Copy className="w-3 h-3 text-indigo-100" aria-hidden="true" />
              {copied && <span className="text-[10px] text-emerald-200 font-sans">Copied</span>}
            </button>
          </div>

          <form onSubmit={handleConnectByCode} className="flex items-center gap-1.5">
            <input
              type="text"
              value={connectInput}
              onChange={(e) => setConnectInput(e.target.value)}
              aria-label="Enter user Direct ID to connect"
              placeholder="Connect by ID (e.g. 45632)"
              className="flex-1 min-w-0 min-h-[38px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl py-1.5 px-3 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 font-mono"
            />
            <button
              type="submit"
              disabled={isConnecting || !connectInput.trim()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 transition-colors active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isConnecting ? "..." : "Connect"}</span>
            </button>
          </form>

          {connectStatus && (
            <p
              role="status"
              className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/10 px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-500/20 text-pretty"
            >
              {connectStatus}
            </p>
          )}
        </div>

        {/* Search input with Ctrl+K badge */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search chats, people, or messages"
            placeholder="Search chats, people, messages..."
            className="w-full min-h-[40px] bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl py-2 pl-9 pr-3 sm:pr-14 text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-colors"
          />
          <kbd className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 rounded text-[10px] font-mono border border-slate-300 dark:border-slate-700">
            Ctrl+K
          </kbd>
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Conversation filters">
          {(["all", "direct", "groups", "unread"] as const).map((filter) => (
            <button
              key={filter}
              type="button"
              role="tab"
              aria-selected={activeFilter === filter}
              onClick={() => setActiveFilter(filter)}
              className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors shrink-0 cursor-pointer ${
                activeFilter === filter
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800"
              }`}
            >
              {filter}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation List Scroll Area */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/40 p-2 space-y-0.5">
        {notifPerm !== "granted" && notifPerm !== "unsupported" && (
          <div className="mb-2 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200 text-pretty leading-snug">
                {notifPerm === "denied"
                  ? "Notifications blocked — allow site notifications in browser settings."
                  : "Enable alerts so messages appear in your notification bar even when closed."}
              </p>
            </div>
            {notifPerm === "default" && (
              <button
                type="button"
                onClick={async () => {
                  const p = await requestAndEnableDeviceNotifications();
                  setNotifPerm(p);
                }}
                className="min-h-[32px] px-3 py-1 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
              >
                Enable
              </button>
            )}
          </div>
        )}
        <InstallAppPrompt className="mb-2" />
        {isLoading && conversations.length === 0 ? (
          <ConversationListSkeleton count={6} />
        ) : filteredConversations.length === 0 ? (
          <div className="h-52 flex flex-col items-center justify-center text-center p-4 gap-2">
            <p className="text-sm text-slate-700 dark:text-slate-200 font-semibold text-balance">
              No conversations found
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 text-pretty max-w-[220px]">
              {searchQuery || activeFilter !== "all"
                ? "Try clearing your search or filter to see all chats."
                : "Start a new direct chat or group to begin messaging."}
            </p>
            {searchQuery || activeFilter !== "all" ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setActiveFilter("all");
                }}
                className="mt-1 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenNewChatModal}
                className="mt-1 min-h-[36px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Start a New Chat
              </button>
            )}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const details = getConversationDetails(conv);
            const isSelected = activeConversationId === conv.id;
            const lastMsg = conv.messages[0];

            return (
              <div
                key={conv.id}
                role="button"
                tabIndex={0}
                aria-current={isSelected ? "true" : undefined}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectConversation(conv.id);
                  }
                }}
                onTouchStart={(e) => handleItemTouchStart(conv, e)}
                onTouchMove={handleItemTouchMove}
                onTouchEnd={handleItemTouchEnd}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setSelectedConvForMenu(conv);
                }}
                onClick={() => {
                  if (isLongPressRef.current) {
                    isLongPressRef.current = false;
                    return;
                  }
                  onSelectConversation(conv.id);
                }}
                className={`p-2.5 sm:p-3 rounded-2xl flex items-center gap-3 cursor-pointer transition-colors duration-150 relative select-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  isSelected
                    ? "bg-indigo-50 dark:bg-indigo-600/15 border border-indigo-200 dark:border-indigo-500/30"
                    : "hover:bg-slate-100 dark:hover:bg-slate-800/40 border border-transparent"
                }`}
              >
                {/* Avatar with Presence Indicator */}
                <div className="relative shrink-0">
                  <div className="size-12 rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-800 ring-1 ring-black/5 dark:ring-white/10">
                    <img
                      src={details.avatar}
                      alt={details.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {conv.isGroup ? (
                    <span className="absolute -bottom-1 -right-1 size-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 ring-2 ring-white dark:ring-slate-950 flex items-center justify-center text-[10px]">
                      <Users className="w-3 h-3 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full ring-2 ring-white dark:ring-slate-950 ${
                        details.isOnline ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"
                      }`}
                    />
                  )}
                </div>

                {/* Info & Last message snippet */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {details.title}
                    </h3>
                    {lastMsg && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        {formatTime(lastMsg.createdAt)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="truncate min-w-0 flex-1">
                      {renderLastMessagePreview(conv)}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Unread Counter Badge */}
                      {(conv.unreadCount || 0) > 0 && (
                        <span className="px-1.5 py-0.5 bg-indigo-600 text-white font-bold rounded-full text-[10px] min-w-[18px] text-center shrink-0 tabular-nums">
                          {conv.unreadCount}
                        </span>
                      )}

                      {/* 3-dots options button on hover (desktop) */}
                      <button
                        type="button"
                        aria-label={`Options for ${details.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedConvForMenu(conv);
                        }}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700/70 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-opacity hidden sm:flex items-center justify-center cursor-pointer"
                        title="Chat options"
                      >
                        <MoreVertical className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* WhatsApp-Style Long-Press Bottom Sheet / Context Menu */}
      {selectedConvForMenu && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex flex-col justify-end sm:justify-center sm:items-center p-0 sm:p-4 animate-in fade-in duration-200"
          onClick={() => setSelectedConvForMenu(null)}
        >
          <div
            className="w-full sm:max-w-sm bg-white dark:bg-[#1f2c34] rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-in slide-in-from-bottom duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header info */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0">
                  <img
                    src={getConversationDetails(selectedConvForMenu).avatar}
                    alt={getConversationDetails(selectedConvForMenu).title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                    {getConversationDetails(selectedConvForMenu).title}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {selectedConvForMenu.isGroup
                      ? `${selectedConvForMenu.members.length} members`
                      : getConversationDetails(selectedConvForMenu).isOnline
                      ? "Online"
                      : "Direct message"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close chat options"
                onClick={() => setSelectedConvForMenu(null)}
                className="size-9 flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Menu Options */}
            <div className="py-2 text-sm text-slate-700 dark:text-slate-200">
              {/* Delete chat / Delete user */}
              <button
                type="button"
                onClick={() => {
                  setConvToDelete(selectedConvForMenu);
                  setSelectedConvForMenu(null);
                }}
                className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 transition font-medium cursor-pointer"
              >
                <Trash2 className="w-5 h-5 text-rose-500 shrink-0" />
                <span>Delete chat</span>
              </button>

              {/* Pin / Unpin */}
              <button
                type="button"
                onClick={() => {
                  setSelectedConvForMenu(null);
                }}
                className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
              >
                <Pin className="w-5 h-5 text-slate-400 shrink-0" />
                <span>Pin chat</span>
              </button>

              {/* Mute */}
              <button
                type="button"
                onClick={() => {
                  setSelectedConvForMenu(null);
                }}
                className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
              >
                <BellOff className="w-5 h-5 text-slate-400 shrink-0" />
                <span>Mute notifications</span>
              </button>

              {/* Mark as unread */}
              <button
                type="button"
                onClick={() => {
                  if (selectedConvForMenu) {
                    const hasUnread = (selectedConvForMenu.unreadCount || 0) > 0;
                    upsertConversation({ ...selectedConvForMenu, unreadCount: hasUnread ? 0 : 1 });
                  }
                  setSelectedConvForMenu(null);
                }}
                className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
              >
                <Mail className="w-5 h-5 text-slate-400 shrink-0" />
                <span>
                  {(selectedConvForMenu.unreadCount || 0) > 0 ? "Mark as read" : "Mark as unread"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp-Style Delete Confirmation Modal */}
      {convToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-conv-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => {
            if (!isDeleting) setConvToDelete(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#233138] rounded-2xl p-5 shadow-2xl border border-slate-200 dark:border-slate-700/80 space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="size-10 rounded-full bg-rose-500/15 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-500" aria-hidden="true" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 id="delete-conv-title" className="text-base font-bold text-slate-900 dark:text-white text-balance">
                  Delete this chat?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
                  Messages and media with{" "}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {getConversationDetails(convToDelete).title}
                  </span>{" "}
                  will be permanently deleted.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConvToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-md shadow-rose-600/30 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeleting ? "Deleting..." : "Delete Chat"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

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
  onOpenCommandPalette?: () => void;
}

export function ConversationList({
  isLoading = false,
  onSelectConversation,
  onOpenNewChatModal,
  onOpenCommandPalette,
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
  const [showDirectIdDrawer, setShowDirectIdDrawer] = useState(false);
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
      const [convRes, msgRes] = await Promise.all([
        fetch("/api/conversations"),
        activeConversationId
          ? fetch(`/api/conversations/${activeConversationId}/messages?limit=50`)
          : Promise.resolve(null),
      ]);
      if (convRes.ok) {
        const data = await convRes.json();
        setConversations(data.conversations || []);
      }
      if (msgRes?.ok && activeConversationId) {
        const msgData = await msgRes.json();
        syncMessages(activeConversationId, msgData.messages || [], msgData.nextCursor ?? null);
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
            <ImageIcon className="w-3.5 h-3.5 text-[#15803d] dark:text-[#25D366]" />
            <span>Photo</span>
          </span>
        ) : lastMsg.type === "VOICE" ? (
          <span className="flex items-center gap-1">
            <Mic className="w-3.5 h-3.5 text-[#15803d] dark:text-[#25D366]" />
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

  const unreadWaiting = conversations
    .filter((c) => (c.unreadCount || 0) > 0)
    .map((c) => ({ conv: c, ...getConversationDetails(c) }));

  const onlineWaiting = conversations
    .filter((c) => !c.isGroup && getConversationDetails(c).isOnline)
    .map((c) => ({ conv: c, ...getConversationDetails(c) }));

  const waitingPeople = unreadWaiting.length > 0 ? unreadWaiting : onlineWaiting;
  const heroMedia = session?.user?.image || null;
  const isHeroVideo = Boolean(heroMedia && /\.(mp4|webm|mov)(\?|$)/i.test(heroMedia));

  return (
    <div className="w-full md:w-80 lg:w-96 h-full bg-[#f6f7f8] dark:bg-[#0b141a] border-r border-slate-200/80 dark:border-white/10 flex flex-col shrink-0 transition-colors duration-200">
      {/* iOS Full-Width Hero Header with Floating Glass Controls */}
      <div className="relative overflow-hidden shrink-0">
        {heroMedia && (
          isHeroVideo ? (
            <video
              src={heroMedia}
              autoPlay
              loop
              muted
              playsInline
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-35 dark:opacity-30 pointer-events-none"
            />
          ) : (
            <img
              src={heroMedia}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 w-full h-full object-cover opacity-25 dark:opacity-25 scale-105 pointer-events-none !outline-none"
            />
          )
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-white/55 via-white/80 to-[#f6f7f8] dark:from-black/45 dark:via-[#0b141a]/80 dark:to-[#0b141a] backdrop-blur-[2px] pointer-events-none"
        />

        <div className="relative z-10 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 flex flex-col gap-3">
          {/* Top Floating Glass Circle Controls */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowDirectIdDrawer((v) => !v)}
              aria-expanded={showDirectIdDrawer}
              aria-label={`Direct ID ${myConnectCode}`}
              className="min-h-[38px] px-3 rounded-full bg-white/75 dark:bg-white/10 backdrop-blur-xl border border-white/80 dark:border-white/15 shadow-xs flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-white hover:bg-white/95 dark:hover:bg-white/15 transition-colors cursor-pointer"
              title="Tap to share or connect by Direct ID"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#15803d] dark:text-[#25D366]" aria-hidden="true" />
              <span className="font-mono tabular-nums">{myConnectCode}</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-label="Refresh conversations and messages"
                className="size-10 rounded-full bg-white/75 dark:bg-white/10 backdrop-blur-xl border border-white/80 dark:border-white/15 text-slate-800 dark:text-white shadow-xs flex items-center justify-center hover:bg-white/95 dark:hover:bg-white/15 transition-colors active:scale-95 disabled:opacity-50 cursor-pointer"
                title="Refresh messages and status"
              >
                <RotateCw className={`w-4 h-4 ${isRefreshing ? "animate-spin text-[#25D366]" : ""}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenNewChatModal}
                aria-label="Start new chat or group"
                className="size-10 rounded-full bg-[#25D366] hover:bg-[#1DAB61] text-[#042f1a] shadow-sm flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
                title="New Chat or Group"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Large Hero Title + Who's Waiting Strip */}
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-[32px] leading-none font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Chats
              </h1>
              <img
                src="/icons/logo.png"
                alt="ChatSphere"
                className="size-7 object-contain opacity-90 !outline-none"
              />
            </div>

            <div className="flex items-center gap-2 min-h-[24px]">
              {waitingPeople.length > 0 ? (
                <>
                  <div className="flex -space-x-1.5 shrink-0">
                    {waitingPeople.slice(0, 4).map((person) => (
                      <button
                        key={person.conv.id}
                        type="button"
                        onClick={() => onSelectConversation(person.conv.id)}
                        title={`Open chat with ${person.title}`}
                        className="size-6 rounded-full overflow-hidden ring-2 ring-white dark:ring-[#0b141a] bg-slate-200 dark:bg-slate-800 cursor-pointer transition-transform hover:scale-105"
                      >
                        <img src={person.avatar} alt={person.title} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                    {unreadWaiting.length > 0 ? (
                      <>
                        <span className="text-[#15803d] dark:text-[#25D366] font-semibold tabular-nums">
                          {unreadWaiting.length} waiting
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                        <span>{unreadWaiting.slice(0, 2).map((w) => w.title).join(", ")}</span>
                      </>
                    ) : (
                      <>
                        <span className="inline-block size-1.5 rounded-full bg-[#25D366] mr-1.5 align-middle" />
                        <span className="tabular-nums">{onlineWaiting.length} online</span>
                        <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                        <span>{onlineWaiting.slice(0, 2).map((w) => w.title).join(", ")}</span>
                      </>
                    )}
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  All caught up · <span className="tabular-nums">{conversations.length}</span> chats
                </p>
              )}
            </div>
          </div>

          {/* Collapsible Direct Connect ID Panel (stays hidden so hero stays calm) */}
          {showDirectIdDrawer && (
            <div className="p-2.5 rounded-2xl bg-white/90 dark:bg-[#1c1c1e]/95 backdrop-blur-md border border-slate-200/80 dark:border-white/10 shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Your Direct ID
                </span>
                <button
                  type="button"
                  onClick={copyMyCode}
                  aria-label={`Copy your Direct ID ${myConnectCode}`}
                  className="min-h-[28px] flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#D9FDD3] dark:bg-[#103629] text-[#0B5D2E] dark:text-[#25D366] text-xs font-mono font-bold tabular-nums cursor-pointer"
                >
                  <span>{myConnectCode}</span>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  {copied && <span className="text-[10px] font-sans">Copied</span>}
                </button>
              </div>

              <form onSubmit={handleConnectByCode} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={connectInput}
                  onChange={(e) => setConnectInput(e.target.value)}
                  aria-label="Enter user Direct ID to connect"
                  placeholder="Enter ID to connect..."
                  className="flex-1 min-w-0 min-h-[36px] bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-full py-1 px-3 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#25D366]/60 font-mono"
                />
                <button
                  type="submit"
                  disabled={isConnecting || !connectInput.trim()}
                  className="min-h-[36px] px-3.5 py-1 rounded-full bg-[#25D366] hover:bg-[#1DAB61] text-[#042f1a] text-xs font-semibold flex items-center gap-1 transition-colors disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isConnecting ? "..." : "Connect"}</span>
                </button>
              </form>

              {connectStatus && (
                <p role="status" className="text-[11px] font-medium text-slate-700 dark:text-slate-200 px-1 text-pretty">
                  {connectStatus}
                </p>
              )}
            </div>
          )}

          {/* Glass Search Bar */}
          <div className="relative flex items-center gap-2 rounded-full bg-white/80 dark:bg-white/[0.09] backdrop-blur-xl border border-slate-200/80 dark:border-white/10 px-3 min-h-[42px] shadow-xs focus-within:ring-2 focus-within:ring-[#25D366]/50 transition-shadow">
            <button
              type="button"
              onClick={() => onOpenCommandPalette?.()}
              aria-label="Quick jump search"
              title="Quick Jump (Ctrl+K)"
              className="size-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0 cursor-pointer transition-colors"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search chats or messages"
              placeholder="Search chats or messages"
              className="flex-1 min-w-0 bg-transparent text-base sm:text-sm text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="size-6 rounded-full bg-slate-200 dark:bg-white/15 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 bg-slate-200/70 dark:bg-white/10 text-slate-500 dark:text-slate-400 rounded-md text-[10px] font-mono">
                ⌘K
              </kbd>
            )}
          </div>

          {/* Soft Filter Pills with Active WhatsApp Green */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Conversation filters">
            {(["all", "unread", "direct", "groups"] as const).map((filter) => (
              <button
                key={filter}
                type="button"
                role="tab"
                aria-selected={activeFilter === filter}
                onClick={() => setActiveFilter(filter)}
                className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold capitalize transition-colors shrink-0 cursor-pointer ${
                  activeFilter === filter
                    ? "bg-[#D9FDD3] text-[#0B5D2E] dark:bg-[#103629] dark:text-[#25D366]"
                    : "bg-slate-200/65 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/[0.14]"
                }`}
              >
                {filter}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Conversation List Scroll Area (Standard Grid Whitespace + Lifted Unread Cards) */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 pt-1.5 pb-24 md:pb-3 space-y-1.5">
        {notifPerm !== "granted" && notifPerm !== "unsupported" && (
          <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 p-2.5 flex items-center justify-between gap-2">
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
                className="min-h-[32px] px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
              >
                Enable
              </button>
            )}
          </div>
        )}
        <InstallAppPrompt />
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
                className="mt-1 min-h-[36px] px-4 py-1.5 rounded-full bg-slate-200/80 hover:bg-slate-200 dark:bg-white/10 dark:hover:bg-white/15 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer"
              >
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenNewChatModal}
                className="mt-1 min-h-[36px] px-4 py-1.5 rounded-full bg-[#25D366] hover:bg-[#1DAB61] text-[#042f1a] text-xs font-semibold transition-colors cursor-pointer"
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
            const unreadCount = conv.unreadCount || 0;
            const isUnread = unreadCount > 0;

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
                className={`p-3 rounded-2xl flex items-center gap-3.5 cursor-pointer transition-colors duration-150 relative select-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366] ${
                  isUnread
                    ? "bg-white dark:bg-[#1c1c1e] shadow-sm shadow-slate-900/5 dark:shadow-black/35 ring-1 ring-slate-200/80 dark:ring-white/10"
                    : isSelected
                    ? "bg-white/80 dark:bg-white/[0.08] ring-1 ring-slate-200/70 dark:ring-white/10"
                    : "bg-transparent hover:bg-white/60 dark:hover:bg-white/[0.04]"
                }`}
              >
                {/* Circular iOS Avatar with Presence Indicator */}
                <div className="relative shrink-0">
                  <div className="size-12 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 ring-1 ring-black/5 dark:ring-white/10">
                    <img
                      src={details.avatar}
                      alt={details.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {conv.isGroup ? (
                    <span className="absolute -bottom-0.5 -right-0.5 size-5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 ring-2 ring-white dark:ring-[#0b141a] flex items-center justify-center">
                      <Users className="w-2.5 h-2.5 text-[#15803d] dark:text-[#25D366]" aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      className={`absolute bottom-0 right-0 size-3.5 rounded-full ring-2 ring-white dark:ring-[#0b141a] ${
                        details.isOnline ? "bg-[#25D366]" : "bg-slate-300 dark:bg-slate-600"
                      }`}
                    />
                  )}
                </div>

                {/* Info & Last message snippet */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <h3 className="text-[15px] leading-snug font-semibold text-slate-950 dark:text-white truncate">
                      {details.title}
                    </h3>
                    {lastMsg && (
                      <span
                        className={`text-xs shrink-0 tabular-nums ${
                          isUnread
                            ? "text-[#15803d] dark:text-[#25D366] font-semibold"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {formatTime(lastMsg.createdAt)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <div
                      className={`truncate min-w-0 flex-1 ${
                        isUnread ? "text-slate-800 dark:text-slate-200 font-medium" : ""
                      }`}
                    >
                      {renderLastMessagePreview(conv)}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* WhatsApp Green Unread Counter Badge */}
                      {isUnread && (
                        <span className="px-2 py-0.5 bg-[#25D366] text-[#042f1a] font-bold rounded-full text-[11px] min-w-[20px] text-center shrink-0 tabular-nums">
                          {unreadCount}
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

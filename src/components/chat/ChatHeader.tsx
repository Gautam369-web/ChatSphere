"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { formatLastSeen } from "@/lib/utils";
import { useChatStore } from "@/store/useChatStore";
import { useSocket } from "@/hooks/useSocket";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import {
  AdaptiveGlassButtonGroup,
  AdaptiveGlassButtonGroupItem,
  AdaptiveGlassMenu,
  AdaptiveGlassMenuContent,
  AdaptiveGlassMenuItem,
  AdaptiveGlassMenuSeparator,
  AdaptiveGlassMenuTrigger,
} from "@/components/ui/AdaptiveGlass";
import { ConversationItem } from "@/types";
import {
  Phone,
  Video,
  ArrowLeft,
  Pin,
  MoreVertical,
  RotateCw,
  Trash2,
  Info,
  Eraser,
  Search,
  X,
  Mic,
} from "lucide-react";

interface ChatHeaderProps {
  conversation: ConversationItem;
  onBackMobile?: () => void;
  onInitiateCall: (callType: "audio" | "video") => void;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
}

export function ChatHeader({
  conversation,
  onBackMobile,
  onInitiateCall,
  searchQuery = "",
  onSearchQueryChange,
}: ChatHeaderProps) {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;

  const {
    onlineUsers,
    userLastSeen,
    presenceSynced,
    typingUsers,
    recordingUsers,
    toggleInfoPanel,
    setMessages,
    syncMessages,
    setConversations,
    conversations,
    removeConversation,
    setActiveConversationId,
    setReplyingTo,
  } = useChatStore();
  const { emitClearChat, emitDeleteConversation } = useSocket();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [, setTimeTick] = useState(0);

  useEffect(() => {
    setIsSearchOpen(false);
  }, [conversation.id]);

  // Re-render every 30s so relative "last seen" stays accurate in real time
  useEffect(() => {
    const interval = setInterval(() => {
      setTimeTick((t) => t + 1);
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleConfirmClearChat = async () => {
    try {
      setIsClearing(true);
      const memberIds = conversation.members.map((m) => m.userId);
      const res = await fetch(`/api/conversations/${conversation.id}/messages`, {
        method: "DELETE",
      });
      if (res.ok) {
        setMessages(conversation.id, []);
        setConversations(
          conversations.map((conv) =>
            conv.id === conversation.id
              ? { ...conv, messages: [], pinnedMessages: [], unreadCount: 0 }
              : conv
          )
        );
        setReplyingTo(null);
        emitClearChat(conversation.id, memberIds);
        setShowClearModal(false);
        if (typeof navigator !== "undefined" && navigator.vibrate) {
          try { navigator.vibrate(30); } catch {}
        }
      }
    } catch (err) {
      console.error("Failed to clear chat:", err);
    } finally {
      setIsClearing(false);
    }
  };

  const handleConfirmDelete = async () => {
    try {
      setIsDeleting(true);
      const memberIds = conversation.members.map((m) => m.userId);
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        if (!conversation.isGroup) {
          emitDeleteConversation(conversation.id, memberIds);
        }
        removeConversation(conversation.id);
        setActiveConversationId(null);
        setShowDeleteModal(false);
        if (onBackMobile) {
          onBackMobile();
        }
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
      const [msgRes, convRes] = await Promise.all([
        fetch(`/api/conversations/${conversation.id}/messages?limit=50`),
        fetch("/api/conversations"),
      ]);
      if (msgRes.ok) {
        const msgData = await msgRes.json();
        syncMessages(conversation.id, msgData.messages || [], msgData.nextCursor ?? null);
      }
      if (convRes.ok) {
        const convData = await convRes.json();
        setConversations(convData.conversations || []);
      }
    } catch (err) {
      console.error("Refresh error in ChatHeader:", err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const otherMember = conversation.members.find((m) => m.userId !== currentUserId);
  const otherUser = otherMember?.user;
  const isOnline = otherUser
    ? presenceSynced
      ? onlineUsers.has(otherUser.id)
      : onlineUsers.has(otherUser.id) || otherUser.isOnline
    : false;
  const lastSeenValue = otherUser ? userLastSeen[otherUser.id] || otherUser.lastSeen : null;

  const typers = typingUsers[conversation.id];
  const isTyping = typers && typers.size > 0;
  const recorders = recordingUsers[conversation.id];
  const isRecordingAudio = recorders && recorders.size > 0;

  const title = conversation.isGroup
    ? conversation.name || "Group Chat"
    : otherUser?.name || otherUser?.username || "Chat";

  const avatar = conversation.isGroup
    ? conversation.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${conversation.id}`
    : otherUser?.image || `https://api.dicebear.com/7.x/initials/svg?seed=${otherUser?.name || "U"}`;

  const getSubtitle = () => {
    if (isRecordingAudio) {
      const names = Array.from(recorders).join(", ");
      return (
        <span className="text-[#15803d] dark:text-[#25D366] font-medium flex items-center gap-1 animate-pulse">
          <Mic className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {conversation.isGroup ? `${names} recording audio...` : "recording audio..."}
          </span>
        </span>
      );
    }
    if (isTyping) {
      const names = Array.from(typers).join(", ");
      return (
        <span className="text-[#0a6cff] dark:text-[#5aa9ff] font-medium italic animate-pulse">
          {names} typing...
        </span>
      );
    }
    if (conversation.isGroup) {
      return <span>{conversation.members.length} members</span>;
    }
    if (isOnline) {
      return <span className="text-[#15803d] dark:text-[#25D366] font-medium">online</span>;
    }
    if (lastSeenValue) {
      return <span>last seen {formatLastSeen(lastSeenValue)}</span>;
    }
    return <span>Offline</span>;
  };

  const pinnedCount = conversation.pinnedMessages?.length || 0;

  return (
    <>
    <header className="@container h-16 px-2.5 sm:px-4 border-b border-black/[0.06] dark:border-white/[0.08] bg-white/65 dark:bg-[#0d0e10]/65 backdrop-blur-md rounded-none flex items-center justify-between gap-1.5 z-30 shrink-0 sticky top-0 w-full transition-colors duration-200">
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1 mr-1">
        {/* Mobile Back Button */}
        {onBackMobile && (
          <AdaptiveGlassButtonGroup
            size="sm"
            material="tinted"
            className="md:hidden bg-neutral-900 dark:bg-white text-white dark:text-neutral-900"
            aria-label="Back navigation"
          >
            <AdaptiveGlassButtonGroupItem
              reveal="Back"
              onClick={onBackMobile}
              aria-label="Back to conversations"
              title="Back to conversations"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButtonGroupItem>
          </AdaptiveGlassButtonGroup>
        )}

        {/* Avatar + Name (Tap to view Profile like WhatsApp) */}
        <button
          type="button"
          onClick={toggleInfoPanel}
          title={conversation.isGroup ? "Tap for group info" : "Tap for contact info"}
          className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 text-left cursor-pointer hover:opacity-85 active:opacity-75 transition rounded-xl py-1 pr-2"
        >
          <div className="relative shrink-0">
            <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 ring-1 ring-black/5 dark:ring-white/10">
              <img src={avatar} alt={title} className="w-full h-full object-cover" />
            </div>
            {!conversation.isGroup && (
              <span
                className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-950 ${
                  isOnline ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"
                }`}
              />
            )}
          </div>

          <div className="flex flex-col min-w-0 flex-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
              <span className="truncate">{title}</span>
              {conversation.isGroup && conversation.isPublic && (
                <span className="text-[10px] uppercase font-semibold px-1.5 py-0.2 rounded-full bg-[#0a6cff]/12 text-[#0a6cff] dark:text-[#5aa9ff] shrink-0">
                  Public
                </span>
              )}
            </h2>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 truncate">
              <span className="truncate">{getSubtitle()}</span>
              {pinnedCount > 0 && (
                <span className="flex items-center gap-1 text-[11px] text-amber-500 dark:text-amber-400 shrink-0 tabular-nums">
                  <Pin className="w-3 h-3 fill-amber-500 dark:fill-amber-400" />
                  <span>{pinnedCount}</span>
                  <span className="hidden sm:inline">pinned</span>
                </span>
              )}
            </div>
          </div>
        </button>
      </div>

      {/* Nested LiquidGlass Action Bar: Voice/Video + Clear Sync + GlassMenu 3-Dots */}
      <AdaptiveGlassButtonGroup aria-label="Conversation actions" className="shrink-0">
        {!conversation.isGroup && otherUser && (
          <AdaptiveGlassButtonGroup size="sm" material="tinted" aria-label="Call controls">
            <AdaptiveGlassButtonGroupItem
              reveal="Voice"
              className="@min-[640px]:[--glass-open:1]"
              onClick={() => onInitiateCall("audio")}
              aria-label={`Voice call ${title}`}
              title="Voice Call"
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButtonGroupItem>
            <AdaptiveGlassButtonGroupItem
              reveal="Video"
              className="@min-[640px]:[--glass-open:1]"
              onClick={() => onInitiateCall("video")}
              aria-label={`Video call ${title}`}
              title="Video Call"
            >
              <Video className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButtonGroupItem>
          </AdaptiveGlassButtonGroup>
        )}

        <AdaptiveGlassButtonGroup size="sm" material="clear" tint={0.14} aria-label="Refresh chat">
          <AdaptiveGlassButtonGroupItem
            reveal="Sync"
            onClick={handleRefresh}
            disabled={isRefreshing}
            aria-label="Refresh messages and status"
            title="Refresh Messages & Status"
          >
            <RotateCw
              className={`w-4 h-4 ${isRefreshing ? "animate-spin text-[#0a6cff] dark:text-[#5aa9ff]" : ""}`}
              aria-hidden="true"
            />
          </AdaptiveGlassButtonGroupItem>
        </AdaptiveGlassButtonGroup>

        <AdaptiveGlassMenu tempo="quick">
          <AdaptiveGlassButtonGroup size="sm" material="tinted" aria-label="More options">
            <AdaptiveGlassMenuTrigger asChild>
              <AdaptiveGlassButtonGroupItem
                aria-label="Conversation options"
                className="px-0"
                title="More options"
              >
                <MoreVertical className="w-4 h-4" aria-hidden="true" />
              </AdaptiveGlassButtonGroupItem>
            </AdaptiveGlassMenuTrigger>
          </AdaptiveGlassButtonGroup>

          <AdaptiveGlassMenuContent align="end" sideOffset={8}>
            <AdaptiveGlassMenuItem onSelect={toggleInfoPanel}>
              <Info aria-hidden="true" />
              <span>{conversation.isGroup ? "Group info" : "Contact info"}</span>
            </AdaptiveGlassMenuItem>

            {onSearchQueryChange && (
              <AdaptiveGlassMenuItem
                onSelect={() => {
                  setIsSearchOpen((prev) => {
                    if (prev) onSearchQueryChange("");
                    return !prev;
                  });
                }}
              >
                <Search aria-hidden="true" />
                <span>Search messages</span>
              </AdaptiveGlassMenuItem>
            )}

            <AdaptiveGlassMenuItem onSelect={handleRefresh}>
              <RotateCw aria-hidden="true" />
              <span>Refresh messages</span>
            </AdaptiveGlassMenuItem>

            <AdaptiveGlassMenuSeparator />

            <AdaptiveGlassMenuItem onSelect={() => setShowClearModal(true)}>
              <Eraser className="text-amber-500" aria-hidden="true" />
              <span>Clear chat for everyone</span>
            </AdaptiveGlassMenuItem>

            <AdaptiveGlassMenuItem destructive onSelect={() => setShowDeleteModal(true)}>
              <Trash2 aria-hidden="true" />
              <span>Delete chat</span>
            </AdaptiveGlassMenuItem>
          </AdaptiveGlassMenuContent>
        </AdaptiveGlassMenu>
      </AdaptiveGlassButtonGroup>

      {/* WhatsApp-Style Clear Chat For Everyone Confirmation Modal (Portaled to body) */}
      {showClearModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => {
              if (!isClearing) setShowClearModal(false);
            }}
          >
            <SurfaceCard
              className="w-full max-w-sm p-5 space-y-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-full bg-amber-500/15 flex items-center justify-center shrink-0">
                  <Eraser className="w-5 h-5 text-amber-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Clear chat for everyone?
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
                    All messages and media with{" "}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {title}
                    </span>{" "}
                    will be permanently deleted from both sides.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClearModal(false)}
                  disabled={isClearing}
                  className="macos-glass-pill px-4 py-2 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmClearChat}
                  disabled={isClearing}
                  className="px-4 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-md shadow-rose-600/30 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>{isClearing ? "Clearing..." : "Clear for Everyone"}</span>
                </button>
              </div>
            </SurfaceCard>
          </div>,
          document.body
        )}

      {/* WhatsApp-Style Delete Confirmation Modal (Portaled to body) */}
      {showDeleteModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => {
              if (!isDeleting) setShowDeleteModal(false);
            }}
          >
            <SurfaceCard
              className="w-full max-w-sm p-5 space-y-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-full bg-rose-500/15 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-rose-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Delete this chat?
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
                    Messages and media with{" "}
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {title}
                    </span>{" "}
                    will be permanently deleted.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={isDeleting}
                  className="macos-glass-pill px-4 py-2 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-md shadow-rose-600/30 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeleting ? "Deleting..." : "Delete Chat"}</span>
                </button>
              </div>
            </SurfaceCard>
          </div>,
          document.body
        )}
    </header>
    {isSearchOpen && onSearchQueryChange && (
      <div className="px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800/60 bg-slate-50/95 dark:bg-slate-900/95 flex items-center gap-2 shrink-0">
        <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onSearchQueryChange("");
              setIsSearchOpen(false);
            }
          }}
          aria-label="Search messages in this chat"
          placeholder="Search messages in this chat..."
          autoFocus
          className="flex-1 bg-transparent text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={() => {
            onSearchQueryChange("");
            setIsSearchOpen(false);
          }}
          aria-label="Close message search"
          title="Close search"
          className="size-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    )}
    </>
  );
}

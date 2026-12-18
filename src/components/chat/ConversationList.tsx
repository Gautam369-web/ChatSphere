"use client";

import { ChatLists } from "./ChatLists";
import { ActivityPanel, type Section } from "./ActivityPanel";
import React, { useState, useMemo, useRef, useEffect } from "react";
import { useDrafts } from "@/store/useDrafts";
import { useSession, signOut } from "next-auth/react";
import {
  formatTime,
  formatDateDivider,
  isMutedUntilActive,
  formatCallSummaryText,
  parseCallLogContent,
} from "@/lib/utils";
import { capStatusForReadReceiptPrivacy, getVisibleUserPresence } from "@/lib/privacy";
import {
  getDeviceNotificationPermission,
  requestAndEnableDeviceNotifications,
} from "@/lib/notifications";
import { useChatStore } from "@/store/useChatStore";
import { useBackHandler } from "@/hooks/useBackHandler";
import { BACK_PRIORITY } from "@/lib/backNavigation";
import { ConversationItem } from "@/types";
import {
  AdaptiveGlassButton,
  AdaptiveGlassCounter,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassMenu,
  AdaptiveGlassMenuContent,
  AdaptiveGlassMenuItem,
  AdaptiveGlassMenuSeparator,
  AdaptiveGlassMenuTrigger,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { AvatarImage, isGeneratedPlaceholderAvatar } from "@/components/ui/AvatarImage";
import { MessageStatusTick } from "./MessageStatusTick";
import {
  Search,
  Plus,
  EyeOff,
  Pin,
  PinOff,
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
  Star,
  Archive,
  ArchiveRestore,
  ChevronLeft,
  Phone,
  Lock,
  BarChart3,
  ListFilter,
  Sparkles,
} from "lucide-react";
import { ConversationListSkeleton } from "@/components/ui/Skeleton";

interface ConversationListProps {
  hiddenIds:string[]; hideChat:(id:string)=>void;
  onBroadcast: (id:string,text:string)=>void;
  isLoading?: boolean;
  onSelectConversation: (id: string) => void;
  onOpenNewChatModal: () => void;
  onOpenIncognitoModal: () => void;
  onOpenCommandPalette?: () => void;
}

export function ConversationList({
  hiddenIds, hideChat, onBroadcast,
  isLoading = false,
  onSelectConversation,
  onOpenNewChatModal,
  onOpenIncognitoModal,
  onOpenCommandPalette,
}: ConversationListProps) {
  const { data: session } = useSession();
  const storeCurrentUserId = useChatStore((s) => s.currentUserId);
  const currentUserId = session?.user?.id || storeCurrentUserId || undefined;

  const {
    conversations:allChats,
    setConversations,
    syncMessages,
    upsertConversation,
    updateMyMemberPrefs,
    setCurrentUserId,
    removeConversation,
    setActiveConversationId,
    activeConversationId,
    onlineUsers,
    userLastSeen,
    presenceSynced,
    privacySettings,
    blockedUserIds,
    typingUsers,
    recordingUsers,
    searchQuery,
    setSearchQuery,
  } = useChatStore();
  const conversations=useMemo(()=>allChats.filter(c=>!hiddenIds.includes(c.id)),[allChats,hiddenIds]);

  const drafts = useDrafts(state => state.text);
  const favoritesKey = "chatsphere:favorites:" + currentUserId;
  const [favorites, setFavorites] = useState<string[]>([]);
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(favoritesKey) || "[]");
      setFavorites(Array.isArray(ids) ? ids.filter(id => typeof id === "string") : []);
    } catch { setFavorites([]); }
  }, [favoritesKey]);

  const [listsOpen, showLists] = useState(false);
  const [section, setSection] = useState<Section | null>(null);
  const visitedSectionRef = useRef(false);
  if (section) visitedSectionRef.current = true;
  const [activeFilter, setActiveFilter] = useState<"all" | "direct" | "groups" | "unread" | "favorites" | "drafts">("all");
  const [showArchived, setShowArchived] = useState(false);
  const [showMuteChoices, setShowMuteChoices] = useState(false);
  const [connectInput, setConnectInput] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);
  const [connectStatus, setConnectStatus] = useState<string | null>(null);
  const [showDirectIdDrawer, setShowDirectIdDrawer] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>("granted");

  useEffect(() => {
    if (currentUserId) {
      setCurrentUserId(currentUserId);
    }
  }, [currentUserId, setCurrentUserId]);

  useEffect(() => {
    const syncPerm = () => {
      setNotifPerm(getDeviceNotificationPermission());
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

  useBackHandler(
    Boolean(selectedConvForMenu && showMuteChoices),
    () => {
      setShowMuteChoices(false);
      return true;
    },
    BACK_PRIORITY.DIALOG + 1
  );
  useBackHandler(
    Boolean(section),
    () => {
      setSection(null);
      return true;
    },
    BACK_PRIORITY.LIST_SUBVIEW
  );
  useBackHandler(
    showArchived,
    () => {
      setShowArchived(false);
      return true;
    },
    BACK_PRIORITY.LIST_SUBVIEW
  );
  useBackHandler(
    showDirectIdDrawer,
    () => {
      setShowDirectIdDrawer(false);
      return true;
    },
    BACK_PRIORITY.LIST_SUBVIEW
  );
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

  const getMyMember = (conv: ConversationItem) =>
    currentUserId ? conv.members.find((m) => m.userId === currentUserId) : undefined;

  const archivedCount = useMemo(
    () => conversations.filter((c) => Boolean(getMyMember(c)?.isArchived)).length,
    [conversations, currentUserId]
  );

  useEffect(() => {
    if (showArchived && archivedCount === 0) {
      setShowArchived(false);
    }
  }, [showArchived, archivedCount]);

  // Filter conversations
  const filteredConversations = useMemo(() => {
    return conversations.filter((c) => {
      const isArchived = Boolean(getMyMember(c)?.isArchived);
      if (showArchived ? !isArchived : isArchived) return false;

      const draft = drafts[currentUserId + ":" + c.id]?.trim();
      if (activeFilter === "favorites" && !favorites.includes(c.id)) return false;
      if (activeFilter === "drafts" && !draft) return false;
      // Tab filter
      if (activeFilter === "direct" && c.isGroup) return false;
      if (activeFilter === "groups" && !c.isGroup) return false;
      if (activeFilter === "unread" && (!c.unreadCount || c.unreadCount === 0)) return false;

      // Search filter
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (draft?.toLowerCase().includes(q)) return true;
        if (c.isGroup) {
          return c.name?.toLowerCase().includes(q) || c.messages[0]?.content?.toLowerCase().includes(q);
        }
        const otherMember = c.members.find((m) => m.userId !== currentUserId);
        const nameMatch = otherMember?.user?.name?.toLowerCase().includes(q);
        const usernameMatch = otherMember?.user?.username?.toLowerCase().includes(q);
        const lastMsgMatch = c.messages[0]?.content?.toLowerCase().includes(q);
        return nameMatch || usernameMatch || lastMsgMatch;
      }

      return true;
    });
  }, [conversations, activeFilter, showArchived, searchQuery, currentUserId, favorites, drafts]);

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
    const { isOnline } = getVisibleUserPresence({
      user: otherUser,
      onlineUsers,
      userLastSeen,
      presenceSynced,
      viewerPrivacyLastSeen: privacySettings.privacyLastSeen,
      blockedUserIds,
    });

    return {
      title: otherUser?.name || otherUser?.username || "Direct Chat",
      avatar: otherUser?.image || `https://api.dicebear.com/7.x/initials/svg?seed=${otherUser?.name || "U"}`,
      isOnline,
      statusText: isOnline ? "online" : "offline",
    };
  };

  const renderLastMessagePreview = (conv: ConversationItem) => {
    const draft = drafts[currentUserId + ":" + conv.id]?.trim();
    if (draft) return <span className="truncate"><strong className="text-emerald-700 dark:text-emerald-300">Draft</strong> · {draft}</span>;
    const isRecordingAudio = recordingUsers[conv.id] && recordingUsers[conv.id].size > 0;
    if (isRecordingAudio) {
      const recorders = Array.from(recordingUsers[conv.id]).join(", ");
      return (
        <span className="text-[#9102E0] dark:text-[#BC25FA] font-medium flex items-center gap-1 animate-pulse">
          <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {conv.isGroup ? `${recorders} recording audio...` : "recording audio..."}
          </span>
        </span>
      );
    }
    const isTyping = typingUsers[conv.id] && typingUsers[conv.id].size > 0;
    if (isTyping) {
      const typers = Array.from(typingUsers[conv.id]).join(", ");
      return (
        <span className="text-[#7C02C0] dark:text-[#BC25FA] font-medium italic animate-pulse">
          {typers} {typingUsers[conv.id].size > 1 ? "are" : "is"} typing...
        </span>
      );
    }

    const lastMsg = conv.messages[0];
    if (!lastMsg) {
      return <span className="text-slate-400 dark:text-slate-500 italic">No messages yet</span>;
    }

    const isMine = lastMsg.senderId === currentUserId;
    const lastStatus = capStatusForReadReceiptPrivacy(lastMsg.status, {
      isGroup: conv.isGroup,
      myReadReceiptsEnabled: privacySettings.privacyReadReceipts,
    });

    return (
      <div className="flex items-center gap-1.5 truncate text-slate-500 dark:text-slate-400">
        {isMine && (
          <span className="shrink-0 inline-flex items-center">
            <MessageStatusTick status={lastStatus} isOptimistic={lastMsg.isOptimistic} clockSize="xs" />
          </span>
        )}

        {lastMsg.type === "IMAGE" ? (
          <span className="flex items-center gap-1">
            <ImageIcon className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
            <span>Photo</span>
          </span>
        ) : lastMsg.type === "VOICE" ? (
          <span className="flex items-center gap-1">
            <Mic className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
            <span>Voice message ({lastMsg.voiceDuration || 0}s)</span>
          </span>
        ) : lastMsg.type === "CALL" ? (
          (() => {
            const callInfo = parseCallLogContent(lastMsg.content);
            const missedOrDeclined = callInfo.outcome !== "ended";
            return (
              <span className="flex items-center gap-1">
                <Phone
                  className={`w-3.5 h-3.5 shrink-0 ${
                    missedOrDeclined ? "text-rose-500" : "text-[#9102E0] dark:text-[#BC25FA]"
                  }`}
                />
                <span className="truncate">{formatCallSummaryText(callInfo)}</span>
              </span>
            );
          })()
        ) : lastMsg.type === "FILE" ? (
          <span className="flex items-center gap-1">
            <FileText className="w-3.5 h-3.5 text-[#7C02C0] dark:text-[#C0C2D0]" />
            <span className="truncate">{lastMsg.fileName || "File"}</span>
          </span>
        ) : (
          <span className="truncate">{lastMsg.content}</span>
        )}
      </div>
    );
  };

  const unreadWaiting = conversations
    .filter((c) => !getMyMember(c)?.isArchived && (c.unreadCount || 0) > 0)
    .map((c) => ({ conv: c, ...getConversationDetails(c) }));

  const onlineWaiting = conversations
    .filter((c) => !c.isGroup && getConversationDetails(c).isOnline)
    .map((c) => ({ conv: c, ...getConversationDetails(c) }));

  const waitingPeople = unreadWaiting.length > 0 ? unreadWaiting : onlineWaiting;
  const rawHero = session?.user?.image || null;
  const heroMedia =
    rawHero && !isGeneratedPlaceholderAvatar(rawHero) && !heroFailed ? rawHero : null;
  const isHeroVideo = Boolean(heroMedia && /\.(mp4|webm|mov)(\?|$)/i.test(heroMedia));

  useEffect(() => {
    setHeroFailed(false);
  }, [rawHero]);

  return (
    <div className="w-full md:w-80 lg:w-96 h-full bg-[#F5F6F9] dark:bg-[#0E0916] md:bg-white/60 md:dark:bg-[#0E0916]/65 md:backdrop-blur-xl border-r border-black/[0.06] dark:border-white/[0.08] flex flex-col shrink-0 md:transition-colors md:duration-200">
      {listsOpen && currentUserId && <ChatLists key={currentUserId} user={currentUserId} send={onBroadcast} open={onSelectConversation} close={()=>showLists(false)} chats={conversations.filter(c=>!c.isChannel && (c.isGroup || c.members.length===2)).map(c=>({id:c.id,title:getConversationDetails(c).title,group:c.isGroup}))}/>}
      {section ? (
        <div key={section} className="h-full min-h-0 flex flex-col cs-push-in">
          <ActivityPanel user={currentUserId || ""} section={section}
            chats={conversations.map(c => ({ id: c.id, title: getConversationDetails(c).title, group: c.isGroup && !c.isChannel }))}
            back={() => setSection(null)} open={id => { setSection(null); onSelectConversation(id); }} />
        </div>
      ) : <div className={`h-full min-h-0 flex flex-col ${visitedSectionRef.current ? "cs-pop-back" : ""}`}>
      {/* iOS Full-Width Hero Header with Floating Glass Controls */}
      <div className="relative shrink-0">
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          {heroMedia && (
            isHeroVideo ? (
              <video
                src={heroMedia}
                autoPlay
                loop
                muted
                playsInline
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover opacity-40 dark:opacity-35 pointer-events-none"
              />
            ) : (
              <img
                src={heroMedia}
                alt=""
                aria-hidden="true"
                onError={() => setHeroFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-30 dark:opacity-30 scale-105 pointer-events-none !outline-none"
              />
            )
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-white/30 via-white/55 to-transparent dark:from-black/30 dark:via-[#0E0916]/55 dark:to-transparent md:backdrop-blur-[2px] pointer-events-none"
          />
        </div>

        <div className="relative z-10 px-4 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3 flex flex-col gap-3">
          {/* Clean WhatsApp-style Header: Chats + New/Incognito/More actions */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-[30px] sm:text-[32px] leading-tight font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Chats
              </h1>
              <div className="flex items-center gap-2 min-h-[20px] mt-0.5">
                {waitingPeople.length > 0 ? (
                  <>
                    <div className="flex -space-x-1.5 shrink-0">
                      {waitingPeople.slice(0, 3).map((person) => (
                        <button
                          key={person.conv.id}
                          type="button"
                          onClick={() => onSelectConversation(person.conv.id)}
                          title={`Open chat with ${person.title}`}
                          className="size-5 rounded-full overflow-hidden ring-2 ring-white dark:ring-[#0E0916] bg-[#EFF0F4] dark:bg-[#171024] cursor-pointer transition-transform hover:scale-105"
                        >
                          <AvatarImage src={person.avatar} alt={person.title} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                    <p className="text-xs font-medium text-slate-600 dark:text-[#C0C2D0] truncate">
                      {unreadWaiting.length > 0 ? (
                        <>
                          <span className="text-[#9102E0] dark:text-[#BC25FA] font-semibold tabular-nums">
                            {unreadWaiting.length} waiting
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                          <span>{unreadWaiting.slice(0, 2).map((w) => w.title).join(", ")}</span>
                        </>
                      ) : (
                        <>
                          <span className="inline-block size-1.5 rounded-full bg-[#9102E0] dark:bg-[#BC25FA] mr-1.5 align-middle" />
                          <span className="tabular-nums">{onlineWaiting.length} online</span>
                          <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                          <span>{onlineWaiting.slice(0, 2).map((w) => w.title).join(", ")}</span>
                        </>
                      )}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All caught up · <span className="tabular-nums">{conversations.length}</span> {conversations.length===1?"chat":"chats"}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-0.5 shrink-0">
              <AdaptiveGlassButton
                size="sm"
                material="clear"
                tint={0.14}
                onClick={onOpenIncognitoModal}
                aria-label="Incognito Instant Chat"
                className="size-9 !px-0 text-slate-800 dark:text-white"
                title="Incognito Instant Chat"
              >
                <EyeOff className="w-4 h-4 text-[#7C02C0] dark:text-[#BC25FA]" aria-hidden="true" />
              </AdaptiveGlassButton>

              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                onClick={onOpenNewChatModal}
                aria-label="Start new chat or group"
                className="size-9 !px-0 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                title="New Chat or Group"
              >
                <Plus className="w-5 h-5 stroke-[2.5]" aria-hidden="true" />
              </AdaptiveGlassButton>

              <AdaptiveGlassMenu>
                <AdaptiveGlassMenuTrigger
                  aria-label="Chat features and views"
                  className="size-9 text-slate-800 dark:text-white"
                >
                  <MoreVertical className="w-4 h-4" aria-hidden="true" />
                </AdaptiveGlassMenuTrigger>
                <AdaptiveGlassMenuContent align="end" sideOffset={8} className="w-52">
                  <AdaptiveGlassMenuItem onSelect={() => setShowDirectIdDrawer((v) => !v)}>
                    <KeyRound className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Direct ID · {myConnectCode}</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuItem onSelect={() => void handleRefresh()}>
                    <RotateCw
                      className={isRefreshing ? "animate-spin text-[#9102E0] dark:text-[#BC25FA]" : ""}
                      aria-hidden="true"
                    />
                    <span>{isRefreshing ? "Refreshing..." : "Refresh chats"}</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuSeparator />
                  <AdaptiveGlassMenuItem onSelect={() => setSection("Calls")}>
                    <Phone className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Calls</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuItem onSelect={() => setSection("Status")}>
                    <Sparkles className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Status updates</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuItem onSelect={() => setSection("Polls")}>
                    <BarChart3 className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Polls</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuItem onSelect={() => showLists(true)}>
                    <ListFilter className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Chat lists</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuSeparator />
                  <AdaptiveGlassMenuItem onSelect={() => setActiveFilter("favorites")}>
                    <Star className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Favorites</span>
                  </AdaptiveGlassMenuItem>
                  <AdaptiveGlassMenuItem onSelect={() => setActiveFilter("drafts")}>
                    <FileText className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    <span>Drafts</span>
                  </AdaptiveGlassMenuItem>
                </AdaptiveGlassMenuContent>
              </AdaptiveGlassMenu>
            </div>
          </div>

          {/* Collapsible Direct Connect ID Panel (stays hidden so hero stays calm) */}
          {showDirectIdDrawer && (
            <div className="p-2.5 rounded-2xl bg-white/90 dark:bg-[#1c1c1e]/95 backdrop-blur-md border border-slate-200/80 dark:border-white/10 shadow-sm flex flex-col gap-2 cs-sheet-down">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Your Direct ID
                </span>
                <button
                  type="button"
                  onClick={copyMyCode}
                  aria-label={`Copy your Direct ID ${myConnectCode}`}
                  className="min-h-[28px] flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F1DFFD] dark:bg-[#430281]/75 text-[#430281] dark:text-[#FAFAFB] text-xs font-mono font-bold tabular-nums cursor-pointer"
                >
                  <span>{myConnectCode}</span>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  {copied && <span className="text-[10px] font-sans">Copied</span>}
                </button>
              </div>

              <form onSubmit={handleConnectByCode} className="flex items-center gap-2">
                <input
                  type="text"
                  value={connectInput}
                  onChange={(e) => setConnectInput(e.target.value)}
                  aria-label="Enter user Direct ID to connect"
                  placeholder="Enter ID to connect..."
                  className="flex-1 min-w-0 min-h-[36px] bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10 rounded-full py-1 px-3 text-base sm:text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 font-mono"
                />
                <AdaptiveGlassButton
                  type="submit"
                  size="sm"
                  material="tinted"
                  disabled={isConnecting || !connectInput.trim()}
                  className="!h-9 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shrink-0"
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isConnecting ? "..." : "Connect"}</span>
                </AdaptiveGlassButton>
              </form>

              <p
                role={connectStatus ? "status" : undefined}
                aria-live="polite"
                className={`min-h-[18px] text-[11px] font-medium text-slate-700 dark:text-slate-200 px-1 text-pretty ${
                  connectStatus ? "" : "invisible select-none"
                }`}
              >
                {connectStatus || "\u00A0"}
              </p>
            </div>
          )}

          {/* Glass Search Bar */}
          <div className="relative flex items-center gap-2 rounded-full macos-glass-pill px-3 min-h-[42px] focus-within:ring-2 focus-within:ring-[#9102E0]/50 transition-shadow">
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

          {/* Core 4 Filter Pills (fit cleanly on 360px+ without horizontal clip) */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <AdaptiveGlassTabs
              aria-label="Conversation filters"
              size="sm"
              value={activeFilter}
              onValueChange={setActiveFilter}
              highlightClassName="bg-[#F1DFFD] text-[#430281] dark:bg-[#430281] dark:text-[#FAFAFB]"
              options={[
                { value: "all", label: "All" },
                { value: "unread", label: "Unread" },
                { value: "direct", label: "Direct" },
                { value: "groups", label: "Groups" },
              ]}
            />
            {(activeFilter === "favorites" || activeFilter === "drafts") && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-full bg-[#F1DFFD] dark:bg-[#430281] text-[#430281] dark:text-[#FAFAFB] text-[11px] font-semibold shrink-0 cursor-pointer"
                title="Clear filter"
              >
                <span className="capitalize">{activeFilter}</span>
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Conversation List Scroll Area (Standard Grid Whitespace + Lifted Unread Cards) */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain [contain:layout_style] px-3 pt-1.5 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-3 space-y-1.5">
        {notifPerm !== "granted" && notifPerm !== "unsupported" && (
          <div className="rounded-2xl bg-[#F3E6FE]/90 dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/30 p-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Bell className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
              <p className="text-[11px] font-medium text-[#240251] dark:text-[#FAFAFB] text-pretty leading-snug">
                {notifPerm === "denied"
                  ? "Notifications blocked — allow site notifications in browser settings."
                  : "Enable alerts so messages appear in your notification bar even when closed."}
              </p>
            </div>
            {notifPerm === "default" && (
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                onClick={async () => {
                  const p = await requestAndEnableDeviceNotifications();
                  setNotifPerm(p);
                }}
                className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shrink-0"
              >
                Enable
              </AdaptiveGlassButton>
            )}
          </div>
        )}
        {showArchived ? (
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            className="w-full px-3 py-2 rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ChevronLeft className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
              <span>Archived ({archivedCount})</span>
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Back to chats</span>
          </button>
        ) : (
          archivedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived(true)}
              className="w-full px-3 py-2.5 rounded-2xl hover:bg-white/70 dark:hover:bg-white/[0.05] flex items-center justify-between text-sm font-medium text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <span className="size-8 rounded-full bg-slate-200/80 dark:bg-white/10 flex items-center justify-center text-[#9102E0] dark:text-[#BC25FA]">
                  <Archive className="w-4 h-4" aria-hidden="true" />
                </span>
                <span>Archived</span>
              </span>
              <span className="text-xs font-semibold text-[#9102E0] dark:text-[#BC25FA] tabular-nums px-1.5">
                {archivedCount}
              </span>
            </button>
          )
        )}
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
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                onClick={() => {
                  setSearchQuery("");
                  setActiveFilter("all");
                }}
                className="mt-1"
              >
                Clear filters
              </AdaptiveGlassButton>
            ) : (
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                onClick={onOpenNewChatModal}
                className="mt-1 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
              >
                Start a New Chat
              </AdaptiveGlassButton>
            )}
          </div>
        ) : (
          filteredConversations.map((conv) => {
            const details = getConversationDetails(conv);
            const myMember = getMyMember(conv);
            const isConvPinned = Boolean(myMember?.isPinned);
            const isConvMuted = isMutedUntilActive(myMember?.mutedUntil);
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
                onTouchCancel={handleItemTouchEnd}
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
                className={`p-3 rounded-2xl flex items-center gap-3.5 cursor-pointer [contain:layout_style] transition-[transform,background-color] duration-150 active:scale-[0.985] relative select-none group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9102E0] ${
                  isUnread
                    ? "bg-white dark:bg-[#171024] shadow-sm shadow-[#240251]/5 dark:shadow-black/40 ring-1 ring-[#9102E0]/20 dark:ring-[#BC25FA]/25"
                    : isSelected
                    ? "bg-[#EFF0F4]/90 dark:bg-[#1E1530]/80 ring-1 ring-[#D0D2DC] dark:ring-[#C0C2D0]/15"
                    : "bg-transparent hover:bg-white/60 dark:hover:bg-white/[0.04]"
                }`}
              >
                {/* Circular iOS Avatar with Presence Indicator */}
                <div className="relative shrink-0">
                  <div className="size-12 rounded-full overflow-hidden bg-[#EFF0F4] dark:bg-[#1E1530] ring-1 ring-black/5 dark:ring-white/10">
                    <AvatarImage
                      src={details.avatar}
                      alt={details.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {conv.isGroup ? (
                    <span className="absolute -bottom-0.5 -right-0.5 size-5 rounded-full bg-[#EFF0F4] dark:bg-[#1E1530] text-slate-700 dark:text-[#C0C2D0] ring-2 ring-white dark:ring-[#0E0916] flex items-center justify-center">
                      <Users className="w-2.5 h-2.5 text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      className={`absolute bottom-0 right-0 size-3.5 rounded-full ring-2 ring-white dark:ring-[#0E0916] ${
                        details.isOnline ? "bg-[#9102E0] dark:bg-[#BC25FA]" : "bg-[#C0C2D0] dark:bg-[#430281]/50"
                      }`}
                    />
                  )}
                </div>

                {/* Info & Last message snippet */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <h3 className="text-[15px] leading-snug font-semibold text-slate-950 dark:text-white truncate">
                      {favorites.includes(conv.id) && <Star aria-label="Favorite" className="inline size-4 mr-1 fill-amber-400 text-amber-600" />}
                      {details.title}
                    </h3>
                    {lastMsg && (
                      <span
                        className={`text-xs shrink-0 tabular-nums ${
                          isUnread
                            ? "text-[#9102E0] dark:text-[#BC25FA] font-semibold"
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
                      {isConvMuted && (
                        <VolumeX
                          className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                          aria-label="Muted"
                        />
                      )}
                      {isConvPinned && (
                        <Pin
                          className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 rotate-45 shrink-0"
                          aria-label="Pinned"
                        />
                      )}
                      {/* Logo Violet Unread Counter Badge */}
                      {isUnread && (
                        <span className="px-2 py-0.5 bg-[#9102E0] text-[#FAFAFB] font-bold rounded-full text-[11px] min-w-[20px] text-center shrink-0 tabular-nums">
                          <AdaptiveGlassCounter value={unreadCount} follow />
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* LiquidGlass Long-Press / Context Options Dialog */}
      <AdaptiveGlassDialog
        open={Boolean(selectedConvForMenu)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedConvForMenu(null);
            setShowMuteChoices(false);
          }
        }}
      >
        {selectedConvForMenu && (
          <AdaptiveGlassDialogContent className="!p-0 overflow-hidden">
            {/* Header info */}
            <div className="p-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0">
                  <AvatarImage
                    src={getConversationDetails(selectedConvForMenu).avatar}
                    alt={getConversationDetails(selectedConvForMenu).title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <AdaptiveGlassDialogTitle className="!text-sm truncate">
                    {getConversationDetails(selectedConvForMenu).title}
                  </AdaptiveGlassDialogTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {selectedConvForMenu.isGroup
                      ? `${selectedConvForMenu.members.length} members`
                      : getConversationDetails(selectedConvForMenu).isOnline
                      ? "Online"
                      : "Direct message"}
                  </p>
                </div>
              </div>
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                aria-label="Close chat options"
                onClick={() => {
                  setSelectedConvForMenu(null);
                  setShowMuteChoices(false);
                }}
                className="size-9 !px-0 shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </AdaptiveGlassButton>
            </div>

            {/* Menu Options */}
            <div className="py-2 text-sm text-slate-700 dark:text-slate-200">
              <button
                type="button"
                onClick={() => {
                  hideChat(selectedConvForMenu.id);
                  setSelectedConvForMenu(null);
                }}
                className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition font-medium cursor-pointer"
              >
                <Lock className="w-5 h-5 text-[#9102E0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                <span>Hide and lock chat</span>
              </button>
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

              {(() => {
                const menuMember = getMyMember(selectedConvForMenu);
                const favorite = favorites.includes(selectedConvForMenu.id);
                const isMenuPinned = Boolean(menuMember?.isPinned);
                const isMenuMuted = isMutedUntilActive(menuMember?.mutedUntil);
                const isMenuArchived = Boolean(menuMember?.isArchived);
                const hasUnread = (selectedConvForMenu.unreadCount || 0) > 0;

                const persistPref = async (patch: {
                  isPinned?: boolean;
                  isArchived?: boolean;
                  mutedUntil?: string | null;
                  unreadMarked?: boolean;
                }) => {
                  const targetConv = selectedConvForMenu;
                  setSelectedConvForMenu(null);
                  setShowMuteChoices(false);
                  if (!currentUserId || !targetConv) return;
                  updateMyMemberPrefs(targetConv.id, currentUserId, {
                    ...patch,
                    ...(patch.isPinned !== undefined
                      ? { pinnedAt: patch.isPinned ? new Date().toISOString() : null }
                      : {}),
                  });
                  try {
                    const res = await fetch(`/api/conversations/${targetConv.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(patch),
                    });
                    if (res.ok) {
                      const data = await res.json();
                      if (data.member) {
                        updateMyMemberPrefs(targetConv.id, currentUserId, {
                          isPinned: data.member.isPinned,
                          pinnedAt: data.member.pinnedAt,
                          isArchived: data.member.isArchived,
                          mutedUntil: data.member.mutedUntil,
                          unreadMarked: data.member.unreadMarked,
                        });
                      }
                    }
                  } catch (err) {
                    console.error("Failed to update chat preference:", err);
                  }
                };

                return (
                  <>
                    <button type="button" className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                      onClick={() => {
                        const id = selectedConvForMenu.id;
                        const next = favorite ? favorites.filter(value => value !== id) : [...favorites, id];
                        setFavorites(next);
                        try { localStorage.setItem(favoritesKey, JSON.stringify(next)); } catch { /* Session only */ }
                        setSelectedConvForMenu(null);
                      }}>
                      <Star className="size-5 text-amber-500" aria-hidden="true" />
                      {favorite ? "Remove from favorites" : "Add to favorites"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void persistPref({ isPinned: !isMenuPinned })}
                      className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
                    >
                      {isMenuPinned ? (
                        <PinOff className="w-5 h-5 text-slate-400 shrink-0" />
                      ) : (
                        <Pin className="w-5 h-5 text-slate-400 shrink-0" />
                      )}
                      <span>{isMenuPinned ? "Unpin chat" : "Pin chat"}</span>
                    </button>

                    {isMenuMuted ? (
                      <button
                        type="button"
                        onClick={() => void persistPref({ mutedUntil: null })}
                        className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
                      >
                        <Bell className="w-5 h-5 text-[#9102E0] dark:text-[#BC25FA] shrink-0" />
                        <span>Unmute notifications</span>
                      </button>
                    ) : (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowMuteChoices((v) => !v)}
                          className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
                        >
                          <BellOff className="w-5 h-5 text-slate-400 shrink-0" />
                          <span>Mute notifications</span>
                        </button>
                        {showMuteChoices && (
                          <div className="px-5 pb-2.5 flex items-center gap-2">
                            {[
                              { label: "8 hours", ms: 8 * 60 * 60 * 1000 },
                              { label: "1 week", ms: 7 * 24 * 60 * 60 * 1000 },
                              { label: "Always", ms: 10 * 365 * 24 * 60 * 60 * 1000 },
                            ].map((opt) => (
                              <AdaptiveGlassButton
                                key={opt.label}
                                size="sm"
                                material="tinted"
                                onClick={() =>
                                  void persistPref({
                                    mutedUntil: new Date(Date.now() + opt.ms).toISOString(),
                                  })
                                }
                                className="flex-1"
                              >
                                {opt.label}
                              </AdaptiveGlassButton>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void persistPref({ unreadMarked: !hasUnread })}
                      className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
                    >
                      <Mail className="w-5 h-5 text-slate-400 shrink-0" />
                      <span>{hasUnread ? "Mark as read" : "Mark as unread"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void persistPref({ isArchived: !isMenuArchived })}
                      className="w-full px-5 py-3 flex items-center gap-3.5 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition cursor-pointer"
                    >
                      {isMenuArchived ? (
                        <ArchiveRestore className="w-5 h-5 text-slate-400 shrink-0" />
                      ) : (
                        <Archive className="w-5 h-5 text-slate-400 shrink-0" />
                      )}
                      <span>{isMenuArchived ? "Unarchive chat" : "Archive chat"}</span>
                    </button>
                  </>
                );
              })()}
            </div>
          </AdaptiveGlassDialogContent>
        )}
      </AdaptiveGlassDialog>

      {/* Apple-Style LiquidGlass Delete Confirmation Alert */}
      <AdaptiveGlassDialog
        alert
        open={Boolean(convToDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setConvToDelete(null);
        }}
      >
        {convToDelete && (
          <AdaptiveGlassDialogContent>
            <AdaptiveGlassDialogIcon className="bg-rose-500/12 text-rose-500">
              <Trash2 className="w-5 h-5" />
            </AdaptiveGlassDialogIcon>
            <AdaptiveGlassDialogTitle>Delete this chat?</AdaptiveGlassDialogTitle>
            <AdaptiveGlassDialogDescription>
              Messages and media with{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {getConversationDetails(convToDelete).title}
              </span>{" "}
              will be permanently deleted.
            </AdaptiveGlassDialogDescription>
            <AdaptiveGlassDialogFooter>
              <AdaptiveGlassDialogClose disabled={isDeleting}>Cancel</AdaptiveGlassDialogClose>
              <AdaptiveGlassDialogClose
                variant="destructive"
                action={handleConfirmDelete}
                disabled={isDeleting}
              >
                {isDeleting ? "Deleting..." : "Delete Chat"}
              </AdaptiveGlassDialogClose>
            </AdaptiveGlassDialogFooter>
          </AdaptiveGlassDialogContent>
        )}
      </AdaptiveGlassDialog>
      </div>}
    </div>
  );
}

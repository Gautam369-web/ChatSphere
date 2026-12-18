"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { ConversationItem, MessageItem } from "@/types";
import { useChatStore } from "@/store/useChatStore";
import {
  extractSharedLinks,
  formatLastSeen,
  isMutedUntilActive,
} from "@/lib/utils";
import { formatFileSize } from "@/lib/fileSharing";
import { getVisibleUserPresence } from "@/lib/privacy";
import {
  CHAT_WALLPAPERS,
  ChatWallpaperId,
  readChatWallpaper,
  saveChatWallpaper,
} from "@/lib/chatWallpaper";
import { MediaLightbox } from "./MediaLightbox";
import {
  AdaptiveGlassButton,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import {
  X,
  ArrowLeft,
  Pin,
  BellOff,
  Bell,
  Ban,
  ShieldAlert,
  LogOut,
  Trash2,
  Crown,
  Shield,
  Mail,
  Hash,
  AtSign,
  FileText,
  Link2,
  ExternalLink,
  Play,
  Palette,
  Volume2,
  Download,
} from "lucide-react";

interface InfoPanelProps {
  conversation: ConversationItem;
  messages: MessageItem[];
  onClose: () => void;
  onUnpin: (messageId: string) => void;
  onLeaveGroup?: () => void;
}

export function InfoPanel({
  conversation,
  messages,
  onClose,
  onUnpin,
  onLeaveGroup,
}: InfoPanelProps) {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;
  const {
    onlineUsers,
    userLastSeen,
    presenceSynced,
    privacySettings,
    blockedUserIds,
    addBlockedUser,
    removeBlockedUser,
    removeConversation,
    setActiveConversationId,
    setInfoPanelOpen,
    updateMyMemberPrefs,
  } = useChatStore();

  const [activeTab, setActiveTab] = useState<"members" | "media" | "pinned">("members");
  const [sharedFilter, setSharedFilter] = useState<"media" | "docs" | "links">("media");
  const [isUpdatingMute, setIsUpdatingMute] = useState(false);
  const [wallpaperId, setWallpaperId] = useState<ChatWallpaperId>(() =>
    readChatWallpaper(currentUserId, conversation.id)
  );
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [isUpdatingBlock, setIsUpdatingBlock] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<MessageItem | null>(null);

  useEffect(() => {
    setWallpaperId(readChatWallpaper(currentUserId, conversation.id));
  }, [currentUserId, conversation.id]);

  const myMember = conversation.members.find((m) => m.userId === currentUserId);
  const isMuted = isMutedUntilActive(myMember?.mutedUntil);

  const handleToggleMute = async () => {
    if (!currentUserId || isUpdatingMute) return;
    const nextMutedUntil = isMuted ? null : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    const prevMutedUntil = myMember?.mutedUntil ?? null;
    updateMyMemberPrefs(conversation.id, currentUserId, { mutedUntil: nextMutedUntil });
    setIsUpdatingMute(true);
    try {
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mutedUntil: nextMutedUntil }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.member) {
          updateMyMemberPrefs(conversation.id, currentUserId, { mutedUntil: data.member.mutedUntil });
        }
      } else {
        updateMyMemberPrefs(conversation.id, currentUserId, { mutedUntil: prevMutedUntil });
      }
    } catch {
      updateMyMemberPrefs(conversation.id, currentUserId, { mutedUntil: prevMutedUntil });
    } finally {
      setIsUpdatingMute(false);
    }
  };

  const handleSelectWallpaper = (nextId: ChatWallpaperId) => {
    setWallpaperId(nextId);
    saveChatWallpaper(currentUserId, conversation.id, nextId);
  };

  const handleConfirmDelete = async () => {
    try {
      setIsDeleting(true);
      const res = await fetch(`/api/conversations/${conversation.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        removeConversation(conversation.id);
        setActiveConversationId(null);
        setInfoPanelOpen(false);
        setShowDeleteModal(false);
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

  const otherMember = conversation.members.find((m) => m.userId !== currentUserId);
  const otherUser = otherMember?.user;
  const { isOnline, lastSeen: lastSeenValue } = getVisibleUserPresence({
    user: otherUser,
    onlineUsers,
    userLastSeen,
    presenceSynced,
    viewerPrivacyLastSeen: privacySettings.privacyLastSeen,
    blockedUserIds,
  });
  const isOtherBlocked = Boolean(!conversation.isGroup && otherUser && blockedUserIds.has(otherUser.id));

  const handleToggleBlock = async () => {
    if (!otherUser) return;
    try {
      setIsUpdatingBlock(true);
      if (isOtherBlocked) {
        const res = await fetch(`/api/blocks?targetUserId=${encodeURIComponent(otherUser.id)}`, {
          method: "DELETE",
        });
        if (res.ok) {
          removeBlockedUser(otherUser.id);
        }
      } else {
        const res = await fetch("/api/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetUserId: otherUser.id }),
        });
        if (res.ok) {
          addBlockedUser(otherUser.id);
          setShowBlockModal(false);
        }
      }
    } catch (err) {
      console.error("Failed to toggle block:", err);
    } finally {
      setIsUpdatingBlock(false);
    }
  };

  const title = conversation.isGroup
    ? conversation.name || "Group Chat"
    : otherUser?.name || otherUser?.username || "Direct Chat";

  const avatar = conversation.isGroup
    ? conversation.avatar || `https://api.dicebear.com/7.x/identicon/svg?seed=${conversation.id}`
    : otherUser?.image || `https://api.dicebear.com/7.x/initials/svg?seed=${otherUser?.name || "U"}`;

  // Filter shared media, docs, and extracted safe http(s) links
  const mediaMessages = useMemo(
    () => messages.filter((m) => !m.deletedAt && (m.type === "IMAGE" || m.type === "VIDEO") && m.mediaUrl),
    [messages]
  );
  const docMessages = useMemo(
    () => messages.filter((m) => !m.deletedAt && (m.type === "FILE" || m.type === "AUDIO" || m.type === "VOICE") && m.mediaUrl),
    [messages]
  );
  const sharedLinks = useMemo(() => extractSharedLinks(messages), [messages]);
  const totalSharedCount = mediaMessages.length + docMessages.length + sharedLinks.length;
  const pinnedMessages = conversation.pinnedMessages || [];

  return (
    <aside className="w-full lg:w-88 h-full glass-panel rounded-none border-l border-slate-200/70 dark:border-white/10 flex flex-col z-20 shrink-0 transition-colors duration-200">
      {/* Header */}
      <div className="h-16 px-4 border-b border-slate-200 dark:border-slate-800/60 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="lg:hidden p-1.5 -ml-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            title="Back to chat"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h3 className="font-bold text-sm text-slate-900 dark:text-white">
            {conversation.isGroup ? "Group info" : "Contact info"}
          </h3>
        </div>
        <button
          onClick={onClose}
          className="hidden lg:flex p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {/* Profile Card */}
        <div className="flex flex-col items-center text-center pt-2">
          <div className="relative w-24 h-24 rounded-full overflow-hidden bg-slate-100 dark:bg-[#171024] ring-2 ring-[#9102E0]/35 mb-3 shadow-lg">
            <AvatarImage src={avatar} alt={title} className="w-full h-full object-cover" />
          </div>
          <h4 className="font-bold text-lg text-slate-900 dark:text-white">{title}</h4>
          {!conversation.isGroup && otherUser?.username && (
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
              <AtSign className="w-3 h-3" />
              <span>{otherUser.username}</span>
            </p>
          )}
          <p className="text-xs mt-1 font-medium">
            {conversation.isGroup ? (
              <span className="text-slate-500 dark:text-slate-400">
                {conversation.members.length} members
              </span>
            ) : isOnline ? (
              <span className="text-[#9102E0] dark:text-[#BC25FA]">online</span>
            ) : lastSeenValue ? (
              <span className="text-slate-500 dark:text-slate-400">
                last seen {formatLastSeen(lastSeenValue)}
              </span>
            ) : null}
          </p>
          {conversation.description && (
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700/50">
              {conversation.description}
            </p>
          )}
        </div>

        {/* WhatsApp-Style About / Bio & Contact Details for 1-to-1 */}
        {!conversation.isGroup && otherUser && (
          <div className="rounded-2xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] p-3.5 space-y-3 text-xs">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                About
              </span>
              <p className="text-slate-800 dark:text-slate-100 mt-0.5 leading-relaxed">
                {otherUser.bio || otherUser.statusMessage || "Hey there! I am using ChatSphere."}
              </p>
            </div>
            {otherUser.email && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{otherUser.email}</span>
              </div>
            )}
            {otherUser.connectCode && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <Hash className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Connect ID: {otherUser.connectCode}</span>
              </div>
            )}
          </div>
        )}

        {/* Quick Actions */}
        <div className="grid grid-cols-2 gap-2">
          <AdaptiveGlassButton
            size="md"
            material="tinted"
            disabled={isUpdatingMute}
            onClick={() => void handleToggleMute()}
            className={
              isMuted
                ? "bg-[#F1DFFD] dark:bg-[#430281]/60 text-[#430281] dark:text-[#BC25FA] border border-[#9102E0]/35"
                : ""
            }
          >
            {isMuted ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>{isMuted ? "Muted" : "Mute"}</span>
          </AdaptiveGlassButton>

          {conversation.isGroup ? (
            <AdaptiveGlassButton
              size="md"
              material="tinted"
              onClick={onLeaveGroup}
              className="bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-300 border border-rose-500/25"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Leave Group</span>
            </AdaptiveGlassButton>
          ) : (
            <AdaptiveGlassButton
              size="md"
              material="tinted"
              disabled={isUpdatingBlock}
              onClick={() => {
                if (isOtherBlocked) {
                  void handleToggleBlock();
                } else {
                  setShowBlockModal(true);
                }
              }}
              className={
                isOtherBlocked
                  ? "bg-[#F1DFFD] dark:bg-[#430281]/60 text-[#430281] dark:text-[#BC25FA] border border-[#9102E0]/35"
                  : "text-rose-600 dark:text-rose-300"
              }
            >
              <Ban className="w-3.5 h-3.5 text-rose-500" />
              <span>{isOtherBlocked ? "Unblock" : "Block"}</span>
            </AdaptiveGlassButton>
          )}
        </div>

        {/* Per-Chat Wallpaper Picker */}
        <div className="rounded-2xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Palette className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
            <span>Chat Wallpaper</span>
          </div>
          <div className="grid grid-cols-6 gap-2">
            {CHAT_WALLPAPERS.map((wp) => {
              const active = wp.id === wallpaperId;
              return (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() => handleSelectWallpaper(wp.id)}
                  title={wp.label}
                  aria-label={`Set ${wp.label} wallpaper`}
                  aria-pressed={active}
                  className="flex flex-col items-center gap-1 cursor-pointer group"
                >
                  <span
                    style={{ background: wp.swatch }}
                    className={`size-8 rounded-full block transition-transform group-hover:scale-105 ${
                      active
                        ? "ring-2 ring-[#9102E0] dark:ring-[#BC25FA] ring-offset-2 ring-offset-[#F5F6F9] dark:ring-offset-[#171024]"
                        : "ring-1 ring-black/15 dark:ring-white/20"
                    }`}
                  />
                  <span className="text-[9px] font-medium text-slate-600 dark:text-slate-400 truncate max-w-full">
                    {wp.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Navigation Tabs */}
        <AdaptiveGlassTabs
          size="sm"
          fullWidth
          aria-label="Conversation info sections"
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as "members" | "media" | "pinned")}
          options={[
            { value: "members", label: conversation.isGroup ? "Members" : "About" },
            { value: "media", label: `Media (${totalSharedCount})` },
            { value: "pinned", label: `Pinned (${pinnedMessages.length})` },
          ]}
        />

        {/* Tab 1: Members */}
        {activeTab === "members" && (
          <div className="space-y-2">
            {conversation.members.map((member) => {
              const u = member.user;
              const { isOnline: isUserOnline } = getVisibleUserPresence({
                user: u,
                onlineUsers,
                presenceSynced,
                viewerPrivacyLastSeen: privacySettings.privacyLastSeen,
                blockedUserIds,
              });
              return (
                <div
                  key={member.id}
                  className="p-2 rounded-xl bg-slate-800/40 hover:bg-slate-800/70 border border-slate-800 flex items-center justify-between transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative w-8 h-8 rounded-xl overflow-hidden bg-slate-700 shrink-0">
                      <AvatarImage
                        src={u.image}
                        alt={u.name || "User"}
                        fallbackName={u.name || u.username || "User"}
                        className="w-full h-full object-cover"
                      />
                      <span
                        className={`absolute bottom-0 right-0 w-2 h-2 rounded-full ring-1 ring-[#0E0916] ${
                          isUserOnline ? "bg-[#9102E0] dark:bg-[#BC25FA]" : "bg-slate-500"
                        }`}
                      />
                    </div>
                    <div className="truncate text-xs">
                      <p className="font-semibold text-white truncate">
                        {u.name || u.username} {u.id === currentUserId && "(You)"}
                      </p>
                      <p className="text-slate-400 text-[10px] truncate">@{u.username}</p>
                    </div>
                  </div>

                  {member.role === "OWNER" ? (
                    <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-[#F1DFFD] dark:bg-[#430281]/70 text-[#430281] dark:text-[#BC25FA] font-semibold">
                      <Crown className="w-3 h-3" />
                      <span>Owner</span>
                    </span>
                  ) : member.role === "ADMIN" ? (
                    <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-[#9102E0]/20 text-[#9102E0] dark:text-[#BC25FA] font-semibold">
                      <Shield className="w-3 h-3" />
                      <span>Admin</span>
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {/* Tab 2: Shared Media, Docs & Links */}
        {activeTab === "media" && (
          <div className="space-y-3">
            <AdaptiveGlassTabs
              size="sm"
              fullWidth
              aria-label="Shared items filter"
              value={sharedFilter}
              onValueChange={(v) => setSharedFilter(v as "media" | "docs" | "links")}
              options={[
                { value: "media", label: `Media (${mediaMessages.length})` },
                { value: "docs", label: `Docs (${docMessages.length})` },
                { value: "links", label: `Links (${sharedLinks.length})` },
              ]}
            />

            {sharedFilter === "media" && (
              mediaMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No shared photos or videos yet</p>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    {mediaMessages.map((m) => (
                      <div
                        key={m.id}
                        className="relative aspect-square rounded-xl overflow-hidden bg-slate-800 ring-1 ring-white/10 cursor-pointer hover:opacity-85 transition-opacity"
                        onClick={() => {
                          if (m.type === "IMAGE") setLightboxMedia(m);
                          else if (m.mediaUrl) window.open(m.mediaUrl, "_blank", "noopener,noreferrer");
                        }}
                      >
                        {m.type === "VIDEO" ? (
                          <>
                            <video
                              src={m.mediaUrl || ""}
                              preload="metadata"
                              muted
                              playsInline
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-black/30 flex items-center justify-center">
                              <span className="size-7 rounded-full bg-black/60 text-white flex items-center justify-center">
                                <Play className="w-3.5 h-3.5 ml-0.5 fill-white" />
                              </span>
                            </span>
                          </>
                        ) : (
                          <img src={m.mediaUrl || ""} alt={m.fileName || "media"} className="w-full h-full object-cover" />
                        )}
                      </div>
                    ))}
                  </div>
                  <MediaLightbox
                    src={lightboxMedia?.mediaUrl || null}
                    fileName={lightboxMedia?.fileName}
                    fileSize={lightboxMedia?.fileSize}
                    onClose={() => setLightboxMedia(null)}
                  />
                </>
              )
            )}

            {sharedFilter === "docs" && (
              docMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No shared files or audio yet</p>
              ) : (
                <div className="space-y-2">
                  {docMessages.map((m) => {
                    const isAudio = m.type === "AUDIO" || m.type === "VOICE";
                    const label = m.fileName || (m.type === "VOICE" ? "Voice note" : "Document");
                    const safeHref =
                      m.mediaUrl && (/^https?:\/\//i.test(m.mediaUrl) || m.mediaUrl.startsWith("data:"))
                        ? m.mediaUrl
                        : undefined;
                    return (
                      <a
                        key={m.id}
                        href={safeHref}
                        download={label}
                        target={safeHref?.startsWith("http") ? "_blank" : undefined}
                        rel="noopener noreferrer"
                        className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] hover:border-[#9102E0]/40 transition text-xs"
                      >
                        <span className="size-8 rounded-lg bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
                          {isAudio ? <Volume2 className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-slate-900 dark:text-white truncate">{label}</p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {m.fileSize ? formatFileSize(m.fileSize) : m.type}
                          </p>
                        </div>
                        <Download className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </a>
                    );
                  })}
                </div>
              )
            )}

            {sharedFilter === "links" && (
              sharedLinks.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No shared links yet</p>
              ) : (
                <div className="space-y-2">
                  {sharedLinks.map((link) => (
                    <a
                      key={`${link.messageId}:${link.url}`}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] hover:border-[#9102E0]/40 transition text-xs"
                    >
                      <span className="size-8 rounded-lg bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
                        <Link2 className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{link.host}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{link.url}</p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </a>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {/* Tab 3: Pinned Messages */}
        {activeTab === "pinned" && (
          <div className="space-y-2">
            {pinnedMessages.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">No pinned messages</p>
            ) : (
              pinnedMessages.map((pin) => (
                <div
                  key={pin.id}
                  className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/50 text-xs relative group"
                >
                  <div className="flex items-center justify-between mb-1 text-[11px] text-[#9102E0] dark:text-[#BC25FA] font-semibold">
                    <span className="flex items-center gap-1">
                      <Pin className="w-3 h-3 fill-[#9102E0] dark:fill-[#BC25FA]" />
                      <span>Pinned</span>
                    </span>
                    <button
                      onClick={() => onUnpin(pin.message.id)}
                      className="text-slate-400 hover:text-rose-400"
                      title="Unpin"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-slate-200 line-clamp-2">{pin.message.content}</p>
                </div>
              ))
            )}
          </div>
        )}

        {/* Danger Zone: Delete Chat / Exit Group */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <AdaptiveGlassButton
            size="md"
            material="tinted"
            onClick={() => setShowDeleteModal(true)}
            className="w-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-500/25"
          >
            <Trash2 className="w-4 h-4 text-rose-500" />
            <span>{conversation.isGroup ? "Exit & Delete Group" : "Delete Chat"}</span>
          </AdaptiveGlassButton>
        </div>
      </div>

      {/* Apple-Style LiquidGlass Delete Confirmation Alert */}
      <AdaptiveGlassDialog
        alert
        open={showDeleteModal}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setShowDeleteModal(false);
        }}
      >
        <AdaptiveGlassDialogContent>
          <AdaptiveGlassDialogIcon className="bg-rose-500/12 text-rose-500">
            <Trash2 className="w-5 h-5" />
          </AdaptiveGlassDialogIcon>
          <AdaptiveGlassDialogTitle>Delete this chat?</AdaptiveGlassDialogTitle>
          <AdaptiveGlassDialogDescription>
            Messages and media with{" "}
            <span className="font-semibold text-neutral-900 dark:text-white">
              {title}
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
      </AdaptiveGlassDialog>

      <AdaptiveGlassDialog
        alert
        open={showBlockModal}
        onOpenChange={(open) => {
          if (!open && !isUpdatingBlock) setShowBlockModal(false);
        }}
      >
        <AdaptiveGlassDialogContent>
          <AdaptiveGlassDialogIcon className="bg-rose-500/12 text-rose-500">
            <Ban className="w-5 h-5" />
          </AdaptiveGlassDialogIcon>
          <AdaptiveGlassDialogTitle>Block {title}?</AdaptiveGlassDialogTitle>
          <AdaptiveGlassDialogDescription>
            Blocked contacts can no longer call you or send you messages. You can unblock them anytime in Settings or Chat Info.
          </AdaptiveGlassDialogDescription>
          <AdaptiveGlassDialogFooter>
            <AdaptiveGlassDialogClose disabled={isUpdatingBlock}>Cancel</AdaptiveGlassDialogClose>
            <AdaptiveGlassDialogClose
              variant="destructive"
              action={handleToggleBlock}
              disabled={isUpdatingBlock}
            >
              {isUpdatingBlock ? "Blocking..." : "Block Contact"}
            </AdaptiveGlassDialogClose>
          </AdaptiveGlassDialogFooter>
        </AdaptiveGlassDialogContent>
      </AdaptiveGlassDialog>
    </aside>
  );
}

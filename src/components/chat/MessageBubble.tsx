"use client";

import React, { useState, useRef, useMemo, useEffect } from "react";
import { formatTime, parseVoiceWaveform, parseCallLogContent, formatCallDurationLabel } from "@/lib/utils";
import { MessageItem, UserSummary } from "@/types";
import { MediaLightbox } from "./MediaLightbox";
import { AttachmentBadgeCard } from "./AttachmentBadgeCard";
import { UploadProgressBar } from "./UploadProgressBar";
import { MessageStatusTick } from "./MessageStatusTick";
import { getSendingProgressLabel } from "@/lib/fileSharing";
import { capStatusForReadReceiptPrivacy } from "@/lib/privacy";
import { useChatStore } from "@/store/useChatStore";
import {
  AdaptiveGlassMenu,
  AdaptiveGlassMenuContent,
  AdaptiveGlassMenuItem,
  AdaptiveGlassMenuSeparator,
  AdaptiveGlassMenuTrigger,
} from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import {
  Check,
  Reply,
  Smile,
  MoreHorizontal,
  Pin,
  Star,
  Play,
  Pause,
  Edit2,
  Trash2,
  FileText,
  Volume2,
  Phone,
  PhoneMissed,
  Video,
  Forward,
  CheckSquare,
} from "lucide-react";

interface MessageBubbleProps {
  message: MessageItem;
  isMine: boolean;
  isGroup: boolean;
  currentUser: UserSummary;
  isSameSenderAsPrev?: boolean;
  onReply: (message: MessageItem) => void;
  onReact: (messageId: string, emoji: string) => void;
  onPin: (messageId: string) => void;
  onStar: (messageId: string) => void;
  onEdit: (message: MessageItem) => void;
  onDelete: (messageId: string, everyone: boolean) => void;
  selectionMode?: boolean;
  isSelected?: boolean;
  isNewArrival?: boolean;
  onToggleSelect?: (messageId: string) => void;
  onForward?: (message: MessageItem) => void;
}

const VOICE_SPEEDS = [1, 1.5, 2] as const;
let preferredVoiceSpeed: (typeof VOICE_SPEEDS)[number] = 1;
const voiceSpeedListeners = new Set<(speed: (typeof VOICE_SPEEDS)[number]) => void>();

function setGlobalVoiceSpeed(next: (typeof VOICE_SPEEDS)[number]) {
  preferredVoiceSpeed = next;
  voiceSpeedListeners.forEach((cb) => cb(next));
}

export const MessageBubble = React.memo(function MessageBubble({
  message,
  isMine,
  isGroup,
  currentUser,
  isSameSenderAsPrev = false,
  isNewArrival = false,
  onReply,
  onReact,
  onPin,
  onStar,
  onEdit,
  onDelete,
  selectionMode = false,
  isSelected = false,
  onToggleSelect,
  onForward,
}: MessageBubbleProps) {
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [voiceSpeed, setVoiceSpeed] = useState<(typeof VOICE_SPEEDS)[number]>(preferredVoiceSpeed);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [showActions, setShowActions] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showQuickReactions, setShowQuickReactions] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // WhatsApp-style swipe to reply (DOM-driven in rAF so vertical touch/scroll triggers zero React re-renders)
  const dragXRef = useRef(0);
  const swipeContentRef = useRef<HTMLDivElement | null>(null);
  const swipeBadgeRef = useRef<HTMLDivElement | null>(null);
  const swipeIconRef = useRef<SVGSVGElement | null>(null);
  const swipeRafRef = useRef<number | null>(null);
  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const isHorizontalSwipeRef = useRef<boolean | null>(null);

  const isDeleted = !!message.deletedAt;
  const privacyReadReceipts = useChatStore((s) => s.privacySettings.privacyReadReceipts);
  const effectiveStatus = capStatusForReadReceiptPrivacy(message.status, {
    isGroup,
    myReadReceiptsEnabled: privacyReadReceipts,
  });
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  const applySwipeDom = (nextX: number, dragging: boolean) => {
    dragXRef.current = nextX;
    const contentEl = swipeContentRef.current;
    if (contentEl) {
      contentEl.style.transition = dragging
        ? "none"
        : "transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)";
      contentEl.style.transform =
        nextX === 0 ? "translate3d(0px, 0, 0)" : `translate3d(${nextX}px, 0, 0)`;
    }
    const badgeEl = swipeBadgeRef.current;
    if (badgeEl) {
      const absX = Math.abs(nextX);
      if (absX < 2) {
        badgeEl.style.opacity = "0";
        badgeEl.dataset.active = "false";
      } else {
        const active = absX >= 36;
        const scale = Math.min(absX / 30, 1);
        badgeEl.style.opacity = String(Math.min(absX / 22, 1));
        badgeEl.style.left = nextX > 0 ? "-2.25rem" : "auto";
        badgeEl.style.right = nextX < 0 ? "-2.25rem" : "auto";
        badgeEl.style.transform = `translate3d(0, -50%, 0) scale(${scale})`;
        badgeEl.dataset.active = active ? "true" : "false";
        if (swipeIconRef.current) {
          swipeIconRef.current.style.transform = active
            ? nextX > 0
              ? "scale(1.1) rotate(-12deg)"
              : "scale(1.1) rotate(12deg)"
            : "none";
        }
      }
    }
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (swipeRafRef.current !== null) cancelAnimationFrame(swipeRafRef.current);
    };
  }, []);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isDeleted) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isHorizontalSwipeRef.current = null;
    dragXRef.current = 0;

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(35); } catch {}
      }
      setShowActions(true);
      setMenuOpen(true);
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDeleted) return;
    const currentX = e.touches[0].clientX;
    const currentY = e.touches[0].clientY;
    const diffX = currentX - touchStartXRef.current;
    const diffY = currentY - touchStartYRef.current;

    if (Math.abs(diffX) > 8 || Math.abs(diffY) > 8) {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    }

    // Detect if movement is predominantly horizontal
    if (isHorizontalSwipeRef.current === null) {
      if (Math.abs(diffX) > 6 || Math.abs(diffY) > 6) {
        isHorizontalSwipeRef.current = Math.abs(diffX) > Math.abs(diffY);
      }
    }

    if (!isHorizontalSwipeRef.current) return;

    // WhatsApp-style swipe in either direction to reply
    const absDiff = Math.abs(diffX);
    const damped = absDiff > 42 ? 42 + (absDiff - 42) * 0.25 : absDiff;
    const finalVal = Math.min(damped, 70);
    const nextX = diffX > 0 ? finalVal : -finalVal;

    if (swipeRafRef.current !== null) cancelAnimationFrame(swipeRafRef.current);
    swipeRafRef.current = requestAnimationFrame(() => {
      swipeRafRef.current = null;
      applySwipeDom(nextX, true);
    });
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    if (swipeRafRef.current !== null) {
      cancelAnimationFrame(swipeRafRef.current);
      swipeRafRef.current = null;
    }
    const releasedX = dragXRef.current;
    if (Math.abs(releasedX) >= 36) {
      onReply(message);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(25);
        } catch {}
      }
    }
    if (releasedX !== 0 || isHorizontalSwipeRef.current) {
      applySwipeDom(0, false);
    }
    isHorizontalSwipeRef.current = null;
  };

  // Quick reaction emojis
  const quickEmojis = ["👍", "❤️", "😂", "🔥", "🎉", "👀"];

  // Group reactions by emoji (memoized so typing/unrelated state changes don't recompute per bubble)
  const reactionsMap = useMemo(() => {
    const map = new Map<string, { count: number; hasReacted: boolean; names: string[] }>();
    message.reactions?.forEach((r) => {
      const existing = map.get(r.emoji) || { count: 0, hasReacted: false, names: [] };
      existing.count += 1;
      if (r.userId === currentUser.id) existing.hasReacted = true;
      if (r.user?.name) existing.names.push(r.user.name);
      map.set(r.emoji, existing);
    });
    return map;
  }, [message.reactions, currentUser.id]);

  const waveformBars = useMemo(
    () => (message.type === "VOICE" ? parseVoiceWaveform(message.voiceWaveform, 20) : []),
    [message.type, message.voiceWaveform]
  );

  useEffect(() => {
    if (message.type !== "VOICE") return;
    const onSpeedChange = (next: (typeof VOICE_SPEEDS)[number]) => {
      setVoiceSpeed(next);
      if (audioRef.current) audioRef.current.playbackRate = next;
    };
    voiceSpeedListeners.add(onSpeedChange);
    return () => {
      voiceSpeedListeners.delete(onSpeedChange);
    };
  }, [message.type]);

  const toggleAudio = () => {
    const audio = audioRef.current;
    if (!audio || !message.mediaUrl) return;

    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
    } else {
      audio.playbackRate = voiceSpeed;
      audio
        .play()
        .then(() => setIsPlayingAudio(true))
        .catch((err) => {
          console.warn("Audio playback failed:", err);
          setIsPlayingAudio(false);
        });
    }
  };

  const cycleVoiceSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    const idx = VOICE_SPEEDS.indexOf(voiceSpeed);
    const next = VOICE_SPEEDS[(idx + 1) % VOICE_SPEEDS.length];
    setGlobalVoiceSpeed(next);
  };

  const formatAudioSeconds = (sec: number) => {
    const s = Math.max(0, Math.floor(sec));
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${rem.toString().padStart(2, "0")}`;
  };

  if (message.type === "SYSTEM") {
    return (
      <div className="flex justify-center my-3">
        <span className="text-[11px] font-medium bg-slate-800/80 text-slate-300 px-3 py-1 rounded-full border border-slate-700/50">
          {message.content}
        </span>
      </div>
    );
  }

  return (
    <div
      onClick={selectionMode ? () => onToggleSelect?.(message.id) : undefined}
      onMouseEnter={() => {
        if (!selectionMode) setShowActions(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (selectionMode) {
          onToggleSelect?.(message.id);
          return;
        }
        setShowActions(true);
        setMenuOpen(true);
      }}
      onMouseLeave={() => {
        setShowActions(false);
        setMenuOpen(false);
        setShowQuickReactions(false);
      }}
      className={`group relative flex w-full items-center [contain:layout_style] ${
        isNewArrival ? "cs-msg-pop " : ""
      }${
        isSameSenderAsPrev ? "mt-[2px]" : "mt-2 sm:mt-2.5"
      } px-1.5 sm:px-3 py-0.5 rounded-lg md:transition-colors ${
        selectionMode ? "cursor-pointer select-none" : ""
      } ${
        isSelected
          ? "bg-[#9102E0]/15 dark:bg-[#9102E0]/20"
          : ""
      } ${
        isMine ? "justify-end" : "justify-start"
      }`}
    >
      {selectionMode && (
        <div
          className={`mr-2.5 size-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
            isSelected
              ? "bg-[#9102E0] border-[#9102E0] text-[#FAFAFB]"
              : "border-slate-400 dark:border-slate-500 bg-transparent"
          }`}
        >
          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
        </div>
      )}
      {/* Sender Avatar in Group Chats (Left side) */}
      {!isMine && isGroup && (
        <div className="w-8 h-8 rounded-xl overflow-hidden bg-slate-800 shrink-0 mt-1 ring-1 ring-white/10">
          <AvatarImage
            src={message.sender?.image}
            alt={message.sender?.name || "User"}
            fallbackName={message.sender?.name || message.sender?.username || "User"}
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {/* Floating Action Toolbar on Hover */}
      {showActions && !isDeleted && !selectionMode && (
        <div
          className={`glass-dropdown absolute -top-3.5 z-20 flex items-center rounded-full px-1.5 py-0.5 gap-0.5 ${
            isMine ? "right-2 sm:right-6" : "left-2 sm:left-12"
          }`}
        >
          {/* Quick emoji reactions */}
          <div className="relative">
            <button
              onClick={() => setShowQuickReactions(!showQuickReactions)}
              className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-[#9102E0] dark:hover:text-[#BC25FA] rounded-full transition cursor-pointer"
              title="React"
            >
              <Smile className="w-3.5 h-3.5" />
            </button>
            {showQuickReactions && (
              <div
                className={`glass-dropdown absolute bottom-full mb-1 flex items-center gap-1 p-1 rounded-full z-30 ${
                  isMine ? "right-0" : "left-0"
                }`}
              >
                {quickEmojis.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => {
                      onReact(message.id, emoji);
                      setShowQuickReactions(false);
                    }}
                    className="hover:scale-125 transition-transform p-1 text-sm cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Reply */}
          <button
            onClick={() => onReply(message)}
            className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded-full transition cursor-pointer"
            title="Reply"
          >
            <Reply className="w-3.5 h-3.5" />
          </button>

          {/* Forward */}
          {message.type !== "CALL" && onForward && (
            <button
              onClick={() => onForward(message)}
              className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded-full transition cursor-pointer"
              title="Forward"
            >
              <Forward className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Pin */}
          <button
            onClick={() => onPin(message.id)}
            className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-[#9102E0] dark:hover:text-[#BC25FA] rounded-full transition cursor-pointer"
            title="Pin message"
          >
            <Pin className={`w-3.5 h-3.5 ${message.isPinned ? "fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" : ""}`} />
          </button>

          {/* Star */}
          <button
            onClick={() => onStar(message.id)}
            className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-[#9102E0] dark:hover:text-[#BC25FA] rounded-full transition cursor-pointer"
            title="Star message"
          >
            <Star className={`w-3.5 h-3.5 ${message.isStarred ? "fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" : ""}`} />
          </button>

          {/* Morphing LiquidGlass Message Menu */}
          <AdaptiveGlassMenu open={menuOpen} onOpenChange={setMenuOpen} tempo="quick">
            <AdaptiveGlassMenuTrigger
              aria-label="Message options"
              className="!size-6 !min-w-0 !px-0 !bg-transparent !border-0 !shadow-none text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
            >
              <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            </AdaptiveGlassMenuTrigger>
            <AdaptiveGlassMenuContent align={isMine ? "end" : "start"} sideOffset={6}>
              {isMine && !isDeleted && (
                <AdaptiveGlassMenuItem onSelect={() => onEdit(message)}>
                  <Edit2 className="text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                  <span>Edit</span>
                </AdaptiveGlassMenuItem>
              )}
              {message.type !== "CALL" && onForward && (
                <AdaptiveGlassMenuItem onSelect={() => onForward(message)}>
                  <Forward className="text-[#7C02C0] dark:text-[#BC25FA]" aria-hidden="true" />
                  <span>Forward</span>
                </AdaptiveGlassMenuItem>
              )}
              {onToggleSelect && (
                <AdaptiveGlassMenuItem onSelect={() => onToggleSelect(message.id)}>
                  <CheckSquare aria-hidden="true" />
                  <span>Select</span>
                </AdaptiveGlassMenuItem>
              )}
              <AdaptiveGlassMenuItem
                onSelect={() => navigator.clipboard.writeText(message.content || "")}
              >
                <FileText aria-hidden="true" />
                <span>Copy text</span>
              </AdaptiveGlassMenuItem>
              <AdaptiveGlassMenuSeparator />
              <AdaptiveGlassMenuItem destructive onSelect={() => onDelete(message.id, false)}>
                <Trash2 aria-hidden="true" />
                <span>Delete for me</span>
              </AdaptiveGlassMenuItem>
              {isMine && (
                <AdaptiveGlassMenuItem destructive onSelect={() => onDelete(message.id, true)}>
                  <Trash2 aria-hidden="true" />
                  <span>Delete for all</span>
                </AdaptiveGlassMenuItem>
              )}
            </AdaptiveGlassMenuContent>
          </AdaptiveGlassMenu>
        </div>
      )}

      {/* Main Bubble Content Container with WhatsApp swipe-to-reply */}
      <div
        className={`relative flex flex-col min-w-0 ${
          isMine ? "items-end" : "items-start"
        } max-w-[85%] sm:max-w-[70%] md:max-w-[55%]`}
      >
        {/* Animated Swipe Reply Indicator (DOM-driven during horizontal drag only) */}
        <div
          ref={swipeBadgeRef}
          aria-hidden="true"
          data-active="false"
          style={{ opacity: 0 }}
          className="absolute top-1/2 z-10 w-7 h-7 rounded-full flex items-center justify-center pointer-events-none bg-[#EFF0F4] dark:bg-[#1E1530] text-slate-600 dark:text-[#C0C2D0] data-[active=true]:bg-[#9102E0] data-[active=true]:text-[#FAFAFB] data-[active=true]:shadow-md data-[active=true]:shadow-[#9102E0]/40"
        >
          <Reply ref={swipeIconRef} className="w-3.5 h-3.5 transition-transform duration-150" />
        </div>

        <div
          ref={swipeContentRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`relative w-fit max-w-full flex flex-col ${
            isMine ? "items-end" : "items-start"
          } touch-pan-y`}
        >
          {/* Sender Name in Group (for non-me) */}
          {!isMine && isGroup && (
            <span className="text-[11px] font-semibold text-[#9102E0] dark:text-[#BC25FA] mb-0.5 px-1">
              {message.sender?.name || message.sender?.username}
            </span>
          )}

          {/* Bubble */}
          <div
            className={`relative max-w-full min-w-0 rounded-2xl px-2.5 py-1 sm:px-3 sm:py-1.5 text-sm shadow-xs md:transition-colors ${
              isDeleted
                ? "bg-[#EFF0F4] dark:bg-[#171024]/60 border border-[#D0D2DC] dark:border-[#C0C2D0]/15 text-slate-500 dark:text-[#C0C2D0]/70 italic"
                : isMine
                ? `bg-[#F3E6FE] text-[#240251] border border-[#BC25FA]/20 dark:bg-[#430281] dark:text-[#FAFAFB] dark:border-[#9102E0]/40 shadow-xs ${!isSameSenderAsPrev ? "rounded-tr-sm" : ""}`
                : `bg-[#FAFAFB] dark:bg-[#171024] text-[#1A1625] dark:text-[#EFF0F4] border border-[#D0D2DC] dark:border-[#C0C2D0]/15 shadow-xs ${!isSameSenderAsPrev ? "rounded-tl-sm" : ""}`
            }`}
          >
          {message.isForwarded && !isDeleted && message.type !== "CALL" && (
            <div className="flex items-center gap-1 text-[11px] italic opacity-75 mb-0.5 select-none">
              <Forward className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Forwarded</span>
            </div>
          )}
          {/* Reply Quote Banner */}
          {message.replyTo && !isDeleted && (
            <div
              className={`mb-1 p-1.5 rounded-lg text-xs border-l-3 ${
                isMine
                  ? "bg-black/5 dark:bg-black/30 border-[#9102E0] dark:border-[#BC25FA] text-[#240251] dark:text-[#EFF0F4]"
                  : "bg-[#EFF0F4] dark:bg-black/30 border-[#9102E0] dark:border-[#BC25FA] text-[#1A1625] dark:text-[#EFF0F4]"
              }`}
            >
              <span
                className={`font-semibold block text-[11.5px] truncate ${
                  isMine ? "text-[#6002A1] dark:text-[#BC25FA]" : "text-[#7C02C0] dark:text-[#BC25FA]"
                }`}
              >
                {message.replyTo.sender?.name || message.replyTo.sender?.username || "You"}
              </span>
              <span
                className={`line-clamp-1 opacity-90 text-[11px] ${
                  isMine ? "text-slate-700 dark:text-slate-300" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {message.replyTo.content || (message.replyTo.type === "IMAGE" ? "Photo" : "Attachment")}
              </span>
            </div>
          )}

          {/* Deleted Message Notice */}
          {isDeleted ? (
            <span className="text-xs text-slate-500 flex items-center gap-1.5">
              <span>🚫 This message was deleted</span>
            </span>
          ) : (
            <>
              {/* Media: Image */}
              {message.type === "IMAGE" && message.mediaUrl && (
                <>
                  <div className="mb-1.5 rounded-xl overflow-hidden max-w-sm max-h-72 bg-black/20">
                    <img
                      src={message.mediaUrl}
                      alt={message.fileName || "Shared picture"}
                      className="w-full h-full max-h-72 object-cover hover:scale-[1.02] transition-transform cursor-pointer"
                      onClick={() => setLightboxOpen(true)}
                    />
                  </div>
                  <MediaLightbox
                    src={lightboxOpen ? message.mediaUrl : null}
                    fileName={message.fileName}
                    fileSize={message.fileSize}
                    onClose={() => setLightboxOpen(false)}
                  />
                </>
              )}

              {/* Media: Video */}
              {message.type === "VIDEO" && message.mediaUrl && (
                <div className="mb-1.5 rounded-xl overflow-hidden max-w-sm bg-black/40">
                  <video src={message.mediaUrl} controls className="w-full max-h-64 rounded-xl" />
                </div>
              )}

              {/* Media: Audio File (.mp3, .wav, .m4a, etc.) */}
              {message.type === "AUDIO" && message.mediaUrl && (
                <div className="my-1 space-y-1.5 w-full min-w-[160px] max-w-[260px] sm:min-w-[220px] sm:max-w-xs">
                  <AttachmentBadgeCard
                    fileName={message.fileName || "Audio file"}
                    fileSize={message.fileSize}
                    mediaUrl={message.mediaUrl}
                    content={message.content}
                    isMine={isMine}
                  />
                  <audio src={message.mediaUrl} controls className="w-full h-9 rounded-lg" />
                </div>
              )}

              {/* Media: Voice Note with Real Audio Playback & Progress Waveform */}
              {message.type === "VOICE" && (
                <div className="flex items-center gap-2.5 py-1 w-full min-w-[155px] max-w-[260px] sm:min-w-[205px]">
                  {message.mediaUrl && (
                    <audio
                      ref={audioRef}
                      src={message.mediaUrl}
                      preload="metadata"
                      onTimeUpdate={() => {
                        const a = audioRef.current;
                        if (!a) return;
                        setAudioCurrentTime(a.currentTime);
                        const dur = a.duration && isFinite(a.duration) ? a.duration : message.voiceDuration || 1;
                        setAudioProgress(Math.min(100, (a.currentTime / dur) * 100));
                      }}
                      onEnded={() => {
                        setIsPlayingAudio(false);
                        setAudioProgress(0);
                        setAudioCurrentTime(0);
                      }}
                      onPause={() => setIsPlayingAudio(false)}
                    />
                  )}
                  <button
                    type="button"
                    onClick={toggleAudio}
                    disabled={!message.mediaUrl}
                    className="w-8 h-8 rounded-full bg-[#9102E0] text-[#FAFAFB] dark:bg-[#FAFAFB] dark:text-[#430281] flex items-center justify-center shadow-xs transition active:scale-95 shrink-0 disabled:opacity-50 cursor-pointer"
                    title={isPlayingAudio ? "Pause voice note" : "Play voice note"}
                  >
                    {isPlayingAudio ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                  </button>

                  <div
                    role="slider"
                    aria-label="Voice message waveform"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(audioProgress)}
                    tabIndex={0}
                    onClick={(e) => {
                      const audio = audioRef.current;
                      if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      audio.currentTime = ratio * audio.duration;
                      setAudioProgress(ratio * 100);
                      setAudioCurrentTime(audio.currentTime);
                    }}
                    className="flex-1 flex items-center gap-[3px] h-7 cursor-pointer select-none"
                  >
                    {waveformBars.map((height, idx, arr) => {
                      const barPct = ((idx + 1) / arr.length) * 100;
                      const isPlayed = audioProgress >= barPct;
                      return (
                        <div
                          key={idx}
                          className={`flex-1 rounded-full transition-colors ${
                            isPlayed
                              ? isMine
                                ? "bg-[#7C02C0] dark:bg-[#BC25FA]"
                                : "bg-[#9102E0] dark:bg-[#BC25FA]"
                              : isMine
                              ? "bg-[#430281]/25 dark:bg-white/30"
                              : "bg-[#B1B2C2]/60 dark:bg-[#C0C2D0]/30"
                          }`}
                          style={{ height: `${Math.max(20, height * 10)}%` }}
                        />
                      );
                    })}
                  </div>

                  <span className="text-[11px] font-mono opacity-85 shrink-0">
                    {isPlayingAudio
                      ? formatAudioSeconds(audioCurrentTime)
                      : formatAudioSeconds(message.voiceDuration || 0)}
                  </span>

                  <button
                    type="button"
                    onClick={cycleVoiceSpeed}
                    aria-label={`Voice playback speed ${voiceSpeed}x`}
                    title="Change playback speed"
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums shrink-0 transition active:scale-95 cursor-pointer ${
                      voiceSpeed > 1
                        ? "bg-[#9102E0] text-[#FAFAFB]"
                        : isMine
                        ? "bg-[#430281]/15 text-[#430281] dark:bg-white/15 dark:text-white"
                        : "bg-black/[0.07] text-slate-700 dark:bg-white/12 dark:text-slate-200"
                    }`}
                  >
                    {voiceSpeed}x
                  </button>
                </div>
              )}

              {/* Media: File / Document / Folder Archive */}
              {message.type === "FILE" && (
                <AttachmentBadgeCard
                  fileName={message.fileName}
                  fileSize={message.fileSize}
                  mediaUrl={message.mediaUrl}
                  content={message.content}
                  isMine={isMine}
                />
              )}

              {/* Call History Card */}
              {message.type === "CALL" && (() => {
                const callInfo = parseCallLogContent(message.content);
                const isMissed = callInfo.outcome !== "ended";
                const label = callInfo.callType === "video" ? "Video call" : "Voice call";
                const subLabel =
                  callInfo.outcome === "missed"
                    ? "Missed · No answer"
                    : callInfo.outcome === "declined"
                    ? "Declined"
                    : callInfo.duration > 0
                    ? formatCallDurationLabel(callInfo.duration)
                    : "Ended";
                return (
                  <div className="flex items-center gap-3 py-1 pr-1 min-w-[175px]">
                    <div
                      className={`size-9 rounded-full flex items-center justify-center shrink-0 ${
                        isMissed
                          ? "bg-rose-500/15 text-rose-500"
                          : "bg-[#9102E0]/15 text-[#9102E0] dark:text-[#BC25FA]"
                      }`}
                    >
                      {isMissed ? (
                        <PhoneMissed className="w-4 h-4" />
                      ) : callInfo.callType === "video" ? (
                        <Video className="w-4 h-4" />
                      ) : (
                        <Phone className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold leading-snug">{label}</p>
                      <p className="text-[11px] opacity-75">{subLabel}</p>
                    </div>
                  </div>
                );
              })()}

              {/* Text Message or Optional Custom Caption */}
              {message.content && (!message.type || message.type === "TEXT") ? (
                <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5 select-none">
                  <span className="text-[13.5px] leading-[17.5px] whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full flex-1 min-w-fit text-left">
                    {message.content}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 text-[10px] leading-none select-none shrink-0 whitespace-nowrap self-end pb-[0.5px] ml-auto tabular-nums ${
                      isMine ? "text-[#6002A1]/75 dark:text-[#C0C2D0]" : "text-slate-500 dark:text-[#C0C2D0]"
                    }`}
                  >
                    {message.editedAt && <span className="text-[8.5px] opacity-80">(edited)</span>}
                    {message.isStarred && <Star className="w-2 h-2 fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" />}
                    {message.isPinned && <Pin className="w-2 h-2 fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" />}
                    <span>{formatTime(message.createdAt)}</span>
                    {isMine && (
                      <span className="ml-0.5 inline-flex items-center">
                        <MessageStatusTick
                          status={effectiveStatus}
                          isOptimistic={message.isOptimistic}
                          clockSize="xs"
                        />
                      </span>
                    )}
                  </span>
                </div>
              ) : (
                message.type !== "CALL" &&
                message.content &&
                !message.content.startsWith("Sent ") &&
                message.content !== "Pasted image" && (
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-w-full leading-relaxed text-[13.5px] mt-1">
                    {message.content}
                  </p>
                )
              )}

              {isMine &&
                message.isOptimistic &&
                typeof message.uploadProgress === "number" && (
                  <UploadProgressBar
                    percent={message.uploadProgress}
                    label={getSendingProgressLabel(
                      message.type,
                      message.content,
                      message.fileName
                    )}
                    fileSize={message.fileSize}
                  />
                )}
            </>
          )}

          {/* Footer Metadata for Non-Text or Media Messages */}
          {(!(!message.type || message.type === "TEXT") || isDeleted) && (
            <div
              className={`flex items-center gap-1.5 mt-1 text-[10px] select-none tabular-nums ${
                isMine ? "text-[#6002A1]/75 dark:text-[#C0C2D0] justify-end" : "text-slate-500 dark:text-[#C0C2D0] justify-start"
              }`}
            >
              {message.editedAt && <span>(edited)</span>}
              {message.isStarred && <Star className="w-2.5 h-2.5 fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" />}
              {message.isPinned && <Pin className="w-2.5 h-2.5 fill-[#9102E0] text-[#9102E0] dark:fill-[#BC25FA] dark:text-[#BC25FA]" />}

              <span>{formatTime(message.createdAt)}</span>

              {/* Status indicator for my messages */}
              {isMine && (
                <span className="ml-0.5 inline-flex items-center">
                  <MessageStatusTick
                    status={effectiveStatus}
                    isOptimistic={message.isOptimistic}
                    clockSize="sm"
                  />
                </span>
              )}
            </div>
          )}
        </div>

        {/* Reactions Row below Bubble */}
        {reactionsMap.size > 0 && !isDeleted && (
          <div className="flex items-center gap-1 mt-1 flex-wrap">
            {Array.from(reactionsMap.entries()).map(([emoji, data]) => (
              <button
                key={emoji}
                onClick={() => onReact(message.id, emoji)}
                className={`px-2 py-0.5 rounded-full text-xs flex items-center gap-1 border transition-colors ${
                  data.hasReacted
                    ? "bg-[#9102E0]/12 dark:bg-[#9102E0]/30 border-[#9102E0]/45 dark:border-[#BC25FA] text-[#430281] dark:text-[#FAFAFB]"
                    : "bg-[#FAFAFB] dark:bg-[#171024] border-[#D0D2DC] dark:border-[#C0C2D0]/20 text-slate-700 dark:text-[#C0C2D0] hover:bg-[#EFF0F4] dark:hover:bg-[#1E1530]"
                }`}
                title={data.names.join(", ")}
              >
                <span>{emoji}</span>
                <span className="text-[10px] font-semibold">{data.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  </div>
  );
});

"use client";

import React, { useState, useRef } from "react";
import { formatTime, parseVoiceWaveform, parseCallLogContent, formatCallDurationLabel } from "@/lib/utils";
import { MessageItem, UserSummary } from "@/types";
import { MediaLightbox } from "./MediaLightbox";
import { AttachmentBadgeCard } from "./AttachmentBadgeCard";
import {
  Check,
  CheckCheck,
  Clock,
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
  onToggleSelect?: (messageId: string) => void;
  onForward?: (message: MessageItem) => void;
}

export function MessageBubble({
  message,
  isMine,
  isGroup,
  currentUser,
  isSameSenderAsPrev = false,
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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [showActions, setShowActions] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showQuickReactions, setShowQuickReactions] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  // WhatsApp-style swipe to reply state
  const [dragX, setDragX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const touchStartXRef = useRef(0);
  const touchStartYRef = useRef(0);
  const isHorizontalSwipeRef = useRef<boolean | null>(null);

  const isDeleted = !!message.deletedAt;
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isDeleted) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isHorizontalSwipeRef.current = null;
    setIsSwiping(true);

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try { navigator.vibrate(35); } catch {}
      }
      setShowActions(true);
      setShowMoreMenu(true);
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isDeleted || !isSwiping) return;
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

    setDragX(diffX > 0 ? finalVal : -finalVal);
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    if (Math.abs(dragX) >= 36) {
      onReply(message);
      if (typeof navigator !== "undefined" && navigator.vibrate) {
        try {
          navigator.vibrate(25);
        } catch {}
      }
    }
    setIsSwiping(false);
    setDragX(0);
    isHorizontalSwipeRef.current = null;
  };

  // Quick reaction emojis
  const quickEmojis = ["👍", "❤️", "😂", "🔥", "🎉", "👀"];

  // Group reactions by emoji
  const reactionsMap = new Map<string, { count: number; hasReacted: boolean; names: string[] }>();
  message.reactions?.forEach((r) => {
    const existing = reactionsMap.get(r.emoji) || { count: 0, hasReacted: false, names: [] };
    existing.count += 1;
    if (r.userId === currentUser.id) existing.hasReacted = true;
    if (r.user?.name) existing.names.push(r.user.name);
    reactionsMap.set(r.emoji, existing);
  });

  const toggleAudio = () => {
    const audio = audioRef.current;
    if (!audio || !message.mediaUrl) return;

    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
    } else {
      audio
        .play()
        .then(() => setIsPlayingAudio(true))
        .catch((err) => {
          console.warn("Audio playback failed:", err);
          setIsPlayingAudio(false);
        });
    }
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
        setShowMoreMenu(true);
      }}
      onMouseLeave={() => {
        setShowActions(false);
        setShowMoreMenu(false);
        setShowQuickReactions(false);
      }}
      className={`group relative flex w-full items-center ${
        isSameSenderAsPrev ? "mt-[2px]" : "mt-2 sm:mt-2.5"
      } px-1.5 sm:px-3 py-0.5 rounded-lg transition-colors ${
        selectionMode ? "cursor-pointer select-none" : ""
      } ${
        isSelected
          ? "bg-[#25D366]/15 dark:bg-[#25D366]/15"
          : ""
      } ${
        isMine ? "justify-end" : "justify-start"
      }`}
    >
      {selectionMode && (
        <div
          className={`mr-2.5 size-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
            isSelected
              ? "bg-[#25D366] border-[#25D366] text-[#042f1a]"
              : "border-slate-400 dark:border-slate-500 bg-transparent"
          }`}
        >
          {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
        </div>
      )}
      {/* Sender Avatar in Group Chats (Left side) */}
      {!isMine && isGroup && (
        <div className="w-8 h-8 rounded-xl overflow-hidden bg-slate-800 shrink-0 mt-1 ring-1 ring-white/10">
          <img
            src={
              message.sender?.image ||
              `https://api.dicebear.com/7.x/initials/svg?seed=${message.sender?.name || "U"}`
            }
            alt={message.sender?.name || "User"}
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
              className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-amber-500 dark:hover:text-amber-400 rounded-full transition cursor-pointer"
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
            className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-amber-500 dark:hover:text-amber-400 rounded-full transition cursor-pointer"
            title="Pin message"
          >
            <Pin className={`w-3.5 h-3.5 ${message.isPinned ? "fill-amber-400 text-amber-400" : ""}`} />
          </button>

          {/* Star */}
          <button
            onClick={() => onStar(message.id)}
            className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-amber-500 dark:hover:text-amber-400 rounded-full transition cursor-pointer"
            title="Star message"
          >
            <Star className={`w-3.5 h-3.5 ${message.isStarred ? "fill-amber-400 text-amber-400" : ""}`} />
          </button>

          {/* More Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowMoreMenu(!showMoreMenu)}
              className="p-1 hover:bg-black/[0.06] dark:hover:bg-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white rounded-full transition cursor-pointer"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {showMoreMenu && (
              <div
                className={`glass-dropdown absolute top-full mt-1 w-36 rounded-2xl py-1 text-xs z-30 ${
                  isMine ? "right-0" : "left-0 sm:right-0 sm:left-auto"
                }`}
              >
                {isMine && !isDeleted && (
                  <button
                    onClick={() => {
                      onEdit(message);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
                    <span>Edit</span>
                  </button>
                )}
                {message.type !== "CALL" && onForward && (
                  <button
                    onClick={() => {
                      onForward(message);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Forward className="w-3 h-3 text-[#25D366]" />
                    <span>Forward</span>
                  </button>
                )}
                {onToggleSelect && (
                  <button
                    onClick={() => {
                      onToggleSelect(message.id);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <CheckSquare className="w-3 h-3 text-slate-400" />
                    <span>Select</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(message.content || "");
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <FileText className="w-3 h-3 text-slate-400" />
                  <span>Copy text</span>
                </button>
                <button
                  onClick={() => {
                    onDelete(message.id, false);
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-rose-600 dark:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3 text-rose-500 dark:text-rose-400" />
                  <span>Delete for me</span>
                </button>
                {isMine && (
                  <button
                    onClick={() => {
                      onDelete(message.id, true);
                      setShowMoreMenu(false);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] text-rose-600 dark:text-rose-400 font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3 text-rose-500" />
                    <span>Delete for all</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Bubble Content Container with WhatsApp swipe-to-reply */}
      <div
        className={`relative flex flex-col min-w-0 ${
          isMine ? "items-end" : "items-start"
        } max-w-[85%] sm:max-w-[70%] md:max-w-[55%]`}
      >
        {/* Animated Swipe Reply Indicator (Swiping Right) */}
        {dragX > 0 && (
          <div
            style={{
              transform: `translateY(-50%) scale(${Math.min(dragX / 30, 1)})`,
              opacity: Math.min(dragX / 22, 1),
            }}
            className={`absolute -left-9 top-1/2 z-10 w-7 h-7 rounded-full flex items-center justify-center pointer-events-none transition-colors ${
              dragX >= 36
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/40"
                : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
            }`}
          >
            <Reply className={`w-3.5 h-3.5 transition-transform duration-150 ${dragX >= 36 ? "scale-110 -rotate-12" : ""}`} />
          </div>
        )}

        {/* Animated Swipe Reply Indicator (Swiping Left) */}
        {dragX < 0 && (
          <div
            style={{
              transform: `translateY(-50%) scale(${Math.min(Math.abs(dragX) / 30, 1)})`,
              opacity: Math.min(Math.abs(dragX) / 22, 1),
            }}
            className={`absolute -right-9 top-1/2 z-10 w-7 h-7 rounded-full flex items-center justify-center pointer-events-none transition-colors ${
              Math.abs(dragX) >= 36
                ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/40"
                : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
            }`}
          >
            <Reply className={`w-3.5 h-3.5 transition-transform duration-150 ${Math.abs(dragX) >= 36 ? "scale-110 rotate-12" : ""}`} />
          </div>
        )}

        <div
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          style={{
            transform: `translateX(${dragX}px)`,
            transition: isSwiping ? "none" : "transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
          className={`relative w-fit max-w-full flex flex-col ${
            isMine ? "items-end" : "items-start"
          } touch-pan-y`}
        >
          {/* Sender Name in Group (for non-me) */}
          {!isMine && isGroup && (
            <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 mb-0.5 px-1">
              {message.sender?.name || message.sender?.username}
            </span>
          )}

          {/* Bubble */}
          <div
            className={`relative max-w-full min-w-0 rounded-2xl px-2.5 py-1 sm:px-3 sm:py-1.5 text-sm shadow-xs transition-colors ${
              isDeleted
                ? "bg-slate-100 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 text-slate-500 dark:text-slate-400 italic"
                : isMine
                ? `bg-[#D9FDD3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef] shadow-xs ${!isSameSenderAsPrev ? "rounded-tr-sm" : ""}`
                : `bg-white dark:bg-[#202c33] text-slate-900 dark:text-[#e9edef] border border-slate-200/80 dark:border-transparent shadow-xs ${!isSameSenderAsPrev ? "rounded-tl-sm" : ""}`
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
                  ? "bg-black/5 dark:bg-black/25 border-[#1DAB61] dark:border-[#00a884] text-slate-800 dark:text-slate-200"
                  : "bg-slate-100 dark:bg-black/25 border-[#00a884] text-slate-800 dark:text-slate-200"
              }`}
            >
              <span
                className={`font-semibold block text-[11.5px] truncate ${
                  isMine ? "text-[#0B5D2E] dark:text-[#53bdeb]" : "text-[#15803d] dark:text-[#53bdeb]"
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
                    className="w-8 h-8 rounded-full bg-[#1DAB61] text-white dark:bg-white dark:text-[#005c4b] flex items-center justify-center shadow-xs transition active:scale-95 shrink-0 disabled:opacity-50 cursor-pointer"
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
                    {parseVoiceWaveform(message.voiceWaveform, 20).map((height, idx, arr) => {
                      const barPct = ((idx + 1) / arr.length) * 100;
                      const isPlayed = audioProgress >= barPct;
                      return (
                        <div
                          key={idx}
                          className={`flex-1 rounded-full transition-colors ${
                            isPlayed
                              ? isMine
                                ? "bg-indigo-600 dark:bg-emerald-300"
                                : "bg-[#25D366]"
                              : isMine
                              ? "bg-slate-400/50 dark:bg-white/30"
                              : "bg-slate-400/50 dark:bg-slate-500/60"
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
                          : "bg-[#25D366]/15 text-[#15803d] dark:text-[#25D366]"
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
                  <span className="text-[13.5px] leading-[17.5px] break-words [overflow-wrap:anywhere] max-w-full flex-1 min-w-fit text-left">
                    {message.content}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 text-[10px] leading-none select-none shrink-0 whitespace-nowrap self-end pb-[0.5px] ml-auto tabular-nums ${
                      isMine ? "text-slate-600 dark:text-[#8696a0]" : "text-slate-500 dark:text-[#8696a0]"
                    }`}
                  >
                    {message.editedAt && <span className="text-[8.5px] opacity-80">(edited)</span>}
                    {message.isStarred && <Star className="w-2 h-2 fill-amber-400 text-amber-400" />}
                    {message.isPinned && <Pin className="w-2 h-2 fill-amber-400 text-amber-400" />}
                    <span>{formatTime(message.createdAt)}</span>
                    {isMine && (
                      <span className="ml-0.5">
                        {message.isOptimistic ? (
                          <Clock className="w-2.5 h-2.5 text-slate-500 dark:text-emerald-200 animate-spin" />
                        ) : message.status === "SEEN" ? (
                          <CheckCheck className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#53bdeb]" />
                        ) : message.status === "DELIVERED" ? (
                          <CheckCheck className="w-3.5 h-3.5 text-slate-500 dark:text-[#8696a0]" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-slate-500 dark:text-[#8696a0]" />
                        )}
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
            </>
          )}

          {/* Footer Metadata for Non-Text or Media Messages */}
          {(!(!message.type || message.type === "TEXT") || isDeleted) && (
            <div
              className={`flex items-center gap-1.5 mt-1 text-[10px] select-none tabular-nums ${
                isMine ? "text-slate-600 dark:text-[#8696a0] justify-end" : "text-slate-500 dark:text-[#8696a0] justify-start"
              }`}
            >
              {message.editedAt && <span>(edited)</span>}
              {message.isStarred && <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}
              {message.isPinned && <Pin className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}

              <span>{formatTime(message.createdAt)}</span>

              {/* Status indicator for my messages */}
              {isMine && (
                <span className="ml-0.5">
                  {message.isOptimistic ? (
                    <Clock className="w-3 h-3 text-slate-500 dark:text-emerald-200 animate-spin" />
                  ) : message.status === "SEEN" ? (
                    <CheckCheck className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#53bdeb]" />
                  ) : message.status === "DELIVERED" ? (
                    <CheckCheck className="w-3.5 h-3.5 text-slate-500 dark:text-[#8696a0]" />
                  ) : (
                    <Check className="w-3.5 h-3.5 text-slate-500 dark:text-[#8696a0]" />
                  )}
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
                    ? "bg-indigo-100 dark:bg-indigo-600/30 border-indigo-400 dark:border-indigo-500 text-indigo-700 dark:text-indigo-200"
                    : "bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/80"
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
}

"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatDateDivider } from "@/lib/utils";
import { MessageItem, UserSummary } from "@/types";
import { MessageBubble } from "./MessageBubble";
import { TypingIndicatorBubble } from "./TypingIndicatorBubble";
import { ArrowDown, ChevronUp, Loader2, MessageSquare } from "lucide-react";
import { MessageListSkeleton } from "@/components/ui/Skeleton";
import {
  ChatWallpaperId,
  getWallpaperPreset,
  readChatWallpaper,
  WALLPAPER_EVENT,
} from "@/lib/chatWallpaper";

interface MessageListProps {
  conversationId?: string;
  messages: MessageItem[];
  isLoading?: boolean;
  isLoadingMore?: boolean;
  currentUser: UserSummary;
  isGroup: boolean;
  onReply: (message: MessageItem) => void;
  onReact: (messageId: string, emoji: string) => void;
  onPin: (messageId: string) => void;
  onStar: (messageId: string) => void;
  onEdit: (message: MessageItem) => void;
  onDelete: (messageId: string, everyone: boolean) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  typingNames?: string[];
  recordingNames?: string[];
  selectedMessageIds?: Set<string>;
  onToggleSelect?: (messageId: string) => void;
  onForward?: (message: MessageItem) => void;
}

export function MessageList({
  conversationId,
  messages,
  isLoading = false,
  isLoadingMore = false,
  currentUser,
  isGroup,
  onReply,
  onReact,
  onPin,
  onStar,
  onEdit,
  onDelete,
  onLoadMore,
  hasMore,
  typingNames = [],
  recordingNames = [],
  selectedMessageIds,
  onToggleSelect,
  onForward,
}: MessageListProps) {
  const selectionMode = Boolean(selectedMessageIds && selectedMessageIds.size > 0);
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [unseenCount, setUnseenCount] = useState(0);
  const [wallpaperId, setWallpaperId] = useState<ChatWallpaperId>(() =>
    readChatWallpaper(currentUser?.id, conversationId)
  );

  useEffect(() => {
    setWallpaperId(readChatWallpaper(currentUser?.id, conversationId));
    const onWallpaperChange = (e: Event) => {
      const detail = (e as CustomEvent<{
        userId?: string;
        conversationId?: string;
        wallpaperId?: ChatWallpaperId;
      }>).detail;
      if (
        detail?.conversationId === conversationId &&
        (!detail.userId || detail.userId === currentUser?.id) &&
        detail.wallpaperId
      ) {
        setWallpaperId(detail.wallpaperId);
      }
    };
    window.addEventListener(WALLPAPER_EVENT, onWallpaperChange);
    return () => window.removeEventListener(WALLPAPER_EVENT, onWallpaperChange);
  }, [currentUser?.id, conversationId]);

  const wallpaperClass = getWallpaperPreset(wallpaperId).className;

  const isNearBottomRef = useRef(true);
  const prevConvIdRef = useRef<string | undefined>(undefined);
  const prevMsgCountRef = useRef(0);
  const prevFirstMsgIdRef = useRef<string | undefined>(undefined);
  const prevScrollHeightRef = useRef(0);

  const initializedConvRef = useRef<string | undefined>(undefined);
  const lastTrackedConvRef = useRef<string | undefined>(undefined);
  const prevRenderedFirstIdRef = useRef<string | undefined>(undefined);
  const prevRenderedCountRef = useRef(0);
  const poppedMsgIdsRef = useRef<Set<string>>(new Set());

  if (lastTrackedConvRef.current !== conversationId) {
    lastTrackedConvRef.current = conversationId;
    initializedConvRef.current = !isLoading ? conversationId : undefined;
    prevRenderedFirstIdRef.current = messages[0]?.id;
    prevRenderedCountRef.current = messages.length;
    poppedMsgIdsRef.current.clear();
  } else if (initializedConvRef.current !== conversationId && (!isLoading || messages.length > 0)) {
    initializedConvRef.current = conversationId;
    prevRenderedFirstIdRef.current = messages[0]?.id;
    prevRenderedCountRef.current = messages.length;
  } else if (
    initializedConvRef.current === conversationId &&
    messages.length > prevRenderedCountRef.current
  ) {
    const firstId = messages[0]?.id;
    const isPrepend =
      prevRenderedCountRef.current > 0 && firstId !== prevRenderedFirstIdRef.current;
    if (!isPrepend) {
      for (let i = prevRenderedCountRef.current; i < messages.length; i++) {
        const msgId = messages[i]?.id;
        if (msgId) poppedMsgIdsRef.current.add(msgId);
      }
    }
    prevRenderedFirstIdRef.current = firstId;
    prevRenderedCountRef.current = messages.length;
  } else {
    prevRenderedFirstIdRef.current = messages[0]?.id;
    prevRenderedCountRef.current = messages.length;
  }

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    if (containerRef.current) {
      containerRef.current.scrollTo({
        top: containerRef.current.scrollHeight,
        behavior,
      });
      setUnseenCount(0);
      setShowScrollBottom(false);
    }
  };

  // Preserve scroll height when older history is prepended; otherwise auto-scroll only when near bottom / own message / chat switch
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const firstId = messages[0]?.id;
    const lastMsg = messages[messages.length - 1];
    const switchedChat = prevConvIdRef.current !== conversationId;
    const prependedOlder =
      !switchedChat &&
      prevMsgCountRef.current > 0 &&
      messages.length > prevMsgCountRef.current &&
      firstId !== prevFirstMsgIdRef.current &&
      prevScrollHeightRef.current > 0;

    if (switchedChat) {
      el.scrollTop = el.scrollHeight;
      isNearBottomRef.current = true;
      setUnseenCount(0);
      setShowScrollBottom(false);
    } else if (prependedOlder) {
      const diff = el.scrollHeight - prevScrollHeightRef.current;
      el.scrollTop = diff;
    } else if (messages.length > prevMsgCountRef.current) {
      const isMine = lastMsg?.senderId === currentUser?.id;
      if (isNearBottomRef.current || isMine) {
        el.scrollTop = el.scrollHeight;
        setUnseenCount(0);
      } else {
        setUnseenCount((c) => c + (messages.length - prevMsgCountRef.current));
      }
    }

    prevConvIdRef.current = conversationId;
    prevMsgCountRef.current = messages.length;
    prevFirstMsgIdRef.current = firstId;
    prevScrollHeightRef.current = 0;

    if ((typingNames.length > 0 || recordingNames.length > 0) && isNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [conversationId, messages, currentUser?.id, typingNames.length, recordingNames.length]);

  // Trigger initial bottom scroll after loading skeleton finishes
  useEffect(() => {
    if (!isLoading && messages.length > 0 && isNearBottomRef.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [isLoading]);

  const handleTriggerLoadMore = () => {
    if (!hasMore || !onLoadMore || isLoadingMore || !containerRef.current) return;
    prevScrollHeightRef.current = containerRef.current.scrollHeight;
    onLoadMore();
  };

  const handleScroll = () => {
    if (!containerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    isNearBottomRef.current = distanceFromBottom < 160;
    setShowScrollBottom(distanceFromBottom > 280);
    if (distanceFromBottom < 40) {
      setUnseenCount(0);
    }

    if (scrollTop < 40 && hasMore && onLoadMore && !isLoadingMore) {
      handleTriggerLoadMore();
    }
  };

  return (
    <div className={`relative flex-1 min-h-0 overflow-hidden overscroll-y-contain ${wallpaperClass} transition-colors duration-200`}>
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto overflow-x-hidden px-1.5 sm:px-3 py-2 select-none"
      >
        {/* Older History Loader Pill */}
        {hasMore && messages.length > 0 && (
          <div className="flex justify-center py-2">
            <button
              type="button"
              onClick={handleTriggerLoadMore}
              disabled={isLoadingMore}
              className="macos-glass-pill px-3.5 py-1.5 rounded-full text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isLoadingMore ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9102E0] dark:text-[#BC25FA]" />
                  <span>Loading older messages...</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
                  <span>Load older messages</span>
                </>
              )}
            </button>
          </div>
        )}

        {isLoading && messages.length === 0 ? (
          <MessageListSkeleton />
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6">
            <div className="w-12 h-12 rounded-2xl bg-black/[0.05] dark:bg-white/[0.08] text-slate-900 dark:text-white flex items-center justify-center mb-3">
              <MessageSquare className="w-6 h-6" />
            </div>
            <p className="font-semibold text-slate-800 dark:text-slate-200">No messages in this chat yet</p>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-xs">
              Say hello or share a photo, document, or folder to start the conversation.
            </p>
          </div>
        ) : (
          messages.map((message, index) => {
            const isMine = message.senderId === currentUser.id;
            const prevMessage = messages[index - 1];

            const showDateDivider =
              !prevMessage ||
              new Date(prevMessage.createdAt).toDateString() !==
                new Date(message.createdAt).toDateString();

            const isSameSenderAsPrev =
              !showDateDivider &&
              prevMessage &&
              prevMessage.senderId === message.senderId;

            return (
              <React.Fragment key={message.id || index}>
                {showDateDivider && (
                  <div className="flex items-center justify-center my-3">
                    <span className="bg-white/94 dark:bg-[#171024]/94 border border-black/[0.08] dark:border-white/[0.12] shadow-xs text-[11px] font-medium text-slate-600 dark:text-slate-300 px-3 py-1 rounded-full uppercase tracking-wide">
                      {formatDateDivider(message.createdAt)}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={message}
                  isMine={isMine}
                  isGroup={isGroup}
                  currentUser={currentUser}
                  isSameSenderAsPrev={isSameSenderAsPrev}
                  isNewArrival={Boolean(message.id && poppedMsgIdsRef.current.has(message.id))}
                  onReply={onReply}
                  onReact={onReact}
                  onPin={onPin}
                  onStar={onStar}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  selectionMode={selectionMode}
                  isSelected={Boolean(selectedMessageIds?.has(message.id))}
                  onToggleSelect={onToggleSelect}
                  onForward={onForward}
                />
              </React.Fragment>
            );
          })
        )}
        <TypingIndicatorBubble
          names={typingNames}
          recordingNames={recordingNames}
          showNames={isGroup}
        />
        <div ref={bottomRef} />
      </div>

      {/* Floating Jump to Latest Button with Unread Pill */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom("smooth")}
          className="macos-glass-pill absolute bottom-4 right-4 sm:right-6 p-2.5 rounded-full text-slate-800 dark:text-white transition-transform hover:scale-105 active:scale-95 z-20 flex items-center gap-1.5 cursor-pointer animate-in fade-in zoom-in-95"
          title="Jump to latest message"
        >
          <ArrowDown className="w-4 h-4" />
          {unseenCount > 0 && (
            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-full bg-[#9102E0] text-[#FAFAFB] leading-none tabular-nums">
              {unseenCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

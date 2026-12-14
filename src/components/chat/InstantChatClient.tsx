"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { io, Socket } from "socket.io-client";
import { formatTime, syncTextareaHeight, formatPushPreview, createTypingEmitter } from "@/lib/utils";
import { useMobileViewport } from "@/hooks/useMobileViewport";
import { showDeviceNotification, registerNotificationServiceWorker } from "@/lib/notifications";
import { sounds } from "@/lib/sound";
import { MessageListSkeleton, Skeleton } from "@/components/ui/Skeleton";
import { AttachmentMenu } from "./AttachmentMenu";
import { AttachmentTray } from "./AttachmentTray";
import { AttachmentBadgeCard } from "./AttachmentBadgeCard";
import { DropzoneOverlay } from "./DropzoneOverlay";
import { MediaLightbox } from "./MediaLightbox";
import { TypingIndicatorBubble } from "./TypingIndicatorBubble";
import { InstallAppPrompt } from "@/components/ui/InstallAppPrompt";
import {
  extractAttachmentsFromDataTransfer,
  ExtractResult,
  PreparedAttachment,
  prepareSelectedFiles,
} from "@/lib/fileSharing";
import {
  MessageSquare,
  Plus,
  Hash,
  Copy,
  Check,
  Share2,
  Send,
  Mic,
  ArrowLeft,
  Users,
  Reply,
  X,
  MoreVertical,
  Eraser,
  Trash2,
  Power,
  Play,
  Pause,
  CheckCheck,
  Sparkles,
  LogIn,
  AlertCircle,
} from "lucide-react";

interface InstantParticipant {
  id: string;
  name: string;
  isAdmin: boolean;
}

interface InstantMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: "Admin" | "Guest";
  senderRoomId?: string;
  type: "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "FILE" | "VOICE";
  content: string | null;
  mediaUrl?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  voiceDuration?: number | null;
  replyTo?: {
    id: string;
    senderName: string;
    content: string | null;
    type: string;
  } | null;
  status?: "SENT" | "SEEN";
  createdAt: string;
}

interface InstantChatClientProps {
  initialRoomId?: string;
  autoCreate?: boolean;
}

function getPerTabIdentity(sessionUser?: { id?: string; name?: string | null; username?: string }) {
  if (typeof window !== "undefined") {
    // sessionStorage is unique per browser tab/window and persists across refresh in that tab,
    // so two tabs on the same browser never collide onto the same "right-side" senderId.
    let tabGuestId = sessionStorage.getItem("chatsphere_instant_tab_id");
    if (!tabGuestId) {
      tabGuestId = `inst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      sessionStorage.setItem("chatsphere_instant_tab_id", tabGuestId);
    }
    const savedName =
      sessionStorage.getItem("chatsphere_instant_tab_name") ||
      sessionUser?.name ||
      sessionUser?.username ||
      localStorage.getItem("chatsphere_guest_name") ||
      "";
    return { id: tabGuestId, name: savedName };
  }
  return { id: `inst_${Date.now()}`, name: sessionUser?.name || "" };
}

export function InstantChatClient({ initialRoomId = "", autoCreate = false }: InstantChatClientProps) {
  const { data: session } = useSession();

  const [guestId, setGuestId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [joinCode, setJoinCode] = useState(initialRoomId);
  const [customCreateCode, setCustomCreateCode] = useState("");
  const [entryTab, setEntryTab] = useState<"join" | "create">(autoCreate ? "create" : "join");

  // Active room state
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminName, setAdminName] = useState("Admin");
  const [participants, setParticipants] = useState<InstantParticipant[]>([]);
  const [messages, setMessages] = useState<InstantMessage[]>([]);
  const [typers, setTypers] = useState<Record<string, string>>({});

  // Connection & feedback state
  const [isConnected, setIsConnected] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notFoundRoomId, setNotFoundRoomId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Composer & file-sharing state
  const [text, setText] = useState("");
  const [stagedAttachments, setStagedAttachments] = useState<PreparedAttachment[]>([]);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState<InstantMessage | null>(null);
  const [replyingTo, setReplyingTo] = useState<InstantMessage | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [showParticipants, setShowParticipants] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const instantTextareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileViewport = useMobileViewport();

  useEffect(() => {
    syncTextareaHeight(instantTextareaRef.current);
  }, [text, activeRoomId]);
  const dragDepthRef = useRef(0);
  const typingEmitterRef = useRef<ReturnType<typeof createTypingEmitter> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const recordingStartRef = useRef<number>(0);
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const autoTriggeredRef = useRef(false);
  const activeRoomIdRef = useRef<string | null>(null);
  activeRoomIdRef.current = activeRoomId;
  const displayNameRef = useRef(displayName);
  displayNameRef.current = displayName;

  // Initialize unique per-tab identity & register service worker for background notifications
  useEffect(() => {
    registerNotificationServiceWorker().catch(() => {});
    const identity = getPerTabIdentity(session?.user as any);
    setGuestId(identity.id);
    if (identity.name && !displayName) {
      setDisplayName(identity.name);
      displayNameRef.current = identity.name;
    }
  }, [session?.user]);

  // Connect socket
  useEffect(() => {
    if (!guestId) return;

    const isNonLocal =
      typeof window !== "undefined" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1";

    const socketUrl =
      process.env.NEXT_PUBLIC_SOCKET_URL &&
      process.env.NEXT_PUBLIC_SOCKET_URL !== "http://localhost:3001"
        ? process.env.NEXT_PUBLIC_SOCKET_URL
        : isNonLocal
        ? "https://chatsphere-socket-fbcz.onrender.com"
        : process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";

    const sock = io(socketUrl, {
      auth: {
        userId: guestId,
        username: displayName || "Guest",
      },
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      transports: ["polling", "websocket"],
    });

    socketRef.current = sock;

    sock.on("connect", () => {
      setIsConnected(true);
      const latestName = displayNameRef.current.trim();
      // Auto-rejoin room cleanly if socket reconnected after mobile network change or sleep
      if (activeRoomIdRef.current) {
        sock.emit("instant_join_room", {
          roomId: activeRoomIdRef.current,
          name: latestName || "Guest",
        });
        return;
      }
      if (!autoTriggeredRef.current) {
        autoTriggeredRef.current = true;
        const normalizedInitial = initialRoomId?.trim().toUpperCase();
        const activeTabRoom =
          typeof window !== "undefined"
            ? sessionStorage.getItem("chatsphere_instant_active_room")
            : null;
        if (normalizedInitial && latestName && activeTabRoom === normalizedInitial) {
          setIsJoining(true);
          sock.emit("instant_join_room", {
            roomId: normalizedInitial,
            name: latestName,
          });
        }
      }
    });

    sock.on("disconnect", () => {
      setIsConnected(false);
    });

    sock.on("instant_room_joined", ({ roomId, isAdmin: adminFlag, adminName: hostName, participants: parts, messages: history }) => {
      setIsJoining(false);
      setErrorMsg(null);
      setNotFoundRoomId(null);
      setActiveRoomId(roomId);
      setIsAdmin(!!adminFlag);
      setAdminName(hostName || "Admin");
      setParticipants(parts || []);
      setMessages(history || []);
      if (typeof window !== "undefined") {
        sessionStorage.setItem("chatsphere_instant_active_room", roomId);
        window.history.replaceState(null, "", `/instant/${roomId}`);
      }
    });

    sock.on("instant_room_error", ({ message, notFound, roomId }) => {
      setIsJoining(false);
      setErrorMsg(message || "Could not join room");
      setNotFoundRoomId(notFound ? roomId || null : null);
    });

    sock.on("instant_participants_update", ({ participants: parts }) => {
      setParticipants(parts || []);
    });

    sock.on("instant_receive_message", ({ message }: { message: InstantMessage }) => {
      setMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      if (message.senderId !== guestId) {
        sounds.playReceived();
        if (typeof document !== "undefined" && document.hidden) {
          const roomCode = activeRoomIdRef.current;
          showDeviceNotification({
            title: message.senderName || "Instant Room",
            body: formatPushPreview(message.type, message.content, message.fileName),
            tag: `instant-${roomCode || "room"}`,
            url: roomCode ? `/instant/${encodeURIComponent(roomCode)}` : "/instant",
            messageId: message.id,
          });
        }
      }
    });

    sock.on("instant_user_typing", ({ userId, name, isTyping }) => {
      setTypers((prev) => {
        const next = { ...prev };
        if (isTyping) {
          next[userId] = name || "Someone";
        } else {
          delete next[userId];
        }
        return next;
      });
    });

    sock.on("instant_message_deleted", ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    });

    sock.on("instant_room_cleared", () => {
      setMessages([]);
      setReplyingTo(null);
    });

    sock.on("instant_room_ended", () => {
      setActiveRoomId(null);
      setMessages([]);
      setParticipants([]);
      setTypers({});
      setStagedAttachments([]);
      setAttachmentError(null);
      setIsDragOver(false);
      setLightboxMedia(null);
      setShowParticipants(false);
      setErrorMsg("The admin ended this instant chat room.");
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("chatsphere_instant_active_room");
        window.history.replaceState(null, "", "/instant");
      }
    });

    return () => {
      sock.disconnect();
      socketRef.current = null;
    };
  }, [guestId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, typers]);

  useEffect(() => {
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    }
    if (showMenu) {
      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("touchstart", handleOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [showMenu]);

  const saveGuestName = (name: string) => {
    setDisplayName(name);
    displayNameRef.current = name;
    if (typeof window !== "undefined") {
      sessionStorage.setItem("chatsphere_instant_tab_name", name);
      localStorage.setItem("chatsphere_guest_name", name);
    }
  };

  const handleCreateRoom = (e?: React.FormEvent, explicitCode?: string) => {
    e?.preventDefault();
    if (!socketRef.current) return;
    const trimmedName = displayName.trim();
    if (!trimmedName && !explicitCode) {
      setErrorMsg("Please enter an Admin / Host name before creating an instant chat room.");
      return;
    }
    setErrorMsg(null);
    setNotFoundRoomId(null);
    setIsJoining(true);
    const nameToUse = trimmedName || "Admin";
    saveGuestName(nameToUse);
    socketRef.current.emit("instant_create_room", {
      roomId: explicitCode ?? customCreateCode.trim(),
      name: nameToUse,
    });
  };

  const handleJoinRoom = (e?: React.FormEvent, asGuestFallback = false) => {
    e?.preventDefault();
    if (!socketRef.current || !joinCode.trim()) return;
    const trimmedName = displayName.trim();
    if (!trimmedName && !asGuestFallback) {
      setErrorMsg("Please enter your name or choose Join as Guest.");
      return;
    }
    setErrorMsg(null);
    setNotFoundRoomId(null);
    setIsJoining(true);
    const nameToUse = trimmedName || "Guest";
    saveGuestName(nameToUse);
    socketRef.current.emit("instant_join_room", {
      roomId: joinCode.trim(),
      name: nameToUse,
    });
  };

  const sendMessagePayload = useCallback(
    (payload: Omit<InstantMessage, "id" | "senderId" | "senderName" | "createdAt">) => {
      if (!activeRoomId || !socketRef.current) return;
      const msg: InstantMessage = {
        id: `imsg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        senderId: guestId,
        senderName: displayName.trim() || (isAdmin ? "Admin" : "Guest"),
        senderRole: isAdmin ? "Admin" : "Guest",
        senderRoomId: activeRoomId,
        createdAt: new Date().toISOString(),
        ...payload,
      };
      sounds.playSent();
      socketRef.current.emit("instant_send_message", {
        roomId: activeRoomId,
        message: msg,
      });
    },
    [activeRoomId, guestId, displayName, isAdmin]
  );

  const handleAttachmentsResult = useCallback((result: ExtractResult) => {
    if (result.attachments.length > 0) {
      setStagedAttachments((prev) => [...prev, ...result.attachments]);
    }
    if (result.errors.length > 0) {
      setAttachmentError(result.errors.join(" "));
    } else {
      setAttachmentError(null);
    }
  }, []);

  const handleSendText = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed && stagedAttachments.length === 0) return;

    const replyMeta = replyingTo
      ? {
          id: replyingTo.id,
          senderName: replyingTo.senderName,
          content: replyingTo.content,
          type: replyingTo.type,
        }
      : null;

    if (stagedAttachments.length > 0) {
      stagedAttachments.forEach((att, idx) => {
        const defaultContent = att.isFolderArchive
          ? `Folder: ${att.fileName} (${att.folderItemCount || 1} files)`
          : `Sent ${att.fileName}`;

        sendMessagePayload({
          type: att.type,
          content: idx === 0 && trimmed ? trimmed : defaultContent,
          mediaUrl: att.mediaUrl,
          fileName: att.fileName,
          fileSize: att.fileSize,
          replyTo: idx === 0 ? replyMeta : null,
        });
      });
      setStagedAttachments([]);
    } else {
      sendMessagePayload({
        type: "TEXT",
        content: trimmed,
        replyTo: replyMeta,
      });
    }

    setText("");
    setAttachmentError(null);
    setReplyingTo(null);
    if (instantTextareaRef.current) {
      instantTextareaRef.current.style.height = "auto";
      instantTextareaRef.current.style.overflowY = "hidden";
      instantTextareaRef.current.focus();
    }
    typingEmitterRef.current?.stop();
  };

  useEffect(() => {
    const emitter = createTypingEmitter(
      () => {
        const room = activeRoomIdRef.current;
        if (!room || !socketRef.current) return;
        socketRef.current.emit("instant_typing", {
          roomId: room,
          name: displayNameRef.current.trim() || (isAdmin ? "Admin" : "Guest"),
          isTyping: true,
        });
      },
      () => {
        const room = activeRoomIdRef.current;
        if (!room || !socketRef.current) return;
        socketRef.current.emit("instant_typing", {
          roomId: room,
          name: displayNameRef.current.trim() || "Guest",
          isTyping: false,
        });
      },
      1800,
      2800
    );
    typingEmitterRef.current = emitter;
    return () => {
      emitter.dispose();
    };
  }, [activeRoomId, isAdmin]);

  const handleTextChange = (val: string) => {
    setText(val);
    typingEmitterRef.current?.pulse(val.trim().length > 0);
  };

  const handleInstantPaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files: File[] = [];
    const items = e.clipboardData?.items;
    if (items) {
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === "file") {
          const f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length === 0) return;
    e.preventDefault();
    setIsProcessingFiles(true);
    try {
      const normalized = files.map((f, idx) =>
        f.name && f.name !== "image.png"
          ? f
          : new File([f], `pasted_${Date.now()}_${idx}.${f.type.split("/")[1] || "png"}`, {
              type: f.type || "image/png",
            })
      );
      const res = await prepareSelectedFiles(normalized);
      handleAttachmentsResult(res);
    } finally {
      setIsProcessingFiles(false);
    }
  };

  const handleRoomDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleRoomDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleRoomDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  };

  const handleRoomDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    if (!e.dataTransfer) return;

    setIsProcessingFiles(true);
    try {
      const result = await extractAttachmentsFromDataTransfer(e.dataTransfer);
      handleAttachmentsResult(result);
    } finally {
      setIsProcessingFiles(false);
    }
  };

  const startVoiceRecording = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setAttachmentError("Voice recording requires HTTPS or a supported browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.start(100);
      recordingStartRef.current = Date.now();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);
      timerIntervalRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordingStartRef.current) / 1000));
      }, 250);
    } catch {
      setAttachmentError("Microphone permission is required for voice notes.");
    }
  };

  const stopVoiceRecording = (send: boolean) => {
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    const dur = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000));
    const recorder = mediaRecorderRef.current;
    const stream = mediaStreamRef.current;
    setIsRecordingVoice(false);
    setRecordingSeconds(0);
    if (!recorder) return;

    recorder.onstop = () => {
      stream?.getTracks().forEach((t) => t.stop());
      if (!send || audioChunksRef.current.length === 0) return;
      const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
      const reader = new FileReader();
      reader.onloadend = () => {
        if (reader.result) {
          sendMessagePayload({
            type: "VOICE",
            content: "Voice note",
            mediaUrl: reader.result as string,
            voiceDuration: dur,
          });
        }
      };
      reader.readAsDataURL(blob);
    };
    if (recorder.state !== "inactive") recorder.stop();
  };

  const handleCopyId = () => {
    if (!activeRoomId) return;
    navigator.clipboard.writeText(activeRoomId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleCopyLink = () => {
    if (!activeRoomId || typeof window === "undefined") return;
    const link = `${window.location.origin}/instant/${activeRoomId}`;
    navigator.clipboard.writeText(link);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleLeaveRoom = () => {
    if (activeRoomId && socketRef.current) {
      socketRef.current.emit("instant_leave_room", { roomId: activeRoomId });
    }
    setActiveRoomId(null);
    setMessages([]);
    setParticipants([]);
    setTypers({});
    setStagedAttachments([]);
    setAttachmentError(null);
    setIsDragOver(false);
    setLightboxMedia(null);
    setShowParticipants(false);
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("chatsphere_instant_active_room");
      window.history.replaceState(null, "", "/instant");
    }
  };

  // Joining / Reconnecting Skeleton State
  if (!activeRoomId && isJoining) {
    return (
      <div className="fixed inset-0 w-full flex flex-col overflow-hidden bg-slate-100 dark:bg-[#0b141a]">
        <header className="px-3 sm:px-5 py-2.5 bg-white dark:bg-[#111b21] border-b border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Skeleton className="w-10 h-10 rounded-full shrink-0" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-20 rounded-xl" />
            <Skeleton className="h-9 w-9 rounded-xl" />
          </div>
        </header>
        <div className="flex-1 min-h-0 overflow-hidden whatsapp-doodle-bg">
          <MessageListSkeleton />
        </div>
      </div>
    );
  }

  // Entry Screen (Create or Join by ID without Login)
  if (!activeRoomId) {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 sm:p-6 bg-slate-50 dark:bg-[#0b141a] relative overflow-y-auto">
        <div className="w-full max-w-md bg-white dark:bg-[#111b21] border border-slate-200/90 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl shadow-slate-900/5 dark:shadow-black/40 space-y-6">
          <div className="flex items-center justify-between gap-2">
            <Link
              href={session?.user ? "/chat" : "/login"}
              className="min-h-[40px] px-2 -ml-2 rounded-xl text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60 flex items-center gap-1.5 font-medium transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>{session?.user ? "Back to Chats" : "Back to Login"}</span>
            </Link>
            <span
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full flex items-center gap-1.5 tabular-nums ${
                isConnected
                  ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400"
                  : "bg-amber-500/12 text-amber-700 dark:text-amber-400"
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? "bg-emerald-500" : "bg-amber-500 animate-ping"}`} />
              {isConnected ? "Live Ready" : "Connecting..."}
            </span>
          </div>

          <div className="text-center space-y-2.5">
            <img
              src="/icons/logo.png"
              alt="ChatSphere"
              className="size-14 mx-auto object-contain !outline-none"
            />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Instant Chat by ID
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xs mx-auto text-pretty">
              Start chatting immediately without an account. Create an admin room ID or join one shared with you.
            </p>
          </div>

          {errorMsg && (
            <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs space-y-2.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
              {notFoundRoomId && (
                <button
                  type="button"
                  onClick={() => handleCreateRoom(undefined, notFoundRoomId)}
                  className="w-full min-h-[40px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors cursor-pointer"
                >
                  Create & Open Room &ldquo;{notFoundRoomId}&rdquo; as Admin
                </button>
              )}
            </div>
          )}

          {/* Tab Switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setEntryTab("join");
                setErrorMsg(null);
              }}
              className={`min-h-[40px] py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                entryTab === "join"
                  ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              Join with ID
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryTab("create");
                setErrorMsg(null);
              }}
              className={`min-h-[40px] py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                entryTab === "create"
                  ? "bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              Create New ID (Admin)
            </button>
          </div>

          {entryTab === "join" ? (
            <form onSubmit={(e) => handleJoinRoom(e, false)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Room ID *
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    aria-label="Room ID"
                    placeholder="e.g. 482910"
                    required
                    autoFocus={!initialRoomId}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Your Name *
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => saveGuestName(e.target.value)}
                  aria-label="Your name"
                  placeholder="Enter your name"
                  required
                  autoFocus={!!initialRoomId}
                  maxLength={32}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="submit"
                  disabled={isJoining || !isConnected || !joinCode.trim() || !displayName.trim()}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl font-semibold text-sm text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/20 transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span>{isJoining ? "Joining Room..." : "Start Chatting Now"}</span>
                </button>
                {joinCode.trim() && !displayName.trim() && (
                  <button
                    type="button"
                    onClick={() => handleJoinRoom(undefined, true)}
                    disabled={isJoining || !isConnected}
                    className="w-full min-h-[40px] py-2 px-4 rounded-xl font-medium text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    Continue quickly as Guest
                  </button>
                )}
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => handleCreateRoom(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Admin / Host Name *
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => saveGuestName(e.target.value)}
                  aria-label="Admin or host name"
                  placeholder="Enter your admin name"
                  required
                  autoFocus
                  maxLength={32}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 px-3.5 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
                  Custom Room ID (Optional)
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    type="text"
                    value={customCreateCode}
                    onChange={(e) => setCustomCreateCode(e.target.value.toUpperCase())}
                    aria-label="Custom Room ID"
                    placeholder="Auto-generate 6-digit ID"
                    maxLength={20}
                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-base sm:text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isJoining || !isConnected || !displayName.trim()}
                className="w-full min-h-[44px] py-3 px-4 rounded-xl font-semibold text-sm text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/20 transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{isJoining ? "Creating Room..." : "Create Instant Chat ID"}</span>
              </button>
            </form>
          )}

          {!session?.user && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
              <Link
                href="/login"
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1.5 font-medium"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Have an account? Sign in for full history & calls</span>
              </Link>
            </div>
          )}

          <InstallAppPrompt />
        </div>
      </div>
    );
  }

  const typingNames = Object.values(typers);

  // Active Instant Chat Room Screen
  return (
    <div
      onDragEnter={handleRoomDragEnter}
      onDragOver={handleRoomDragOver}
      onDragLeave={handleRoomDragLeave}
      onDrop={handleRoomDrop}
      style={
        mobileViewport.height
          ? {
              height: `${mobileViewport.height}px`,
              top: `${mobileViewport.offsetTop}px`,
              bottom: "auto",
            }
          : undefined
      }
      className="fixed inset-0 flex flex-col w-full overflow-hidden bg-slate-100 dark:bg-[#0b141a] select-none"
    >
      <DropzoneOverlay visible={isDragOver} accent="emerald" />
      <MediaLightbox
        src={lightboxMedia?.mediaUrl || null}
        fileName={lightboxMedia?.fileName}
        fileSize={lightboxMedia?.fileSize}
        onClose={() => setLightboxMedia(null)}
      />
      {/* Sticky WhatsApp-Style Header */}
      <header className="h-15 sm:h-16 px-2.5 sm:px-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#111b21]/95 backdrop-blur-xl flex items-center justify-between gap-1.5 z-30 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleLeaveRoom}
            aria-label="Leave room"
            className="size-10 -ml-1 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="Leave room"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setShowParticipants((v) => !v)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-xl py-1 pr-1 hover:bg-slate-100/70 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
            title="View online participants"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-sm">
              <Hash className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white font-mono truncate tabular-nums">
                  {activeRoomId}
                </h2>
                {isAdmin && (
                  <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-bold uppercase shrink-0">
                    Admin
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {typingNames.length > 0 ? (
                  <span className="text-emerald-600 dark:text-emerald-400 italic font-medium">
                    {typingNames.join(", ")} typing...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 tabular-nums max-w-full truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span>{participants.length || 1} online</span>
                    <span className="hidden sm:inline truncate text-slate-400 dark:text-slate-500">
                      • {participants.map((p) => p.name).join(", ") || adminName}
                    </span>
                    <span className="sm:hidden text-slate-400 dark:text-slate-500">
                      • Tap for list
                    </span>
                  </span>
                )}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyId}
            aria-label="Copy Room ID"
            className="size-10 sm:w-auto sm:px-3 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            title="Copy Room ID"
          >
            {copiedId ? <Check className="w-4 h-4 shrink-0" aria-hidden="true" /> : <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span className="hidden sm:inline">{copiedId ? "Copied ID" : "Copy ID"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Copy Share Link"
            className="size-10 sm:size-9 flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            title="Copy Share Link"
          >
            {copiedLink ? <Check className="w-4 h-4 text-emerald-500" aria-hidden="true" /> : <Share2 className="w-4 h-4" aria-hidden="true" />}
          </button>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setShowMenu(!showMenu)}
              aria-label="Room options"
              aria-expanded={showMenu}
              aria-haspopup="menu"
              className="size-10 sm:size-9 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Room options"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-[#1f2c34] rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    handleCopyLink();
                    setShowMenu(false);
                  }}
                  className="w-full px-4 py-2.5 text-xs text-left text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Share2 className="w-4 h-4 text-slate-400" />
                  <span>Copy invite link</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    socketRef.current?.emit("instant_clear_room", { roomId: activeRoomId });
                    setShowMenu(false);
                  }}
                  className="w-full px-4 py-2.5 text-xs text-left text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10 flex items-center gap-2.5 font-medium"
                >
                  <Eraser className="w-4 h-4 text-amber-500" />
                  <span>Clear chat for everyone</span>
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      socketRef.current?.emit("instant_end_room", { roomId: activeRoomId });
                      setShowMenu(false);
                    }}
                    className="w-full px-4 py-2.5 text-xs text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 flex items-center gap-2.5 font-medium"
                  >
                    <Power className="w-4 h-4 text-rose-500" />
                    <span>End room for everyone</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Expandable Online Participants Bar */}
      {showParticipants && (
        <div className="px-3 sm:px-4 py-2 bg-white/95 dark:bg-[#111b21]/95 border-b border-slate-200 dark:border-slate-800/80 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 z-20">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-emerald-500" />
            Online:
          </span>
          {(participants.length > 0 ? participants : [{ id: guestId, name: displayName || adminName, isAdmin }]).map(
            (p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-[#202c33] text-xs font-medium text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/60 shrink-0"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span className="max-w-[120px] truncate">{p.name}</span>
                {p.isAdmin && (
                  <span className="text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                    Admin
                  </span>
                )}
              </span>
            )
          )}
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden whatsapp-doodle-bg px-2.5 sm:px-4 py-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-3 sm:p-6">
            <div className="w-full max-w-xs sm:max-w-sm bg-white/95 dark:bg-[#1f2c34]/95 border border-slate-200/80 dark:border-slate-700/80 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
              <img
                src="/icons/logo.png"
                alt="ChatSphere"
                className="size-12 mx-auto object-contain !outline-none"
              />

              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Instant Room Ready
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Share Room ID <strong className="font-mono text-emerald-600 dark:text-emerald-400">#{activeRoomId}</strong> or the invite link so anyone can join cleanly.
                </p>
              </div>

              <div className="flex items-center justify-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleCopyId}
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  {copiedId ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                  <span>{copiedId ? "Copied!" : "Copy ID"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-700/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" /> : <Share2 className="w-3.5 h-3.5 shrink-0" />}
                  <span>{copiedLink ? "Copied!" : "Copy Link"}</span>
                </button>
              </div>

              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Send a message, picture, document, or folder below
              </p>
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isMine = msg.senderId === guestId;
            const prev = messages[idx - 1];
            const isSameSender = prev && prev.senderId === msg.senderId;
            const roleLabel = msg.senderRole || (msg.senderName === adminName ? "Admin" : "Guest");

            return (
              <div
                key={msg.id}
                className={`group flex w-full ${isSameSender ? "mt-[2px]" : "mt-2.5"} ${
                  isMine ? "justify-end" : "justify-start"
                }`}
              >
                <div className={`flex flex-col min-w-0 max-w-[88%] sm:max-w-[70%] md:max-w-[54%] ${isMine ? "items-end" : "items-start"}`}>
                  {!isSameSender && (
                    <div className={`flex flex-wrap items-center gap-1.5 px-1 mb-0.5 text-[10.5px] max-w-full ${isMine ? "justify-end" : "justify-start"}`}>
                      <span
                        className={`font-semibold truncate max-w-[160px] sm:max-w-xs ${
                          isMine
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-indigo-600 dark:text-[#53bdeb]"
                        }`}
                      >
                        {isMine ? `You (${msg.senderName})` : msg.senderName}
                      </span>
                      <span
                        className={`px-1.5 py-[1px] rounded text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                          roleLabel === "Admin"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                            : "bg-slate-200 dark:bg-slate-700/80 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {roleLabel}
                      </span>
                      {!isMine && (
                        <span className="text-[9.5px] text-slate-400 dark:text-slate-500 font-mono shrink-0">
                          #{msg.senderRoomId || activeRoomId}
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    className={`relative max-w-full min-w-0 rounded-[7.5px] px-2.5 py-1 shadow-xs ${
                      isMine
                        ? `bg-indigo-600 dark:bg-[#005c4b] text-white ${!isSameSender ? "rounded-tr-none" : ""}`
                        : `bg-white dark:bg-[#202c33] text-slate-900 dark:text-[#e9edef] ${!isSameSender ? "rounded-tl-none" : ""}`
                    }`}
                  >
                    {/* Hover quick actions */}
                    <div
                      className={`hidden group-hover:flex items-center gap-1 absolute -top-3 ${
                        isMine ? "right-1" : "left-1"
                      } bg-slate-900 border border-slate-700 rounded-lg px-1 py-0.5 z-10`}
                    >
                      <button
                        type="button"
                        onClick={() => setReplyingTo(msg)}
                        className="p-0.5 text-slate-300 hover:text-white"
                        title="Reply"
                      >
                        <Reply className="w-3 h-3" />
                      </button>
                      {(isMine || isAdmin) && (
                        <button
                          type="button"
                          onClick={() =>
                            socketRef.current?.emit("instant_delete_message", {
                              roomId: activeRoomId,
                              messageId: msg.id,
                            })
                          }
                          className="p-0.5 text-rose-400 hover:text-rose-300"
                          title="Delete for everyone"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {msg.replyTo && (
                      <div className="mb-1 p-1.5 rounded-md bg-black/20 border-l-3 border-[#00a884] text-xs">
                        <span className="font-semibold block text-[11px] text-[#53bdeb]">
                          {msg.replyTo.senderName}
                        </span>
                        <span className="line-clamp-1 opacity-85 text-[11px]">
                          {msg.replyTo.content || msg.replyTo.type}
                        </span>
                      </div>
                    )}

                    {msg.type === "IMAGE" && msg.mediaUrl && (
                      <img
                        src={msg.mediaUrl}
                        alt={msg.fileName || "Shared picture"}
                        className="rounded-lg max-h-64 w-full object-cover mb-1 cursor-pointer hover:opacity-95 transition-opacity"
                        onClick={() => setLightboxMedia(msg)}
                      />
                    )}

                    {msg.type === "VIDEO" && msg.mediaUrl && (
                      <video src={msg.mediaUrl} controls className="rounded-lg max-h-60 mb-1" />
                    )}

                    {msg.type === "AUDIO" && msg.mediaUrl && (
                      <div className="my-1 space-y-1.5 w-full min-w-[155px] max-w-[260px] sm:min-w-[210px] sm:max-w-xs">
                        <AttachmentBadgeCard
                          fileName={msg.fileName || "Audio file"}
                          fileSize={msg.fileSize}
                          mediaUrl={msg.mediaUrl}
                          content={msg.content}
                          isMine={isMine}
                        />
                        <audio src={msg.mediaUrl} controls className="w-full h-9 rounded-lg" />
                      </div>
                    )}

                    {msg.type === "FILE" && (
                      <AttachmentBadgeCard
                        fileName={msg.fileName}
                        fileSize={msg.fileSize}
                        mediaUrl={msg.mediaUrl}
                        content={msg.content}
                        isMine={isMine}
                      />
                    )}

                    {msg.type !== "TEXT" &&
                      msg.content &&
                      !msg.content.startsWith("Sent ") &&
                      msg.content !== "Pasted image" &&
                      !msg.content.startsWith("Folder: ") && (
                        <p className="text-[13px] leading-snug break-words mt-1 mb-0.5">
                          {msg.content}
                        </p>
                      )}

                    {msg.type !== "TEXT" && (
                      <div
                        className={`flex items-center justify-end gap-0.5 text-[10px] leading-none mt-1 ${
                          isMine ? "text-emerald-100/80 dark:text-[#8696a0]" : "text-slate-400 dark:text-[#8696a0]"
                        }`}
                      >
                        <span>{formatTime(msg.createdAt)}</span>
                        {isMine && <CheckCheck className="w-3.5 h-3.5 text-cyan-300 dark:text-[#53bdeb]" />}
                      </div>
                    )}

                    {msg.type === "VOICE" && msg.mediaUrl && (
                      <div className="flex items-center gap-2.5 py-1 w-full min-w-[155px] max-w-[260px] sm:min-w-[180px]">
                        <audio
                          ref={(el) => {
                            audioRefs.current[msg.id] = el;
                          }}
                          src={msg.mediaUrl}
                          onEnded={() => setPlayingAudioId(null)}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const audio = audioRefs.current[msg.id];
                            if (!audio) return;
                            if (playingAudioId === msg.id) {
                              audio.pause();
                              setPlayingAudioId(null);
                            } else {
                              audio.play().then(() => setPlayingAudioId(msg.id)).catch(() => {});
                            }
                          }}
                          className="w-7 h-7 rounded-full bg-white text-emerald-700 flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          {playingAudioId === msg.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                        </button>
                        <span className="text-xs font-mono">
                          Voice ({msg.voiceDuration || 1}s)
                        </span>
                      </div>
                    )}

                    {msg.content && msg.type === "TEXT" && (
                      <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
                        <span className="text-[13.5px] leading-[17.5px] break-words flex-1 min-w-fit text-left">
                          {msg.content}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] leading-none shrink-0 whitespace-nowrap self-end ml-auto ${
                            isMine ? "text-emerald-100/80 dark:text-[#8696a0]" : "text-slate-400 dark:text-[#8696a0]"
                          }`}
                        >
                          <span>{formatTime(msg.createdAt)}</span>
                          {isMine && <CheckCheck className="w-3.5 h-3.5 text-cyan-300 dark:text-[#53bdeb]" />}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <TypingIndicatorBubble names={typingNames} showNames />
        <div ref={bottomRef} />
      </div>

      {/* Bottom Input Bar */}
      <div className="w-full min-w-0 px-2 sm:px-3 py-1.5 sm:py-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#111b21]/95 backdrop-blur-xl shrink-0">
        {replyingTo && (
          <div className="mb-2 p-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <div className="truncate min-w-0 flex-1">
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                Replying to {replyingTo.senderName}:{" "}
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                {replyingTo.content || replyingTo.type}
              </span>
            </div>
            <button onClick={() => setReplyingTo(null)} className="p-1 text-slate-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {attachmentError && (
          <div className="mb-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
              <span className="truncate">{attachmentError}</span>
            </div>
            <button
              type="button"
              onClick={() => setAttachmentError(null)}
              className="p-1 rounded-lg hover:bg-rose-500/10 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <AttachmentTray
          attachments={stagedAttachments}
          isProcessing={isProcessingFiles}
          onRemove={(id) =>
            setStagedAttachments((prev) => prev.filter((item) => item.id !== id))
          }
          onClearAll={() => setStagedAttachments([])}
        />

        {isRecordingVoice ? (
          <div className="flex items-center justify-between p-2 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-rose-500/40">
            <div className="flex items-center gap-2.5 text-xs font-mono text-rose-500 font-semibold tabular-nums">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
              <span>Recording... {recordingSeconds}s</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendText} className="flex items-end gap-1.5 sm:gap-2">
            <AttachmentMenu
              onAttachmentsReady={handleAttachmentsResult}
              onProcessingChange={setIsProcessingFiles}
              buttonClassName="min-h-[38px] min-w-[38px]"
            />

            <textarea
              ref={instantTextareaRef}
              rows={1}
              value={text}
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSendText();
                }
              }}
              onPaste={handleInstantPaste}
              enterKeyHint="send"
              autoCapitalize="sentences"
              autoCorrect="on"
              placeholder={
                stagedAttachments.length > 0 ? "Add a caption..." : "Message"
              }
              className="block flex-1 min-w-0 max-h-24 min-h-[38px] bg-slate-100 dark:bg-[#202c33] border border-slate-200/80 dark:border-slate-700/60 rounded-[20px] py-[7px] sm:py-2 px-3.5 text-base sm:text-sm leading-[22px] sm:leading-5 text-slate-900 dark:text-white placeholder-slate-400 resize-none overflow-hidden focus:outline-none focus:ring-1 focus:ring-emerald-500 select-text"
            />

            {text.trim() || stagedAttachments.length > 0 ? (
              <button
                type="submit"
                onMouseDown={(e) => e.preventDefault()}
                onTouchStart={() => instantTextareaRef.current?.focus()}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-transform active:scale-95 cursor-pointer shrink-0"
                title="Send"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={startVoiceRecording}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-500 transition-colors cursor-pointer shrink-0"
                title="Record Voice Note"
              >
                <Mic className="w-4 h-4" />
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

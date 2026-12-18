"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { useDrafts } from "@/store/useDrafts";
import { useChatStore } from "@/store/useChatStore";
import { MessageItem } from "@/types";
import { syncTextareaHeight, createTypingEmitter, downsampleWaveform } from "@/lib/utils";
import { MAX_TEXT_MESSAGE_LENGTH } from "@/lib/validations/message";
import { AttachmentMenu } from "./AttachmentMenu";
import { AttachmentTray } from "./AttachmentTray";
import { AdaptiveGlassButton } from "@/components/ui/AdaptiveGlass";
import {
  AttachmentPrepProgress,
  ExtractResult,
  PreparedAttachment,
  prepareSelectedFiles,
} from "@/lib/fileSharing";
import {
  AlertCircle,
  Send,
  Mic,
  X,
  Reply,
} from "lucide-react";

interface ChatInputProps {
  userId: string;
  conversationId: string;
  onSendMessage: (payload: {
    content?: string;
    type?: "TEXT" | "IMAGE" | "VIDEO" | "AUDIO" | "FILE" | "VOICE";
    replyToId?: string | null;
    replyTo?: MessageItem | null;
    mediaUrl?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    voiceDuration?: number | null;
    voiceWaveform?: string | null;
  }) => void;
  onStartTyping: () => void;
  onStopTyping: () => void;
  onRecordingChange?: (recording: boolean) => void;
  droppedBatch?: { id: number; result: ExtractResult } | null;
  isDroppingFiles?: boolean;
  dropProgress?: AttachmentPrepProgress | null;
}

export function ChatInput({
  userId,
  conversationId,
  onSendMessage,
  onStartTyping,
  onStopTyping,
  onRecordingChange,
  droppedBatch,
  isDroppingFiles = false,
  dropProgress = null,
}: ChatInputProps) {
  const draftKey = userId + ":" + conversationId;
  const content = useDrafts(state => state.text[draftKey] ?? "");
  const setContent = (value: string) => useDrafts.getState().save(draftKey, value);
  const [stagedAttachments, setStagedAttachments] = useState<PreparedAttachment[]>([]);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [prepProgress, setPrepProgress] = useState<AttachmentPrepProgress | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [liveWaveBars, setLiveWaveBars] = useState<number[]>([]);

  const { replyingTo, setReplyingTo } = useChatStore();

  const typingEmitterRef = useRef<ReturnType<typeof createTypingEmitter> | null>(null);
  const startTypingRef = useRef(onStartTyping);
  const stopTypingRef = useRef(onStopTyping);
  const onRecordingChangeRef = useRef(onRecordingChange);
  const wasRecordingRef = useRef(false);
  startTypingRef.current = onStartTyping;
  stopTypingRef.current = onStopTyping;
  onRecordingChangeRef.current = onRecordingChange;

  useEffect(() => {
    if (isRecordingVoice) {
      wasRecordingRef.current = true;
      onRecordingChangeRef.current?.(true);
      const keepAlive = setInterval(() => {
        onRecordingChangeRef.current?.(true);
      }, 20000);
      return () => {
        clearInterval(keepAlive);
      };
    } else if (wasRecordingRef.current) {
      wasRecordingRef.current = false;
      onRecordingChangeRef.current?.(false);
    }
  }, [isRecordingVoice]);

  useEffect(() => {
    return () => {
      if (wasRecordingRef.current) {
        wasRecordingRef.current = false;
        onRecordingChangeRef.current?.(false);
      }
    };
  }, [conversationId]);

  useEffect(() => {
    const emitter = createTypingEmitter(
      () => startTypingRef.current(),
      () => stopTypingRef.current(),
      2000,
      3000
    );
    typingEmitterRef.current = emitter;
    return () => {
      emitter.dispose();
    };
  }, [conversationId]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingStartRef = useRef<number>(0);
  const audioLevelsRef = useRef<number[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSendStampRef = useRef<{ sig: string; at: number }>({ sig: "", at: 0 });

  const cleanupAudioAnalyser = useCallback(() => {
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLiveWaveBars([]);
  }, []);

  // Cleanup active voice recording on unmount
  useEffect(() => {
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      cleanupAudioAnalyser();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {}
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, [cleanupAudioAnalyser]);

  // Auto focus input on desktop
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth > 768) {
      textareaRef.current?.focus();
    }
  }, [conversationId, replyingTo]);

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

  useEffect(() => {
    if (droppedBatch) {
      handleAttachmentsResult(droppedBatch.result);
      textareaRef.current?.focus();
    }
  }, [droppedBatch, handleAttachmentsResult]);

  // Clear staged files when switching conversations
  useEffect(() => {
    setStagedAttachments([]);
    setAttachmentError(null);
  }, [conversationId]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      syncTextareaHeight(textareaRef.current);
    });
    return () => cancelAnimationFrame(rafId);
  }, [content, conversationId]);

  // Handle WhatsApp-style burst typing indicator (emits start once per burst, stops after 2s idle or empty)
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextVal = e.target.value;
    setContent(nextVal);
    if (attachmentError && nextVal.length <= MAX_TEXT_MESSAGE_LENGTH) {
      setAttachmentError(null);
    }
    typingEmitterRef.current?.pulse(nextVal.trim().length > 0);
  };

  const handleSend = () => {
    const trimmed = content.trim();
    if (!trimmed && stagedAttachments.length === 0) return;
    const sendSig = `${conversationId}::${trimmed}::${stagedAttachments.map((a) => a.id).join(",")}`;
    const now = Date.now();
    if (lastSendStampRef.current.sig === sendSig && now - lastSendStampRef.current.at < 250) {
      return;
    }
    lastSendStampRef.current = { sig: sendSig, at: now };
    if (trimmed.length > MAX_TEXT_MESSAGE_LENGTH) {
      setAttachmentError(
        `Text is too long (${trimmed.length.toLocaleString()} chars). Maximum is ${MAX_TEXT_MESSAGE_LENGTH.toLocaleString()} characters.`
      );
      return;
    }

    if (stagedAttachments.length > 0) {
      stagedAttachments.forEach((att, idx) => {
        const defaultContent = att.isFolderArchive
          ? `Folder: ${att.fileName} (${att.folderItemCount || 1} files)`
          : `Sent ${att.fileName}`;

        onSendMessage({
          content: idx === 0 && trimmed ? trimmed : defaultContent,
          type: att.type,
          mediaUrl: att.mediaUrl,
          fileName: att.fileName,
          fileSize: att.fileSize,
          replyToId: idx === 0 ? replyingTo?.id || null : null,
          replyTo: idx === 0 ? replyingTo || null : null,
        });
      });
      setStagedAttachments([]);
    } else {
      onSendMessage({
        content: trimmed,
        type: "TEXT",
        replyToId: replyingTo?.id || null,
        replyTo: replyingTo || null,
      });
    }

    setContent("");
    setAttachmentError(null);
    setReplyingTo(null);
    typingEmitterRef.current?.stop();

    // Reset textarea height and keep focused so mobile keyboard never closes
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.overflowY = "hidden";
      textareaRef.current.focus();
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Clipboard paste support (paste images, screenshots, or copied files directly)
  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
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
      const res = await prepareSelectedFiles(normalized, setPrepProgress);
      handleAttachmentsResult(res);
    } finally {
      setPrepProgress(null);
      setIsProcessingFiles(false);
    }
  };

  // Real Voice Recording via MediaRecorder
  const startVoiceRecording = async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setAttachmentError("Voice recording is not supported in this browser or requires HTTPS.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      audioLevelsRef.current = [];
      cleanupAudioAnalyser();

      let analyser: AnalyserNode | null = null;
      let sampleBuffer: Uint8Array<ArrayBuffer> | null = null;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaStreamSource(stream);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          sampleBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          audioCtxRef.current = ctx;
        }
      } catch {
        analyser = null;
      }

      const mimeType =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.start(100);
      recordingStartRef.current = Date.now();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);

      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - recordingStartRef.current) / 1000));
        if (analyser && sampleBuffer) {
          analyser.getByteTimeDomainData(sampleBuffer);
          let peak = 0;
          for (let i = 0; i < sampleBuffer.length; i++) {
            const amp = Math.abs(sampleBuffer[i] - 128) / 128;
            if (amp > peak) peak = amp;
          }
          audioLevelsRef.current.push(peak);
          const recent = audioLevelsRef.current.slice(-14);
          setLiveWaveBars(recent.map((v) => Math.max(2, Math.min(10, Math.round(2 + v * 14)))));
        }
      }, 90);
    } catch (err) {
      console.error("Microphone permission error:", err);
      setAttachmentError("Microphone access denied. Allow microphone permission to send voice notes.");
    }
  };

  const stopVoiceRecording = (send: boolean) => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }

    const capturedWaveform = downsampleWaveform(audioLevelsRef.current, 24);
    audioLevelsRef.current = [];
    cleanupAudioAnalyser();

    const durationSec = Math.max(1, Math.round((Date.now() - recordingStartRef.current) / 1000));
    const recorder = mediaRecorderRef.current;
    const stream = mediaStreamRef.current;
    const currentReply = replyingTo;

    setIsRecordingVoice(false);
    setRecordingSeconds(0);

    if (!recorder) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      return;
    }

    recorder.onstop = () => {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }

      if (!send || audioChunksRef.current.length === 0) {
        audioChunksRef.current = [];
        return;
      }

      const blobType = recorder.mimeType || "audio/webm";
      const audioBlob = new Blob(audioChunksRef.current, { type: blobType });
      audioChunksRef.current = [];

      if (audioBlob.size === 0) return;

      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result as string;
        if (!dataUrl) return;
        const ext = blobType.includes("mp4") ? "m4a" : "webm";
        onSendMessage({
          type: "VOICE",
          content: "Voice note",
          mediaUrl: dataUrl,
          fileName: `voice_${Date.now()}.${ext}`,
          fileSize: audioBlob.size,
          voiceDuration: durationSec,
          voiceWaveform: JSON.stringify(capturedWaveform),
          replyToId: currentReply?.id || null,
          replyTo: currentReply || null,
        });
        setReplyingTo(null);
      };
      reader.readAsDataURL(audioBlob);
    };

    try {
      if (recorder.state !== "inactive") {
        recorder.stop();
      } else if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      if (stream) stream.getTracks().forEach((t) => t.stop());
    }
  };

  return (
    <div className="relative w-full min-w-0 px-2 py-1.5 sm:px-3 sm:py-2 pb-[max(0.375rem,env(safe-area-inset-bottom))] border-t border-slate-200/70 dark:border-white/10 glass-panel rounded-none shrink-0 z-20 transition-colors duration-200">
      {/* Replying Banner */}
      {replyingTo && (
        <div className="mb-2 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs cs-sheet-up">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <Reply className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" />
            <div className="truncate min-w-0">
              <span className="text-slate-500 dark:text-slate-400">Replying to </span>
              <span className="font-semibold text-[#7C02C0] dark:text-[#BC25FA]">
                {replyingTo.sender?.name || replyingTo.sender?.username}
              </span>
              <span className="text-slate-400 dark:text-slate-500 ml-1.5 truncate">
                {replyingTo.content || "Attachment"}
              </span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cancel reply"
            onClick={() => setReplyingTo(null)}
            className="size-7 flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Error banner for oversized/unreadable files */}
      {attachmentError && (
        <div role="alert" className="mb-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2 cs-sheet-up">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{attachmentError}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss attachment error"
            onClick={() => setAttachmentError(null)}
            className="p-1 rounded-lg hover:bg-rose-500/10 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Staged Attachments Preview Tray */}
      <AttachmentTray
        attachments={stagedAttachments}
        isProcessing={isProcessingFiles || isDroppingFiles}
        progress={prepProgress || dropProgress}
        onRemove={(id) =>
          setStagedAttachments((prev) => prev.filter((item) => item.id !== id))
        }
        onClearAll={() => setStagedAttachments([])}
      />

      {/* Voice Recording Overlay Mode */}
      {isRecordingVoice ? (
        <div className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-rose-500/40 cs-sheet-up">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping shrink-0" />
            <span className="text-xs font-mono font-semibold text-rose-500 dark:text-rose-400 tabular-nums shrink-0">
              {recordingSeconds}s
            </span>
            <div className="flex items-center gap-[3px] h-5 flex-1 min-w-0 overflow-hidden">
              {(liveWaveBars.length > 0 ? liveWaveBars : [3, 4, 3, 5, 3, 4]).map((bar, idx) => (
                <span
                  key={idx}
                  style={{ height: `${Math.max(20, bar * 10)}%` }}
                  className="w-1 rounded-full bg-rose-500/75 dark:bg-rose-400/80 transition-all duration-75 shrink-0"
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              onClick={() => stopVoiceRecording(false)}
            >
              Cancel
            </AdaptiveGlassButton>
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              onClick={() => stopVoiceRecording(true)}
              className="bg-rose-600 hover:bg-rose-500 text-white"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Voice</span>
            </AdaptiveGlassButton>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-1.5 sm:gap-2">
          {/* Unified Attachment Picker Menu (Pictures, All Files/Docs, Folder ZIP) */}
          <AttachmentMenu
            onAttachmentsReady={handleAttachmentsResult}
            onProcessingChange={setIsProcessingFiles}
            onProgress={setPrepProgress}
            buttonClassName="min-h-[38px] min-w-[38px]"
          />

          {/* Text input area */}
          <div className="flex-1 relative min-w-0">
            <textarea
              ref={textareaRef}
              rows={1}
              value={content}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              onBlur={() => typingEmitterRef.current?.stop()}
              onPaste={handlePaste}
              enterKeyHint="send"
              autoCapitalize="sentences"
              autoCorrect="on"
              aria-label="Type a message"
              placeholder={
                stagedAttachments.length > 0 ? "Add a caption..." : "Message"
              }
              className="block w-full max-h-24 min-h-[38px] macos-glass-pill rounded-[20px] py-[7px] sm:py-2 px-3.5 text-base sm:text-sm leading-[22px] sm:leading-5 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 resize-none overflow-hidden focus:outline-none focus:ring-1 focus:ring-[#9102E0]/70 transition-colors select-text"
            />
          </div>

          {/* Send or Voice Record Button */}
          {content.trim() || stagedAttachments.length > 0 ? (
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              aria-label="Send message"
              onMouseDown={(e) => e.preventDefault()}
              onTouchStart={() => {
                textareaRef.current?.focus();
              }}
              onClick={(e) => {
                e.preventDefault();
                handleSend();
              }}
              title="Send Message"
              className="!h-[38px] !w-[38px] !px-0 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButton>
          ) : (
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              aria-label="Record voice note"
              onMouseDown={(e) => e.preventDefault()}
              onClick={startVoiceRecording}
              title="Record Voice Note"
              className="!h-[38px] !w-[38px] !px-0 shrink-0"
            >
              <Mic className="w-4 h-4" aria-hidden="true" />
            </AdaptiveGlassButton>
          )}
        </div>
      )}
    </div>
  );
}

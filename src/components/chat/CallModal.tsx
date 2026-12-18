"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { useChatStore, ActiveCallState } from "@/store/useChatStore";
import { useSocket } from "@/hooks/useSocket";
import { useBackHandler } from "@/hooks/useBackHandler";
import { BACK_PRIORITY, clearBackHistoryMarker } from "@/lib/backNavigation";
import { callSounds } from "@/lib/callSounds";
import { formatCallLogContent } from "@/lib/utils";
import { AvatarImage } from "@/components/ui/AvatarImage";
import {
  buildCameraConstraints,
  captureVideoFrameJpeg,
  classifySignalBars,
  classifyVideoQualityLabel,
  downsampleFloat32ToInt16,
  int16BytesToFloat32,
  normalizeBinaryPayload,
  TARGET_RELAY_SAMPLE_RATE,
  VIDEO_QUALITY_PRESETS,
} from "@/lib/callRelay";
import { resolveNetworkProfile } from "@/lib/utils";
import {
  Phone,
  PhoneOff,
  Mic,
  MicOff,
  Video,
  VideoOff,
  Maximize2,
  Minimize2,
  RefreshCw,
  ScreenShare,
  AlertCircle,
  Volume2,
  VolumeX,
  ChevronDown,
  Lock,
  Smile,
  ArrowLeftRight,
  Scan,
  Loader2,
} from "lucide-react";

const CALL_REACTIONS = ["👍", "❤️", "😂", "😮", "👏", "🔥"] as const;

type FloatingReaction = { id: number; emoji: string; xPct: number };

function preferHighQualityVideoCodec(pc: RTCPeerConnection) {
  try {
    if (typeof RTCRtpSender === "undefined" || typeof RTCRtpSender.getCapabilities !== "function") {
      return;
    }
    const caps = RTCRtpSender.getCapabilities("video");
    if (!caps?.codecs?.length) return;
    const rank = (mime: string) => {
      const m = mime.toLowerCase();
      if (m === "video/vp9") return 0;
      if (m === "video/h264") return 1;
      if (m === "video/vp8") return 2;
      if (m === "video/rtx" || m === "video/red" || m === "video/ulpfec") return 3;
      return 4;
    };
    const sorted = [...caps.codecs].sort((a, b) => rank(a.mimeType) - rank(b.mimeType));
    pc.getTransceivers().forEach((t) => {
      if (
        typeof t.setCodecPreferences === "function" &&
        (t.receiver?.track?.kind === "video" || t.sender?.track?.kind === "video")
      ) {
        t.setCodecPreferences(sorted);
      }
    });
  } catch {}
}

async function applyVideoSenderQuality(
  pc: RTCPeerConnection | null,
  hd: boolean,
  isScreenSharing: boolean
) {
  if (!pc) return;
  try {
    const sender =
      pc.getSenders().find((s) => s.track?.kind === "video") ||
      pc
        .getTransceivers()
        .find((t) => t.sender && (t.receiver?.track?.kind === "video" || t.sender?.track?.kind === "video"))
        ?.sender;
    if (!sender) return;
    if (sender.track && "contentHint" in sender.track) {
      sender.track.contentHint = isScreenSharing ? "detail" : "motion";
    }
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    const preset = isScreenSharing
      ? VIDEO_QUALITY_PRESETS.screen
      : hd
      ? VIDEO_QUALITY_PRESETS.hd
      : VIDEO_QUALITY_PRESETS.sd;
    params.encodings[0].maxBitrate = preset.maxBitrate;
    params.encodings[0].maxFramerate = preset.frameRate;
    if ("degradationPreference" in params) {
      params.degradationPreference =
        isScreenSharing || hd ? "maintain-resolution" : "balanced";
    }
    await sender.setParameters(params);
  } catch {}
}

const FALLBACK_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:global.stun.twilio.com:3478" },
];

let cachedIceServers: RTCIceServer[] | null = null;
let cachedIceAt = 0;

function getSyncIceConfiguration(): RTCConfiguration {
  const servers: RTCIceServer[] = [...(cachedIceServers || FALLBACK_ICE_SERVERS)];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl && !servers.some((s) => s.urls === turnUrl)) {
    servers.unshift({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }
  return {
    iceServers: servers,
    iceCandidatePoolSize: 6,
    bundlePolicy: "max-bundle",
  };
}

async function resolveIceConfiguration(): Promise<RTCConfiguration> {
  if (cachedIceServers && Date.now() - cachedIceAt < 10 * 60 * 1000) {
    return getSyncIceConfiguration();
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch("/api/turn", {
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
        cachedIceServers = data.iceServers;
        cachedIceAt = Date.now();
      }
    }
  } catch {}
  return getSyncIceConfiguration();
}

export function CallModal({
  onCallLog,
}: {
  onCallLog?: (conversationId: string, payload: { type: "CALL"; content: string }) => void;
}) {
  const { activeCall, setActiveCall } = useChatStore();
  const { acceptCall, rejectCall, endCall, sendCallSignal, requestPendingCallSignals, sendCallMediaRelay, isConnected } = useSocket();

  const [callDuration, setCallDuration] = useState(0);
  const callDurationRef = useRef(0);
  callDurationRef.current = callDuration;
  const hasLoggedCallRef = useRef(false);
  const onCallLogRef = useRef(onCallLog);
  onCallLogRef.current = onCallLog;
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isAudioBlocked, setIsAudioBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [iceStatus, setIceStatus] = useState<"idle" | "connecting" | "connected" | "reconnecting" | "failed">("idle");
  const [isRelayFallback, setIsRelayFallback] = useState(false);
  const [relayRemoteVideoUrl, setRelayRemoteVideoUrl] = useState<string | null>(null);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [isHdMode, setIsHdMode] = useState<boolean>(() => {
    if (typeof navigator === "undefined") return true;
    const net = resolveNetworkProfile();
    return !net.isConstrained;
  });
  const isHdModeRef = useRef(isHdMode);
  isHdModeRef.current = isHdMode;
  const [isSwapped, setIsSwapped] = useState(false);
  const [videoFit, setVideoFit] = useState<"cover" | "contain">("cover");
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [signalBars, setSignalBars] = useState<1 | 2 | 3>(3);
  const [remoteResLabel, setRemoteResLabel] = useState<string | null>(null);
  const [acceptingMode, setAcceptingMode] = useState<"video" | "audio" | null>(null);
  const isAcceptingRef = useRef(false);
  const reactionIdRef = useRef(1);
  const pipPointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastVideoTapRef = useRef(0);
  const isScreenSharingRef = useRef(isScreenSharing);
  isScreenSharingRef.current = isScreenSharing;

  // Streams in state to guarantee DOM re-render and srcObject binding
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const videoAreaRef = useRef<HTMLDivElement | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const mediaPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const queuedCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingIncomingOfferRef = useRef<{ from: string; offer: RTCSessionDescriptionInit } | null>(null);
  const earlySignalsRef = useRef<Record<string, Array<{ from: string; signal: any }>>>({});
  const candidateStatsRef = useRef<{ host: number; srflx: number; relay: number }>({
    host: 0,
    srflx: 0,
    relay: 0,
  });
  const isCallerRef = useRef(false);
  const pushedCallHistoryRef = useRef(false);
  const endedByBackRef = useRef(false);
  const hasStartedOutgoingRef = useRef(false);
  const hasCreatedOfferRef = useRef(false);
  const autoAnsweredCallKeyRef = useRef<string | null>(null);
  const signalChainRef = useRef<Promise<void>>(Promise.resolve());
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;
  const relayCaptureCtxRef = useRef<AudioContext | null>(null);
  const relayProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const relayPlayCtxRef = useRef<AudioContext | null>(null);
  const relayNextPlayTimeRef = useRef(0);
  const relayVideoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevRelayUrlRef = useRef<string | null>(null);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isVideoOffRef = useRef(isVideoOff);
  isVideoOffRef.current = isVideoOff;
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  isSpeakerMutedRef.current = isSpeakerMuted;

  const isIncoming = activeCall?.status === "incoming";
  const isAccepted = activeCall?.status === "connected";
  const isP2PConnected = iceStatus === "connected";
  const isMediaConnected = isAccepted && (isP2PConnected || isRelayFallback);
  const isVideoCall = activeCall?.callType === "video";
  const localHasActiveVideo = Boolean(
    localStream?.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) && !isVideoOff
  );
  const showVideoLayout = Boolean(isVideoCall || hasRemoteVideo || relayRemoteVideoUrl || localHasActiveVideo);
  const showVideoLayoutRef = useRef(showVideoLayout);
  showVideoLayoutRef.current = showVideoLayout;

  // Pre-warm ICE/TURN config on mount
  useEffect(() => {
    resolveIceConfiguration().catch(() => {});
  }, []);

  // Cleanup helper
  const cleanupMediaAndPeer = useCallback(() => {
    callSounds.stop();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }
    mediaPromiseRef.current = null;
    remoteStreamRef.current = null;
    pendingIncomingOfferRef.current = null;
    queuedCandidatesRef.current = [];
    earlySignalsRef.current = {};
    candidateStatsRef.current = { host: 0, srflx: 0, relay: 0 };
    isCallerRef.current = false;
    hasStartedOutgoingRef.current = false;
    hasCreatedOfferRef.current = false;
    autoAnsweredCallKeyRef.current = null;
    signalChainRef.current = Promise.resolve();

    setLocalStream(null);
    setRemoteStream(null);
    setHasRemoteVideo(false);
    setIsRelayFallback(false);
    if (prevRelayUrlRef.current) {
      URL.revokeObjectURL(prevRelayUrlRef.current);
      prevRelayUrlRef.current = null;
    }
    setRelayRemoteVideoUrl(null);
    if (relayProcessorRef.current) {
      try {
        relayProcessorRef.current.disconnect();
      } catch {}
      relayProcessorRef.current = null;
    }
    if (relayCaptureCtxRef.current) {
      relayCaptureCtxRef.current.close().catch(() => {});
      relayCaptureCtxRef.current = null;
    }
    if (relayPlayCtxRef.current) {
      relayPlayCtxRef.current.close().catch(() => {});
      relayPlayCtxRef.current = null;
    }
    relayNextPlayTimeRef.current = 0;
    setIsMuted(false);
    setIsVideoOff(false);
    setIsSpeakerMuted(false);
    setIsAudioBlocked(false);
    setIsScreenSharing(false);
    setIsSwapped(false);
    setVideoFit("cover");
    setControlsVisible(true);
    setIsMinimized(false);
    setShowReactionPicker(false);
    setReactions([]);
    setSignalBars(3);
    setRemoteResLabel(null);
    setAcceptingMode(null);
    isAcceptingRef.current = false;
    setIceStatus("idle");
    setCallDuration(0);

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      try {
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }
  }, []);

  // Duration timer ONLY starts once actual WebRTC media/ICE connects
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isMediaConnected) {
      interval = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else if (!isAccepted) {
      setCallDuration(0);
    }
    return () => clearInterval(interval);
  }, [isMediaConnected, isAccepted]);

  // Sync active voice/video call with browser & hardware Back button history without ignore-window races
  const isCallActive = Boolean(activeCall);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!isCallActive) {
      if (pushedCallHistoryRef.current && !endedByBackRef.current) {
        clearBackHistoryMarker(["call"]);
      }
      pushedCallHistoryRef.current = false;
      endedByBackRef.current = false;
      return;
    }

    endedByBackRef.current = false;
    if (window.history.state?.chatsphere !== "call") {
      window.history.pushState({ chatsphere: "call" }, "");
      pushedCallHistoryRef.current = true;
    }
  }, [isCallActive]);

  const logCallerCallOutcome = useCallback(
    (outcome: "ended" | "missed" | "declined", snapshotCall?: ActiveCallState | null) => {
      const call = snapshotCall || activeCallRef.current || useChatStore.getState().activeCall;
      if (!call?.conversationId || !isCallerRef.current || hasLoggedCallRef.current) return;
      hasLoggedCallRef.current = true;
      const secs = outcome === "ended" ? callDurationRef.current : 0;
      onCallLogRef.current?.(call.conversationId, {
        type: "CALL",
        content: formatCallLogContent({
          callType: call.callType,
          outcome,
          duration: secs,
        }),
      });
    },
    []
  );

  const endOrDeclineCallFromBack = useCallback(() => {
    const current = activeCallRef.current || useChatStore.getState().activeCall;
    if (!current) return false;
    endedByBackRef.current = true;
    pushedCallHistoryRef.current = false;
    clearBackHistoryMarker(["call"]);
    callSounds.playEndTone();
    if (current.status === "incoming") {
      rejectCall(current.caller.id);
    } else {
      logCallerCallOutcome(
        current.status === "connected" || callDurationRef.current > 0 ? "ended" : "missed",
        current
      );
      endCall(current.caller.id, current.conversationId);
    }
    cleanupMediaAndPeer();
    setActiveCall(null);
    return true;
  }, [cleanupMediaAndPeer, endCall, logCallerCallOutcome, rejectCall, setActiveCall]);

  useBackHandler(isCallActive, endOrDeclineCallFromBack, BACK_PRIORITY.CALL);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onBackEndCall = () => {
      endOrDeclineCallFromBack();
    };
    window.addEventListener("chatsphere:end_call_from_back", onBackEndCall);
    return () => window.removeEventListener("chatsphere:end_call_from_back", onBackEndCall);
  }, [endOrDeclineCallFromBack]);

  // Audio ringtones + Outgoing 45s ring timeout + Incoming request for cached offer/candidates
  useEffect(() => {
    if (!activeCall) {
      hasLoggedCallRef.current = false;
      cleanupMediaAndPeer();
      return;
    }

    if (activeCall.status === "outgoing") {
      isCallerRef.current = true;
      callSounds.startOutgoingRinging();
      const timeoutId = setTimeout(() => {
        if (activeCallRef.current?.status === "outgoing") {
          setErrorMessage("No answer");
          callSounds.playEndTone();
          logCallerCallOutcome("missed", activeCallRef.current);
          endCall(activeCallRef.current.caller.id, activeCallRef.current.conversationId);
          setTimeout(() => {
            cleanupMediaAndPeer();
            setActiveCall(null);
          }, 1200);
        }
      }, 55000);
      return () => {
        clearTimeout(timeoutId);
        callSounds.stop();
      };
    }

    if (activeCall.status === "incoming") {
      isCallerRef.current = false;
      requestPendingCallSignals(activeCall.caller.id);
      if (!activeCall.autoAnswer) {
        callSounds.startIncomingRingtone();
      }
    } else if (activeCall.status === "connected") {
      callSounds.playConnectedTone();
    }

    return () => {
      callSounds.stop();
    };
  }, [activeCall?.status, activeCall?.caller?.id, cleanupMediaAndPeer, endCall, requestPendingCallSignals, setActiveCall]);

  // Helper to manually or automatically retry ICE negotiation (caller only for restarts to avoid glare)
  const triggerIceRestart = useCallback(
    async (forceMessage?: string) => {
      const pc = pcRef.current;
      const current = useChatStore.getState().activeCall || activeCallRef.current;
      if (!pc || !current) return;
      try {
        pc.restartIce();
        if (pc.signalingState === "stable") {
          const offer = await pc.createOffer({ iceRestart: true });
          await pc.setLocalDescription(offer);
          sendCallSignal(current.caller.id, { type: "offer", offer });
        }
        if (forceMessage) {
          setErrorMessage(forceMessage);
        }
      } catch {}
    },
    [sendCallSignal]
  );

  // Auto ICE-restart & Automatic Socket.IO Media Relay Fallback across NAT/firewalls
  useEffect(() => {
    if (!isAccepted || isP2PConnected) {
      if (isP2PConnected && isRelayFallback) {
        setIsRelayFallback(false);
        setRelayRemoteVideoUrl(null);
      }
      return;
    }

    if (iceStatus === "failed") {
      setIsRelayFallback(true);
      setErrorMessage(null);
      const current = useChatStore.getState().activeCall || activeCallRef.current;
      if (current) sendCallMediaRelay(current.caller.id, "relay_start");
      return;
    }

    const restartTimer = setTimeout(() => {
      const pc = pcRef.current;
      if (!pc || pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") return;
      if (isCallerRef.current) {
        triggerIceRestart();
      }
    }, 5000);

    const relayTimer = setTimeout(() => {
      const pc = pcRef.current;
      if (pc && (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed")) return;
      setIsRelayFallback(true);
      setErrorMessage(null);
      const current = useChatStore.getState().activeCall || activeCallRef.current;
      if (current) sendCallMediaRelay(current.caller.id, "relay_start");
    }, 8000);

    return () => {
      clearTimeout(relayTimer);
      clearTimeout(restartTimer);
    };
  }, [isAccepted, isP2PConnected, isRelayFallback, iceStatus, sendCallMediaRelay, triggerIceRestart]);

  // Relay streaming sender loops (runs ONLY when WebRTC P2P couldn't connect directly)
  useEffect(() => {
    if (!isRelayFallback || !isAccepted || isP2PConnected || !activeCall?.caller?.id) {
      if (relayProcessorRef.current) {
        try {
          relayProcessorRef.current.disconnect();
        } catch {}
        relayProcessorRef.current = null;
      }
      if (relayCaptureCtxRef.current) {
        relayCaptureCtxRef.current.close().catch(() => {});
        relayCaptureCtxRef.current = null;
      }
      return;
    }

    const peerId = activeCall.caller.id;

    // 1. Microphone PCM relay loop
    if (localStream && localStream.getAudioTracks().length > 0 && typeof window !== "undefined") {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const ctx = new AudioCtx();
          relayCaptureCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(localStream);
          const processor = ctx.createScriptProcessor(2048, 1, 1);
          const muteSink = ctx.createGain();
          muteSink.gain.value = 0;

          processor.onaudioprocess = (ev) => {
            if (isMutedRef.current) return;
            const input = ev.inputBuffer.getChannelData(0);
            const { buffer, rms } = downsampleFloat32ToInt16(input, ctx.sampleRate, TARGET_RELAY_SAMPLE_RATE);
            if (rms >= 0.0015) {
              sendCallMediaRelay(peerId, "audio", buffer, TARGET_RELAY_SAMPLE_RATE);
            }
          };

          source.connect(processor);
          processor.connect(muteSink);
          muteSink.connect(ctx.destination);
          relayProcessorRef.current = processor;
        } catch {}
      }
    }

    // 2. Video JPEG relay loop (480px crisp adaptive fallback when direct WebRTC UDP is blocked)
    let encoding = false;
    const videoInterval = setInterval(async () => {
      if (encoding || !showVideoLayoutRef.current || isVideoOffRef.current) return;
      const videoEl = localVideoRef.current;
      if (!videoEl) return;
      if (!relayVideoCanvasRef.current && typeof document !== "undefined") {
        relayVideoCanvasRef.current = document.createElement("canvas");
      }
      const canvas = relayVideoCanvasRef.current;
      if (!canvas) return;

      encoding = true;
      try {
        const jpegBuffer = await captureVideoFrameJpeg(
          videoEl,
          canvas,
          isHdModeRef.current ? 480 : 320,
          isHdModeRef.current ? 0.68 : 0.52
        );
        if (jpegBuffer) {
          sendCallMediaRelay(peerId, "video", jpegBuffer);
        }
      } finally {
        encoding = false;
      }
    }, 220);

    return () => {
      clearInterval(videoInterval);
      if (relayProcessorRef.current) {
        try {
          relayProcessorRef.current.disconnect();
        } catch {}
        relayProcessorRef.current = null;
      }
      if (relayCaptureCtxRef.current) {
        relayCaptureCtxRef.current.close().catch(() => {});
        relayCaptureCtxRef.current = null;
      }
    };
  }, [isRelayFallback, isAccepted, isP2PConnected, activeCall?.caller?.id, localStream, sendCallMediaRelay]);

  // Receive relayed audio/video frames cleanly from peer
  useEffect(() => {
    const handleMediaRelay = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const { kind, data, sampleRate } = detail;
      const current = useChatStore.getState().activeCall || activeCallRef.current;
      if (!current || current.status !== "connected") return;

      // Auto-enter relay mode on receiver side if peer already switched
      if (!isP2PConnected) {
        setIsRelayFallback(true);
        setErrorMessage(null);
      }

      if (kind === "video") {
        const bytes = normalizeBinaryPayload(data);
        if (!bytes || bytes.byteLength === 0) return;
        const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
        if (prevRelayUrlRef.current) {
          URL.revokeObjectURL(prevRelayUrlRef.current);
        }
        prevRelayUrlRef.current = url;
        setRelayRemoteVideoUrl(url);
      } else if (kind === "audio" && !isSpeakerMutedRef.current) {
        const bytes = normalizeBinaryPayload(data);
        if (!bytes || bytes.byteLength < 2 || typeof window === "undefined") return;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        if (!relayPlayCtxRef.current || relayPlayCtxRef.current.state === "closed") {
          relayPlayCtxRef.current = new AudioCtx();
          relayNextPlayTimeRef.current = 0;
        }
        const ctx = relayPlayCtxRef.current;
        if (ctx.state === "suspended") {
          ctx.resume().catch(() => setIsAudioBlocked(true));
        }

        const floatSamples = int16BytesToFloat32(bytes);
        const rate = typeof sampleRate === "number" && sampleRate >= 8000 ? sampleRate : TARGET_RELAY_SAMPLE_RATE;
        const audioBuffer = ctx.createBuffer(1, floatSamples.length, rate);
        audioBuffer.copyToChannel(floatSamples, 0);

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        if (relayNextPlayTimeRef.current < now || relayNextPlayTimeRef.current - now > 0.35) {
          relayNextPlayTimeRef.current = now + 0.05;
        }
        source.start(relayNextPlayTimeRef.current);
        relayNextPlayTimeRef.current += audioBuffer.duration;
      }
    };

    window.addEventListener("chatsphere:call_media_relay", handleMediaRelay);
    return () => window.removeEventListener("chatsphere:call_media_relay", handleMediaRelay);
  }, [isP2PConnected]);

  // Attach main & PiP streams cleanly (supports instant tap-to-swap without unmounting video nodes)
  useEffect(() => {
    const mainStream = isSwapped ? localStream : remoteStream;
    const pipStream = isSwapped ? remoteStream : localStream;
    const mainEl = mainVideoRef.current;
    const pipEl = pipVideoRef.current;

    if (mainEl) {
      if (mainEl.srcObject !== (mainStream || null)) {
        mainEl.srcObject = mainStream || null;
      }
      if (mainStream) mainEl.play().catch(() => {});
    }
    if (pipEl) {
      if (pipEl.srcObject !== (pipStream || null)) {
        pipEl.srcObject = pipStream || null;
      }
      if (pipStream) pipEl.play().catch(() => {});
    }
    localVideoRef.current = isSwapped ? mainEl : pipEl;
  }, [localStream, remoteStream, isSwapped, showVideoLayout, isAccepted, isVideoOff, isMinimized]);

  // Poll client-side WebRTC stats (signal bars & live resolution; zero server requests)
  useEffect(() => {
    if (!isP2PConnected || !pcRef.current) return;
    let cancelled = false;
    let prevLost = 0;
    let prevReceived = 0;

    const sampleStats = async () => {
      const pc = pcRef.current;
      if (!pc || cancelled) return;
      try {
        const stats = await pc.getStats();
        let rttMs: number | null = null;
        let frameW = 0;
        let frameH = 0;
        let lossPct: number | null = null;

        stats.forEach((report) => {
          if (
            report.type === "candidate-pair" &&
            report.state === "succeeded" &&
            typeof report.currentRoundTripTime === "number"
          ) {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          }
          if (report.type === "inbound-rtp" && report.kind === "video") {
            if (typeof report.frameWidth === "number" && report.frameWidth > frameW) {
              frameW = report.frameWidth;
              frameH = report.frameHeight || 0;
            }
            const lost = typeof report.packetsLost === "number" ? report.packetsLost : 0;
            const rec = typeof report.packetsReceived === "number" ? report.packetsReceived : 0;
            const dLost = Math.max(0, lost - prevLost);
            const dRec = Math.max(0, rec - prevReceived);
            prevLost = lost;
            prevReceived = rec;
            if (dLost + dRec > 0) {
              lossPct = (dLost / (dLost + dRec)) * 100;
            }
          }
        });

        if (!cancelled) {
          setSignalBars(classifySignalBars(rttMs, lossPct));
          const label = classifyVideoQualityLabel(frameW, frameH);
          if (label) setRemoteResLabel(label);
        }
      } catch {}
    };

    void sampleStats();
    const timer = setInterval(() => void sampleStats(), 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isP2PConnected]);

  // Spawn a floating emoji reaction (auto-removed after 2.2s)
  const pushFloatingReaction = useCallback((emoji: string) => {
    const id = reactionIdRef.current++;
    const xPct = 22 + ((id * 19) % 56);
    setReactions((prev) => [...prev.slice(-7), { id, emoji, xPct }]);
    setTimeout(() => {
      setReactions((prev) => prev.filter((item) => item.id !== id));
    }, 2200);
  }, []);

  const handleSendReaction = (emoji: string) => {
    pushFloatingReaction(emoji);
    setShowReactionPicker(false);
    const current = useChatStore.getState().activeCall || activeCallRef.current;
    if (current && current.status === "connected") {
      sendCallSignal(current.caller.id, { type: "reaction", emoji });
    }
  };

  // Keep controls visible whenever ringing/connecting/picker open/minimized
  useEffect(() => {
    if (!isMediaConnected || showReactionPicker || isMinimized) {
      setControlsVisible(true);
    }
  }, [isMediaConnected, showReactionPicker, isMinimized]);

  // Attach remote stream & mute controls to audio element cleanly
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    if (remoteStream && audioEl.srcObject !== remoteStream) {
      audioEl.srcObject = remoteStream;
    }
    audioEl.muted = isSpeakerMuted;
    audioEl.volume = isSpeakerMuted ? 0 : 1;
    if (remoteStream) {
      audioEl
        .play()
        .then(() => setIsAudioBlocked(false))
        .catch(() => setIsAudioBlocked(true));
    }
  }, [remoteStream, isAccepted, isSpeakerMuted]);

  const handleUnlockAudio = () => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = isSpeakerMuted;
      remoteAudioRef.current.volume = isSpeakerMuted ? 0 : 1;
      remoteAudioRef.current
        .play()
        .then(() => setIsAudioBlocked(false))
        .catch(() => {});
    }
    if (relayPlayCtxRef.current && relayPlayCtxRef.current.state === "suspended") {
      relayPlayCtxRef.current
        .resume()
        .then(() => setIsAudioBlocked(false))
        .catch(() => {});
    }
  };

  // Flush queued ICE candidates once remote description is set
  const flushQueuedCandidates = useCallback(async (pc: RTCPeerConnection) => {
    while (queuedCandidatesRef.current.length > 0) {
      const candidate = queuedCandidatesRef.current.shift();
      if (candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (e) {
          console.warn("Error adding queued ICE candidate:", e);
        }
      }
    }
  }, []);

  // Deduplicated local media acquisition
  const acquireLocalMedia = useCallback(async (wantVideo: boolean): Promise<MediaStream | null> => {
    if (localStreamRef.current) return localStreamRef.current;
    if (mediaPromiseRef.current) return mediaPromiseRef.current;

    const promise = (async () => {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setErrorMessage("Camera & microphone require HTTPS on mobile — receive-only mode.");
        return null;
      }

      try {
        setErrorMessage(null);
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: wantVideo ? buildCameraConstraints("user", isHdModeRef.current) : false,
          });
        } catch (err) {
          console.warn("Could not get requested video, falling back to audio only:", err);
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          });
          if (wantVideo) {
            setIsVideoOff(true);
            setErrorMessage("Camera unavailable. Using microphone only.");
          }
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        return stream;
      } catch (err) {
        console.warn("Microphone / Camera unavailable:", err);
        setIsMuted(true);
        if (wantVideo) setIsVideoOff(true);
        setErrorMessage("Mic/camera blocked or missing — listen/view-only mode.");
        return null;
      } finally {
        mediaPromiseRef.current = null;
      }
    })();

    mediaPromiseRef.current = promise;
    return promise;
  }, []);

  const findVideoSender = (pc: RTCPeerConnection): RTCRtpSender | undefined => {
    const byTrack = pc.getSenders().find((s) => s.track?.kind === "video");
    if (byTrack) return byTrack;
    return pc
      .getTransceivers()
      .find((t) => t.sender && (t.receiver?.track?.kind === "video" || t.sender?.track?.kind === "video"))
      ?.sender;
  };

  // Attach local tracks onto an RTCPeerConnection safely without duplicating senders
  const attachLocalTracks = useCallback((pc: RTCPeerConnection, localMedia: MediaStream | null) => {
    if (!localMedia) return;
    const existingTracks = new Set(pc.getSenders().map((s) => s.track).filter(Boolean));
    localMedia.getTracks().forEach((track) => {
      if (!existingTracks.has(track)) {
        pc.addTrack(track, localMedia);
      }
    });
  }, []);

  // Create/return base RTCPeerConnection (Note: Answerer attaches tracks AFTER setRemoteDescription!)
  const getOrCreatePeerConnection = useCallback(
    async (
      targetUserId: string,
      options: { localMedia: MediaStream | null; wantVideo: boolean; isOfferer: boolean }
    ) => {
      if (pcRef.current) return pcRef.current;

      const config = await resolveIceConfiguration();
      const latestCall = useChatStore.getState().activeCall || activeCallRef.current;
      if (!latestCall) return null;

      const pc = new RTCPeerConnection(config);
      pcRef.current = pc;
      setIceStatus("connecting");

      // Only add local tracks upfront for the Offerer (Answerer adds tracks after setRemoteDescription)
      if (options.isOfferer) {
        if (options.localMedia && options.localMedia.getTracks().length > 0) {
          attachLocalTracks(pc, options.localMedia);
          if (options.wantVideo && options.localMedia.getVideoTracks().length === 0) {
            pc.addTransceiver("video", { direction: "recvonly" });
          }
        } else {
          pc.addTransceiver("audio", { direction: "recvonly" });
          if (options.wantVideo) {
            pc.addTransceiver("video", { direction: "recvonly" });
          }
        }
        if (options.wantVideo) {
          preferHighQualityVideoCodec(pc);
        }
      }

      pc.ontrack = (event) => {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        const existingTracks = remoteStreamRef.current.getTracks();
        if (!existingTracks.some((t) => t.id === event.track.id)) {
          remoteStreamRef.current.addTrack(event.track);
        }

        const updatedStream = new MediaStream(remoteStreamRef.current.getTracks());
        setRemoteStream(updatedStream);

        if (event.track.kind === "video") {
          setHasRemoteVideo(true);
          event.track.onended = () => {
            const stillHasVideo = remoteStreamRef.current
              ?.getVideoTracks()
              .some((t) => t.readyState === "live");
            setHasRemoteVideo(Boolean(stillHasVideo));
          };
          event.track.onunmute = () => setHasRemoteVideo(true);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const cStr = event.candidate.candidate || "";
          if (cStr.includes(" typ relay")) candidateStatsRef.current.relay += 1;
          else if (cStr.includes(" typ srflx")) candidateStatsRef.current.srflx += 1;
          else candidateStatsRef.current.host += 1;

          sendCallSignal(targetUserId, {
            type: "candidate",
            candidate: event.candidate.toJSON(),
          });
        }
      };

      const syncConnectionState = () => {
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        if (ice === "connected" || ice === "completed" || conn === "connected") {
          setIceStatus("connected");
          void applyVideoSenderQuality(pc, isHdModeRef.current, isScreenSharingRef.current);
          setErrorMessage((prev) =>
            prev &&
            (prev.includes("Reconnecting") ||
              prev.includes("retrying") ||
              prev.includes("NAT") ||
              prev.includes("stalled"))
              ? null
              : prev
          );
        } else if (ice === "checking" || conn === "connecting") {
          setIceStatus("connecting");
        } else if (ice === "disconnected") {
          setIceStatus("reconnecting");
          setErrorMessage("Connection unstable. Reconnecting...");
        } else if (ice === "failed" || conn === "failed") {
          setIceStatus("failed");
          setIsRelayFallback(true);
          setErrorMessage(null);
          if (isCallerRef.current) {
            try {
              pc.restartIce();
            } catch {}
          }
        }
      };

      pc.oniceconnectionstatechange = syncConnectionState;
      pc.onconnectionstatechange = syncConnectionState;

      return pc;
    },
    [attachLocalTracks, sendCallSignal]
  );

  // Clean Answerer SDP flow: setRemoteDescription(offer) FIRST -> then attach local tracks -> then createAnswer
  const answerRemoteOffer = useCallback(
    async (
      peerId: string,
      offer: RTCSessionDescriptionInit,
      stream: MediaStream | null,
      wantVideo: boolean
    ): Promise<RTCSessionDescriptionInit | null> => {
      const pc = await getOrCreatePeerConnection(peerId, {
        localMedia: stream,
        wantVideo,
        isOfferer: false,
      });
      if (!pc) return null;

      if (pc.signalingState !== "stable") {
        await pc.setLocalDescription({ type: "rollback" });
      }

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      attachLocalTracks(pc, stream);
      if (wantVideo) {
        preferHighQualityVideoCodec(pc);
      }
      await flushQueuedCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      return answer;
    },
    [attachLocalTracks, flushQueuedCandidates, getOrCreatePeerConnection]
  );

  // OUTGOING CALLER: Pre-acquire media, create Offer, and pre-gather ICE IMMEDIATELY while ringing
  useEffect(() => {
    if (!activeCall || activeCall.status !== "outgoing" || hasStartedOutgoingRef.current) return;
    hasStartedOutgoingRef.current = true;

    signalChainRef.current = signalChainRef.current.then(async () => {
      const current = useChatStore.getState().activeCall || activeCallRef.current;
      if (!current || hasCreatedOfferRef.current) return;

      const wantVideo = current.callType === "video";
      const stream = await acquireLocalMedia(wantVideo);
      if (!useChatStore.getState().activeCall) return;

      const pc = await getOrCreatePeerConnection(current.caller.id, {
        localMedia: stream,
        wantVideo,
        isOfferer: true,
      });
      if (!pc || pc.signalingState !== "stable" || hasCreatedOfferRef.current) return;

      try {
        hasCreatedOfferRef.current = true;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendCallSignal(current.caller.id, { type: "offer", offer });
      } catch (err) {
        hasCreatedOfferRef.current = false;
        console.warn("Failed to prepare upfront offer:", err);
      }
    });
  }, [activeCall, acquireLocalMedia, getOrCreatePeerConnection, sendCallSignal]);

  // RECIPIENT: Accept Incoming Call (instant tactile + visual response while camera/mic open)
  const handleAcceptIncomingCall = async (audioOnly = false) => {
    const current = useChatStore.getState().activeCall || activeCallRef.current;
    if (!current || current.status !== "incoming" || isAcceptingRef.current) return;
    isAcceptingRef.current = true;
    setAcceptingMode(audioOnly ? "audio" : "video");
    try {
      navigator.vibrate?.(20);
    } catch {}
    callSounds.stop();

    signalChainRef.current = signalChainRef.current.then(async () => {
      try {
        const wantVideo = current.callType === "video" && !audioOnly;
        if (current.callType === "video" && audioOnly) {
          setIsVideoOff(true);
        }
        const stream = await acquireLocalMedia(wantVideo);

        // Drain any early buffered signals if they arrived before component render
        const earlyList = earlySignalsRef.current[current.caller.id] || [];
        delete earlySignalsRef.current[current.caller.id];
        for (const item of earlyList) {
          if (item.signal?.type === "offer" && item.signal.offer) {
            pendingIncomingOfferRef.current = { from: item.from, offer: item.signal.offer };
          } else if (item.signal?.type === "candidate" && item.signal.candidate) {
            queuedCandidatesRef.current.push(item.signal.candidate);
          }
        }

        const pendingOffer =
          pendingIncomingOfferRef.current ||
          (current.offer ? { from: current.caller.id, offer: current.offer } : null);
        if (pendingOffer) {
          pendingIncomingOfferRef.current = null;
          const peerId = pendingOffer.from || current.caller.id;
          const answer = await answerRemoteOffer(peerId, pendingOffer.offer, stream, wantVideo);
          if (answer) {
            acceptCall(peerId, answer);
            sendCallSignal(peerId, { type: "answer", answer });
          } else {
            acceptCall(peerId);
          }
          setActiveCall({ ...current, status: "connected" });
        } else {
          // Fallback: notify caller immediately so caller ensures offer delivery
          acceptCall(current.caller.id);
          setActiveCall({ ...current, status: "connected" });
        }
        isAcceptingRef.current = false;
        setAcceptingMode(null);
      } catch (err: any) {
        console.error("Error accepting call:", err);
        isAcceptingRef.current = false;
        setAcceptingMode(null);
        setErrorMessage(err.message || "Failed to establish connection");
        callSounds.playEndTone();
        setTimeout(() => {
          cleanupMediaAndPeer();
          setActiveCall(null);
        }, 2200);
      }
    });
  };

  // Toggle Android lock-screen call visibility & cancel native ringing notification once in-app modal handles call
  useEffect(() => {
    if (typeof window === "undefined") return;
    const bridge = (window as unknown as {
      AndroidNotifications?: {
        cancelIncomingCall?: (callId: string) => void;
        setLockScreenCallMode?: (enabled: boolean) => void;
      };
    }).AndroidNotifications;
    if (!bridge) return;

    if (activeCall) {
      bridge.cancelIncomingCall?.(activeCall.callId || "");
      bridge.setLockScreenCallMode?.(true);
    } else {
      bridge.setLockScreenCallMode?.(false);
    }
  }, [activeCall]);

  // Auto-answer when user tapped Answer on OS/PWA call notification while app was closed
  const handleAcceptRef = useRef<(audioOnly?: boolean) => Promise<void>>(handleAcceptIncomingCall);
  handleAcceptRef.current = handleAcceptIncomingCall;
  useEffect(() => {
    if (!activeCall || activeCall.status !== "incoming" || !activeCall.autoAnswer || !isConnected) {
      return;
    }
    const callKey = activeCall.callId || `${activeCall.caller.id}:${activeCall.conversationId}`;
    if (autoAnsweredCallKeyRef.current === callKey) return;
    autoAnsweredCallKeyRef.current = callKey;
    void handleAcceptRef.current();
  }, [activeCall, isConnected]);

  // Complete SDP answer if a late replayed offer arrives via activeCall.offer right after auto-accept
  useEffect(() => {
    if (!activeCall || activeCall.status !== "connected" || !activeCall.offer || isCallerRef.current) {
      return;
    }
    if (pcRef.current?.remoteDescription) return;
    const peerId = activeCall.caller.id;
    const offer = activeCall.offer;
    const wantVideo = activeCall.callType === "video";
    signalChainRef.current = signalChainRef.current.then(async () => {
      if (pcRef.current?.remoteDescription) return;
      try {
        const stream = await acquireLocalMedia(wantVideo);
        const answer = await answerRemoteOffer(peerId, offer, stream, wantVideo);
        if (answer) {
          // Already emitted call_accept when transitioning to connected; send SDP answer without re-broadcasting call_ended.
          sendCallSignal(peerId, { type: "answer", answer });
        }
      } catch (err) {
        console.warn("Deferred incoming offer answer error:", err);
      }
    });
  }, [activeCall, acquireLocalMedia, answerRemoteOffer, acceptCall, sendCallSignal]);

  // Signaling event handlers
  useEffect(() => {
    const handleCallAccepted = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const { from, answer } = detail;

      signalChainRef.current = signalChainRef.current.then(async () => {
        callSounds.stop();
        const currentCall = useChatStore.getState().activeCall || activeCallRef.current;
        if (!currentCall) return;

        try {
          const peerId = from || currentCall.caller.id;
          if (answer && pcRef.current && pcRef.current.signalingState === "have-local-offer") {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
            await flushQueuedCandidates(pcRef.current);
            setActiveCall({ ...currentCall, status: "connected" });
            return;
          }

          if (!hasCreatedOfferRef.current) {
            const wantVideo = currentCall.callType === "video";
            const stream = await acquireLocalMedia(wantVideo);
            const pc = await getOrCreatePeerConnection(peerId, {
              localMedia: stream,
              wantVideo,
              isOfferer: true,
            });
            if (!pc || pc.signalingState !== "stable") return;

            hasCreatedOfferRef.current = true;
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendCallSignal(peerId, { type: "offer", offer });
          }

          setActiveCall({ ...currentCall, status: "connected" });
        } catch (err) {
          hasCreatedOfferRef.current = false;
          console.error("Error handling call_accepted:", err);
          setErrorMessage("Failed to establish WebRTC connection.");
        }
      });
    };

    const handleCallSignal = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { signal, from } = customEvent.detail || {};
      if (!signal) return;

      signalChainRef.current = signalChainRef.current.then(async () => {
        const currentCall = useChatStore.getState().activeCall || activeCallRef.current;

        // Buffer signals cleanly if incoming_call hasn't hydrated yet
        if (!currentCall) {
          if (from) {
            if (!earlySignalsRef.current[from]) earlySignalsRef.current[from] = [];
            earlySignalsRef.current[from].push({ from, signal });
          }
          return;
        }

        try {
          const wantVideo = currentCall.callType === "video";
          const peerId = from || currentCall.caller.id;

          if (signal.type === "offer" && signal.offer) {
            if (currentCall.status === "incoming") {
              pendingIncomingOfferRef.current = { from: peerId, offer: signal.offer };
              return;
            }

            const stream = await acquireLocalMedia(wantVideo);
            const answer = await answerRemoteOffer(peerId, signal.offer, stream, wantVideo);
            if (!answer) return;

            sendCallSignal(peerId, { type: "answer", answer });
            setActiveCall({ ...currentCall, status: "connected" });
          } else if (signal.type === "answer" && signal.answer) {
            const pc = pcRef.current;
            if (pc && pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.answer));
              await flushQueuedCandidates(pc);
              setActiveCall({ ...currentCall, status: "connected" });
            }
          } else if (signal.type === "reaction" && typeof signal.emoji === "string") {
            pushFloatingReaction(signal.emoji.slice(0, 8));
          } else if (signal.type === "candidate" && signal.candidate) {
            const pc = pcRef.current;
            if (pc && pc.remoteDescription && pc.remoteDescription.type) {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } else {
              queuedCandidatesRef.current.push(signal.candidate);
            }
          }
        } catch (err) {
          console.warn("Signal handling error:", err);
        }
      });
    };

    const handleCallEnded = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      const current = activeCallRef.current || useChatStore.getState().activeCall;
      if (!current) return;
      if (detail.callId && current.callId && detail.callId !== current.callId) return;
      if (detail.from && current.caller?.id && detail.from !== current.caller.id) return;
      if (detail.reason === "answered_elsewhere" && current.status === "connected") return;
      logCallerCallOutcome(
        current.status === "connected" || callDurationRef.current > 0 ? "ended" : "missed",
        current
      );
      callSounds.playEndTone();
      cleanupMediaAndPeer();
      setActiveCall(null);
    };

    const handleCallRejected = () => {
      logCallerCallOutcome("declined", activeCallRef.current);
      callSounds.playEndTone();
      setErrorMessage("Call declined");
      setTimeout(() => {
        cleanupMediaAndPeer();
        setActiveCall(null);
      }, 1500);
    };

    const handleCallUnavailable = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      logCallerCallOutcome("missed", activeCallRef.current);
      callSounds.playEndTone();
      setErrorMessage(detail.reason || "Recipient is currently offline.");
      setTimeout(() => {
        cleanupMediaAndPeer();
        setActiveCall(null);
      }, 2200);
    };

    window.addEventListener("chatsphere:call_accepted", handleCallAccepted);
    window.addEventListener("chatsphere:call_signal", handleCallSignal);
    window.addEventListener("chatsphere:call_ended", handleCallEnded);
    window.addEventListener("chatsphere:call_rejected", handleCallRejected);
    window.addEventListener("chatsphere:call_unavailable", handleCallUnavailable);

    return () => {
      window.removeEventListener("chatsphere:call_accepted", handleCallAccepted);
      window.removeEventListener("chatsphere:call_signal", handleCallSignal);
      window.removeEventListener("chatsphere:call_ended", handleCallEnded);
      window.removeEventListener("chatsphere:call_rejected", handleCallRejected);
      window.removeEventListener("chatsphere:call_unavailable", handleCallUnavailable);
    };
  }, [
    acquireLocalMedia,
    answerRemoteOffer,
    getOrCreatePeerConnection,
    flushQueuedCandidates,
    sendCallSignal,
    acceptCall,
    cleanupMediaAndPeer,
    setActiveCall,
  ]);

  // Toggle Microphone
  const toggleMicrophone = () => {
    const nextMuted = !isMuted;
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    if (pcRef.current) {
      pcRef.current.getSenders().forEach((sender) => {
        if (sender.track && sender.track.kind === "audio") {
          sender.track.enabled = !nextMuted;
        }
      });
    }
    setIsMuted(nextMuted);
  };

  // Toggle Camera (works cleanly for both Video Call & mid-Voice Call video upgrade)
  const toggleCamera = async () => {
    const currentStream = localStreamRef.current;
    const videoTracks = currentStream?.getVideoTracks() || [];

    if (videoTracks.length > 0) {
      const willBeOff = videoTracks[0].enabled;
      videoTracks.forEach((track) => {
        track.enabled = !track.enabled;
      });
      setIsVideoOff(willBeOff);
      return;
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        video: buildCameraConstraints(facingMode, isHdModeRef.current),
      });
      const newTrack = videoStream.getVideoTracks()[0];
      if (!newTrack) return;

      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([newTrack]);
      } else {
        localStreamRef.current.addTrack(newTrack);
      }
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));

      if (pcRef.current) {
        const existingSender = findVideoSender(pcRef.current);
        if (existingSender) {
          await existingSender.replaceTrack(newTrack);
        } else {
          pcRef.current.addTrack(newTrack, localStreamRef.current);
        }
        preferHighQualityVideoCodec(pcRef.current);
        await applyVideoSenderQuality(pcRef.current, isHdModeRef.current, false);
        const offer = await pcRef.current.createOffer();
        await pcRef.current.setLocalDescription(offer);
        const current = useChatStore.getState().activeCall || activeCallRef.current;
        if (current) {
          sendCallSignal(current.caller.id, { type: "offer", offer });
        }
      }
      setIsVideoOff(false);
    } catch {
      setErrorMessage("Camera permission denied or unavailable.");
    }
  };

  // Flip Camera (Mobile & Multi-Cam Desktop)
  const flipCamera = async () => {
    if (!localStreamRef.current) return;
    const nextMode = facingMode === "user" ? "environment" : "user";
    const oldTracks = localStreamRef.current.getVideoTracks();
    const oldDeviceId = oldTracks[0]?.getSettings?.().deviceId;

    try {
      oldTracks.forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });

      let newStream: MediaStream | null = null;
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          video: buildCameraConstraints(nextMode, isHdModeRef.current, true),
        });
      } catch {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter((d) => d.kind === "videoinput");
        const otherDevice = videoDevices.find((d) => d.deviceId && d.deviceId !== oldDeviceId);
        if (otherDevice) {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: {
              ...buildCameraConstraints(nextMode, isHdModeRef.current),
              facingMode: undefined,
              deviceId: { exact: otherDevice.deviceId },
            },
          });
        } else {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: buildCameraConstraints(nextMode, isHdModeRef.current),
          });
        }
      }

      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;

      newTrack.enabled = !isVideoOff;

      if (pcRef.current) {
        const sender = findVideoSender(pcRef.current);
        if (sender) {
          await sender.replaceTrack(newTrack);
          await applyVideoSenderQuality(pcRef.current, isHdModeRef.current, false);
        }
      }

      localStreamRef.current.addTrack(newTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      setFacingMode(nextMode);
    } catch (err) {
      console.warn("Could not flip camera:", err);
      setErrorMessage("Could not switch camera on this device.");
    }
  };

  // Screen Sharing (preserves crisp 1080p detail and restores HD camera on stop)
  const toggleScreenShare = async () => {
    if (!pcRef.current || !localStreamRef.current) return;

    if (isScreenSharingRef.current) {
      try {
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.onended = null;
          t.stop();
          localStreamRef.current?.removeTrack(t);
        });
        const cameraStream = await navigator.mediaDevices.getUserMedia({
          video: buildCameraConstraints(facingMode, isHdModeRef.current),
        });
        const camTrack = cameraStream.getVideoTracks()[0];
        const sender = findVideoSender(pcRef.current);
        if (sender && camTrack) {
          await sender.replaceTrack(camTrack);
        }
        if (camTrack) localStreamRef.current.addTrack(camTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
        isScreenSharingRef.current = false;
        setIsScreenSharing(false);
        await applyVideoSenderQuality(pcRef.current, isHdModeRef.current, false);
      } catch {
        isScreenSharingRef.current = false;
        setIsScreenSharing(false);
      }
    } else {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: VIDEO_QUALITY_PRESETS.screen.width },
            height: { ideal: VIDEO_QUALITY_PRESETS.screen.height },
            frameRate: { ideal: VIDEO_QUALITY_PRESETS.screen.frameRate },
          },
        });
        const screenTrack = screenStream.getVideoTracks()[0];
        if (!screenTrack) return;
        const sender = findVideoSender(pcRef.current);
        if (sender) {
          await sender.replaceTrack(screenTrack);
        } else {
          pcRef.current.addTrack(screenTrack, screenStream);
          preferHighQualityVideoCodec(pcRef.current);
        }

        // Stop previous camera video tracks so the hardware camera LED turns off while sharing
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });

        screenTrack.onended = () => {
          if (isScreenSharingRef.current) {
            void toggleScreenShare();
          }
        };

        const audioTracks = localStreamRef.current?.getAudioTracks() || [];
        const combined = new MediaStream([...audioTracks, screenTrack]);
        localStreamRef.current = combined;
        setLocalStream(combined);
        isScreenSharingRef.current = true;
        setIsScreenSharing(true);
        await applyVideoSenderQuality(pcRef.current, isHdModeRef.current, true);
      } catch (e) {
        console.warn("Screen share cancelled:", e);
      }
    }
  };

  // Toggle live HD / SD (Data Saver) picture quality
  const toggleHdMode = async () => {
    const nextHd = !isHdModeRef.current;
    isHdModeRef.current = nextHd;
    setIsHdMode(nextHd);
    if (!isScreenSharingRef.current && localStreamRef.current) {
      const track = localStreamRef.current.getVideoTracks()[0];
      if (track && typeof track.applyConstraints === "function") {
        try {
          await track.applyConstraints(buildCameraConstraints(facingMode, nextHd));
        } catch {}
      }
    }
    await applyVideoSenderQuality(pcRef.current, nextHd, isScreenSharingRef.current);
  };

  // Toggle Speaker Audio Mute
  const toggleSpeaker = () => {
    const nextMuted = !isSpeakerMuted;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = nextMuted;
      remoteAudioRef.current.volume = nextMuted ? 0 : 1;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
    setIsSpeakerMuted(nextMuted);
  };

  const handleEndCall = () => {
    if (!activeCall) return;
    logCallerCallOutcome(
      activeCall.status === "connected" || callDurationRef.current > 0 ? "ended" : "missed",
      activeCall
    );
    callSounds.playEndTone();
    endCall(activeCall.caller.id, activeCall.conversationId);
    cleanupMediaAndPeer();
    setActiveCall(null);
  };

  const handleDeclineCall = () => {
    if (!activeCall) return;
    callSounds.playEndTone();
    rejectCall(activeCall.caller.id);
    cleanupMediaAndPeer();
    setActiveCall(null);
  };

  const formatDuration = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const secs = sec % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  if (!activeCall || typeof document === "undefined") return null;

  const statusText = isIncoming
    ? isVideoCall
      ? "Incoming video call..."
      : "Incoming voice call..."
    : isMediaConnected
    ? `Connected • ${formatDuration(callDuration)}`
    : isAccepted
    ? iceStatus === "reconnecting"
      ? "Reconnecting..."
      : iceStatus === "failed"
      ? "Connection failed"
      : showVideoLayout
      ? "Connecting video..."
      : "Connecting audio..."
    : "Calling...";

  const remoteHasLiveVideo = Boolean(
    (hasRemoteVideo && isP2PConnected) || (!isP2PConnected && isRelayFallback && relayRemoteVideoUrl)
  );
  const mainHasVideo = isSwapped ? localHasActiveVideo : remoteHasLiveVideo;
  const pipHasVideo = isSwapped ? remoteHasLiveVideo : localHasActiveVideo;
  const mainMirrored = isSwapped && facingMode === "user" && !isScreenSharing;
  const pipMirrored = !isSwapped && facingMode === "user" && !isScreenSharing;
  const mainShowRelayImg = !isSwapped && !isP2PConnected && isRelayFallback && Boolean(relayRemoteVideoUrl);
  const pipShowRelayImg = isSwapped && !isP2PConnected && isRelayFallback && Boolean(relayRemoteVideoUrl);
  const canAutoHideChrome = showVideoLayout && isMediaConnected && remoteHasLiveVideo && !showReactionPicker && !isMinimized;
  const showChrome = !canAutoHideChrome || controlsVisible;
  const callerName = activeCall.caller.name || activeCall.caller.username || "Contact";
  const qualityBadgeText = isRelayFallback && !isP2PConnected ? "Relay" : isHdMode ? remoteResLabel || "HD" : "SD";

  const handleVideoSurfaceTap = () => {
    if (!canAutoHideChrome) return;
    const now = Date.now();
    if (now - lastVideoTapRef.current < 280) {
      setVideoFit((prev) => (prev === "cover" ? "contain" : "cover"));
      lastVideoTapRef.current = 0;
      return;
    }
    lastVideoTapRef.current = now;
    setControlsVisible((v) => !v);
  };

  const handlePipPointerDown = (e: React.PointerEvent) => {
    pipPointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePipPointerUp = (e: React.PointerEvent) => {
    const start = pipPointerStartRef.current;
    pipPointerStartRef.current = null;
    if (!start) return;
    const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (dist < 6 && showVideoLayout && (localHasActiveVideo || remoteHasLiveVideo)) {
      setIsSwapped((prev) => !prev);
    }
  };

  const signalBarsEl = (
    <span
      className="inline-flex items-end gap-[2px] h-3 shrink-0"
      aria-label={`Signal quality ${signalBars} of 3`}
      title={`Signal quality: ${signalBars}/3`}
    >
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          className={`w-[3px] rounded-full transition-colors ${
            bar === 1 ? "h-1.5" : bar === 2 ? "h-2.5" : "h-3"
          } ${
            bar <= signalBars
              ? signalBars === 1
                ? "bg-rose-400"
                : "bg-[#BC25FA]"
              : "bg-white/25"
          }`}
        />
      ))}
    </span>
  );

  // Minimized Floating Draggable Call Window (WhatsApp-style multitasking while chatting)
  if (isMinimized) {
    return createPortal(
      <div className="fixed inset-0 z-[99999] pointer-events-none">
        <audio ref={remoteAudioRef} autoPlay playsInline />
        <motion.div
          drag
          dragMomentum={false}
          dragElastic={0.08}
          className="pointer-events-auto fixed bottom-24 right-3 sm:bottom-6 sm:right-6 w-36 sm:w-44 rounded-[22px] overflow-hidden bg-[#0E0916]/95 border border-white/20 shadow-[0_20px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl select-none touch-none"
        >
          <button
            type="button"
            onClick={() => setIsMinimized(false)}
            aria-label={`Expand call with ${callerName}`}
            className="relative w-full aspect-[3/4] flex items-center justify-center bg-[#171024] overflow-hidden cursor-pointer"
          >
            {showVideoLayout ? (
              <>
                <video
                  ref={mainVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${mainHasVideo && !mainShowRelayImg ? "opacity-100" : "opacity-0 absolute"} ${mainMirrored ? "scale-x-[-1]" : ""}`}
                />
                {mainShowRelayImg && relayRemoteVideoUrl && (
                  <img src={relayRemoteVideoUrl} alt={callerName} className="w-full h-full object-cover" />
                )}
              </>
            ) : null}
            {(!showVideoLayout || !mainHasVideo) && (
              <div className="w-16 h-16 rounded-full overflow-hidden ring-2 ring-[#BC25FA]/50 shadow-lg">
                <AvatarImage
                  src={activeCall.caller.image}
                  alt={callerName}
                  fallbackName={callerName}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-left">
              <p className="text-[11px] font-bold text-white truncate">{callerName}</p>
              <p className="text-[10px] font-medium text-[#F1DFFD] tabular-nums">
                {isMediaConnected ? formatDuration(callDuration) : statusText}
              </p>
            </div>
          </button>
          <div className="flex items-center justify-between px-2.5 py-2 bg-[#0E0916]/95 border-t border-white/10">
            <button
              type="button"
              onClick={toggleMicrophone}
              aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
              className={`size-8 rounded-full flex items-center justify-center cursor-pointer ${
                isMuted ? "bg-rose-600 text-white" : "bg-white/12 text-white"
              }`}
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setIsMinimized(false)}
              aria-label="Maximize call"
              className="size-8 rounded-full bg-white/12 text-white flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleEndCall}
              aria-label="End call"
              className="size-8 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      ref={modalContainerRef}
      className={`fixed inset-0 z-[99999] flex items-center justify-center bg-[#07040C]/95 backdrop-blur-md transition-opacity duration-200 animate-in fade-in ${
        isFullscreen || showVideoLayout ? "p-0 sm:p-5" : "p-3 sm:p-6"
      }`}
    >
      {/* Remote audio element for real-time voice */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <div
        className={`relative w-full ${
          isFullscreen
            ? "h-[100dvh] rounded-none border-0"
            : showVideoLayout
            ? "h-[100dvh] rounded-none border-0 sm:border sm:max-w-5xl sm:h-[90dvh] sm:max-h-[820px] sm:rounded-[30px]"
            : "max-w-sm min-h-[540px] max-h-[90dvh] rounded-[30px] border"
        } bg-[#0E0916] border-white/[0.14] shadow-[0_32px_90px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col items-center justify-between overflow-hidden`}
      >
        {/* Subtle ambient blurred caller backdrop when video frame isn't active */}
        {!mainHasVideo && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {activeCall.caller.image && (
              <img
                src={activeCall.caller.image}
                alt=""
                aria-hidden="true"
                className="w-full h-full object-cover scale-125 blur-3xl opacity-25"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-[#0E0916]/80 via-[#171024]/75 to-[#0E0916]/95" />
            <div className="absolute top-12 left-1/2 -translate-x-1/2 w-72 h-72 bg-[#9102E0]/22 rounded-full blur-3xl" />
          </div>
        )}

        {/* Full-bleed Video Canvas (controls overlay directly on top like WhatsApp) */}
        {showVideoLayout ? (
          <div
            ref={videoAreaRef}
            onClick={handleVideoSurfaceTap}
            className="absolute inset-0 w-full h-full flex items-center justify-center overflow-hidden bg-black select-none"
          >
            {/* Primary Video Slot (remote by default, local when swapped) */}
            <video
              ref={mainVideoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={(e) => {
                if (!isSwapped) setHasRemoteVideo(true);
                const el = e.currentTarget;
                const label = !isSwapped ? classifyVideoQualityLabel(el.videoWidth, el.videoHeight) : null;
                if (label) setRemoteResLabel(label);
                el.play().catch(() => {});
              }}
              onResize={(e) => {
                if (isSwapped) return;
                const el = e.currentTarget;
                const label = classifyVideoQualityLabel(el.videoWidth, el.videoHeight);
                if (label) setRemoteResLabel(label);
              }}
              onCanPlay={(e) => e.currentTarget.play().catch(() => {})}
              className={`w-full h-full transition-opacity duration-300 ${
                videoFit === "contain" ? "object-contain bg-black" : "object-cover"
              } ${mainMirrored ? "scale-x-[-1]" : ""} ${
                mainHasVideo && !mainShowRelayImg ? "opacity-100" : "opacity-0 absolute pointer-events-none"
              }`}
            />

            {/* Fallback Relayed Video Stream in Main Slot */}
            {mainShowRelayImg && relayRemoteVideoUrl && (
              <img
                src={relayRemoteVideoUrl}
                alt={callerName}
                className={`w-full h-full ${videoFit === "contain" ? "object-contain bg-black" : "object-cover"}`}
              />
            )}

            {/* Connecting / Remote Camera Off Overlay */}
            {(!isMediaConnected || !mainHasVideo) && (
              <div className="flex flex-col items-center justify-center p-6 text-center z-10 space-y-4 pointer-events-none">
                <div className="relative">
                  <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-[#9102E0]/55 shadow-2xl bg-[#171024]">
                    <AvatarImage
                      src={activeCall.caller.image}
                      alt={callerName}
                      fallbackName={callerName}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {!isMediaConnected && (
                    <span className="absolute -inset-2.5 rounded-full border-2 border-[#BC25FA]/60 animate-ping pointer-events-none" />
                  )}
                </div>
                <div>
                  <h3 className="text-xl sm:text-2xl font-bold text-white mb-1 drop-shadow">
                    {callerName}
                  </h3>
                  <p className="text-sm font-medium text-[#F1DFFD] tabular-nums drop-shadow">
                    {statusText}
                  </p>
                </div>
              </div>
            )}

            {/* Draggable Tap-to-Swap PiP (self view by default, remote when swapped) */}
            <motion.div
              drag
              dragConstraints={videoAreaRef}
              dragElastic={0.08}
              dragMomentum={false}
              whileDrag={{ scale: 1.05 }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={handlePipPointerDown}
              onPointerUp={handlePipPointerUp}
              className={`absolute right-3 sm:right-6 w-28 h-40 sm:w-40 sm:h-56 rounded-[22px] overflow-hidden border border-white/35 shadow-[0_18px_45px_rgba(0,0,0,0.65)] bg-[#171024] z-30 cursor-grab active:cursor-grabbing touch-none transition-[bottom,opacity] duration-200 ${
                showChrome ? "bottom-28 sm:bottom-32" : "bottom-6 sm:bottom-7"
              } ${
                !isIncoming && pipHasVideo ? "opacity-100" : "opacity-0 pointer-events-none"
              }`}
              title="Drag to move • Tap to swap view"
            >
              <video
                ref={pipVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover pointer-events-none ${
                  pipMirrored ? "scale-x-[-1]" : ""
                } ${pipShowRelayImg ? "opacity-0 absolute" : "opacity-100"}`}
              />
              {pipShowRelayImg && relayRemoteVideoUrl && (
                <img src={relayRemoteVideoUrl} alt={callerName} className="w-full h-full object-cover pointer-events-none" />
              )}
              <span className="absolute top-2 right-2 size-6 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white/90 pointer-events-none">
                <ArrowLeftRight className="w-3 h-3" />
              </span>
              {!isSwapped && isMuted && (
                <span className="absolute bottom-2 left-2 size-6 rounded-full bg-rose-600/90 flex items-center justify-center text-white shadow pointer-events-none">
                  <MicOff className="w-3 h-3" />
                </span>
              )}
              {isSwapped && (
                <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/55 backdrop-blur-sm text-[9px] font-semibold text-white truncate max-w-[85%] pointer-events-none">
                  {callerName}
                </span>
              )}
            </motion.div>
          </div>
        ) : (
          /* Voice Call Center Avatar Screen */
          <div className="relative flex-1 flex flex-col items-center justify-center p-6 text-center z-10 space-y-5 my-auto">
            <div className="relative">
              <div className="w-32 h-32 rounded-full overflow-hidden ring-4 ring-[#9102E0]/50 shadow-2xl bg-[#171024]">
                <AvatarImage
                  src={activeCall.caller.image}
                  alt={callerName}
                  fallbackName={callerName}
                  className="w-full h-full object-cover"
                />
              </div>
              {!isMediaConnected && (
                <span className="absolute -inset-3 rounded-full border-2 border-[#BC25FA]/55 animate-ping pointer-events-none" />
              )}
            </div>
            <div>
              <h3 className="text-2xl font-bold text-white mb-1.5">{callerName}</h3>
              <p className="text-sm font-semibold text-[#F1DFFD] tabular-nums">{statusText}</p>
            </div>
          </div>
        )}

        {/* Floating Emoji Reactions */}
        {reactions.length > 0 && (
          <div className="absolute inset-0 pointer-events-none z-30 overflow-hidden">
            {reactions.map((r) => (
              <motion.span
                key={r.id}
                initial={{ opacity: 0, y: 0, scale: 0.6 }}
                animate={{ opacity: [0, 1, 1, 0], y: -240, scale: [0.7, 1.25, 1.05, 0.9] }}
                transition={{ duration: 2.1, ease: "easeOut" }}
                style={{ left: `${r.xPct}%` }}
                className="absolute bottom-28 text-4xl drop-shadow-[0_6px_16px_rgba(0,0,0,0.65)]"
              >
                {r.emoji}
              </motion.span>
            ))}
          </div>
        )}

        {/* Overlaid Top Header Bar (WhatsApp style: Minimize, E2E + Name/Timer + Signal + HD Pill + Controls) */}
        <div
          className={`absolute top-0 inset-x-0 z-20 px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-start justify-between gap-2 transition-[opacity,transform] duration-200 ${
            showChrome ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-3 pointer-events-none"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {isAccepted && (
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                aria-label="Minimize call"
                title="Minimize call"
                className="size-10 rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.16] backdrop-blur-md text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0 px-3 py-1.5 rounded-2xl bg-black/35 border border-white/[0.12] backdrop-blur-md">
              <div className="flex items-center gap-1.5 min-w-0">
                <Lock className="w-3 h-3 text-[#BC25FA] shrink-0" aria-hidden="true" />
                <span className="text-xs sm:text-sm font-bold text-white truncate">
                  {callerName}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-[11px] font-medium text-[#F1DFFD] tabular-nums truncate">
                  {isMediaConnected ? formatDuration(callDuration) : statusText}
                </span>
                {isMediaConnected && signalBarsEl}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAudioBlocked && isAccepted && (
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="h-9 px-2.5 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-lg"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tap for Audio</span>
              </button>
            )}
            {showVideoLayout && (
              <>
                <button
                  type="button"
                  onClick={() => void toggleHdMode()}
                  aria-label={isHdMode ? "Switch to SD Data Saver" : "Switch to HD Quality"}
                  title={isHdMode ? "HD video on (tap for SD data saver)" : "SD mode (tap for HD video)"}
                  className={`h-9 px-2.5 rounded-full border backdrop-blur-md text-[11px] font-bold tracking-wide transition-colors cursor-pointer tabular-nums ${
                    isHdMode
                      ? "bg-[#9102E0]/85 border-[#BC25FA]/60 text-[#FAFAFB]"
                      : "bg-white/[0.12] border-white/[0.18] text-white/85"
                  }`}
                >
                  {qualityBadgeText}
                </button>
                <button
                  type="button"
                  onClick={() => setVideoFit((f) => (f === "cover" ? "contain" : "cover"))}
                  aria-label={videoFit === "cover" ? "Fit full video frame" : "Fill screen with video"}
                  title={videoFit === "cover" ? "Fit full frame (no crop)" : "Fill screen"}
                  className="size-9 flex items-center justify-center rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.16] backdrop-blur-md text-white transition-colors cursor-pointer"
                >
                  <Scan className="w-4 h-4" />
                </button>
                {isAccepted && (
                  <button
                    type="button"
                    onClick={() => setShowReactionPicker((v) => !v)}
                    aria-label="Send reaction"
                    title="Send reaction"
                    className={`sm:hidden size-9 flex items-center justify-center rounded-full border backdrop-blur-md text-white transition-colors cursor-pointer ${
                      showReactionPicker
                        ? "bg-[#9102E0] border-[#BC25FA]/60"
                        : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.16]"
                    }`}
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsFullscreen((f) => !f)}
                  aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                  className="hidden sm:flex size-9 items-center justify-center rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.16] backdrop-blur-md text-white transition-colors cursor-pointer"
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Notification / Error + Retry alert */}
        {errorMessage && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 max-w-[92%] px-3.5 py-2 rounded-xl bg-[#2E0260]/80 border border-[#9102E0]/55 backdrop-blur-md text-[#FAFAFB] text-xs flex items-center gap-2 text-center animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-[#BC25FA] shrink-0" />
            <span className="leading-snug">{errorMessage}</span>
            {isAccepted && !isMediaConnected && (
              <button
                type="button"
                onClick={() => triggerIceRestart("Retrying peer connection...")}
                className="px-2 py-1 rounded-lg bg-[#9102E0] text-[#FAFAFB] font-bold text-[11px] shrink-0 cursor-pointer hover:bg-[#7C02C0]"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {/* Overlaid Bottom Call Controls Dock */}
        <div
          className={`absolute bottom-0 inset-x-0 z-20 px-3 sm:px-6 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/85 via-black/45 to-transparent flex flex-col items-center gap-3 transition-[opacity,transform] duration-200 ${
            showChrome ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
          }`}
        >
          {/* Floating Reaction Picker Tray */}
          {showReactionPicker && !isIncoming && (
            <div className="px-2.5 py-1.5 rounded-full bg-[#171024]/90 border border-white/20 backdrop-blur-xl shadow-2xl flex items-center gap-1 animate-in fade-in zoom-in-95">
              {CALL_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleSendReaction(emoji)}
                  aria-label={`React ${emoji}`}
                  className="size-10 rounded-full hover:bg-white/15 active:scale-125 transition-transform flex items-center justify-center text-xl cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {isIncoming ? (
            <div className="flex items-center justify-center gap-6 sm:gap-10 animate-in fade-in zoom-in-95">
              <button
                type="button"
                disabled={Boolean(acceptingMode)}
                onClick={() => {
                  try {
                    navigator.vibrate?.(12);
                  } catch {}
                  handleDeclineCall();
                }}
                className="flex flex-col items-center gap-1.5 group cursor-pointer disabled:opacity-45 disabled:pointer-events-none transition-opacity"
                title="Decline"
              >
                <div className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/40 group-active:scale-90 transition-transform">
                  <PhoneOff className="w-6 h-6" />
                </div>
                <span className="text-xs font-medium text-[#FAFAFB]">Decline</span>
              </button>

              {isVideoCall && (
                <button
                  type="button"
                  disabled={Boolean(acceptingMode)}
                  onClick={() => void handleAcceptIncomingCall(true)}
                  className="flex flex-col items-center gap-1.5 group cursor-pointer disabled:pointer-events-none transition-opacity"
                  title="Answer with Audio Only"
                >
                  <div
                    className={`w-14 h-14 rounded-full border backdrop-blur-md text-white flex items-center justify-center shadow-lg group-active:scale-90 transition-all ${
                      acceptingMode === "audio"
                        ? "bg-[#9102E0] border-[#BC25FA] scale-95 ring-4 ring-[#BC25FA]/40"
                        : acceptingMode
                        ? "bg-white/10 border-white/15 opacity-45"
                        : "bg-white/15 hover:bg-white/25 border-white/25"
                    }`}
                  >
                    {acceptingMode === "audio" ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <Mic className="w-6 h-6" />
                    )}
                  </div>
                  <span className="text-xs font-medium text-[#F1DFFD]">
                    {acceptingMode === "audio" ? "Picking up..." : "Audio only"}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={Boolean(acceptingMode)}
                onClick={() => void handleAcceptIncomingCall(false)}
                className="flex flex-col items-center gap-1.5 group cursor-pointer disabled:pointer-events-none transition-opacity"
                title={acceptingMode === "video" ? "Connecting..." : "Accept"}
              >
                <div className="relative flex items-center justify-center">
                  {acceptingMode === "video" && (
                    <span className="absolute -inset-2 rounded-full border-2 border-[#BC25FA]/80 animate-ping pointer-events-none" />
                  )}
                  <div
                    className={`w-16 h-16 rounded-full text-[#FAFAFB] flex items-center justify-center shadow-xl group-active:scale-90 transition-all ${
                      acceptingMode === "video"
                        ? "bg-[#7C02C0] scale-95 ring-4 ring-[#BC25FA]/50 shadow-[#9102E0]/70"
                        : acceptingMode
                        ? "bg-[#9102E0]/45 shadow-none"
                        : "bg-[#9102E0] hover:bg-[#7C02C0] shadow-[#9102E0]/50 animate-bounce"
                    }`}
                  >
                    {acceptingMode === "video" ? (
                      <Loader2 className="w-7 h-7 animate-spin" />
                    ) : isVideoCall ? (
                      <Video className="w-7 h-7" />
                    ) : (
                      <Phone className="w-7 h-7" />
                    )}
                  </div>
                </div>
                <span className="text-xs font-bold text-[#F1DFFD]">
                  {acceptingMode === "video" ? "Connecting..." : "Accept"}
                </span>
              </button>
            </div>
          ) : (
            <div className="px-2.5 sm:px-3 py-2 rounded-full bg-[#0E0916]/65 border border-white/[0.18] backdrop-blur-2xl shadow-[0_14px_38px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.2)] flex items-center flex-nowrap gap-2 sm:gap-3 justify-center">
              {/* Speaker */}
              <button
                type="button"
                onClick={toggleSpeaker}
                aria-label={isSpeakerMuted ? "Unmute Speaker" : "Mute Speaker"}
                className={`size-12 sm:size-[52px] rounded-full border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  isSpeakerMuted
                    ? "bg-rose-600 border-rose-400/50 text-white"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isSpeakerMuted ? "Unmute Speaker" : "Mute Speaker"}
              >
                {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              {/* Toggle Camera */}
              <button
                type="button"
                onClick={toggleCamera}
                aria-label={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
                className={`size-12 sm:size-[52px] rounded-full border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  isVideoOff
                    ? "bg-rose-600 border-rose-400/50 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
              >
                {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>

              {/* Mute Mic */}
              <button
                type="button"
                onClick={toggleMicrophone}
                aria-label={isMuted ? "Unmute Microphone" : "Mute Microphone"}
                className={`size-12 sm:size-[52px] rounded-full border flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                  isMuted
                    ? "bg-rose-600 border-rose-400/50 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {/* Flip Camera */}
              {showVideoLayout && (
                <button
                  type="button"
                  onClick={flipCamera}
                  aria-label="Flip Camera"
                  className="size-12 sm:size-[52px] rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.14] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                  title="Flip Camera"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              )}

              {/* Reactions (Desktop dock) */}
              {showVideoLayout && isAccepted && (
                <button
                  type="button"
                  onClick={() => setShowReactionPicker((v) => !v)}
                  aria-label="Send reaction"
                  className={`hidden sm:flex size-[52px] rounded-full border items-center justify-center transition-colors shrink-0 cursor-pointer ${
                    showReactionPicker
                      ? "bg-[#9102E0] border-[#BC25FA]/50 text-[#FAFAFB]"
                      : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                  }`}
                  title="Send reaction"
                >
                  <Smile className="w-5 h-5" />
                </button>
              )}

              {/* Screen Share (Desktop) */}
              {showVideoLayout &&
                typeof navigator !== "undefined" &&
                navigator.mediaDevices &&
                "getDisplayMedia" in navigator.mediaDevices && (
                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    aria-label={isScreenSharing ? "Stop Sharing" : "Share Screen"}
                    className={`hidden sm:flex size-[52px] rounded-full border items-center justify-center transition-colors shrink-0 cursor-pointer ${
                      isScreenSharing
                        ? "bg-[#9102E0] border-[#BC25FA]/50 text-[#FAFAFB] shadow-lg shadow-[#9102E0]/30"
                        : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                    }`}
                    title={isScreenSharing ? "Stop Sharing" : "Share Screen"}
                  >
                    <ScreenShare className="w-5 h-5" />
                  </button>
                )}

              {/* End Call */}
              <button
                type="button"
                onClick={handleEndCall}
                aria-label="End Call"
                className="size-12 sm:size-[52px] rounded-full bg-rose-600 hover:bg-rose-500 border border-rose-400/50 text-white shadow-xl shadow-rose-600/45 flex items-center justify-center active:scale-95 transition-transform shrink-0 cursor-pointer"
                title="End Call"
              >
                <PhoneOff className="w-5 h-5 sm:w-6 sm:h-6" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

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
  captureVideoFrameJpeg,
  downsampleFloat32ToInt16,
  int16BytesToFloat32,
  normalizeBinaryPayload,
  TARGET_RELAY_SAMPLE_RATE,
} from "@/lib/callRelay";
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
} from "lucide-react";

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

  // Streams in state to guarantee DOM re-render and srcObject binding
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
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

    // 2. Video JPEG relay loop (~6.6 fps adaptive low-latency frames)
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
        const jpegBuffer = await captureVideoFrameJpeg(videoEl, canvas, 320, 0.55);
        if (jpegBuffer) {
          sendCallMediaRelay(peerId, "video", jpegBuffer);
        }
      } finally {
        encoding = false;
      }
    }, 150);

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

  // Attach local stream cleanly without unnecessary resets
  useEffect(() => {
    const videoEl = localVideoRef.current;
    if (videoEl && localStream) {
      if (videoEl.srcObject !== localStream) {
        videoEl.srcObject = localStream;
      }
      videoEl.play().catch(() => {});
    }
  }, [localStream, showVideoLayout, isAccepted, isVideoOff]);

  // Attach remote stream to remote video element (isolated from speaker mute state!)
  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (videoEl && remoteStream) {
      if (videoEl.srcObject !== remoteStream) {
        videoEl.srcObject = remoteStream;
      }
      videoEl.play().catch(() => {});
    }
  }, [remoteStream, isAccepted, showVideoLayout]);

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
            video: wantVideo
              ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }
              : false,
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

  // RECIPIENT: Accept Incoming Call (uses pre-received Offer if ready -> connects immediately)
  const handleAcceptIncomingCall = async () => {
    const current = useChatStore.getState().activeCall || activeCallRef.current;
    if (!current) return;
    callSounds.stop();

    signalChainRef.current = signalChainRef.current.then(async () => {
      try {
        const wantVideo = current.callType === "video";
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
      } catch (err: any) {
        console.error("Error accepting call:", err);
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
  const handleAcceptRef = useRef<() => Promise<void>>(handleAcceptIncomingCall);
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
          acceptCall(peerId, answer);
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

    const handleCallEnded = () => {
      const current = activeCallRef.current || useChatStore.getState().activeCall;
      logCallerCallOutcome(
        current?.status === "connected" || callDurationRef.current > 0 ? "ended" : "missed",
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
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode },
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
          video: { facingMode: { exact: nextMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter((d) => d.kind === "videoinput");
        const otherDevice = videoDevices.find((d) => d.deviceId && d.deviceId !== oldDeviceId);
        if (otherDevice) {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: otherDevice.deviceId } },
          });
        } else {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: nextMode },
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

  // Screen Sharing
  const toggleScreenShare = async () => {
    if (!pcRef.current || !localStreamRef.current) return;

    if (isScreenSharing) {
      try {
        const cameraStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
        });
        const camTrack = cameraStream.getVideoTracks()[0];
        const sender = findVideoSender(pcRef.current);
        if (sender && camTrack) {
          await sender.replaceTrack(camTrack);
        }
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.stop();
          localStreamRef.current?.removeTrack(t);
        });
        if (camTrack) localStreamRef.current.addTrack(camTrack);
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
        setIsScreenSharing(false);
      } catch {}
    } else {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = screenStream.getVideoTracks()[0];
        const sender = findVideoSender(pcRef.current);
        if (sender && screenTrack) {
          await sender.replaceTrack(screenTrack);
        }

        screenTrack.onended = () => {
          toggleScreenShare();
        };

        setLocalStream(screenStream);
        setIsScreenSharing(true);
      } catch (e) {
        console.warn("Screen share cancelled:", e);
      }
    }
  };

  // Toggle Speaker Audio Mute
  const toggleSpeaker = () => {
    const nextMuted = !isSpeakerMuted;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = nextMuted;
      remoteAudioRef.current.volume = nextMuted ? 0 : 1;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = true;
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

  return createPortal(
    <div
      ref={modalContainerRef}
      className={`fixed inset-0 z-[99999] flex items-center justify-center bg-black/85 backdrop-blur-md transition-opacity duration-200 animate-in fade-in ${
        isFullscreen ? "p-0" : "p-2.5 sm:p-6"
      }`}
    >
      {/* Remote audio element for real-time voice */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <div
        className={`relative w-full ${
          isFullscreen
            ? "h-full rounded-none"
            : showVideoLayout
            ? "max-w-4xl h-[92dvh] sm:h-[88dvh] max-h-[760px] rounded-[30px]"
            : "max-w-sm rounded-[30px]"
        } bg-[#0E0916]/88 backdrop-blur-2xl border border-white/[0.14] shadow-[0_32px_90px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col items-center justify-between overflow-hidden animate-in zoom-in-95`}
      >
        {/* Subtle Ambient Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-72 bg-[#9102E0]/16 rounded-full blur-3xl pointer-events-none" />

        {/* Top Header Bar */}
        <div className="w-full px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between z-20 bg-gradient-to-b from-black/55 to-transparent">
          <div className="flex items-center gap-2 min-w-0 px-3 py-1.5 rounded-full bg-white/[0.08] border border-white/[0.14] backdrop-blur-md">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isMediaConnected
                  ? "bg-[#BC25FA] animate-pulse"
                  : isAccepted
                  ? "bg-[#9102E0] animate-pulse"
                  : "bg-[#BC25FA] animate-ping"
              }`}
            />
            <span className="text-xs font-semibold text-white/95 uppercase tracking-wider truncate tabular-nums">
              {isMediaConnected
                ? `${showVideoLayout ? "Video" : "Voice"} • ${formatDuration(callDuration)}${
                    isRelayFallback && !isP2PConnected ? " (Relay)" : ""
                  }`
                : showVideoLayout
                ? "Video Call"
                : "Voice Call"}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAudioBlocked && isAccepted && (
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="px-2.5 py-1.5 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-[11px] font-bold flex items-center gap-1 cursor-pointer shadow-lg"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Tap for Audio</span>
              </button>
            )}
            {showVideoLayout && (
              <button
                type="button"
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.18] backdrop-blur-md text-white transition-colors cursor-pointer"
                title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {/* Notification / Error + Retry alert */}
        {errorMessage && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 max-w-[92%] px-3.5 py-2 rounded-xl bg-[#2E0260]/65 border border-[#9102E0]/50 text-[#FAFAFB] text-xs flex items-center gap-2 text-center animate-in fade-in">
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

        {/* Center Content */}
        {showVideoLayout ? (
          <div
            ref={videoAreaRef}
            className="relative flex-1 min-h-0 w-full h-full flex items-center justify-center overflow-hidden bg-slate-950"
          >
            {/* Remote Video Stream (Native WebRTC P2P / TURN) */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={() => {
                setHasRemoteVideo(true);
                remoteVideoRef.current?.play().catch(() => {});
              }}
              onCanPlay={() => {
                remoteVideoRef.current?.play().catch(() => {});
              }}
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                hasRemoteVideo && isP2PConnected ? "opacity-100" : "opacity-0 absolute"
              }`}
            />

            {/* Fallback Relayed Video Stream (when NAT/firewall blocks direct WebRTC UDP) */}
            {!isP2PConnected && isRelayFallback && relayRemoteVideoUrl && (
              <img
                src={relayRemoteVideoUrl}
                alt={activeCall.caller.name || "Remote video"}
                className="w-full h-full object-cover"
              />
            )}

            {/* Connecting / Remote Camera Off Overlay */}
            {(!isMediaConnected || (!hasRemoteVideo && !(isRelayFallback && relayRemoteVideoUrl))) && (
              <div className="flex flex-col items-center justify-center p-6 text-center z-10 space-y-4">
                <div className="relative">
                  <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-[#9102E0]/45 shadow-2xl bg-[#171024]">
                    <AvatarImage
                      src={activeCall.caller.image}
                      alt={activeCall.caller.name || "User"}
                      fallbackName={activeCall.caller.name || activeCall.caller.username || "User"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {!isMediaConnected && (
                    <span className="absolute -inset-2 rounded-full border-2 border-[#BC25FA]/55 animate-ping pointer-events-none" />
                  )}
                </div>

                <div>
                  <h3 className="text-lg sm:text-2xl font-bold text-white mb-1">
                    {activeCall.caller.name || activeCall.caller.username || "Contact"}
                  </h3>
                  <p className="text-sm font-medium text-[#BC25FA] tabular-nums">{statusText}</p>
                </div>
              </div>
            )}

            {/* Draggable Local Camera Floating PiP */}
            <motion.div
              drag
              dragConstraints={videoAreaRef}
              dragElastic={0.08}
              dragMomentum={false}
              whileDrag={{ scale: 1.05 }}
              className={`absolute bottom-4 right-3 sm:bottom-6 sm:right-6 w-28 h-40 sm:w-40 sm:h-56 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-black z-30 cursor-grab active:cursor-grabbing touch-none transition-opacity ${
                isVideoOff || !localHasActiveVideo ? "opacity-0 pointer-events-none" : "opacity-100"
              }`}
              title="Drag to move camera view"
            >
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover pointer-events-none ${
                  facingMode === "user" && !isScreenSharing ? "scale-x-[-1]" : ""
                }`}
              />
            </motion.div>
          </div>
        ) : (
          /* Voice Call Center Avatar Screen */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center z-10 space-y-5 my-auto">
            <div className="relative">
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-[#9102E0]/45 shadow-2xl bg-[#171024]">
                <AvatarImage
                  src={activeCall.caller.image}
                  alt={activeCall.caller.name || "User"}
                  fallbackName={activeCall.caller.name || activeCall.caller.username || "User"}
                  className="w-full h-full object-cover"
                />
              </div>

              {!isMediaConnected && (
                <span className="absolute -inset-3 rounded-full border-2 border-[#BC25FA]/55 animate-ping pointer-events-none" />
              )}
            </div>

            <div>
              <h3 className="text-xl sm:text-2xl font-bold text-white mb-1.5">
                {activeCall.caller.name || activeCall.caller.username || "Contact"}
              </h3>
              <p className="text-sm font-semibold text-[#BC25FA] tabular-nums">{statusText}</p>
            </div>
          </div>
        )}

        {/* Bottom Call Controls Toolbar */}
        <div className="w-full px-4 sm:px-6 py-4 sm:py-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-2.5 sm:gap-5 z-20 bg-gradient-to-t from-black/80 to-transparent shrink-0">
          {isIncoming ? (
            <div className="flex items-center gap-8 animate-in fade-in zoom-in-95">
              <button
                type="button"
                onClick={handleDeclineCall}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
                title="Decline"
              >
                <div className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/40 group-active:scale-95 transition-transform">
                  <PhoneOff className="w-6 h-6" />
                </div>
                <span className="text-xs font-medium text-slate-300">Decline</span>
              </button>

              <button
                type="button"
                onClick={handleAcceptIncomingCall}
                className="flex flex-col items-center gap-1.5 group cursor-pointer"
                title="Accept"
              >
                <div className="w-16 h-16 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] flex items-center justify-center shadow-xl shadow-[#9102E0]/45 group-active:scale-95 transition-transform animate-bounce">
                  <Phone className="w-7 h-7" />
                </div>
                <span className="text-xs font-bold text-[#BC25FA]">Accept</span>
              </button>
            </div>
          ) : (
            <div className="px-2.5 py-2 rounded-full bg-white/[0.1] border border-white/[0.18] backdrop-blur-xl shadow-[0_14px_38px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] flex items-center gap-2 sm:gap-3 flex-wrap justify-center">
              {/* Mute Mic */}
              <button
                type="button"
                onClick={toggleMicrophone}
                className={`p-3 sm:p-3.5 rounded-full border transition-colors cursor-pointer ${
                  isMuted
                    ? "bg-rose-600 border-rose-400/50 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {/* Toggle Camera */}
              <button
                type="button"
                onClick={toggleCamera}
                className={`p-3 sm:p-3.5 rounded-full border transition-colors cursor-pointer ${
                  isVideoOff
                    ? "bg-rose-600 border-rose-400/50 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
              >
                {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>

              {/* Flip Camera */}
              {showVideoLayout && (
                <button
                  type="button"
                  onClick={flipCamera}
                  className="p-3 sm:p-3.5 rounded-full bg-white/[0.12] hover:bg-white/[0.22] border border-white/[0.14] text-white transition-colors cursor-pointer"
                  title="Flip Camera"
                >
                  <RefreshCw className="w-5 h-5" />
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
                    className={`hidden sm:flex p-3.5 rounded-full border transition-colors cursor-pointer ${
                      isScreenSharing
                        ? "bg-[#9102E0] border-[#BC25FA]/50 text-[#FAFAFB] shadow-lg shadow-[#9102E0]/30"
                        : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                    }`}
                    title={isScreenSharing ? "Stop Sharing" : "Share Screen"}
                  >
                    <ScreenShare className="w-5 h-5" />
                  </button>
                )}

              {/* Speaker Mute Toggle */}
              <button
                type="button"
                onClick={toggleSpeaker}
                className={`p-3 sm:p-3.5 rounded-full border transition-colors cursor-pointer ${
                  isSpeakerMuted
                    ? "bg-rose-600 border-rose-400/50 text-white"
                    : "bg-white/[0.12] hover:bg-white/[0.22] border-white/[0.14] text-white"
                }`}
                title={isSpeakerMuted ? "Unmute Speaker" : "Mute Speaker"}
              >
                {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              {/* End Call */}
              <button
                type="button"
                onClick={handleEndCall}
                className="p-3 sm:p-3.5 rounded-full bg-rose-600 hover:bg-rose-500 border border-rose-400/50 text-white shadow-xl shadow-rose-600/40 active:scale-95 transition-transform cursor-pointer ml-1"
                title="End Call"
              >
                <PhoneOff className="w-6 h-6" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

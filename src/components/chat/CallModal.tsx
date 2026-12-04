"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { useChatStore } from "@/store/useChatStore";
import { useSocket } from "@/hooks/useSocket";
import { callSounds } from "@/lib/callSounds";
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

function getIceConfiguration(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun4.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ];

  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL;
  if (turnUrl) {
    iceServers.push({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
    });
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
    bundlePolicy: "max-bundle",
  };
}

export function CallModal() {
  const { activeCall, setActiveCall } = useChatStore();
  const { acceptCall, rejectCall, endCall, sendCallSignal } = useSocket();

  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isAudioBlocked, setIsAudioBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [iceStatus, setIceStatus] = useState<"idle" | "connecting" | "connected" | "reconnecting" | "failed">("idle");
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
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const queuedCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const hasStartedMediaRef = useRef(false);
  const hasCreatedOfferRef = useRef(false);
  const signalChainRef = useRef<Promise<void>>(Promise.resolve());
  const activeCallRef = useRef(activeCall);
  activeCallRef.current = activeCall;

  const isIncoming = activeCall?.status === "incoming";
  const isConnected = activeCall?.status === "connected";
  const isOutgoing = activeCall?.status === "outgoing";
  const isVideoCall = activeCall?.callType === "video";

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
    remoteStreamRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setHasRemoteVideo(false);
    setIsMuted(false);
    setIsVideoOff(false);
    setIsSpeakerMuted(false);
    setIsAudioBlocked(false);
    setIsScreenSharing(false);
    setIceStatus("idle");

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
    queuedCandidatesRef.current = [];
    hasStartedMediaRef.current = false;
    hasCreatedOfferRef.current = false;
    signalChainRef.current = Promise.resolve();
  }, []);

  // Duration timer
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isConnected) {
      interval = setInterval(() => {
        setCallDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setCallDuration(0);
    }
    return () => clearInterval(interval);
  }, [isConnected]);

  // Audio ringtones + Outgoing 45s ring timeout
  useEffect(() => {
    if (!activeCall) {
      cleanupMediaAndPeer();
      return;
    }

    if (activeCall.status === "outgoing") {
      callSounds.startOutgoingRinging();
      const timeoutId = setTimeout(() => {
        if (activeCallRef.current?.status === "outgoing") {
          setErrorMessage("No answer");
          callSounds.playEndTone();
          endCall(activeCallRef.current.caller.id, activeCallRef.current.conversationId);
          setTimeout(() => {
            cleanupMediaAndPeer();
            setActiveCall(null);
          }, 1200);
        }
      }, 45000);
      return () => {
        clearTimeout(timeoutId);
        callSounds.stop();
      };
    }

    if (activeCall.status === "incoming") {
      callSounds.startIncomingRingtone();
    } else if (activeCall.status === "connected") {
      callSounds.playConnectedTone();
    }

    return () => {
      callSounds.stop();
    };
  }, [activeCall?.status, cleanupMediaAndPeer, endCall, setActiveCall]);

  // Attach local stream whenever video view mounts or camera state changes
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      localVideoRef.current.play().catch(() => {});
    }
  }, [localStream, isVideoCall, isConnected, isVideoOff]);

  // Attach remote stream to video and audio elements + guard autoplay block
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
      remoteAudioRef.current.muted = isSpeakerMuted;
      remoteAudioRef.current.volume = isSpeakerMuted ? 0 : 1;
      remoteAudioRef.current
        .play()
        .then(() => setIsAudioBlocked(false))
        .catch(() => setIsAudioBlocked(true));
    }
  }, [remoteStream, isConnected, isVideoCall, isSpeakerMuted]);

  const handleUnlockAudio = () => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = isSpeakerMuted;
      remoteAudioRef.current.volume = isSpeakerMuted ? 0 : 1;
      remoteAudioRef.current
        .play()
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

  // Initialize local media stream gracefully (with audio-only and receive-only fallbacks)
  const acquireLocalMedia = useCallback(async (wantVideo: boolean): Promise<MediaStream | null> => {
    if (localStreamRef.current) return localStreamRef.current;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setErrorMessage("Camera & microphone require HTTPS on mobile — joined in listen/view-only mode.");
      return null;
    }

    try {
      setErrorMessage(null);
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: wantVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false,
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
    } catch (err: any) {
      console.warn("Microphone / Camera unavailable:", err);
      setIsMuted(true);
      if (wantVideo) setIsVideoOff(true);
      setErrorMessage("Mic/camera blocked or missing — joined in listen/view-only mode.");
      return null;
    }
  }, []);

  // For Outgoing caller: Acquire camera/mic preview immediately on mount
  useEffect(() => {
    if (!activeCall || activeCall.status !== "outgoing" || hasStartedMediaRef.current) return;
    hasStartedMediaRef.current = true;
    acquireLocalMedia(isVideoCall);
  }, [activeCall, isVideoCall, acquireLocalMedia]);

  // Helper to find active video sender safely across all browsers
  const findVideoSender = (pc: RTCPeerConnection): RTCRtpSender | undefined => {
    const byTrack = pc.getSenders().find((s) => s.track?.kind === "video");
    if (byTrack) return byTrack;
    return pc
      .getTransceivers()
      .find((t) => t.sender && (t.receiver?.track?.kind === "video" || t.sender?.track?.kind === "video"))
      ?.sender;
  };

  // Helper to create or get peer connection
  const getOrCreatePeerConnection = useCallback(
    (targetUserId: string, localMedia: MediaStream | null, wantVideo: boolean) => {
      if (pcRef.current) return pcRef.current;

      const pc = new RTCPeerConnection(getIceConfiguration());
      pcRef.current = pc;
      setIceStatus("connecting");

      if (localMedia && localMedia.getTracks().length > 0) {
        localMedia.getTracks().forEach((track) => {
          pc.addTrack(track, localMedia);
        });
        if (wantVideo && localMedia.getVideoTracks().length === 0) {
          pc.addTransceiver("video", { direction: "recvonly" });
        }
      } else {
        // Ensure SDP still negotiates receive tracks even if this peer has no mic/camera
        pc.addTransceiver("audio", { direction: "recvonly" });
        if (wantVideo) {
          pc.addTransceiver("video", { direction: "recvonly" });
        }
      }

      // Accumulate incoming remote tracks reliably into one MediaStream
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

      // ICE candidates
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendCallSignal(targetUserId, {
            type: "candidate",
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === "connected" || state === "completed") {
          setIceStatus("connected");
          setErrorMessage((prev) =>
            prev === "Connection lost. Reconnecting..." ? null : prev
          );
        } else if (state === "checking") {
          setIceStatus("connecting");
        } else if (state === "disconnected") {
          setIceStatus("reconnecting");
          setErrorMessage("Connection unstable. Reconnecting...");
        } else if (state === "failed") {
          setIceStatus("failed");
          try {
            pc.restartIce();
          } catch {}
        }
      };

      return pc;
    },
    [sendCallSignal]
  );

  // Recipient Accepts Incoming Call
  const handleAcceptIncomingCall = async () => {
    if (!activeCall) return;
    callSounds.stop();

    try {
      await acquireLocalMedia(isVideoCall);
      acceptCall(activeCall.caller.id);
      setActiveCall({ ...activeCall, status: "connected" });
    } catch (err: any) {
      console.error("Error accepting call:", err);
      setErrorMessage(err.message || "Failed to establish connection");
      callSounds.playEndTone();
      setTimeout(() => {
        cleanupMediaAndPeer();
        setActiveCall(null);
      }, 2200);
    }
  };

  // Listen to WebRTC signaling events (serialized to prevent SDP offer/answer race)
  useEffect(() => {
    // 1. Caller receives "call_accepted" from Recipient
    const handleCallAccepted = () => {
      signalChainRef.current = signalChainRef.current.then(async () => {
        callSounds.stop();
        const currentCall = activeCallRef.current;
        if (!currentCall || hasCreatedOfferRef.current) return;
        hasCreatedOfferRef.current = true;

        try {
          const wantVideo = currentCall.callType === "video";
          const stream = await acquireLocalMedia(wantVideo);
          const pc = getOrCreatePeerConnection(currentCall.caller.id, stream, wantVideo);

          if (pc.signalingState !== "stable") return;
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);

          sendCallSignal(currentCall.caller.id, {
            type: "offer",
            offer,
          });

          setActiveCall({ ...currentCall, status: "connected" });
        } catch (err) {
          hasCreatedOfferRef.current = false;
          console.error("Error creating WebRTC offer on call_accepted:", err);
          setErrorMessage("Failed to establish WebRTC connection.");
        }
      });
    };

    // 2. Both peers handle incoming WebRTC signals (offer, answer, candidate)
    const handleCallSignal = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { signal, from } = customEvent.detail || {};
      if (!signal) return;

      signalChainRef.current = signalChainRef.current.then(async () => {
        const currentCall = activeCallRef.current;
        if (!currentCall) return;

        try {
          const wantVideo = currentCall.callType === "video";
          const peerId = from || currentCall.caller.id;

          if (signal.type === "offer" && signal.offer) {
            const stream = await acquireLocalMedia(wantVideo);
            const pc = getOrCreatePeerConnection(peerId, stream, wantVideo);

            // Handle glare safely if both sides somehow sent an offer
            if (pc.signalingState !== "stable") {
              await pc.setLocalDescription({ type: "rollback" });
            }

            await pc.setRemoteDescription(new RTCSessionDescription(signal.offer));
            await flushQueuedCandidates(pc);

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            sendCallSignal(peerId, {
              type: "answer",
              answer,
            });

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
      callSounds.playEndTone();
      cleanupMediaAndPeer();
      setActiveCall(null);
    };

    const handleCallRejected = () => {
      callSounds.playEndTone();
      setErrorMessage("Call declined");
      setTimeout(() => {
        cleanupMediaAndPeer();
        setActiveCall(null);
      }, 1500);
    };

    const handleCallUnavailable = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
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
    getOrCreatePeerConnection,
    flushQueuedCandidates,
    sendCallSignal,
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

  // Toggle Camera (works in both Voice and Video calls)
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

    // Started without camera: request camera now & attach/renegotiate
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
        if (activeCall) {
          sendCallSignal(activeCall.caller.id, { type: "offer", offer });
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
    : isConnected
    ? iceStatus === "reconnecting"
      ? "Reconnecting..."
      : `Connected • ${formatDuration(callDuration)}`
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
            : isVideoCall
            ? "max-w-4xl h-[92dvh] sm:h-[88dvh] max-h-[760px] rounded-3xl"
            : "max-w-sm rounded-3xl"
        } bg-[#111b21] dark:bg-[#0b141a] border border-slate-800 shadow-2xl flex flex-col items-center justify-between overflow-hidden animate-in zoom-in-95`}
      >
        {/* Subtle Ambient Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-72 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Top Header Bar */}
        <div className="w-full px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between z-20 bg-gradient-to-b from-black/60 to-transparent">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isConnected && iceStatus === "connected"
                  ? "bg-emerald-500 animate-pulse"
                  : isConnected
                  ? "bg-emerald-400"
                  : "bg-amber-400 animate-ping"
              }`}
            />
            <span className="text-xs font-semibold text-white/90 uppercase tracking-wider truncate">
              {isVideoCall ? "Video Call" : "Voice Call"}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAudioBlocked && isConnected && (
              <button
                type="button"
                onClick={handleUnlockAudio}
                className="px-2.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Tap for Audio</span>
              </button>
            )}
            {isVideoCall && (
              <button
                type="button"
                onClick={() => setIsFullscreen(!isFullscreen)}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {/* Notification / Error alert */}
        {errorMessage && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-30 max-w-[90%] px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2 text-center animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="leading-snug">{errorMessage}</span>
          </div>
        )}

        {/* Center Content: Video Streams or Avatar Calling Card */}
        {isVideoCall ? (
          <div
            ref={videoAreaRef}
            className="relative flex-1 w-full h-full flex items-center justify-center overflow-hidden bg-slate-950"
          >
            {/* Remote Video Stream */}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              muted
              onLoadedMetadata={() => setHasRemoteVideo(true)}
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                hasRemoteVideo ? "opacity-100" : "opacity-0 absolute"
              }`}
            />

            {/* Connecting / Remote Camera Off Overlay */}
            {(!hasRemoteVideo || !isConnected) && (
              <div className="flex flex-col items-center justify-center p-6 text-center z-10 space-y-4">
                <div className="relative">
                  <div className="w-24 h-24 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-emerald-500/40 shadow-2xl bg-slate-800">
                    <img
                      src={
                        activeCall.caller.image ||
                        `https://api.dicebear.com/7.x/initials/svg?seed=${activeCall.caller.name || "User"}`
                      }
                      alt={activeCall.caller.name || "User"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {!isConnected && (
                    <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/50 animate-ping pointer-events-none" />
                  )}
                </div>

                <div>
                  <h3 className="text-lg sm:text-2xl font-bold text-white mb-1">
                    {activeCall.caller.name || activeCall.caller.username || "Contact"}
                  </h3>
                  <p className="text-sm font-medium text-emerald-400 tabular-nums">{statusText}</p>
                </div>
              </div>
            )}

            {/* Draggable Local Camera Floating PiP (kept mounted so mobile browsers never drop feed) */}
            <motion.div
              drag
              dragConstraints={videoAreaRef}
              dragElastic={0.08}
              dragMomentum={false}
              whileDrag={{ scale: 1.05 }}
              className={`absolute bottom-24 right-3 sm:bottom-28 sm:right-6 w-28 h-40 sm:w-40 sm:h-56 rounded-2xl overflow-hidden border-2 border-white/30 shadow-2xl bg-black z-30 cursor-grab active:cursor-grabbing touch-none transition-opacity ${
                isVideoOff ? "opacity-0 pointer-events-none" : "opacity-100"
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
              <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-4 ring-emerald-500/40 shadow-2xl bg-slate-800">
                <img
                  src={
                    activeCall.caller.image ||
                    `https://api.dicebear.com/7.x/initials/svg?seed=${activeCall.caller.name || "User"}`
                  }
                  alt={activeCall.caller.name || "User"}
                  className="w-full h-full object-cover"
                />
              </div>

              {!isConnected && (
                <span className="absolute -inset-3 rounded-full border-2 border-emerald-500/60 animate-ping pointer-events-none" />
              )}
            </div>

            <div>
              <h3 className="text-xl sm:text-2xl font-bold text-white mb-1.5">
                {activeCall.caller.name || activeCall.caller.username || "Contact"}
              </h3>
              <p className="text-sm font-semibold text-emerald-400 tabular-nums">{statusText}</p>
            </div>
          </div>
        )}

        {/* Bottom Call Controls Toolbar */}
        <div className="w-full px-4 sm:px-6 py-4 sm:py-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex items-center justify-center gap-2.5 sm:gap-5 z-20 bg-gradient-to-t from-black/80 to-transparent">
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
                <div className="w-16 h-16 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-xl shadow-emerald-600/50 group-active:scale-95 transition-transform animate-bounce">
                  <Phone className="w-7 h-7" />
                </div>
                <span className="text-xs font-bold text-emerald-400">Accept</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-4 flex-wrap justify-center">
              {/* Mute Mic */}
              <button
                type="button"
                onClick={toggleMicrophone}
                className={`p-3 sm:p-4 rounded-full transition-colors cursor-pointer ${
                  isMuted
                    ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/10 hover:bg-white/20 text-white"
                }`}
                title={isMuted ? "Unmute Microphone" : "Mute Microphone"}
              >
                {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              </button>

              {/* Toggle Camera */}
              <button
                type="button"
                onClick={toggleCamera}
                className={`p-3 sm:p-4 rounded-full transition-colors cursor-pointer ${
                  isVideoOff
                    ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30"
                    : "bg-white/10 hover:bg-white/20 text-white"
                }`}
                title={isVideoOff ? "Turn Camera On" : "Turn Camera Off"}
              >
                {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              </button>

              {/* Flip Camera */}
              {isVideoCall && (
                <button
                  type="button"
                  onClick={flipCamera}
                  className="p-3 sm:p-4 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
                  title="Flip Camera"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
              )}

              {/* Screen Share (Desktop) */}
              {isVideoCall &&
                typeof navigator !== "undefined" &&
                navigator.mediaDevices &&
                "getDisplayMedia" in navigator.mediaDevices && (
                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    className={`hidden sm:flex p-3.5 sm:p-4 rounded-full transition-colors cursor-pointer ${
                      isScreenSharing
                        ? "bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
                        : "bg-white/10 hover:bg-white/20 text-white"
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
                className={`p-3 sm:p-4 rounded-full transition-colors cursor-pointer ${
                  isSpeakerMuted
                    ? "bg-rose-600 text-white"
                    : "bg-white/10 hover:bg-white/20 text-white"
                }`}
                title={isSpeakerMuted ? "Unmute Speaker" : "Mute Speaker"}
              >
                {isSpeakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
              </button>

              {/* End Call */}
              <button
                type="button"
                onClick={handleEndCall}
                className="p-3 sm:p-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-xl shadow-rose-600/40 active:scale-95 transition-transform cursor-pointer ml-1"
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

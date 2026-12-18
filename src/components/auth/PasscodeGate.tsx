"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { Lock, ShieldAlert, Eye, EyeOff, Delete, LogOut, ArrowRight, ArrowLeft, Mail } from "lucide-react";
import { ChatLayout } from "@/components/chat/ChatLayout";
import { useBackHandler } from "@/hooks/useBackHandler";
import { BACK_PRIORITY } from "@/lib/backNavigation";
import { PASSCODE_UNLOCK_PREFIX, fastLogout } from "@/lib/logout";
import {
  saveOfflinePinVerifier,
  verifyOfflinePin,
} from "@/lib/offlinePin";
import { warmOfflineAppShell } from "@/lib/notifications";
import { AdaptiveGlassButton, AdaptiveGlassCard } from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import { UserSummary } from "@/types";

interface PasscodeGateProps {
  initialUser: UserSummary;
  hasPasscode: boolean;
}

type GateStatus = "checking" | "setup" | "locked" | "reset" | "unlocked";

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "DEL"] as const;

export function PasscodeGate({ initialUser, hasPasscode }: PasscodeGateProps) {
  const unlockStorageKey = `${PASSCODE_UNLOCK_PREFIX}${initialUser.id}`;

  const [status, setStatus] = useState<GateStatus>(() =>
    hasPasscode ? "checking" : "setup"
  );
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [resetOtp, setResetOtp] = useState("");
  const [resetStep, setResetStep] = useState<"send" | "verify">("send");
  const [resetNotice, setResetNotice] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showDigits, setShowDigits] = useState(false);
  const [error, setError] = useState("");
  const [errorSeq, setErrorSeq] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    const onOnline = () => {
      setIsOffline(false);
      void warmOfflineAppShell();
    };
    const onOffline = () => setIsOffline(true);
    if (navigator.onLine) {
      void warmOfflineAppShell();
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (!hasPasscode) {
      setStatus("setup");
      return;
    }

    try {
      sessionStorage.removeItem(unlockStorageKey);
      sessionStorage.removeItem("chatsphere_pin_just_signed_up");
      sessionStorage.removeItem("chatsphere_pin_just_signed_up_pin");
    } catch {}
    setStatus("locked");
  }, [hasPasscode, unlockStorageKey]);

  const markUnlocked = useCallback(() => setStatus("unlocked"), []);

  const verifyPin = useCallback(
    async (candidate: string) => {
      if (candidate.length !== 4 || isSubmittingRef.current) return;
      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setError("");

      try {
        // Verify locally first against the salted PBKDF2-SHA256 verifier saved after the first online unlock/update.
        const localResult = await verifyOfflinePin(initialUser.id, candidate);
        if (localResult === "matched") {
          markUnlocked();
          return;
        }

        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setPin("");
          setError(
            localResult === "invalid"
              ? "Incorrect 4-digit passcode"
              : "Connect online once on this device to enable offline PIN unlock."
          );
          setErrorSeq((n) => n + 1);
          return;
        }

        // First unlock on this device or local mismatch (e.g. PIN changed on another device): confirm once with server.
        const res = await fetch("/api/auth/passcode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "verify", passcode: candidate }),
        });
        if (res.status === 503) {
          setPin("");
          setError("PIN service unavailable. Try again shortly.");
          setErrorSeq((n) => n + 1);
          return;
        }
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.success) {
          await saveOfflinePinVerifier(initialUser.id, candidate);
          markUnlocked();
          return;
        }
        if (data?.needsSetup) {
          setPin("");
          setStatus("setup");
          return;
        }
        if (res.status === 401 && data?.error === "Account not found") {
          await fastLogout(initialUser.id);
          return;
        }

        setPin("");
        setError(data?.error || "Incorrect 4-digit passcode");
        setErrorSeq((n) => n + 1);
      } catch {
        setPin("");
        setError("Unable to verify passcode right now. Please try again.");
        setErrorSeq((n) => n + 1);
      } finally {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    },
    [initialUser.id, markUnlocked, unlockStorageKey]
  );

  const handleDigitInput = useCallback(
    (digit: string) => {
      if (isSubmittingRef.current) return;
      setError("");
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + digit;
        if (next.length === 4) {
          void verifyPin(next);
        }
        return next;
      });
    },
    [verifyPin]
  );

  const handleKeyPress = useCallback(
    (key: (typeof KEYPAD_KEYS)[number]) => {
      if (isSubmittingRef.current) return;
      if (key === "C") {
        setPin("");
        setError("");
      } else if (key === "DEL") {
        setPin((prev) => prev.slice(0, -1));
      } else {
        handleDigitInput(key);
      }
    },
    [handleDigitInput]
  );

  // Allow fast desktop keyboard entry while on the verify lock screen
  useEffect(() => {
    if (status !== "locked" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigitInput(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === "Escape") {
        setPin("");
        setError("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [status, handleDigitInput]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const openPinReset = () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Connect online to reset your PIN via email OTP.");
      setErrorSeq((n) => n + 1);
      return;
    }
    setPin("");
    setConfirmPin("");
    setResetOtp("");
    setResetStep("send");
    setError("");
    setResetNotice("");
    setStatus("reset");
  };

  const closePinReset = useCallback(() => {
    setPin("");
    setConfirmPin("");
    setResetOtp("");
    setError("");
    setResetNotice("");
    setStatus("locked");
    return true;
  }, []);

  useBackHandler(status === "reset", closePinReset, BACK_PRIORITY.OVERLAY);

  const handleSendResetOtp = async () => {
    if (isSubmitting || resendCooldown > 0) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Connect online to receive the OTP email.");
      return;
    }
    setIsSubmitting(true);
    setError("");
    setResetNotice("");
    try {
      const res = await fetch("/api/auth/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_reset_otp" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data?.error === "Account not found") {
          await fastLogout(initialUser.id);
          return;
        }
        setError(data?.error || "Could not send OTP right now.");
        return;
      }
      setResetStep("verify");
      setResendCooldown(60);
      setResetNotice("6-digit OTP sent to your email. Check spam/promotions too.");
    } catch {
      setError("Network error while sending OTP. Please retry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setResetNotice("");
    if (!/^\d{6}$/.test(resetOtp)) {
      setError("Enter the 6-digit OTP from your email.");
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError("New PIN must be exactly 4 digits.");
      return;
    }
    if (pin !== confirmPin) {
      setError("New PINs do not match.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_with_otp", otp: resetOtp, passcode: pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data?.error === "Account not found") {
          await fastLogout(initialUser.id);
          return;
        }
        setError(data?.error || "Invalid or expired OTP code.");
        return;
      }
      await saveOfflinePinVerifier(initialUser.id, pin);
      setResetOtp("");
      setConfirmPin("");
      setPin("");
      markUnlocked();
    } catch {
      setError("Network error while resetting PIN. Please retry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!/^\d{4}$/.test(pin)) {
      setError("Enter a 4-digit numeric passcode.");
      return;
    }
    if (pin !== confirmPin) {
      setError("Passcodes do not match.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/auth/passcode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "setup", passcode: pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data?.error === "Account not found") {
          await fastLogout(initialUser.id);
          return;
        }
        setError(data?.error || "Failed to save 4-digit passcode");
        return;
      }
      await saveOfflinePinVerifier(initialUser.id, pin);
      markUnlocked();
    } catch {
      setError("Network error while saving passcode. Please retry.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === "unlocked") {
    return <ChatLayout initialUser={initialUser} />;
  }

  if (status === "checking") {
    return (
      <div className="min-h-dvh w-full flex items-center justify-center bg-[#F5F6F9] dark:bg-[#0E0916]">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-14 object-contain animate-pulse !outline-none"
        />
      </div>
    );
  }

  return (
    <div className="relative isolate min-h-dvh w-full flex items-center justify-center p-4 transition-colors overflow-hidden">
      <div className="liquid-backdrop" aria-hidden="true" />
      <AdaptiveGlassCard live tint={0.16} blur={0} className="w-full max-w-sm rounded-3xl p-6 space-y-4 relative z-10 cs-view-enter">
        {isOffline && (
          <span className="absolute top-3.5 right-3.5 inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#E3E5EB] dark:bg-[#2E0260]/60 text-[#240251] dark:text-[#D0D2DC] pointer-events-none">
            Offline
          </span>
        )}
        {/* User & Brand Header */}
        <div className="flex flex-col items-center text-center gap-2">
          <div className="relative">
            <AvatarImage
              src={initialUser.image}
              alt={initialUser.name || initialUser.username}
              fallbackName={initialUser.name || initialUser.username}
              className="w-16 h-16 rounded-full object-cover border-2 border-[#9102E0]/60 shadow-md"
            />
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#9102E0] text-[#FAFAFB] flex items-center justify-center shadow-sm">
              <Lock className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="w-full min-w-0">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">
              {status === "setup"
                ? "Create 4-Digit Passcode"
                : status === "reset"
                ? "Reset 4-Digit PIN"
                : "Enter 4-Digit Passcode"}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {initialUser.name || initialUser.username} ({initialUser.email})
            </p>
          </div>
        </div>

        {status === "setup" && (
          <>
            <div className="p-3 rounded-2xl bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 flex items-start gap-2.5 text-left">
              <ShieldAlert className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0 mt-0.5" />
              <p className="text-xs text-[#240251] dark:text-[#FAFAFB] leading-relaxed">
                <strong>Security notice:</strong> Your account does not have a 4-digit passcode yet. Create one now to unlock and protect your chats.
              </p>
            </div>
            <div className="h-10 flex items-center justify-center">
              {error ? (
                <div
                  role="alert"
                  className="w-full px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs text-center font-medium line-clamp-2 leading-tight"
                >
                  {error}
                </div>
              ) : (
                <span aria-hidden="true" className="text-xs text-transparent select-none">
                  &nbsp;
                </span>
              )}
            </div>
          </>
        )}

        {status === "locked" ? (
          <>
            {/* 4-Digit PIN Indicator Dots (shakes on wrong PIN without moving the keypad) */}
            <div
              key={errorSeq}
              className={`flex items-center justify-center gap-3 py-1 ${error && errorSeq > 0 ? "cs-shake" : ""}`}
            >
              {[0, 1, 2, 3].map((idx) => {
                const digit = pin[idx];
                const filled = Boolean(digit);
                return (
                  <div
                    key={idx}
                    className={`w-12 h-14 rounded-2xl border-2 flex items-center justify-center text-lg font-bold transition-colors ${
                      error
                        ? "border-rose-400 dark:border-rose-500/70 bg-rose-50/70 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200"
                        : filled
                        ? "border-[#9102E0] bg-[#9102E0]/12 dark:border-[#BC25FA] dark:bg-[#9102E0]/20 text-slate-900 dark:text-white"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-400"
                    }`}
                  >
                    {filled ? (showDigits ? digit : "•") : ""}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => setShowDigits((v) => !v)}
                aria-label={showDigits ? "Hide digits" : "Show digits"}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {showDigits ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {/* Reserved fixed-height status slot prevents keypad jumps on wrong PIN / verify */}
            <div className="h-11 flex items-center justify-center" aria-live="polite">
              {error ? (
                <div
                  role="alert"
                  className="w-full px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs text-center font-medium line-clamp-2 leading-tight"
                >
                  {error}
                </div>
              ) : isSubmitting ? (
                <p className="text-center text-xs text-[#7C02C0] dark:text-[#BC25FA] font-medium animate-pulse">
                  Verifying passcode...
                </p>
              ) : (
                <p className="text-center text-xs text-slate-400 dark:text-slate-500 select-none">
                  Tap 4 digits to unlock
                </p>
              )}
            </div>

            {/* Touch Numeric Keypad (also supports physical keyboard above) */}
            <div className="grid grid-cols-3 gap-2.5 select-none">
              {KEYPAD_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleKeyPress(key)}
                  className={`min-h-[50px] rounded-2xl font-semibold text-base glass-spring-press flex items-center justify-center cursor-pointer disabled:opacity-50 ${
                    key === "C" || key === "DEL"
                      ? "bg-slate-100/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 text-xs hover:bg-slate-200/80 dark:hover:bg-white/10"
                      : "macos-glass-pill text-slate-900 dark:text-white"
                  }`}
                >
                  {key === "DEL" ? <Delete className="w-5 h-5" /> : key}
                </button>
              ))}
            </div>
          </>
        ) : status === "reset" ? (
          <div className="space-y-3">
            <div className="min-h-[40px] flex items-center justify-center" aria-live="polite">
              {error ? (
                <div
                  role="alert"
                  className="w-full px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs text-center font-medium line-clamp-2 leading-tight"
                >
                  {error}
                </div>
              ) : resetNotice ? (
                <div
                  role="status"
                  className="w-full px-3 py-1.5 rounded-xl bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB] text-xs text-center font-medium line-clamp-2 leading-tight"
                >
                  {resetNotice}
                </div>
              ) : (
                <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                  We&apos;ll send a 6-digit code to your registered email.
                </p>
              )}
            </div>

            {resetStep === "send" ? (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.12] flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200">
                  <Mail className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" />
                  <span className="truncate font-medium">{initialUser.email}</span>
                </div>
                <AdaptiveGlassButton
                  type="button"
                  size="lg"
                  material="tinted"
                  disabled={isSubmitting}
                  onClick={() => void handleSendResetOtp()}
                  className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-bold"
                >
                  <span>{isSubmitting ? "Sending OTP..." : "Send OTP to Email"}</span>
                  {!isSubmitting && <ArrowRight className="w-4 h-4" />}
                </AdaptiveGlassButton>
              </div>
            ) : (
              <form onSubmit={handleResetPinSubmit} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                    6-Digit Email OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    required
                    autoFocus
                    className="w-full min-h-[44px] bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.14] rounded-xl px-4 text-center tracking-[0.45em] font-mono text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      New PIN
                    </label>
                    <input
                      type={showDigits ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={4}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="••••"
                      required
                      className="w-full min-h-[44px] bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.14] rounded-xl px-3 text-center tracking-[0.35em] font-mono text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Confirm
                    </label>
                    <input
                      type={showDigits ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={4}
                      value={confirmPin}
                      onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="••••"
                      required
                      className="w-full min-h-[44px] bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.14] rounded-xl px-3 text-center tracking-[0.35em] font-mono text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0]"
                    />
                  </div>
                </div>
                <AdaptiveGlassButton
                  type="submit"
                  size="lg"
                  material="tinted"
                  disabled={isSubmitting}
                  className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-bold"
                >
                  <span>{isSubmitting ? "Resetting PIN..." : "Verify OTP & Reset PIN"}</span>
                  {!isSubmitting && <ArrowRight className="w-4 h-4" />}
                </AdaptiveGlassButton>
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={isSubmitting || resendCooldown > 0}
                    onClick={() => void handleSendResetOtp()}
                    className="text-xs font-medium text-[#7C02C0] dark:text-[#BC25FA] disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed py-0.5"
                  >
                    {resendCooldown > 0 ? `Resend OTP in ${resendCooldown}s` : "Resend OTP"}
                  </button>
                </div>
              </form>
            )}

            <button
              type="button"
              onClick={closePinReset}
              className="w-full text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center gap-1.5 py-1 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to PIN keypad</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSetupSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                New 4-Digit Passcode
              </label>
              <div className="relative">
                <input
                  type={showDigits ? "text" : "password"}
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="••••"
                  required
                  autoFocus
                  className="w-full min-h-[46px] bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.14] rounded-xl px-4 pr-10 text-center tracking-[0.55em] font-mono text-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0]"
                />
                <button
                  type="button"
                  onClick={() => setShowDigits((v) => !v)}
                  aria-label={showDigits ? "Hide digits" : "Show digits"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showDigits ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                Confirm 4-Digit Passcode
              </label>
              <input
                type={showDigits ? "text" : "password"}
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                required
                className="w-full min-h-[46px] bg-[#F5F6F9] dark:bg-[#171024] border border-[#D0D2DC] dark:border-white/[0.14] rounded-xl px-4 text-center tracking-[0.55em] font-mono text-lg text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0]"
              />
            </div>

            <AdaptiveGlassButton
              type="submit"
              size="lg"
              material="tinted"
              disabled={isSubmitting}
              className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-bold"
            >
              <span>{isSubmitting ? "Saving Passcode..." : "Save & Open Chats"}</span>
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </AdaptiveGlassButton>
          </form>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
          {status === "locked" ? (
            <button
              type="button"
              onClick={openPinReset}
              className="text-xs font-semibold text-[#7C02C0] dark:text-[#BC25FA] hover:underline py-1 cursor-pointer transition-colors"
            >
              Forgot PIN?
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => void fastLogout(initialUser.id)}
            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-500 flex items-center gap-1.5 py-1 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </AdaptiveGlassCard>
    </div>
  );
}

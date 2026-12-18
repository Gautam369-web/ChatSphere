"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  ArrowRight,
  AlertCircle,
  KeyRound,
  CheckCircle,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { InstallAppPrompt } from "@/components/ui/InstallAppPrompt";
import {
  AdaptiveGlassButton,
  AdaptiveGlassCard,
  AdaptiveGlassCheckbox,
  AdaptiveGlassThemeButton,
} from "@/components/ui/AdaptiveGlass";
import { clearPasscodeSessionLock } from "@/lib/logout";
import { clearOfflineServiceWorkerCache, warmOfflineAppShell } from "@/lib/notifications";

export default function LoginPage() {
  const [visible, setVisible] = useState(false);
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberDevice, setRememberDevice] = useState(false);
  const [ready,setReady]=useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // OTP modal/inline state if user is unverified
  const [showOtpPrompt, setShowOtpPrompt] = useState(false);
  const [otp, setOtp] = useState("");
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  // Clear any active passcode session unlock when visiting Login so signing in always requires 4-digit verification
  useEffect(() => {
    clearPasscodeSessionLock();
    setReady(true);
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void warmOfflineAppShell();
    }
    try {
      const remembered = localStorage.getItem("chatsphere_remember_email");
      if (remembered) {
        setEmail(remembered);
        setRememberDevice(true);
      }
    } catch {}
    const error = new URLSearchParams(window.location.search).get("error");
    if (error === "MobileExpired") {
      setErrorMessage("Return to the ChatSphere app and tap Continue with Google to start again.");
    } else if (error === "OAuthAccountNotLinked") {
      setErrorMessage("This email already has an account. Sign in with your password or reset it below.");
    } else if (error === "OAuthAccountMismatch") {
      setErrorMessage("Choose the verified Google account that matches your ChatSphere account.");
    } else if (error) {
      setErrorMessage("Sign-in didn't finish. Try again or use your email and password.");
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const finishLogin = async () => {
    try {
      if (rememberDevice) localStorage.setItem("chatsphere_remember_email", email.trim().toLowerCase());
      else localStorage.removeItem("chatsphere_remember_email");
    } catch {}
    await clearOfflineServiceWorkerCache();
    window.location.replace("/chat");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setErrorMessage("Please enter both email and password");
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setErrorMessage("You're offline. Reconnect to sign in, or reopen Chats if already logged in.");
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage("");
      setSuccessMessage("");

      const res = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });

      if (res?.error) {
        if (res.error === "UNVERIFIED_EMAIL") {
          setShowOtpPrompt(true);
          if (resendCooldown <= 0) {
            await handleResendOtp();
          } else {
            setSuccessMessage("Enter the 6-digit verification code sent to your email.");
          }
        } else {
          setErrorMessage(res.error === "RateLimited"
            ? "Too many attempts. Try again in a minute."
            : "Email or password incorrect. Check both or reset your password.");
        }
      } else if (res?.ok) {
        await finishLogin();
      } else {
        setErrorMessage("Sign in failed. Please check your credentials and try again.");
      }
    } catch {
      setErrorMessage("An unexpected error occurred. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.trim().length !== 6) {
      setErrorMessage("Please enter the complete 6-digit code");
      return;
    }

    try {
      setIsVerifyingOtp(true);
      setSuccessMessage("");
      setErrorMessage("");

      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Failed to verify code");
        return;
      }

      setSuccessMessage("Email verified! Logging you in...");

      // Automatically sign in
      const signInRes = await signIn("credentials", {
        email: email.trim().toLowerCase(),
        password,
        redirect: false,
      });

      if (signInRes?.ok && !signInRes.error) {
        await finishLogin();
      } else {
        setShowOtpPrompt(false);
        setSuccessMessage("Email verified. Please sign in again.");
      }
    } catch {
      setSuccessMessage("");
      setErrorMessage("Failed to verify code. Please try again.");
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || sending) return;
    setSending(true);
    setErrorMessage("");
    setSuccessMessage("");
    try {
      const res = await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      if (!res.ok) {
        setErrorMessage((await res.json()).error || "Could not send a code. Try again.");
        return;
      }
      setOtp("");
      setSuccessMessage("Check your inbox and spam folder for the latest code.");
      setResendCooldown(60);
    } catch {
      setErrorMessage("Could not send a code. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="relative isolate min-h-dvh w-full flex items-center justify-center p-4 py-6 transition-colors duration-200 overflow-y-auto">
      <div className="liquid-backdrop" aria-hidden="true" />
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="w-full max-w-md relative z-10"
      >
        <AdaptiveGlassCard live tint={0.16} blur={0} className="p-6 sm:p-8 rounded-3xl">
          <div className="flex justify-end -mt-1 mb-2">
            <AdaptiveGlassThemeButton size="sm" showLabel />
          </div>
          {/* Logo & Header */}
          <div className="flex flex-col items-center text-center mb-2">
            <img
              src="/icons/logo.png"
              alt="ChatSphere"
              className="size-14 object-contain mb-3 !outline-none"
            />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Welcome back
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 text-pretty">
              Sign in to continue to your chats.
            </p>
          </div>

          {/* Reserved fixed-height feedback slot prevents form shifting on errors */}
          <div className="min-h-[56px] mb-2 flex items-center" aria-live="polite">
            {errorMessage ? (
              <div role="alert" className="w-full px-2.5 py-2 leading-snug rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 text-pretty">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            ) : successMessage ? (
              <div role="status" className="w-full px-2.5 py-2 leading-snug rounded-xl bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB] text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0 text-[#9102E0] dark:text-[#BC25FA]" />
                <span>{successMessage}</span>
              </div>
            ) : (
              <span aria-hidden="true" className="text-xs select-none">&nbsp;</span>
            )}
          </div>

          {/* Google Sign In */}
          {!showOtpPrompt && (
            <div className="mb-5">
              <GoogleButton text="Continue with Google" callbackUrl="/chat" />
              <div className="flex items-center gap-3 my-4 text-[11px] uppercase">
                <div className="flex-1 border-t border-black/10 dark:border-white/15" />
                <span className="text-slate-600 dark:text-slate-300 tracking-wider font-medium">
                  or continue with email
                </span>
                <div className="flex-1 border-t border-black/10 dark:border-white/15" />
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            {!showOtpPrompt ? (
              <motion.form method="post"
                key="login-form"
                onSubmit={handleSubmit}
                className="space-y-4"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div>
                  <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-400 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="email" name="email" autoComplete="username" disabled={!ready || isLoading} type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      required
                      className="w-full min-h-[44px] bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0] transition-colors"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label htmlFor="password" className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-400">
                      Password
                    </label>
                    <Link
                      href="/forgot-password"
                      prefetch={false}
                      className="text-xs font-medium text-[#7C02C0] dark:text-[#BC25FA] hover:underline transition-colors"
                    >
                      Forgot password?
                    </Link>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      id="password" name="password" autoComplete="current-password" disabled={!ready || isLoading}
                      type={visible ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="w-full min-h-[44px] bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 pl-10 pr-12 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 focus:border-[#9102E0] transition-colors"
                    />
                    <button type="button" onClick={() => setVisible(!visible)}
                      aria-label={visible ? "Hide password" : "Show password"}
                      className="absolute right-0 inset-y-0 w-11 grid place-items-center text-slate-600 dark:text-slate-300">
                      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>

                <div className="pt-0.5">
                  <AdaptiveGlassCheckbox
                    label="Remember my email on this device"
                    checked={rememberDevice}
                    onChange={setRememberDevice}
                  />
                </div>

                <AdaptiveGlassButton
                  type="submit"
                  size="lg"
                  material="tinted"
                  aria-label={isLoading ? "Signing in" : "Sign In"}
                  disabled={!ready || isLoading}
                  className="w-full mt-1 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                >
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </AdaptiveGlassButton>
              </motion.form>
            ) : (
              <motion.form method="post"
                key="otp-prompt"
                onSubmit={handleVerifyOtp}
                className="space-y-4"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <div className="p-3 rounded-2xl bg-[#9102E0]/10 border border-[#9102E0]/25 text-xs text-[#430281] dark:text-[#BC25FA]">
                  Enter the 6-digit code for <strong>{email}</strong>. It expires in 10 minutes.
                </div>

                <div>
                  <label htmlFor="otp" className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-400 mb-2 text-center">
                    Verification Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="otp" inputMode="numeric" autoComplete="one-time-code" type="text"
                      maxLength={6}
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                      placeholder="••••••"
                      autoFocus
                      required
                      className="w-full bg-white/75 dark:bg-white/[0.06] border border-[#9102E0]/45 rounded-2xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 text-center tracking-[0.5em] text-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60 transition-all"
                    />
                  </div>
                </div>

                <AdaptiveGlassButton
                  type="submit"
                  size="lg"
                  material="tinted"
                  disabled={sending || isVerifyingOtp || otp.length !== 6}
                  className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                >
                  {isVerifyingOtp ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>Verify &amp; Sign In</span>
                      <CheckCircle className="w-4 h-4" />
                    </>
                  )}
                </AdaptiveGlassButton>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    disabled={sending || isVerifyingOtp}
                    onClick={() => { setShowOtpPrompt(false); setOtp(""); setSuccessMessage(""); setErrorMessage(""); }}
                    className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition"
                  >
                    ← Back to Sign In
                  </button>

                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={sending || isVerifyingOtp || resendCooldown > 0}
                    className="text-xs text-[#7C02C0] dark:text-[#BC25FA] hover:underline transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{sending ? "Sending..." : resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}</span>
                  </button>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Instant Chat Without Login Section */}
          <div className="mt-5 p-4 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.09] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA]" />
                <span>Instant Chat (No Login Needed)</span>
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Start chatting immediately using only a Room ID — create an ID or join one shared by an admin.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <Link
                href="/instant"
                prefetch={false}
                className="macos-glass-pill glass-spring-press py-2 px-3 rounded-full text-xs font-semibold text-center text-slate-800 dark:text-slate-100"
              >
                Join by ID
              </Link>
              <Link
                href="/instant?create=1"
                prefetch={false}
                className="glass-spring-press py-2 px-3 rounded-full text-xs font-semibold text-center bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:opacity-90 shadow-xs"
              >
                Create Instant ID
              </Link>
            </div>
          </div>

          <InstallAppPrompt flat className="mt-4" />

          {/* Footer Navigation */}
          <p className="text-center text-xs text-slate-600 dark:text-slate-400 mt-5 pt-4 border-t border-black/[0.07] dark:border-white/[0.08]">
            Don&apos;t have an account?{" "}
            <Link
              href="/register"
              prefetch={false}
              className="text-[#7C02C0] dark:text-[#BC25FA] font-semibold hover:underline transition-colors"
            >
              Create an account
            </Link>
          </p>
        </AdaptiveGlassCard>
      </motion.div>
    </div>
  );
}

"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { motion, AnimatePresence } from "framer-motion";
import {
  MessageSquare,
  User,
  AtSign,
  Mail,
  Lock,
  ArrowRight,
  AlertCircle,
  CheckCircle,
  KeyRound,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { GoogleButton } from "@/components/auth/GoogleButton";
import {
  AdaptiveGlassButton,
  AdaptiveGlassCard,
  AdaptiveGlassThemeButton,
} from "@/components/ui/AdaptiveGlass";
import { clearPasscodeSessionLock } from "@/lib/logout";
import { clearOfflineServiceWorkerCache } from "@/lib/notifications";

export default function RegisterPage() {
  const router = useRouter();

  // Registration form state
  const [formData, setFormData] = useState({
    name: "",
    username: "",
    email: "",
    password: "",
    passcode: "",
  });

  // Step state: 1 = Register Form, 2 = OTP Verification
  const [step, setStep] = useState<1 | 2>(1);
  const [otp, setOtp] = useState("");
  const [simulatedOtp, setSimulatedOtp] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  useEffect(() => {
    clearPasscodeSessionLock();
  }, []);

  // Countdown timer for resend
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const interval = setInterval(() => {
      setResendCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [resendCooldown]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  // Step 1: Submit Registration details & send OTP
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (!formData.name || !formData.username || !formData.email || !formData.password || !formData.passcode) {
      setErrorMessage("Please fill in all fields");
      return;
    }

    if (formData.password.length < 6) {
      setErrorMessage("Password must be at least 6 characters long");
      return;
    }

    if (!/^\d{4}$/.test(formData.passcode)) {
      setErrorMessage("4-digit security PIN must be exactly 4 numbers");
      return;
    }

    try {
      setIsLoading(true);
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorMessage(data.error || "Failed to register account");
        return;
      }

      // Move to Step 2
      setStep(2);
      setSuccessMessage("Verification code sent! Please check your email inbox.");
      setResendCooldown(30);

      if (data.simulatedOtp) {
        setSimulatedOtp(data.simulatedOtp);
      }
    } catch {
      setErrorMessage("Something went wrong during sign up. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  // Step 2: Verify OTP and log in
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    const cleanOtp = otp.trim();
    if (cleanOtp.length !== 6) {
      setErrorMessage("Please enter the complete 6-digit code");
      return;
    }

    try {
      setIsVerifying(true);
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: formData.email.trim().toLowerCase(),
          otp: cleanOtp,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setErrorMessage(data.error || "Invalid verification code");
        return;
      }

      setSuccessMessage("Email verified! Logging you into ChatSphere...");

      // Automatically sign in
      const signInRes = await signIn("credentials", {
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        redirect: false,
      });

      if (signInRes?.ok) {
        try {
          sessionStorage.setItem(
            "chatsphere_pin_just_signed_up",
            formData.email.trim().toLowerCase()
          );
          sessionStorage.setItem("chatsphere_pin_just_signed_up_pin", formData.passcode);
        } catch {}
        await clearOfflineServiceWorkerCache();
        window.location.replace("/chat");
      } else {
        window.location.replace("/login");
      }
    } catch {
      setErrorMessage("Failed to verify code. Please try again.");
    } finally {
      setIsVerifying(false);
    }
  };

  // Resend OTP
  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isResending) return;
    setErrorMessage("");
    setSuccessMessage("");

    try {
      setIsResending(true);
      const res = await fetch("/api/auth/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.email.trim().toLowerCase() }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error || "Failed to resend code");
        return;
      }

      setSuccessMessage("A fresh 6-digit code has been sent!");
      setResendCooldown(45);
      if (data.simulatedOtp) {
        setSimulatedOtp(data.simulatedOtp);
      }
    } catch {
      setErrorMessage("Unable to resend verification code");
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="relative isolate min-h-dvh w-full flex items-center justify-center p-4 transition-colors duration-200 overflow-hidden">
      <div className="liquid-backdrop">
        <div className="liquid-backdrop-grid" />
      </div>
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
          <div className="flex flex-col items-center text-center mb-6">
            <img
              src="/icons/logo.png"
              alt="ChatSphere"
              className="size-14 object-contain mb-3 !outline-none"
            />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              {step === 1 ? "Create Account" : "Verify Your Email"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 text-pretty">
              {step === 1
                ? "Join ChatSphere for ultra-fast real-time messaging"
                : `We sent a 6-digit code to ${formData.email}`}
            </p>
          </div>

          {/* Feedback Banners */}
          {errorMessage && (
            <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 text-pretty">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 dark:text-rose-400" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 rounded-xl bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB] text-xs flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0 text-[#9102E0] dark:text-[#BC25FA]" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Helper banner if running in simulated mode */}
          {step === 2 && simulatedOtp && (
            <div className="mb-4 p-3 rounded-xl bg-[#9102E0]/10 dark:bg-[#430281]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB] text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                <span>Verification Code: <strong className="text-slate-900 dark:text-white tracking-widest text-sm tabular-nums">{simulatedOtp}</strong></span>
              </div>
              <button
                type="button"
                onClick={() => setOtp(simulatedOtp)}
                className="text-[11px] underline text-[#7C02C0] dark:text-[#BC25FA] hover:opacity-80 cursor-pointer"
              >
                Auto-fill
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {step === 1 ? (
              <motion.div
                key="step-1"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                transition={{ duration: 0.3 }}
              >
                {/* Google Sign In Button */}
                <div className="mb-5">
                  <GoogleButton text="Sign up with Google" callbackUrl="/chat" />
                  <div className="relative my-4">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-slate-200 dark:border-slate-800" />
                    </div>
                    <div className="relative flex justify-center text-[11px] uppercase">
                      <span className="bg-white dark:bg-slate-900 px-2.5 text-slate-500 dark:text-slate-400 font-medium">
                        or register with email
                      </span>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        placeholder="John Doe"
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.12] dark:border-white/[0.14] rounded-xl py-2 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 focus:border-[#9102E0] transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                      Username
                    </label>
                    <div className="relative">
                      <AtSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="text"
                        name="username"
                        value={formData.username}
                        onChange={handleChange}
                        placeholder="johndoe"
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.12] dark:border-white/[0.14] rounded-xl py-2 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 focus:border-[#9102E0] transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        placeholder="john@example.com"
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.12] dark:border-white/[0.14] rounded-xl py-2 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 focus:border-[#9102E0] transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="password"
                        name="password"
                        value={formData.password}
                        onChange={handleChange}
                        placeholder="••••••••"
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.12] dark:border-white/[0.14] rounded-xl py-2 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 focus:border-[#9102E0] transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1">
                      4-Digit Security PIN
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="password"
                        name="passcode"
                        inputMode="numeric"
                        maxLength={4}
                        value={formData.passcode}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            passcode: e.target.value.replace(/\D/g, "").slice(0, 4),
                          }))
                        }
                        placeholder="•••• (4 digits)"
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.12] dark:border-white/[0.14] rounded-xl py-2 pl-10 pr-4 font-mono tracking-[0.35em] text-slate-900 dark:text-white placeholder-slate-400 placeholder:font-sans placeholder:tracking-normal dark:placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 focus:border-[#9102E0] transition-colors"
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Used to unlock your chats when logging in or reopening the app
                    </p>
                  </div>

                  <AdaptiveGlassButton
                    type="submit"
                    size="lg"
                    material="tinted"
                    disabled={isLoading}
                    className="w-full mt-2 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                  >
                    {isLoading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Continue &amp; Send Code</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </AdaptiveGlassButton>
                </form>
              </motion.div>
            ) : (
              <motion.div
                key="step-2"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
              >
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2 text-center">
                      Enter 6-Digit Code
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                      <input
                        type="text"
                        maxLength={6}
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ""))}
                        placeholder="123456"
                        autoFocus
                        required
                        className="w-full min-h-[44px] bg-black/[0.03] dark:bg-white/[0.04] border border-[#9102E0]/60 dark:border-[#BC25FA]/50 rounded-xl py-3 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 text-center tracking-[0.5em] text-xl font-mono focus:outline-none focus:ring-2 focus:ring-[#9102E0]/50 transition-colors"
                      />
                    </div>
                  </div>

                  <AdaptiveGlassButton
                    type="submit"
                    size="lg"
                    material="tinted"
                    disabled={isVerifying || otp.length !== 6}
                    className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                  >
                    {isVerifying ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>Verify &amp; Launch ChatSphere</span>
                        <CheckCircle className="w-4 h-4" />
                      </>
                    )}
                  </AdaptiveGlassButton>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
                    >
                      ← Edit info
                    </button>

                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={resendCooldown > 0 || isResending}
                      className="text-xs text-[#7C02C0] dark:text-[#BC25FA] hover:opacity-80 transition-colors flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>{resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}</span>
                    </button>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Footer */}
          <p className="text-center text-xs text-slate-600 dark:text-slate-400 mt-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            Already have an account?{" "}
            <Link
              href="/login"
              prefetch={false}
              className="text-[#7C02C0] dark:text-[#BC25FA] font-semibold hover:opacity-80 transition-colors"
            >
              Sign In
            </Link>
          </p>
        </AdaptiveGlassCard>
      </motion.div>
    </div>
  );
}

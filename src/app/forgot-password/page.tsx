"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { MessageSquare, Mail, ArrowRight, ArrowLeft, CheckCircle, AlertCircle } from "lucide-react";
import {
  AdaptiveGlassButton,
  AdaptiveGlassCard,
  AdaptiveGlassThemeButton,
} from "@/components/ui/AdaptiveGlass";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string; link?: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    try {
      setIsLoading(true);
      setStatus(null);

      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });

      const data = await res.json();
      if (!res.ok) {
        setStatus({ type: "error", text: data.error || "Failed to process request" });
      } else {
        setStatus({
          type: "success",
          text: data.message,
          link: data.devResetLink,
        });
      }
    } catch {
      setStatus({ type: "error", text: "Something went wrong. Please try again." });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative isolate min-h-dvh w-full flex items-center justify-center p-4 overflow-hidden">
      <div className="liquid-backdrop">
        <div className="liquid-backdrop-grid" />
      </div>
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-md relative z-10"
      >
        <AdaptiveGlassCard live tint={0.16} blur={0} className="p-6 sm:p-8 rounded-3xl">
          <div className="flex justify-end -mt-1 mb-2">
            <AdaptiveGlassThemeButton size="sm" showLabel />
          </div>
          <div className="text-center mb-6">
            <img
              src="/icons/logo.png"
              alt="ChatSphere"
              className="size-12 mx-auto object-contain mb-3 !outline-none"
            />
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white text-balance">Reset Password</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 text-pretty">
              Enter your email address and we will provide a reset link.
            </p>
          </div>

          {status && (
            <div
              role="alert"
              className={`mb-5 p-4 rounded-xl text-xs flex flex-col gap-2 ${
                status.type === "success"
                  ? "bg-[#F3E6FE] dark:bg-[#2E0260]/45 border border-[#9102E0]/25 dark:border-[#BC25FA]/35 text-[#430281] dark:text-[#FAFAFB]"
                  : "bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300"
              }`}
            >
              <div className="flex items-center gap-2">
                {status.type === "success" ? (
                  <CheckCircle className="w-4 h-4 shrink-0 text-[#9102E0] dark:text-[#BC25FA]" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                )}
                <span>{status.text}</span>
              </div>
              {status.link && (
                <div className="mt-2 p-2 rounded bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/10">
                  <span className="text-slate-500 dark:text-slate-400 block mb-1">Development quick reset link:</span>
                  <Link href={status.link} className="text-[#7C02C0] dark:text-[#BC25FA] underline break-all">
                    {status.link}
                  </Link>
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Registered Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="alice@chatsphere.io"
                  required
                  className="w-full min-h-[44px] bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60"
                />
              </div>
            </div>

            <AdaptiveGlassButton
              type="submit"
              size="lg"
              material="tinted"
              disabled={isLoading}
              className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Send Reset Link</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </AdaptiveGlassButton>
          </form>

          <div className="text-center mt-6">
            <Link
              href="/login"
              prefetch={false}
              className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Login</span>
            </Link>
          </div>
        </AdaptiveGlassCard>
      </motion.div>
    </div>
  );
}

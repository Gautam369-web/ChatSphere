"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { MessageSquare, Lock, ArrowRight, ArrowLeft, CheckCircle, AlertCircle } from "lucide-react";
import { AuthFormSkeleton } from "@/components/ui/Skeleton";
import { AdaptiveGlassCard } from "@/components/ui/AdaptiveGlass";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get("token") || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setStatus({ type: "error", text: "Missing reset token in URL" });
      return;
    }
    if (password.length < 6) {
      setStatus({ type: "error", text: "Password must be at least 6 characters" });
      return;
    }
    if (password !== confirmPassword) {
      setStatus({ type: "error", text: "Passwords do not match" });
      return;
    }

    try {
      setIsLoading(true);
      setStatus(null);

      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setStatus({ type: "error", text: data.error || "Failed to reset password" });
      } else {
        setStatus({ type: "success", text: data.message });
        setTimeout(() => {
          router.push("/login");
        }, 2000);
      }
    } catch {
      setStatus({ type: "error", text: "Something went wrong. Please try again." });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AdaptiveGlassCard live tint={0.16} blur={0} className="p-6 sm:p-8 rounded-3xl">
      <div className="text-center mb-6">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain mb-3 !outline-none"
        />
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white text-balance">Create New Password</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 text-pretty">Choose a strong password for your account</p>
      </div>

      {status && (
        <div
          role="alert"
          className={`mb-5 p-3 rounded-xl text-xs flex items-center gap-2 ${
            status.type === "success"
              ? "bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300"
          }`}
        >
          {status.type === "success" ? (
            <CheckCircle className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          )}
          <span>{status.text}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
            New Password
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              className="w-full min-h-[44px] bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#3291FF]/60"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
            Confirm New Password
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              required
              className="w-full min-h-[44px] bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#3291FF]/60"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="w-full min-h-[44px] py-3 px-4 rounded-full font-semibold text-sm text-white bg-[#0a6cff] hover:bg-[#005ae0] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {isLoading ? (
            <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <>
              <span>Save New Password</span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </form>

      <div className="text-center mt-6">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to Login</span>
        </Link>
      </div>
    </AdaptiveGlassCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="relative isolate min-h-dvh w-full flex items-center justify-center p-4 overflow-hidden">
      <div className="liquid-backdrop">
        <div className="liquid-backdrop-grid" />
      </div>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md relative z-10"
      >
        <Suspense fallback={<AuthFormSkeleton />}>
          <ResetPasswordForm />
        </Suspense>
      </motion.div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { clearPasscodeSessionLock } from "@/lib/logout";
import { clearOfflineServiceWorkerCache } from "@/lib/notifications";

const CODE_REGEX = /^[a-f0-9]{64}$/i;

export default function MobileAuthCallbackPage() {
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const completeLogin = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code")?.trim() || "";
      if (!CODE_REGEX.test(code)) {
        if (active) {
          setError("Invalid Google sign-in token. Please sign in again.");
        }
        return;
      }

      try {
        const res = await signIn("mobile-handoff", {
          code,
          redirect: false,
        });
        if (!active) return;

        if (res?.ok) {
          clearPasscodeSessionLock();
          await clearOfflineServiceWorkerCache();
          window.location.replace("/chat");
          return;
        }
        setError(res?.error || "Unable to complete Google sign-in.");
      } catch {
        if (active) {
          setError("Network error while finishing Google sign-in.");
        }
      }
    };

    void completeLogin();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[#F5F6F9] dark:bg-[#0E0916] text-slate-900 dark:text-white">
      <div className="w-full max-w-sm rounded-3xl p-6 bg-[#FAFAFB] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/10 shadow-xl text-center space-y-4">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain !outline-none"
        />
        {error ? (
          <>
            <h1 className="text-lg font-bold">Sign-In Failed</h1>
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            <Link
              href="/login"
              className="block w-full py-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold text-sm transition-colors"
            >
              Back to Login
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-lg font-bold">Signing you in</h1>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Setting up your ChatSphere session...
            </p>
            <div className="flex justify-center py-2">
              <div className="w-6 h-6 border-2 border-[#9102E0] border-t-transparent rounded-full animate-spin" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

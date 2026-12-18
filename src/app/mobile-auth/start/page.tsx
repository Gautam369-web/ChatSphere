"use client";

import React, { useEffect, useRef, useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import Link from "next/link";

export default function MobileAuthStartPage() {
  const started = useRef(false);
  const [error, setError] = useState("");
  const [isLaunching, setIsLaunching] = useState(true);

  const launchGoogle = async () => {
    setError("");
    setIsLaunching(true);
    try {
      const challenge = new URLSearchParams(window.location.search).get("challenge");
      if (!challenge || !/^[a-f0-9]{64}$/.test(challenge)) {
        setError("Return to ChatSphere and start Google sign-in again.");
        setIsLaunching(false);
        return;
      }
      if (!(await getProviders())?.google) {
        setError("Google sign-in is unavailable. Please use email and password.");
        setIsLaunching(false);
        return;
      }
      await signIn("google", { callbackUrl: "/mobile-auth/complete?challenge=" + challenge });
    } catch {
      setError("Could not start Google Sign-In. Please try again.");
      setIsLaunching(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errParam = params.get("error");
    if (errParam) {
      setError("Google Sign-In was cancelled or failed. Tap below to try again.");
      setIsLaunching(false);
      return;
    }
    if (started.current) return;
    started.current = true;
    void launchGoogle();
  }, []);

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[#F5F6F9] dark:bg-[#0E0916] text-slate-900 dark:text-white">
      <div className="w-full max-w-sm rounded-3xl p-6 bg-[#FAFAFB] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/10 shadow-xl text-center space-y-4">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain !outline-none"
        />
        <h1 className="text-lg font-bold">Connecting to Google</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {error
            ? error
            : "Continue signing in with your Google account. You will return to ChatSphere automatically."}
        </p>

        {isLaunching && !error && (
          <div className="flex justify-center py-2">
            <div className="w-6 h-6 border-2 border-[#9102E0] border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        <button
          type="button" disabled={isLaunching}
          onClick={() => void launchGoogle()}
          className="w-full py-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold text-sm transition-colors cursor-pointer"
        >
          {isLaunching ? "Opening Google..." : "Try Google again"}
        </button>

        <Link
          href="/login"
          className="block text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white pt-1"
        >
          Back to Login
        </Link>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import { AdaptiveGlassButton } from "@/components/ui/AdaptiveGlass";

interface AndroidAuthBridge {
  openGoogleAuth?: (startUrl: string) => void;
}

function getAndroidAuthBridge(): AndroidAuthBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as { AndroidAuth?: AndroidAuthBridge }).AndroidAuth;
  return bridge && typeof bridge.openGoogleAuth === "function" ? bridge : null;
}

interface GoogleButtonProps {
  text?: string;
  callbackUrl?: string;
}

export function GoogleButton({ text = "Continue with Google", callbackUrl = "/chat" }: GoogleButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [hasNativeAuthBridge, setHasNativeAuthBridge] = useState(false);
  const [isAndroidWebView, setIsAndroidWebView] = useState(false);
  const [error, setError] = useState("");
  const [webViewNotice, setWebViewNotice] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const nativeBridge = Boolean(getAndroidAuthBridge());
    const isCapacitor = Boolean(
      (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
    );
    const isWvUa = /\bAndroid\b/i.test(navigator.userAgent) && /\bwv\b/i.test(navigator.userAgent);
    setHasNativeAuthBridge(nativeBridge);
    setIsAndroidWebView(isCapacitor || isWvUa);

    if (!nativeBridge) return;
    const handleFocus = (event: Event) => {
      if (event instanceof CustomEvent && event.detail?.visible === false) return;
      setIsLoading(false);
      if (window.document.visibilityState === "visible" && localStorage.getItem("cs.google.verifier")) {
        setError("If Google sign-in didn't finish, tap the button to try again.");
      }
    };
    window.addEventListener("chatsphere:app_visibility", handleFocus);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("chatsphere:app_visibility", handleFocus);
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setError("");
    const authBridge = getAndroidAuthBridge();
    if (authBridge?.openGoogleAuth) {
      setWebViewNotice(false);
      setIsLoading(true);
      try {
        const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
        const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
        localStorage.setItem("cs.google.verifier", verifier);
        authBridge.openGoogleAuth(window.location.origin + "/mobile-auth/start?challenge=" + hex(new Uint8Array(digest)));
        setTimeout(() => setIsLoading(false), 10000);
      } catch {
        setIsLoading(false);
        setWebViewNotice(true);
      }
      return;
    }

    if (isAndroidWebView && !hasNativeAuthBridge) {
      setWebViewNotice(true);
      return;
    }

    try {
      setIsLoading(true);
      if (!(await getProviders())?.google) {
        setError("Google sign-in is unavailable. Please use email and password.");
        setIsLoading(false);
        return;
      }
      await signIn("google", { callbackUrl });
    } catch {
      setError("Could not open Google. Check your connection and try again.");
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-2">
      <AdaptiveGlassButton
        size="lg"
        material="tinted"
        type="button"
        aria-label={isLoading ? "Opening Google" : text}
        onClick={handleGoogleSignIn}
        disabled={isLoading}
        className="w-full bg-white/90 hover:bg-white text-slate-800 dark:bg-white/10 dark:hover:bg-white/15 dark:text-slate-100 border border-black/10 dark:border-white/15"
      >
        {isLoading ? (
          <div className="w-5 h-5 border-2 border-[#9102E0] border-t-transparent rounded-full animate-spin" />
        ) : (
          <>
            {/* Official Google G SVG */}
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>{text}</span>
          </>
        )}
      </AdaptiveGlassButton>

      <div className="min-h-[20px]" aria-live="polite">
        {error ? (
          <p role="alert" className="text-xs text-center text-rose-700 dark:text-rose-300 leading-tight">{error}</p>
        ) : webViewNotice ? (
          <p role="status" className="text-[11px] text-[#7C02C0] dark:text-[#BC25FA] text-center px-2 leading-tight">
            Update the Android APK or open in your device browser to sign in with Google, or use Email &amp; Password below.
          </p>
        ) : (
          <span aria-hidden="true" className="text-xs select-none">&nbsp;</span>
        )}
      </div>
    </div>
  );
}

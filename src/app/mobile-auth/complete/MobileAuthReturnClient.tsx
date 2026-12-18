"use client";

import { signOut } from "next-auth/react";
import React, { useEffect, useState } from "react";

export function MobileAuthReturnClient({
  deepLink,
  email,
}: {
  deepLink: string;
  email: string;
}) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), 120000);
    // The temporary browser session is separate from the app's WebView session.
    let active = true;
    void signOut({ redirect: false, callbackUrl: "/login" }).catch(() => {}).then(() => {
      if (active) window.location.replace(deepLink);
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [deepLink]);

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[#F5F6F9] dark:bg-[#0E0916] text-slate-900 dark:text-white">
      <div className="w-full max-w-sm rounded-3xl p-6 bg-[#FAFAFB] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/10 shadow-xl text-center space-y-4">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain !outline-none"
        />
        <div className="space-y-1">
          <h1 className="text-lg font-bold">Signed in as {email}</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {expired
              ? "This link expired. Open ChatSphere and tap Continue with Google again."
              : "Tap Open ChatSphere if your app doesn't open automatically. This link works once for two minutes."}
          </p>
        </div>

        {!expired && <a
          href={deepLink}
          className="block w-full py-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold text-sm transition-colors"
        >
          Open ChatSphere
        </a>}
      </div>
    </div>
  );
}

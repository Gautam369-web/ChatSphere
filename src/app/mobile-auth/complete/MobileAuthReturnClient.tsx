"use client";

import React, { useEffect } from "react";

export function MobileAuthReturnClient({
  deepLink,
  email,
}: {
  deepLink: string;
  email: string;
}) {
  useEffect(() => {
    const timer = setTimeout(() => {
      window.location.replace(deepLink);
    }, 60);
    return () => clearTimeout(timer);
  }, [deepLink]);

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[#f6f7f8] dark:bg-[#08090a] text-slate-900 dark:text-white">
      <div className="w-full max-w-sm rounded-3xl p-6 bg-white dark:bg-[#121417] border border-black/10 dark:border-white/10 shadow-xl text-center space-y-4">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain !outline-none"
        />
        <div className="space-y-1">
          <h1 className="text-lg font-bold">Signed in as {email}</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Returning you to ChatSphere... If it does not open automatically, tap the button below.
          </p>
        </div>

        <a
          href={deepLink}
          className="block w-full py-3 rounded-full bg-[#25D366] hover:bg-[#1fb858] text-slate-950 font-semibold text-sm transition-colors"
        >
          Open ChatSphere
        </a>
      </div>
    </div>
  );
}

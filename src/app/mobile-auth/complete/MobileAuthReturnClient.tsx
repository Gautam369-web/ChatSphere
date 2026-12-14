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
    window.location.replace(deepLink);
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
            Returning you to ChatSphere... If it does not open automatically, tap the button below.
          </p>
        </div>

        <a
          href={deepLink}
          className="block w-full py-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold text-sm transition-colors"
        >
          Open ChatSphere
        </a>
      </div>
    </div>
  );
}

"use client";

import React, { useEffect } from "react";
import Link from "next/link";

export default function ChatError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Allow service worker offline recovery on reload if chunks drifted
  }, []);

  return (
    <div className="min-h-dvh w-full flex items-center justify-center p-6 bg-[#0E0916] text-[#FAFAFB]">
      <div className="w-full max-w-sm rounded-3xl p-6 bg-white/5 border border-white/15 backdrop-blur-md text-center space-y-4">
        <img
          src="/icons/logo.png"
          alt="ChatSphere"
          className="size-12 mx-auto object-contain !outline-none"
        />
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold">Unable to load ChatSphere</h1>
          <p className="text-xs text-slate-300 leading-relaxed">
            Your saved chats remain intact. Tap Reload to reconnect or open cached chats.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={() => {
              reset();
              window.location.replace("/chat");
            }}
            className="w-full py-2.5 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] font-semibold text-sm transition-colors cursor-pointer"
          >
            Reload ChatSphere
          </button>
          <Link
            href="/login"
            className="w-full py-2 rounded-full text-xs text-slate-300 hover:text-white transition-colors"
          >
            Switch Account / Sign In
          </Link>
        </div>
      </div>
    </div>
  );
}

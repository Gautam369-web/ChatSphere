"use client";

import { useEffect } from "react";
import { fastLogout } from "@/lib/logout";

export function StaleSessionReset({ userId }: { userId?: string }) {
  useEffect(() => {
    void fastLogout(userId);
  }, [userId]);

  return (
    <div className="relative isolate min-h-dvh flex items-center justify-center text-sm text-slate-600 dark:text-slate-300">
      <div className="liquid-backdrop">
        <div className="liquid-backdrop-grid" />
      </div>
      <div className="macos-glass-pill px-4 py-2 rounded-full">Resetting session...</div>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { fastLogout } from "@/lib/logout";

export function StaleSessionReset({ userId }: { userId?: string }) {
  useEffect(() => {
    void fastLogout(userId);
  }, [userId]);

  return (
    <div className="min-h-dvh flex items-center justify-center bg-white dark:bg-[#0b141a] text-sm text-slate-500">
      Resetting session...
    </div>
  );
}

"use client";

import { Check, CheckCheck, Clock } from "lucide-react";

interface MessageStatusTickProps {
  status?: string | null;
  isOptimistic?: boolean;
  clockSize?: "xs" | "sm";
}

/** Shared WhatsApp-style delivery tick indicator across bubbles, chat list previews, and instant rooms. */
export function MessageStatusTick({
  status,
  isOptimistic = false,
  clockSize = "sm",
}: MessageStatusTickProps) {
  if (status === "SEEN") {
    return (
      <CheckCheck
        className="w-3.5 h-3.5 text-[#EC4899] dark:text-[#FF4DC4] shrink-0"
        strokeWidth={2.5}
        aria-label="Seen"
      />
    );
  }

  if (status === "DELIVERED") {
    return (
      <CheckCheck
        className="w-3.5 h-3.5 text-slate-400 dark:text-[#C0C2D0] shrink-0"
        aria-label="Delivered"
      />
    );
  }

  if (isOptimistic || status === "SENDING") {
    const sizeClass = clockSize === "xs" ? "w-2.5 h-2.5" : "w-3 h-3";
    return (
      <Clock
        className={`${sizeClass} text-slate-400 dark:text-[#C0C2D0]/85 animate-spin shrink-0`}
        aria-label="Sending"
      />
    );
  }

  return (
    <Check
      className="w-3.5 h-3.5 text-slate-400 dark:text-[#C0C2D0]/80 shrink-0"
      aria-label="Sent"
    />
  );
}

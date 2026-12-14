"use client";

import React from "react";

interface TypingIndicatorBubbleProps {
  names: string[];
  showNames?: boolean;
}

/** WhatsApp-style animated 3-dot typing indicator bubble inside the message feed. */
export function TypingIndicatorBubble({
  names,
  showNames = false,
}: TypingIndicatorBubbleProps) {
  if (!names || names.length === 0) return null;

  const label = `${names.join(", ")} ${names.length > 1 ? "are" : "is"} typing`;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="flex justify-start mt-2 px-1 sm:px-2"
    >
      <div className="flex flex-col items-start max-w-[80%]">
        {showNames && (
          <span className="text-[11px] font-semibold text-indigo-600 dark:text-[#53bdeb] px-1.5 mb-0.5 truncate max-w-[200px]">
            {names.join(", ")}
          </span>
        )}
        <div className="bg-white dark:bg-[#202c33] border border-slate-200/75 dark:border-white/[0.06] rounded-[12px] rounded-tl-none px-3.5 py-2.5 shadow-xs flex items-center gap-1">
          <span
            className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-400 animate-bounce"
            style={{ animationDelay: "0ms", animationDuration: "900ms" }}
          />
          <span
            className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-400 animate-bounce"
            style={{ animationDelay: "160ms", animationDuration: "900ms" }}
          />
          <span
            className="w-2 h-2 rounded-full bg-slate-400 dark:bg-slate-400 animate-bounce"
            style={{ animationDelay: "320ms", animationDuration: "900ms" }}
          />
        </div>
      </div>
    </div>
  );
}

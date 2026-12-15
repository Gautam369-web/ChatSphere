"use client";

import type { HTMLAttributes, ReactNode } from "react";

export interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
  variant?: "panel" | "elevated" | "flat";
}

/**
 * Lightweight macOS-style clear frosted surface matching GlassCard's silhouette.
 * Use `variant="elevated"` for floating banners/toasts/dialogs over other UI so underlying glass never bleeds through,
 * and `variant="flat"` when nested inside another glass card or toolbar.
 */
export function SurfaceCard({
  children,
  className = "",
  variant = "panel",
  ...rest
}: SurfaceCardProps) {
  const corners = /(^|\s)!?rounded-/.test(className) ? "" : "rounded-[28px]";
  const position = /(^|\s)!?(?:fixed|absolute|sticky|static|relative)\b/.test(className)
    ? ""
    : "relative";
  const surface =
    variant === "elevated"
      ? "glass-elevated"
      : variant === "flat"
      ? "bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.09]"
      : "glass-panel";
  return (
    <div
      className={`${corners} ${surface} ${position} text-slate-900 dark:text-white ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

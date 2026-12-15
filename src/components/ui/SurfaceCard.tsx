"use client";

import type { HTMLAttributes, ReactNode } from "react";

export interface SurfaceCardProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

/**
 * Lightweight macOS-style clear frosted surface matching GlassCard's silhouette,
 * crisp specular top rim, and two-layer ambient shadow without WebGL2 overhead.
 * Automatically simplifies to crisp translucent tint when data-glass-tier="light".
 */
export function SurfaceCard({
  children,
  className = "",
  ...rest
}: SurfaceCardProps) {
  const corners = /(^|\s)!?rounded-/.test(className) ? "" : "rounded-[28px]";
  const position = /(^|\s)!?(?:fixed|absolute|sticky|static|relative)\b/.test(className)
    ? ""
    : "relative";
  return (
    <div
      className={`${corners} glass-panel ${position} text-slate-900 dark:text-white ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { resolvePresenceExitDelay } from "@/lib/utils";

export type PresencePhase = "entering" | "entered" | "exiting" | "exited";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Keeps conditionally rendered panels/sheets mounted briefly during close so
 * GPU CSS exit transitions finish before unmounting.
 */
export function useAnimatedPresence(open: boolean, durationMs = 220) {
  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<PresencePhase>(open ? "entered" : "exited");

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (prefersReducedMotion()) {
        setPhase("entered");
        return;
      }
      setPhase("entering");
      const raf = window.requestAnimationFrame(() => {
        setPhase("entered");
      });
      return () => window.cancelAnimationFrame(raf);
    }

    const delay = resolvePresenceExitDelay(durationMs, prefersReducedMotion());
    if (delay === 0) {
      setMounted(false);
      setPhase("exited");
      return;
    }

    setPhase("exiting");
    const timer = window.setTimeout(() => {
      setMounted(false);
      setPhase("exited");
    }, delay);
    return () => window.clearTimeout(timer);
  }, [open, durationMs]);

  return {
    mounted: open || mounted,
    isOpen: open,
    isExiting: phase === "exiting",
    phase,
  };
}

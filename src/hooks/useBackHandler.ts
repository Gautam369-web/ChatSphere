"use client";

import { useEffect, useRef } from "react";
import { registerBackHandler } from "@/lib/backNavigation";

/** Registers a priority-ordered Android hardware Back & popstate handler while active is true. */
export function useBackHandler(
  active: boolean,
  onBack: () => boolean | void,
  priority: number
): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    return registerBackHandler(priority, () => onBackRef.current());
  }, [active, priority]);
}

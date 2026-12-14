"use client";

import { useEffect, useState } from "react";
import {
  resolveAdaptiveGlassProfile,
  type AdaptiveGlassProfile,
} from "@/lib/utils";

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithCapabilities extends Navigator {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
  getBattery?: () => Promise<BatteryManagerLike>;
}

export interface AdaptiveGlassState extends AdaptiveGlassProfile {
  ready: boolean;
  isMobileViewport: boolean;
  memoryGb: number | null;
  cpuCores: number | null;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
}

const DEFAULT_SSR_STATE: AdaptiveGlassState = {
  ready: false,
  isMobileViewport: false,
  tier: "frosted",
  enableWebGL: false,
  enableWebGLControls: false,
  enableLiveBackdrop: false,
  blurPx: 10,
  reason: "mobile-device",
  memoryGb: null,
  cpuCores: null,
  batteryLevel: null,
  batteryCharging: null,
};

let currentState: AdaptiveGlassState = DEFAULT_SSR_STATE;
const listeners = new Set<(state: AdaptiveGlassState) => void>();
let initialized = false;
let cleanupGlobalWatchers: (() => void) | null = null;

function publish(next: AdaptiveGlassState) {
  currentState = next;
  if (typeof document !== "undefined") {
    document.documentElement.dataset.glassTier = next.tier;
  }
  for (const listener of listeners) {
    listener(next);
  }
}

function startCapabilityWatchers() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  const nav = navigator as NavigatorWithCapabilities;
  let batteryRef: BatteryManagerLike | null = null;

  const evaluate = () => {
    const memoryGb = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;
    const cpuCores =
      typeof nav.hardwareConcurrency === "number" ? nav.hardwareConcurrency : null;
    const saveData = Boolean(nav.connection?.saveData);
    const batteryLevel = batteryRef ? batteryRef.level : null;
    const batteryCharging = batteryRef ? batteryRef.charging : null;

    const isDesktopWide = window.innerWidth >= 768;
    const hasFinePointer =
      window.matchMedia("(pointer: fine)").matches ||
      window.matchMedia("(any-pointer: fine)").matches;
    const profile = resolveAdaptiveGlassProfile({
      isDesktopWide,
      hasFinePointer,
      reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      saveData,
      deviceMemoryGb: memoryGb,
      hardwareConcurrency: cpuCores,
      batteryLevel,
      batteryCharging,
    });

    publish({
      ...profile,
      ready: true,
      isMobileViewport: !isDesktopWide,
      memoryGb,
      cpuCores,
      batteryLevel,
      batteryCharging,
    });
  };

  evaluate();

  const reducedMq = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointerMq = window.matchMedia("(pointer: fine)");
  window.addEventListener("resize", evaluate, { passive: true });
  reducedMq.addEventListener?.("change", evaluate);
  pointerMq.addEventListener?.("change", evaluate);

  let cancelled = false;
  if (typeof nav.getBattery === "function") {
    nav
      .getBattery()
      .then((battery) => {
        if (cancelled) return;
        batteryRef = battery;
        battery.addEventListener("levelchange", evaluate);
        battery.addEventListener("chargingchange", evaluate);
        evaluate();
      })
      .catch(() => {});
  }

  cleanupGlobalWatchers = () => {
    cancelled = true;
    window.removeEventListener("resize", evaluate);
    reducedMq.removeEventListener?.("change", evaluate);
    pointerMq.removeEventListener?.("change", evaluate);
    if (batteryRef) {
      batteryRef.removeEventListener("levelchange", evaluate);
      batteryRef.removeEventListener("chargingchange", evaluate);
    }
    initialized = false;
  };
}

/**
 * Hardware-, memory-, and battery-aware adaptive Liquid Glass state.
 * Defaults to non-WebGL frosted on SSR/initial render so phones never mount
 * WebGL2 DOM-snapshot loops before adapting to RAM/battery limits.
 */
export function useAdaptiveGlass(): AdaptiveGlassState {
  const [state, setState] = useState<AdaptiveGlassState>(DEFAULT_SSR_STATE);

  useEffect(() => {
    listeners.add(setState);
    startCapabilityWatchers();
    setState(currentState);
    return () => {
      listeners.delete(setState);
      if (listeners.size === 0 && cleanupGlobalWatchers) {
        cleanupGlobalWatchers();
        cleanupGlobalWatchers = null;
      }
    };
  }, []);

  return state;
}

/**
 * Returns true only when the active adaptive tier enables full desktop WebGL2 LiquidGlass.
 */
export function useDesktopGlass(): boolean {
  return useAdaptiveGlass().enableWebGL;
}

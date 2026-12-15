"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { flushSync } from "react-dom";
import { sweepFrom, sweepPage } from "@/components/liquid-glass/glass-sweep";

export type Theme = "dark" | "light" | "system";
export type ThemeWaveSource =
  | Element
  | { currentTarget?: Element | null }
  | { x: number; y: number }
  | null
  | undefined;

interface ThemeContextType {
  theme: Theme;
  resolvedTheme: "dark" | "light";
  setTheme: (theme: Theme, source?: ThemeWaveSource) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "system",
  resolvedTheme: "dark",
  setTheme: () => {},
});

function syncThemeColorMeta(isDark: boolean) {
  if (typeof document === "undefined") return;
  const color = isDark ? "#0E0916" : "#F5F6F9";
  document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
    el.setAttribute("content", color);
  });
}

function resolveIsDark(t: Theme): boolean {
  if (typeof window === "undefined") return t === "dark";
  return t === "system"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : t === "dark";
}

function resolveWaveSource(source?: ThemeWaveSource): {
  at: { x: number; y: number };
  keep?: Element;
  under?: Element | null;
  span?: number;
  above?: number;
} {
  if (typeof window === "undefined") return { at: { x: 0, y: 0 } };
  const targetEl =
    source && typeof Element !== "undefined" && source instanceof Element
      ? source
      : source && "currentTarget" in source && source.currentTarget instanceof Element
      ? source.currentTarget
      : document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
      ? document.activeElement
      : null;

  if (targetEl && targetEl.isConnected) {
    const box = targetEl.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) {
      const origin = sweepFrom(targetEl, "center");
      return { ...origin, under: null };
    }
  }

  if (source && typeof source === "object" && "x" in source && "y" in source) {
    return { at: { x: source.x, y: source.y } };
  }

  return { at: { x: window.innerWidth / 2, y: window.innerHeight / 2 } };
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
}: {
  children: React.ReactNode;
  defaultTheme?: Theme;
}) {
  const [theme, setThemeState] = useState<Theme>(defaultTheme);
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");

  const applyThemeClass = useCallback((t: Theme) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const isDark = resolveIsDark(t);

    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    root.dataset.theme = isDark ? "dark" : "light";
    setResolvedTheme(isDark ? "dark" : "light");
    syncThemeColorMeta(isDark);
  }, []);

  useEffect(() => {
    let activeTheme: Theme = defaultTheme;
    try {
      const saved = localStorage.getItem("theme") as Theme | null;
      if (saved === "light" || saved === "dark" || saved === "system") {
        activeTheme = saved;
      }
    } catch {}

    setThemeState(activeTheme);
    applyThemeClass(activeTheme);

    if (typeof window === "undefined") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleMediaChange = () => {
      try {
        const currentSaved = (localStorage.getItem("theme") as Theme | null) || defaultTheme;
        if (currentSaved === "system") {
          applyThemeClass("system");
        }
      } catch {}
    };
    media.addEventListener("change", handleMediaChange);
    return () => media.removeEventListener("change", handleMediaChange);
  }, [defaultTheme, applyThemeClass]);

  const setTheme = useCallback(
    (newTheme: Theme, source?: ThemeWaveSource) => {
      try {
        localStorage.setItem("theme", newTheme);
      } catch {}

      const nextDark = resolveIsDark(newTheme);
      const root = typeof document !== "undefined" ? document.documentElement : null;
      const currentDark = root ? root.classList.contains("dark") : nextDark;

      const commitSync = () => {
        if (!root) return;
        root.setAttribute("data-theme-switching", "");
        flushSync(() => {
          setThemeState(newTheme);
          applyThemeClass(newTheme);
        });
        // Keep transitions suppressed across the ViewTransition post-state frame capture
        requestAnimationFrame(() => {
          root.removeAttribute("data-theme-switching");
        });
      };

      if (!root || nextDark === currentDark || root.hasAttribute("data-sweep")) {
        setThemeState(newTheme);
        applyThemeClass(newTheme);
        return;
      }

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced || typeof document.startViewTransition !== "function") {
        setThemeState(newTheme);
        applyThemeClass(newTheme);
        return;
      }

      const origin = resolveWaveSource(source);
      const startedGlassWave = sweepPage({
        ...origin,
        from: "center",
        colors: ["#430281", "#9102E0", "#BC25FA", "#F1DFFD"],
        under: null,
        work: Promise.resolve(),
        change: commitSync,
        tune: {
          gather: 0,
          snap: 85,
          letGo: 130,
          run: 450,
          wave: {
            anticipation: 0.02,
            travel: 1.5,
            rimFade: 0.6,
            hairlineLinger: 0.1,
            hairlineFade: 0.5,
            particleLife: 0.68,
            linger: -0.2,
            pull: 6,
            inhale: 14,
            gatherGlow: 0.14,
          },
        },
      });

      if (startedGlassWave) return;

      // Fallback radial clip-path reveal when WebGL2 sweep is unavailable
      const { x, y } = origin.at;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      root.setAttribute("data-theme-wave", "");
      const vt = document.startViewTransition(() => {
        commitSync();
      });
      vt.ready
        .then(() => {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 280,
              easing: "cubic-bezier(0.16, 1, 0.3, 1)",
              pseudoElement: "::view-transition-new(root)",
            }
          );
        })
        .catch(() => {});
      vt.finished
        .catch(() => {})
        .finally(() => {
          root.removeAttribute("data-theme-wave");
        });
    },
    [applyThemeClass]
  );

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;

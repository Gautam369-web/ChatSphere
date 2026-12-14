"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";

type Theme = "dark" | "light" | "system";

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "system",
  setTheme: () => {},
});

function syncThemeColorMeta(isDark: boolean) {
  if (typeof document === "undefined") return;
  const color = isDark ? "#08090a" : "#fbfbfc";
  document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
    el.setAttribute("content", color);
  });
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
}: {
  children: React.ReactNode;
  defaultTheme?: Theme;
}) {
  const [theme, setThemeState] = useState<Theme>(defaultTheme);

  const applyThemeClass = useCallback((t: Theme) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const isDark =
      t === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
        : t === "dark";

    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    root.dataset.theme = isDark ? "dark" : "light";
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

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    try {
      localStorage.setItem("theme", newTheme);
    } catch {}
    applyThemeClass(newTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export default ThemeProvider;

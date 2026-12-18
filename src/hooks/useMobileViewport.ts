"use client";

import { useEffect, useState } from "react";

// Locks fixed full-screen chat containers to the visual viewport when the mobile keyboard opens.
export function useMobileViewport() {
  const [viewport, setViewport] = useState<{ height?: number; offsetTop: number }>({
    offsetTop: 0,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const vv = window.visualViewport;
    if (!vv) return;

    const sync = () => {
      if (window.innerWidth >= 768) {
        setViewport((prev) =>
          prev.height === undefined && prev.offsetTop === 0 ? prev : { offsetTop: 0 }
        );
        return;
      }
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      const safeOffsetTop = Math.max(0, Math.round(vv.offsetTop));
      const keyboardOpen = window.innerHeight - vv.height > 40 || safeOffsetTop > 0;
      const nextHeight = keyboardOpen ? Math.round(vv.height) : undefined;
      setViewport((prev) => {
        if (prev.height === nextHeight && prev.offsetTop === (keyboardOpen ? safeOffsetTop : 0)) {
          return prev;
        }
        return keyboardOpen
          ? { height: nextHeight, offsetTop: safeOffsetTop }
          : { offsetTop: 0 };
      });
    };

    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("focusin", sync);
    window.addEventListener("focusout", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      window.removeEventListener("scroll", sync);
      window.removeEventListener("focusin", sync);
      window.removeEventListener("focusout", sync);
    };
  }, []);

  return viewport;
}

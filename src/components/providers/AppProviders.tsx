"use client";

import React, { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "./ThemeProvider";
import { registerNotificationServiceWorker } from "@/lib/notifications";
import { AppUpdatePrompt } from "@/components/ui/AppUpdatePrompt";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import { getGlassEngine, setGlassTempo } from "@/components/liquid-glass/engine";

if (typeof window !== "undefined") {
  setGlassTempo("quick");
}

export { useTheme };

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 1000 * 30, // 30s
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const { enableWebGLControls } = useAdaptiveGlass();

  useEffect(() => {
    setGlassTempo("quick");
    if (enableWebGLControls) {
      // Pre-warm the WebGL glass engine before first 3-dot / paperclip / theme click
      requestAnimationFrame(() => {
        getGlassEngine();
      });
    }
    registerNotificationServiceWorker().catch(() => {});
  }, [enableWebGLControls]);

  return (
    <SessionProvider refetchOnWindowFocus={false} refetchWhenOffline={false}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider defaultTheme="system">
          <AppUpdatePrompt />
          {children}
        </ThemeProvider>
      </QueryClientProvider>
    </SessionProvider>
  );
}

export default AppProviders;

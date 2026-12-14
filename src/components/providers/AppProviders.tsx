"use client";

import React, { useEffect, useState } from "react";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, useTheme } from "./ThemeProvider";
import { registerNotificationServiceWorker } from "@/lib/notifications";
import { AppUpdatePrompt } from "@/components/ui/AppUpdatePrompt";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import { setGlassTempo } from "@/components/liquid-glass";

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

  useAdaptiveGlass();

  useEffect(() => {
    setGlassTempo("quick");
    registerNotificationServiceWorker().catch(() => {});
  }, []);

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

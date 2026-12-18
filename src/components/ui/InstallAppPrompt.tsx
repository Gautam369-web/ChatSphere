"use client";

import React, { useEffect, useState } from "react";
import { Download, Share, MoreVertical, X } from "lucide-react";
import { useInstallPrompt } from "@/hooks/useInstallPrompt";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { AdaptiveGlassButton } from "@/components/ui/AdaptiveGlass";

interface InstallAppPromptProps {
  dismissKey?: string;
  alwaysShow?: boolean;
  flat?: boolean;
  className?: string;
}

export function InstallAppPrompt({
  dismissKey = "chatsphere_install_banner_dismissed",
  alwaysShow = false,
  flat = false,
  className = "",
}: InstallAppPromptProps) {
  const { isStandalone, platform, canNativeInstall, triggerInstall } = useInstallPrompt();
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showManualSteps, setShowManualSteps] = useState(false);

  useEffect(() => {
    if (!alwaysShow && typeof window !== "undefined" && localStorage.getItem(dismissKey) === "1") {
      setDismissed(true);
    }
    setReady(true);
  }, [alwaysShow, dismissKey]);

  if (!ready || isStandalone || (!alwaysShow && dismissed)) {
    return null;
  }

  const handleInstallClick = async () => {
    const result = await triggerInstall();
    if (result === "manual") {
      setShowManualSteps((prev) => !prev);
    }
  };

  return (
    <SurfaceCard
      variant={flat ? "flat" : "panel"}
      className={`rounded-2xl p-2.5 sm:p-3 space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="size-9 rounded-xl bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA] flex items-center justify-center shrink-0">
            <Download className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              Install ChatSphere App
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {canNativeInstall
                ? "Add to Home Screen for instant access"
                : "Use like a native phone app"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {flat ? (
            <button
              type="button"
              onClick={handleInstallClick}
              className="h-8 px-3 rounded-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] text-xs font-semibold transition active:scale-95 cursor-pointer"
            >
              Install
            </button>
          ) : (
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              onClick={handleInstallClick}
              className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
            >
              Install
            </AdaptiveGlassButton>
          )}
          {!alwaysShow && (
            <button
              type="button"
              aria-label="Dismiss install prompt"
              onClick={() => {
                if (typeof window !== "undefined") {
                  localStorage.setItem(dismissKey, "1");
                }
                setDismissed(true);
              }}
              className="size-8 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {showManualSteps && (
        <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-[#F5F6F9] dark:bg-[#171024] border border-[#E3E5EB] dark:border-white/[0.08] rounded-xl px-3 py-2 flex items-start gap-2 text-pretty">
          {platform === "ios" ? (
            <>
              <Share className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                In Safari, tap <strong>Share</strong> at the bottom and choose{" "}
                <strong>Add to Home Screen</strong>.
              </span>
            </>
          ) : (
            <>
              <MoreVertical className="w-3.5 h-3.5 text-[#9102E0] dark:text-[#BC25FA] shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Open your browser menu (<strong>⋮</strong>) and tap{" "}
                <strong>Add to Home screen</strong> or <strong>Install app</strong>.
              </span>
            </>
          )}
        </div>
      )}
    </SurfaceCard>
  );
}

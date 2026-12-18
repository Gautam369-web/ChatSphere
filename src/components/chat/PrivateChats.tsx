"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Lock } from "lucide-react";
import {
  AdaptiveGlassButton,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
} from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

export function usePrivateChats(
  user: string,
  active: string | null,
  select: (id: string | null) => void
) {
  const key = "chatsphere:hidden:v1:" + user;
  const read = (): string[] => {
    try {
      const ids = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(ids) && ids.every((x) => typeof x === "string")) return ids;
    } catch {}
    throw new Error("Device privacy settings unavailable");
  };
  const [ids, setIds] = useState<string[]>(() => {
    try {
      return read();
    } catch {
      return [];
    }
  });
  const [unavailable, setUnavailable] = useState(() => {
    try {
      read();
      return false;
    } catch {
      return true;
    }
  });
  const [allowed, allow] = useState("");
  const [request, ask] = useState<string | null>(null);
  const [verified, verify] = useState(false);
  const epoch = useRef(0);
  const close = useCallback(() => {
    epoch.current++;
    ask(null);
    verify(false);
  }, []);
  const lock = useCallback(() => {
    close();
    if (allowed) select(null);
    allow("");
  }, [allowed, select, close]);

  useEffect(() => {
    if (active !== allowed) allow("");
  }, [active, allowed]);

  useEffect(() => {
    const refresh = () => {
      try {
        setIds(read());
        setUnavailable(false);
      } catch {
        setUnavailable(true);
      }
    };
    refresh();
    const hide = () => {
      if (document.hidden) lock();
    };
    const sync = (e: StorageEvent) => {
      if (e.key === key || !e.key) {
        lock();
        refresh();
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", lock);
    window.addEventListener("storage", sync);
    const timer = allowed || verified ? setTimeout(lock, 120000) : undefined;
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", lock);
      window.removeEventListener("storage", sync);
    };
  }, [key, lock, verified, allowed]);

  function change(id: string, hide: boolean) {
    const next = read().filter((x) => x !== id);
    if (hide) next.push(id);
    localStorage.setItem(key, JSON.stringify(next));
    setIds(next);
    if (active === id) select(null);
    lock();
  }

  return {
    unavailable,
    ids,
    allowed,
    request,
    ask,
    verified,
    verify,
    close,
    lock,
    change,
    epoch,
    enter(id: string) {
      close();
      allow(id);
      select(id);
    },
  };
}

export function PrivateChats({
  gate,
  items,
  onEnter,
}: {
  gate: ReturnType<typeof usePrivateChats>;
  items: { id: string; title: string }[];
  onEnter: () => void;
}) {
  const [error, report] = useState("");
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");
  const hiding = !!gate.request;

  return (
    <AdaptiveGlassDialog
      open
      onOpenChange={(v) => {
        if (!v) gate.close();
      }}
    >
      <AdaptiveGlassDialogContent className="!h-[min(26rem,80dvh)] max-h-[82dvh] flex flex-col !overflow-hidden">
        <AdaptiveGlassDialogIcon className="bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA]">
          <Lock className="w-5 h-5" />
        </AdaptiveGlassDialogIcon>
        <AdaptiveGlassDialogTitle>
          {hiding ? "Hide and lock chat" : "Private chats"}
        </AdaptiveGlassDialogTitle>
        <AdaptiveGlassDialogDescription>
          {gate.verified
            ? "Opening one chat grants up to two minutes. Leaving it or switching apps locks it again."
            : "Enter your account PIN online. This hides chats in this app on this device only. Notifications and calls may still appear. Clearing site data removes this lock."}
        </AdaptiveGlassDialogDescription>

        <div className="mt-3 flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-3 text-left">
          {gate.verified ? (
            <div className="space-y-2">
              {!items.length && (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                  No hidden chats. Use a chat’s options to hide it.
                </p>
              )}
              {items.map((item) => (
                <SurfaceCard
                  key={item.id}
                  variant="flat"
                  className="flex items-center justify-between gap-2 rounded-2xl p-2.5"
                >
                  <button
                    type="button"
                    className="flex-1 text-left px-2 py-1 text-sm font-medium break-all cursor-pointer"
                    onClick={() => {
                      onEnter();
                      gate.enter(item.id);
                    }}
                  >
                    {item.title}
                  </button>
                  <AdaptiveGlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    onClick={() => {
                      try {
                        gate.change(item.id, false);
                      } catch {
                        report("Could not update device storage.");
                      }
                    }}
                    className="shrink-0"
                  >
                    Unhide
                  </AdaptiveGlassButton>
                </SurfaceCard>
              ))}
            </div>
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy || pin.length !== 4) return;
                const ticket = gate.epoch.current;
                setBusy(true);
                report("");
                setPin("");
                try {
                  const r = await fetch("/api/auth/passcode", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "verify", passcode: pin }),
                  });
                  const result = await r.json();
                  if (ticket !== gate.epoch.current || document.hidden) return;
                  if (!r.ok || result.success !== true) {
                    report(result.error || "PIN verification failed.");
                    return;
                  }
                  if (gate.request) gate.change(gate.request, true);
                  else gate.verify(true);
                } catch {
                  report("Check your connection and device storage, then try again.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <input
                aria-label="Private chat PIN"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="4-digit PIN"
                className="w-full min-h-[44px] bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] rounded-2xl px-4 text-center font-mono text-base tracking-[0.45em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
              <AdaptiveGlassButton
                type="submit"
                size="md"
                material="tinted"
                disabled={busy || pin.length !== 4}
                className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
              >
                {busy ? "Checking…" : hiding ? "Hide chat" : "Unlock private chats"}
              </AdaptiveGlassButton>
            </form>
          )}
          <p
            role={error ? "alert" : undefined}
            aria-live="polite"
            className={`min-h-[20px] text-xs font-medium text-rose-600 dark:text-rose-300 ${error ? "" : "invisible select-none"}`}
          >
            {error || "\u00A0"}
          </p>
        </div>

        <AdaptiveGlassDialogFooter>
          <AdaptiveGlassDialogClose onClick={gate.close}>Close</AdaptiveGlassDialogClose>
        </AdaptiveGlassDialogFooter>
      </AdaptiveGlassDialogContent>
    </AdaptiveGlassDialog>
  );
}

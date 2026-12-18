"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, MapPin, Image as ImageIcon, Send } from "lucide-react";
import {
  AdaptiveGlassButton,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassSelect,
} from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

type Entry = {
  id: string;
  kind: "note" | "photo" | "location";
  mine: boolean;
  body?: string;
  expiresAt: string;
};

const insetField =
  "w-full rounded-2xl px-3.5 py-2.5 text-base sm:text-sm bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45";

async function write(url: string, data: object) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    keepalive: "kind" in data && data.kind === "stop",
  });
  if (!response.ok) throw new Error("Share unavailable");
  return response;
}

export function TimedShares({
  chat,
  title,
  close,
}: {
  chat: string;
  title: string;
  close: () => void;
}) {
  const url = "/api/drops?chat=" + encodeURIComponent(chat);
  const [minutes, setMinutes] = useState("1");
  const [sharing, setSharing] = useState(false);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const entries = useQuery<Entry[]>({
    queryKey: ["drops", chat],
    retry: false,
    gcTime: 0,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error("Unavailable");
      return response.json();
    },
  });

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const hide = () => {
      if (document.hidden) {
        setSharing(false);
        setImage("");
      }
      setNow(Date.now());
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  useEffect(() => {
    if (!sharing) return;
    let active = true;
    let pending = false;
    const fail = () => {
      if (active) {
        setSharing(false);
        setError("Location unavailable. Check permission and connectivity.");
      }
    };
    const update = () => {
      if (!navigator.geolocation) return fail();
      if (pending) return;
      pending = true;
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (!active) return;
          write(url, { kind: "location", lat: coords.latitude, lng: coords.longitude })
            .catch(fail)
            .finally(() => {
              pending = false;
            });
        },
        fail,
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 }
      );
    };
    update();
    const refresh = setInterval(update, 20000);
    const end = setTimeout(() => setSharing(false), 900000);
    return () => {
      active = false;
      clearInterval(refresh);
      clearTimeout(end);
      void write(url, { kind: "stop" }).catch(() => {});
    };
  }, [sharing, url]);

  async function submit(data: object, form?: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await write(url, data);
      if (res.status === 200) {
        const photo = await res.json();
        if (!document.hidden) setImage(photo.body);
      }
      form?.reset();
      await entries.refetch();
    } catch {
      setError("Could not complete this action. Check your connection or refresh.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdaptiveGlassDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <AdaptiveGlassDialogContent className="max-h-[82dvh] overflow-y-auto">
        <AdaptiveGlassDialogIcon className="bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA]">
          <Clock className="w-5 h-5" />
        </AdaptiveGlassDialogIcon>
        <AdaptiveGlassDialogTitle>Timed shares · {title}</AdaptiveGlassDialogTitle>
        <AdaptiveGlassDialogDescription>
          Only visible here. The other person can still take screenshots.
        </AdaptiveGlassDialogDescription>

        {image ? (
          <div className="mt-3 space-y-3">
            <img
              src={image}
              alt="One-time photo"
              className="max-h-[50dvh] rounded-2xl object-contain mx-auto"
            />
            <AdaptiveGlassButton
              type="button"
              size="sm"
              material="tinted"
              onClick={() => setImage("")}
              className="w-full"
            >
              Close photo permanently
            </AdaptiveGlassButton>
          </div>
        ) : (
          <div className="mt-3 space-y-3 text-sm text-left">
            <form
              className="space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                void submit(
                  { kind: "note", text: fields.get("text"), minutes: Number(minutes) },
                  e.currentTarget
                );
              }}
            >
              <textarea
                name="text"
                aria-label="Timed message"
                className={insetField}
                placeholder="Write a disappearing message"
                required
                rows={2}
                maxLength={2000}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <AdaptiveGlassSelect
                  label={<span className="sr-only">Expires after</span>}
                  name="minutes"
                  value={minutes}
                  onValueChange={(val) => setMinutes(val || "1")}
                  options={[
                    { value: "1", label: "1 minute" },
                    { value: "60", label: "1 hour" },
                    { value: "1440", label: "24 hours" },
                  ]}
                  className="!w-36"
                />
                <AdaptiveGlassButton
                  type="submit"
                  size="sm"
                  material="tinted"
                  disabled={busy}
                  className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send timed</span>
                </AdaptiveGlassButton>
              </div>
            </form>

            <SurfaceCard variant="flat" className="p-3 rounded-2xl">
              <form
                className="space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const file = new FormData(form).get("image");
                  if (!(file instanceof File) || file.size > 1000000) {
                    return setError("Choose a JPG, PNG or WebP up to 1 MB.");
                  }
                  const reader = new FileReader();
                  reader.onerror = () => setError("Unable to read this photo.");
                  reader.onload = () => void submit({ kind: "photo", image: reader.result }, form);
                  reader.readAsDataURL(file);
                }}
              >
                <input
                  type="file"
                  name="image"
                  required
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="One-time photo"
                  className="block w-full text-xs text-slate-600 dark:text-slate-300"
                />
                <AdaptiveGlassButton
                  type="submit"
                  size="sm"
                  material="tinted"
                  disabled={busy}
                >
                  <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send view-once photo</span>
                </AdaptiveGlassButton>
              </form>
            </SurfaceCard>

            <SurfaceCard variant="flat" className="p-3 rounded-2xl space-y-2">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Live coordinates update for up to 15 minutes while this panel stays visible. The last point expires within 30 seconds.
              </p>
              <AdaptiveGlassButton
                type="button"
                size="sm"
                material="tinted"
                onClick={() => {
                  setError("");
                  setSharing(!sharing);
                }}
                className={sharing ? "bg-rose-500/12 text-rose-600 dark:text-rose-300 border border-rose-500/25" : ""}
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{sharing ? "Stop sharing location" : "Share live location"}</span>
              </AdaptiveGlassButton>
            </SurfaceCard>

            <p
              role={entries.isError || error ? "alert" : undefined}
              aria-live="polite"
              className={`min-h-[18px] text-xs font-medium text-rose-600 dark:text-rose-300 ${
                entries.isError || error ? "" : "invisible select-none"
              }`}
            >
              {entries.isError || error ? error || "Unable to load shares." : "\u00A0"}
            </p>
            {!entries.isError &&
              entries.data
                ?.filter((row) => Date.parse(row.expiresAt) > now)
                .map((row) => (
                  <SurfaceCard
                    key={row.id}
                    variant="flat"
                    className="p-3 rounded-2xl break-words space-y-1"
                  >
                    <small className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      {row.mine ? "You" : title} · {Math.ceil((Date.parse(row.expiresAt) - now) / 1000)}s left
                    </small>
                    {row.kind === "photo" ? (
                      row.mine ? (
                        <p className="text-xs font-medium">One-time photo sent</p>
                      ) : (
                        <AdaptiveGlassButton
                          type="button"
                          size="sm"
                          material="tinted"
                          disabled={busy}
                          onClick={() => void submit({ kind: "open", id: row.id })}
                        >
                          Open photo once
                        </AdaptiveGlassButton>
                      )
                    ) : (
                      <p className="text-sm">
                        {row.kind === "location" ? "Location · " : ""}
                        {row.body}
                      </p>
                    )}
                  </SurfaceCard>
                ))}
          </div>
        )}

        <AdaptiveGlassDialogFooter>
          <AdaptiveGlassDialogClose onClick={close}>Done</AdaptiveGlassDialogClose>
        </AdaptiveGlassDialogFooter>
      </AdaptiveGlassDialogContent>
    </AdaptiveGlassDialog>
  );
}

"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AdaptiveGlassButton, AdaptiveGlassDialog, AdaptiveGlassDialogContent, AdaptiveGlassDialogTitle, AdaptiveGlassDialogDescription } from "@/components/ui/AdaptiveGlass";

type Entry = { id: string; kind: "note" | "photo" | "location"; mine: boolean; body?: string; expiresAt: string };

async function write(url: string, data: object) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data), keepalive: "kind" in data && data.kind === "stop" });
  if (!response.ok) throw new Error("Share unavailable");
  return response;
}

export function TimedShares({ chat, title, close }: { chat: string; title: string; close: () => void }) {
  const url = "/api/drops?chat=" + encodeURIComponent(chat);
  const [sharing, setSharing] = useState(false);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const entries = useQuery<Entry[]>({
    queryKey: ["drops", chat], retry: false, gcTime: 0, refetchInterval: 5000,
    queryFn: async () => {
      const response = await fetch(url, {cache: "no-store"});
      if (!response.ok) throw new Error("Unavailable");
      return response.json();
    },
  });

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const hide = () => {
      if (document.hidden) { setSharing(false); setImage(""); }
      setNow(Date.now());
    };
    document.addEventListener("visibilitychange", hide);
    return () => { clearInterval(tick); document.removeEventListener("visibilitychange", hide); };
  }, []);

  useEffect(() => {
    if (!sharing) return;
    let active = true;
    let pending = false;
    const fail = () => {
      if (active) { setSharing(false); setError("Location unavailable. Check permission and connectivity."); }
    };
    const update = () => {
      if (!navigator.geolocation) return fail();
      if (pending) return;
      pending = true;
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        if (!active) return;
        write(url, { kind: "location", lat: coords.latitude, lng: coords.longitude })
          .catch(fail).finally(() => { pending = false; });
      }, fail, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
    };
    update();
    const refresh = setInterval(update, 10000);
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
    } catch { setError("Could not complete this action. Check your connection or refresh."); }
    finally { setBusy(false); }
  }

  return <AdaptiveGlassDialog open onOpenChange={open => { if (!open) close(); }}>
    <AdaptiveGlassDialogContent className="max-h-[82dvh] overflow-y-auto">
      <AdaptiveGlassDialogTitle>Timed shares · {title}</AdaptiveGlassDialogTitle>
      <AdaptiveGlassDialogDescription>Only visible here. The other person can still take screenshots.</AdaptiveGlassDialogDescription>
      {image ? <div>
        <img src={image} alt="One-time photo" className="max-h-[50dvh] object-contain mx-auto" />
        <button className="p-3" onClick={() => setImage("")}>Close photo permanently</button>
      </div> : <div className="space-y-3 text-sm text-left">
        <form className="space-y-2" onSubmit={e => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          void submit({kind:"note",text:fields.get("text"),minutes:Number(fields.get("minutes"))}, e.currentTarget);
        }}>
          <textarea name="text" aria-label="Timed message" className="glass-panel w-full rounded-xl p-3" placeholder="Write a disappearing message" required maxLength={2000}/>
          <div className="flex items-center justify-between">
            <select aria-label="Expires after" name="minutes" className="macos-glass-pill p-2 rounded-full">
              <option value="1">1 minute</option><option value="60">1 hour</option><option value="1440">24 hours</option>
            </select>
            <AdaptiveGlassButton type="submit" disabled={busy}>Send timed</AdaptiveGlassButton>
          </div>
        </form>
        <form className="glass-panel p-3 rounded-xl" onSubmit={e=>{
          e.preventDefault();
          const form=e.currentTarget;
          const file=new FormData(form).get("image");
          if (!(file instanceof File) || file.size > 1000000) return setError("Choose a JPG, PNG or WebP up to 1 MB.");
          const reader=new FileReader();
          reader.onerror=()=>setError("Unable to read this photo.");
          reader.onload=()=>void submit({kind:"photo",image:reader.result},form);
          reader.readAsDataURL(file);
        }}>
          <input type="file" name="image" required accept="image/jpeg,image/png,image/webp" aria-label="One-time photo" className="block w-full text-xs"/>
          <button disabled={busy} className="mt-2 font-semibold py-2">Send view-once photo</button>
        </form>
        <p className="text-xs">Live coordinates update for up to 15 minutes while this panel stays visible. The last point expires within 30 seconds.</p>
        <button className="macos-glass-pill p-3 rounded-full" onClick={()=>{setError("");setSharing(!sharing);}}>
          {sharing ? "Stop sharing location" : "Share live location"}
        </button>
        {(entries.isError || error) && <p role="alert">{error || "Unable to load shares."}</p>}
        {!entries.isError && entries.data?.filter(row=>Date.parse(row.expiresAt)>now).map(row=>
          <div key={row.id} className="glass-panel p-3 rounded-xl break-words">
            <small>{row.mine ? "You" : title} · {Math.ceil((Date.parse(row.expiresAt)-now)/1000)}s left</small>
            {row.kind==="photo" ? row.mine ? <p>One-time photo sent</p> :
              <button disabled={busy} className="block py-2 font-semibold" onClick={()=>void submit({kind:"open",id:row.id})}>Open photo once</button>
              : <p>{row.kind==="location" ? "Location · " : ""}{row.body}</p>}
          </div>)}
        <button className="w-full py-3" onClick={close}>Done</button>
      </div>}
    </AdaptiveGlassDialogContent>
  </AdaptiveGlassDialog>;
}

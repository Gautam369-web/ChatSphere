"use client";

import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Phone, Video, RefreshCw } from "lucide-react";
import { AdaptiveGlassButton, AdaptiveGlassTabs } from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { formatCallSummaryText, parseCallLogContent } from "@/lib/utils";

type Chat = { id: string; title: string; group: boolean };
type Call = ReturnType<typeof parseCallLogContent> & { id: string; conversationId: string; outgoing: boolean; createdAt: string };
type Story = { id: string; text: string; author: { name: string; username: string }; expiresAt: string; mine: boolean };
type Poll = { id: string; conversationId: string; question: string; options: string[]; choice?: number; totals: number[]; mine: boolean; closed: boolean };
export type Section = "Calls" | "Status" | "Polls";
const field = "w-full macos-glass-pill rounded-2xl px-3 py-2.5 text-sm text-slate-900 dark:text-white";
const action = "min-h-11 px-3 text-sm font-semibold text-purple-800 dark:text-purple-300 disabled:opacity-50";

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load updates");
  return response.json();
}

export function ActivityPanel({ section, chats, user, back, open }: {
  section: Section; chats: Chat[]; user: string; back: () => void; open: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "missed">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const calls = useInfiniteQuery({
    queryKey: ["calls", user], enabled: section === "Calls", initialPageParam: "",
    queryFn: ({ pageParam }) => read<{ calls: Call[]; next: string | null }>("/api/calls?cursor=" + encodeURIComponent(pageParam)),
    getNextPageParam: page => page.next, retry: false,
  });
  const stories = useQuery({ queryKey: ["stories", user], enabled: section === "Status",
    queryFn: () => read<Story[]>("/api/stories"), refetchInterval: 15000, retry: false, gcTime: 0 });
  const polls = useQuery({ queryKey: ["polls", user], enabled: section === "Polls",
    queryFn: () => read<Poll[]>("/api/polls"), refetchInterval: 10000, retry: false, gcTime: 0 });
  const query = section === "Calls" ? calls : section === "Status" ? stories : polls;
  const groups = chats.filter(c => c.group);
  const entries = calls.data?.pages.flatMap(p => p.calls).filter(c=>chats.some(chat=>chat.id===c.conversationId)).filter(c => filter === "all" || (!c.outgoing && c.outcome === "missed")) ?? [];
  const visible = stories.data?.filter(s => Date.parse(s.expiresAt) > Date.now()) ?? [];

  async function save(body: object, form?: HTMLFormElement, removeId?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const url = section === "Status" ? "/api/stories" : "/api/polls";
      const response = await fetch(removeId ? url + "?id=" + encodeURIComponent(removeId) : url, {
        method: removeId ? "DELETE" : "POST", headers: { "Content-Type": "application/json" },
        body: removeId ? undefined : JSON.stringify(body),
      });
      if (!response.ok) {
        setError(response.status === 429 ? "Please wait a minute before posting again." :
          response.status === 400 ? "Enter a question and 2 to 6 different options." : "Could not save. Refresh and try again.");
        return;
      }
      form?.reset();
      await query.refetch();
    } catch { setError("Check your connection and try again."); }
    finally { setBusy(false); }
  }

  return <section aria-label={section} className="flex flex-col h-full min-h-0 text-slate-900 dark:text-white">
    <header className="glass-panel flex items-center justify-between px-3 py-3">
      <button className={action} onClick={back} aria-label="Back to chats"><ArrowLeft size={20} /></button>
      <h2 className="font-bold text-xl">{section}</h2>
      <button className={action} aria-label="Refresh activity" onClick={() => void query.refetch()}><RefreshCw size={18} /></button>
    </header>
    <div className="overflow-y-auto p-3 pb-28 md:pb-6 space-y-3">
      {query.isLoading && <p role="status">Loading…</p>}
      {(error || query.isError) && <p role="alert">{error || "Could not load. Tap refresh to retry."}</p>}
      {section === "Calls" && <>
        <AdaptiveGlassTabs aria-label="Call filters" value={filter} onValueChange={setFilter}
          options={[{ value: "all", label: "All calls" }, { value: "missed", label: "Missed" }]} />
        {entries.map(c => {
          const Icon = c.callType === "video" ? Video : Phone;
          return <button key={c.id} onClick={() => open(c.conversationId)}
            className="glass-panel flex items-center gap-3 text-left w-full rounded-2xl p-3">
            <Icon className={c.outcome === "missed" ? "text-rose-500" : "text-purple-500"} size={19} />
            <span className="min-w-0"><strong className="block truncate">{chats.find(x => x.id === c.conversationId)?.title || "Open chat"}</strong>
            <span className="block text-xs">{c.outgoing ? "Outgoing" : "Incoming"} · {formatCallSummaryText(c)}</span>
            <time className="text-xs opacity-75">{new Date(c.createdAt).toLocaleString()}</time></span>
          </button>;
        })}
        {calls.isSuccess && !entries.length && <p>No matching calls.</p>}
        {calls.hasNextPage && <button className={action} disabled={calls.isFetchingNextPage} onClick={() => void calls.fetchNextPage()}>Older calls</button>}
      </>}
      {section === "Status" && <>
        <SurfaceCard className="p-3">
          <form className="space-y-2" onSubmit={e => {
            e.preventDefault();
            const text = String(new FormData(e.currentTarget).get("text")).trim();
            if (text) void save({ text }, e.currentTarget);
          }}>
            <textarea name="text" className={field} aria-label="Status text" required maxLength={500} placeholder="Share an update…" />
            <p className="text-xs">Visible to your accepted contacts for 24 hours.</p>
            <AdaptiveGlassButton type="submit" disabled={busy}>Post status</AdaptiveGlassButton>
          </form>
        </SurfaceCard>
        {stories.isSuccess && !visible.length && <p>No recent updates.</p>}
        {visible.map(s => <SurfaceCard key={s.id} className="p-4">
          <strong>{s.mine ? "You" : s.author.name || s.author.username}</strong>
          <p className="my-3 text-lg whitespace-pre-wrap break-words">{s.text}</p>
          <small>Expires {new Date(s.expiresAt).toLocaleTimeString()}</small>
          {s.mine && <button disabled={busy} className={action} onClick={() => void save({}, undefined, s.id)}>Delete status</button>}
        </SurfaceCard>)}
      </>}
      {section === "Polls" && <>
        {groups.length ? <SurfaceCard className="p-3">
          <form className="space-y-2" onSubmit={e => {
            e.preventDefault();
            const values = new FormData(e.currentTarget);
            const options = String(values.get("options")).split("\n").map(v => v.trim()).filter(Boolean);
            void save({ action: "create", conversationId: values.get("group"), question: values.get("question"), options }, e.currentTarget);
          }}>
            <select aria-label="Poll group" className={field} name="group" required defaultValue="">
              <option value="" disabled>Choose a group</option>
              {groups.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            <input required className={field} name="question" aria-label="Question" placeholder="Ask a question" maxLength={160} />
            <textarea required className={field} name="options" aria-label="Poll options" placeholder="2–6 choices, one per line" rows={3} maxLength={486} />
            <AdaptiveGlassButton type="submit" disabled={busy}>Create poll</AdaptiveGlassButton>
          </form>
        </SurfaceCard> : <p>Join a group to create a poll.</p>}
        {polls.data?.filter(p=>groups.some(g=>g.id===p.conversationId)).map(p => <SurfaceCard key={p.id} className="p-3 space-y-2">
          <small>{groups.find(g => g.id === p.conversationId)?.title} · {p.closed ? "Closed" : "Choose one"}</small>
          <h3 className="font-semibold break-words">{p.question}</h3>
          {p.options.map((o,i) => <button key={i} className={field + " text-left break-words aria-pressed:ring-2 ring-purple-500"}
            disabled={p.closed || busy} aria-pressed={p.choice === i} onClick={() => void save({ action: "vote", id: p.id, choice: i })}>
            {p.choice === i && "✓ "}{o} · {p.totals[i]}
          </button>)}
          {p.mine && !p.closed && <button className={action} disabled={busy} onClick={() => void save({ action: "close", id: p.id })}>Close poll</button>}
        </SurfaceCard>)}
      </>}
    </div>
  </section>;
}

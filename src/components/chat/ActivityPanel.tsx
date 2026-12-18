"use client";

import { useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Phone, Video, RefreshCw, Trash2, BarChart3 } from "lucide-react";
import {
  AdaptiveGlassButton,
  AdaptiveGlassSelect,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { formatCallSummaryText, parseCallLogContent } from "@/lib/utils";

type Chat = { id: string; title: string; group: boolean };
type Call = ReturnType<typeof parseCallLogContent> & { id: string; conversationId: string; outgoing: boolean; createdAt: string };
type Story = { id: string; text: string; author: { name: string; username: string }; expiresAt: string; mine: boolean };
type Poll = { id: string; conversationId: string; question: string; options: string[]; choice?: number; totals: number[]; mine: boolean; closed: boolean };
export type Section = "Calls" | "Status" | "Polls";
const insetField =
  "w-full rounded-2xl px-3.5 py-2.5 text-base sm:text-sm bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45";

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load updates");
  return response.json();
}

export function ActivityPanel({ section, chats, user, back, open }: {
  section: Section; chats: Chat[]; user: string; back: () => void; open: (id: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | "missed">("all");
  const [pollGroup, setPollGroup] = useState("");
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
  const entries = calls.data?.pages.flatMap(p => p.calls).filter(c => chats.some(chat => chat.id === c.conversationId)).filter(c => filter === "all" || (!c.outgoing && c.outcome === "missed")) ?? [];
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
      if ("action" in body && (body as { action?: string }).action === "create") {
        setPollGroup("");
      }
      await query.refetch();
    } catch { setError("Check your connection and try again."); }
    finally { setBusy(false); }
  }

  return (
    <section aria-label={section} className="flex flex-col h-full min-h-0 text-slate-900 dark:text-white">
      <header className="glass-panel rounded-none border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 shrink-0">
        <AdaptiveGlassButton
          size="sm"
          material="tinted"
          onClick={back}
          aria-label="Back to chats"
          className="size-9 !px-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </AdaptiveGlassButton>
        <h2 className="font-bold text-lg tracking-tight">{section}</h2>
        <AdaptiveGlassButton
          size="sm"
          material="clear"
          tint={0.14}
          onClick={() => void query.refetch()}
          aria-label="Refresh activity"
          className="size-9 !px-0"
        >
          <RefreshCw className={`w-4 h-4 ${query.isFetching ? "animate-spin text-[#9102E0] dark:text-[#BC25FA]" : ""}`} aria-hidden="true" />
        </AdaptiveGlassButton>
      </header>

      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-6 space-y-3">
        {query.isLoading && (
          <p role="status" className="text-xs text-slate-500 dark:text-slate-400 px-1">
            Loading…
          </p>
        )}
        {(error || query.isError) && (
          <div
            role="alert"
            className="p-3 rounded-2xl text-xs bg-rose-50 dark:bg-rose-950/35 border border-rose-500/35 text-rose-700 dark:text-rose-300"
          >
            {error || "Could not load. Tap refresh to retry."}
          </div>
        )}

        {section === "Calls" && (
          <>
            <div className="max-w-full overflow-x-auto no-scrollbar pb-0.5">
              <AdaptiveGlassTabs
                size="sm"
                aria-label="Call filters"
                value={filter}
                onValueChange={setFilter}
                options={[
                  { value: "all", label: "All calls" },
                  { value: "missed", label: "Missed" },
                ]}
              />
            </div>

            {entries.map((c) => {
              const Icon = c.callType === "video" ? Video : Phone;
              const isMissed = c.outcome === "missed";
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => open(c.conversationId)}
                  className="glass-panel flex items-center gap-3 text-left w-full rounded-2xl p-3.5 hover:brightness-[1.02] transition cursor-pointer"
                >
                  <span
                    className={`size-9 rounded-full flex items-center justify-center shrink-0 ${
                      isMissed
                        ? "bg-rose-500/12 text-rose-500"
                        : "bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA]"
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block text-sm font-semibold truncate">
                      {chats.find(x => x.id === c.conversationId)?.title || "Open chat"}
                    </strong>
                    <span className="block text-xs text-slate-600 dark:text-slate-300">
                      {c.outgoing ? "Outgoing" : "Incoming"} · {formatCallSummaryText(c)}
                    </span>
                    <time className="text-[11px] text-slate-500 dark:text-slate-400">
                      {new Date(c.createdAt).toLocaleString()}
                    </time>
                  </span>
                </button>
              );
            })}
            {calls.isSuccess && !entries.length && (
              <SurfaceCard className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 rounded-2xl">
                No matching calls.
              </SurfaceCard>
            )}
            {calls.hasNextPage && (
              <AdaptiveGlassButton
                size="sm"
                material="tinted"
                disabled={calls.isFetchingNextPage}
                onClick={() => void calls.fetchNextPage()}
                className="w-full"
              >
                {calls.isFetchingNextPage ? "Loading…" : "Older calls"}
              </AdaptiveGlassButton>
            )}
          </>
        )}

        {section === "Status" && (
          <>
            <SurfaceCard className="p-4 rounded-[24px]">
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = String(new FormData(e.currentTarget).get("text")).trim();
                  if (text) void save({ text }, e.currentTarget);
                }}
              >
                <textarea
                  name="text"
                  className={insetField}
                  aria-label="Status text"
                  required
                  maxLength={500}
                  rows={3}
                  placeholder="Share an update…"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Visible to your accepted contacts for 24 hours.
                  </p>
                  <AdaptiveGlassButton
                    type="submit"
                    size="sm"
                    material="tinted"
                    disabled={busy}
                    className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                  >
                    Post status
                  </AdaptiveGlassButton>
                </div>
              </form>
            </SurfaceCard>

            {stories.isSuccess && !visible.length && (
              <SurfaceCard className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 rounded-2xl">
                No recent updates.
              </SurfaceCard>
            )}
            {visible.map((s) => (
              <SurfaceCard key={s.id} className="p-4 rounded-[24px] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-sm font-semibold">
                    {s.mine ? "You" : s.author.name || s.author.username}
                  </strong>
                  <small className="text-[11px] text-slate-500 dark:text-slate-400">
                    Expires {new Date(s.expiresAt).toLocaleTimeString()}
                  </small>
                </div>
                <p className="text-base whitespace-pre-wrap break-words">{s.text}</p>
                {s.mine && (
                  <div className="flex justify-end">
                    <AdaptiveGlassButton
                      type="button"
                      size="sm"
                      material="tinted"
                      disabled={busy}
                      onClick={() => void save({}, undefined, s.id)}
                      className="bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/25"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete status</span>
                    </AdaptiveGlassButton>
                  </div>
                )}
              </SurfaceCard>
            ))}
          </>
        )}

        {section === "Polls" && (
          <>
            {groups.length ? (
              <SurfaceCard className="p-4 rounded-[24px]">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!pollGroup) {
                      setError("Choose a group before creating a poll.");
                      return;
                    }
                    const values = new FormData(e.currentTarget);
                    const options = String(values.get("options"))
                      .split("\n")
                      .map((v) => v.trim())
                      .filter(Boolean);
                    void save(
                      {
                        action: "create",
                        conversationId: pollGroup,
                        question: values.get("question"),
                        options,
                      },
                      e.currentTarget
                    );
                  }}
                >
                  <AdaptiveGlassSelect
                    label="Poll group"
                    name="group"
                    placeholder="Choose a group"
                    value={pollGroup}
                    onValueChange={(v) => setPollGroup(v || "")}
                    options={groups.map((g) => ({ value: g.id, label: g.title }))}
                    className="!w-full"
                  />
                  <input
                    required
                    className={insetField}
                    name="question"
                    aria-label="Question"
                    placeholder="Ask a question"
                    maxLength={160}
                  />
                  <textarea
                    required
                    className={insetField}
                    name="options"
                    aria-label="Poll options"
                    placeholder="2–6 choices, one per line"
                    rows={3}
                    maxLength={486}
                  />
                  <div className="flex justify-end">
                    <AdaptiveGlassButton
                      type="submit"
                      size="sm"
                      material="tinted"
                      disabled={busy}
                      className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                    >
                      <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Create poll</span>
                    </AdaptiveGlassButton>
                  </div>
                </form>
              </SurfaceCard>
            ) : (
              <SurfaceCard className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 rounded-2xl">
                Join a group to create a poll.
              </SurfaceCard>
            )}

            {polls.data
              ?.filter((p) => groups.some((g) => g.id === p.conversationId))
              .map((p) => (
                <SurfaceCard key={p.id} className="p-4 rounded-[24px] space-y-2.5">
                  <small className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {groups.find((g) => g.id === p.conversationId)?.title} · {p.closed ? "Closed" : "Choose one"}
                  </small>
                  <h3 className="font-semibold text-sm break-words">{p.question}</h3>
                  <div className="space-y-1.5">
                    {p.options.map((o, i) => {
                      const picked = p.choice === i;
                      return (
                        <button
                          key={i}
                          type="button"
                          disabled={p.closed || busy}
                          aria-pressed={picked}
                          onClick={() => void save({ action: "vote", id: p.id, choice: i })}
                          className={`w-full rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium break-words border transition cursor-pointer disabled:opacity-60 ${
                            picked
                              ? "bg-[#F1DFFD] dark:bg-[#430281]/75 border-[#9102E0]/45 dark:border-[#BC25FA]/50 text-[#240251] dark:text-white"
                              : "bg-[#F5F6F9] dark:bg-white/[0.06] border-[#E3E5EB] dark:border-white/[0.1] hover:border-[#9102E0]/35"
                          }`}
                        >
                          {picked ? "✓ " : ""}
                          {o} · {p.totals[i]}
                        </button>
                      );
                    })}
                  </div>
                  {p.mine && !p.closed && (
                    <div className="flex justify-end pt-1">
                      <AdaptiveGlassButton
                        type="button"
                        size="sm"
                        material="tinted"
                        disabled={busy}
                        onClick={() => void save({ action: "close", id: p.id })}
                      >
                        Close poll
                      </AdaptiveGlassButton>
                    </div>
                  )}
                </SurfaceCard>
              ))}
          </>
        )}
      </div>
    </section>
  );
}

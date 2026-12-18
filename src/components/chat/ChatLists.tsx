"use client";

import { useState } from "react";
import { ListChecks, Send, Trash2 } from "lucide-react";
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
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { SurfaceCard } from "@/components/ui/SurfaceCard";

type List = { name: string; ids: string[]; group: boolean };
type Chat = { id: string; title: string; group: boolean };
const empty: List = { name: "", ids: [], group: false };
const insetField =
  "w-full rounded-2xl px-3.5 py-2.5 text-base sm:text-sm bg-[#F5F6F9] dark:bg-white/[0.06] border border-[#E3E5EB] dark:border-white/[0.12] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]/45";

export function ChatLists({
  user,
  chats,
  send,
  open,
  close,
}: {
  user: string;
  chats: Chat[];
  send: (id: string, text: string) => void;
  open: (id: string) => void;
  close: () => void;
}) {
  const key = "chat-lists:v1:" + user;
  const [lists, setLists] = useState<List[]>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(data)
        ? data.filter(
            (x) =>
              typeof x?.name === "string" &&
              typeof x.group === "boolean" &&
              Array.isArray(x.ids)
          )
        : [];
    } catch {
      return [];
    }
  });
  const [draft, set] = useState(empty);
  const [text, write] = useState("");
  const [review, confirm] = useState(false);
  const [notice, report] = useState("");
  const available = chats.filter((c) => c.group === draft.group);
  const selected = available.filter((c) => draft.ids.includes(c.id));
  const choose = (item: List) => {
    set(item);
    write("");
    confirm(false);
    report("");
  };

  function save(remove = false) {
    const name = draft.name.trim();
    const next = lists.filter((l) => l.name !== name);
    if (!remove) next.push({ ...draft, name, ids: selected.map((c) => c.id) });
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setLists(next);
      if (remove) choose(empty);
      else set({ ...draft, name });
      report(remove ? "List removed" : "Saved on this device");
    } catch {
      report("Storage unavailable");
    }
  }

  const savedIndex = String(lists.findIndex((l) => l.name === draft.name.trim()));
  const existingSaved = lists.some((l) => l.name === draft.name.trim());

  return (
    <AdaptiveGlassDialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <AdaptiveGlassDialogContent className="!h-[min(34rem,82dvh)] max-h-[82dvh] flex flex-col !overflow-hidden">
        <AdaptiveGlassDialogIcon className="bg-[#9102E0]/12 text-[#9102E0] dark:text-[#BC25FA]">
          <ListChecks className="w-5 h-5" />
        </AdaptiveGlassDialogIcon>
        <AdaptiveGlassDialogTitle>
          {review ? "Review broadcast" : "Chat lists"}
        </AdaptiveGlassDialogTitle>
        <AdaptiveGlassDialogDescription>
          {review
            ? "Each recipient gets a separate direct message."
            : "Save broadcasts and group folders on this device."}
        </AdaptiveGlassDialogDescription>

        <div className="mt-3 flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-3 text-sm text-left">
          {review ? (
            <>
              <SurfaceCard variant="flat" className="rounded-2xl p-3.5 whitespace-pre-wrap break-words">
                {text}
              </SurfaceCard>
              <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300 px-1">
                {selected.map((c) => (
                  <div key={c.id}>{c.title}</div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <AdaptiveGlassButton
                  type="button"
                  size="sm"
                  material="tinted"
                  onClick={() => confirm(false)}
                >
                  Edit
                </AdaptiveGlassButton>
                <AdaptiveGlassButton
                  type="button"
                  size="sm"
                  material="tinted"
                  disabled={!selected.length || selected.length !== draft.ids.length}
                  onClick={() => {
                    confirm(false);
                    selected.forEach((c) => send(c.id, text.trim()));
                    write("");
                    report(
                      selected.length === 1
                        ? "Queued for 1 chat"
                        : "Queued for " + selected.length + " chats"
                    );
                  }}
                  className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send separately</span>
                </AdaptiveGlassButton>
              </div>
            </>
          ) : (
            <>
              <AdaptiveGlassSelect
                label="Saved list"
                value={savedIndex}
                onValueChange={(val) => choose(lists[Number(val)] || empty)}
                options={[
                  { value: "-1", label: "New list" },
                  ...lists.map((l, i) => ({ value: String(i), label: l.name })),
                ]}
                className="!w-full"
              />

              <AdaptiveGlassTabs
                size="sm"
                fullWidth
                aria-label="List category"
                value={draft.group ? "group" : "broadcast"}
                onValueChange={(val) => {
                  const isGroup = val === "group";
                  if (draft.group !== isGroup) choose({ ...empty, group: isGroup });
                }}
                options={[
                  { value: "broadcast", label: "Broadcast" },
                  { value: "group", label: "Group folder" },
                ]}
              />

              <input
                className={insetField}
                aria-label="List name"
                placeholder="List name"
                maxLength={50}
                value={draft.name}
                onChange={(e) => {
                  set({ ...draft, name: e.target.value });
                  report("");
                }}
              />

              <SurfaceCard
                variant="flat"
                className="rounded-2xl p-2 max-h-[24dvh] overflow-y-auto space-y-0.5"
              >
                {!available.length && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 p-2 text-center">
                    No eligible chats yet
                  </p>
                )}
                {available.map((c) => (
                  <div key={c.id} className="flex items-center gap-2">
                    <label className="flex-1 py-2 px-1.5 flex items-center gap-2.5 text-sm cursor-pointer break-all">
                      <input
                        type="checkbox"
                        className="accent-[#9102E0] size-4 shrink-0"
                        checked={draft.ids.includes(c.id)}
                        disabled={!draft.group && selected.length >= 10 && !draft.ids.includes(c.id)}
                        onChange={(e) => {
                          report("");
                          set({
                            ...draft,
                            ids: e.target.checked
                              ? [...draft.ids, c.id]
                              : draft.ids.filter((id) => id !== c.id),
                          });
                        }}
                      />
                      <span>{c.title}</span>
                    </label>
                    {draft.group && draft.ids.includes(c.id) && (
                      <AdaptiveGlassButton
                        type="button"
                        size="sm"
                        material="tinted"
                        onClick={() => {
                          close();
                          open(c.id);
                        }}
                      >
                        Open
                      </AdaptiveGlassButton>
                    )}
                  </div>
                ))}
              </SurfaceCard>

              <div className="flex flex-wrap items-center gap-2">
                <AdaptiveGlassButton
                  type="button"
                  size="sm"
                  material="tinted"
                  disabled={!draft.name.trim() || !selected.length}
                  onClick={() => save()}
                >
                  {existingSaved ? "Replace saved list" : "Save list"}
                </AdaptiveGlassButton>
                {existingSaved && (
                  <AdaptiveGlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    onClick={() => save(true)}
                    className="bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/25"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Remove list</span>
                  </AdaptiveGlassButton>
                )}
              </div>

              {!draft.group && (
                <div className="space-y-2.5 pt-1">
                  <textarea
                    aria-label="Broadcast message"
                    placeholder="Message up to 10 chats"
                    className={insetField}
                    rows={3}
                    maxLength={2000}
                    value={text}
                    onChange={(e) => {
                      write(e.target.value);
                      report("");
                    }}
                  />
                  <AdaptiveGlassButton
                    type="button"
                    size="sm"
                    material="tinted"
                    disabled={!text.trim() || !selected.length || selected.length > 10}
                    onClick={() => {
                      set({ ...draft, ids: selected.map((c) => c.id) });
                      confirm(true);
                      report("");
                    }}
                    className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                  >
                    Review recipients
                  </AdaptiveGlassButton>
                </div>
              )}
            </>
          )}
          <p
            role={notice ? "status" : undefined}
            aria-live="polite"
            className={`min-h-[18px] text-xs font-medium text-[#7C02C0] dark:text-[#BC25FA] ${
              notice ? "" : "invisible select-none"
            }`}
          >
            {notice || "\u00A0"}
          </p>
        </div>

        <AdaptiveGlassDialogFooter>
          <AdaptiveGlassDialogClose onClick={close}>Done</AdaptiveGlassDialogClose>
        </AdaptiveGlassDialogFooter>
      </AdaptiveGlassDialogContent>
    </AdaptiveGlassDialog>
  );
}

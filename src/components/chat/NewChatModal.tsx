"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserSummary } from "@/types";
import { UserSearchSkeleton } from "@/components/ui/Skeleton";
import {
  AdaptiveGlassButton,
  AdaptiveGlassCheckbox,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogContent,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import {
  X,
  Search,
  Users,
  MessageSquare,
  Plus,
  Check,
  Globe,
  Lock,
  KeyRound,
  Sparkles,
  EyeOff,
  LogIn,
} from "lucide-react";

interface NewChatModalProps {
  isOpen: boolean;
  initialTab?: "direct" | "group" | "code" | "incognito";
  onClose: () => void;
  onCreateDirectChat: (recipientId: string) => void;
  onConnectByCode?: (conversation: any) => void;
  onCreateGroupChat: (payload: {
    name: string;
    description?: string;
    memberIds: string[];
    isPublic: boolean;
  }) => void;
}

export function NewChatModal({
  isOpen,
  initialTab = "direct",
  onClose,
  onCreateDirectChat,
  onConnectByCode,
  onCreateGroupChat,
}: NewChatModalProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"direct" | "group" | "code" | "incognito">(initialTab);
  const [codeVal, setCodeVal] = useState("");
  const [codeFeedback, setCodeFeedback] = useState<string | null>(null);
  const [isSubmittingCode, setIsSubmittingCode] = useState(false);
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Group form state
  const [groupName, setGroupName] = useState("");
  const [groupDescription, setGroupDescription] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [isPublic, setIsPublic] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const handleOpenInstantRoom = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    e.preventDefault();
    if (typeof window !== "undefined" && window.history.state?.chatsphere === "modal") {
      // Clear only our synthetic modal history marker without triggering history.back(),
      // which would otherwise abort the forward router transition on mobile.
      const nextState = { ...window.history.state };
      delete nextState.chatsphere;
      window.history.replaceState(nextState, "");
    }
    onClose();
    router.push(href);
  };

  // Search users API
  useEffect(() => {
    if (!isOpen) return;

    const fetchUsers = async () => {
      try {
        setIsLoading(true);
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(search)}`);
        if (res.ok) {
          const data = await res.json();
          setUsers(data.users || []);
        }
      } catch (err) {
        console.error("Error searching users:", err);
      } finally {
        setIsLoading(false);
      }
    };

    const timer = setTimeout(fetchUsers, 200);
    return () => clearTimeout(timer);
  }, [search, isOpen]);

  const handleConnectCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeVal.trim()) return;

    try {
      setIsSubmittingCode(true);
      setCodeFeedback(null);
      const res = await fetch("/api/conversations/connect-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: codeVal.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        setCodeFeedback(data.error || "Failed to connect with ID");
      } else {
        if (onConnectByCode) {
          onConnectByCode(data.conversation);
        }
        onClose();
      }
    } catch {
      setCodeFeedback("Failed to connect via code");
    } finally {
      setIsSubmittingCode(false);
    }
  };

  const toggleSelectMember = (userId: string) => {
    if (selectedMemberIds.includes(userId)) {
      setSelectedMemberIds(selectedMemberIds.filter((id) => id !== userId));
    } else {
      setSelectedMemberIds([...selectedMemberIds, userId]);
    }
  };

  const handleGroupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;

    onCreateGroupChat({
      name: groupName.trim(),
      description: groupDescription.trim() || undefined,
      memberIds: selectedMemberIds,
      isPublic,
    });

    onClose();
  };

  return (
    <AdaptiveGlassDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AdaptiveGlassDialogContent className="!p-0 !gap-0 !h-[min(33rem,84dvh)] max-h-[88dvh] flex flex-col !overflow-hidden">
        {/* Modal Header */}
        <div className="px-3 py-3 sm:p-4 border-b border-black/[0.08] dark:border-white/10 bg-[#FAFAFB]/92 dark:bg-[#171024]/92 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <AdaptiveGlassTabs
              aria-label="New conversation type"
              size="sm"
              fullWidth
              value={tab}
              onValueChange={setTab}
              options={[
                { value: "code", label: "Direct ID" },
                { value: "direct", label: "People" },
                { value: "group", label: "Group" },
                { value: "incognito", label: "Incognito" },
              ]}
            />
          </div>

          <AdaptiveGlassButton
            size="sm"
            material="tinted"
            onClick={onClose}
            aria-label="Close modal"
            className="size-8 !px-0 shrink-0"
          >
            <X className="w-4 h-4" />
          </AdaptiveGlassButton>
        </div>

        {/* Tab 0: Direct ID Code Connect */}
        {tab === "code" && (
          <form key="tab-code" onSubmit={handleConnectCode} className="flex-1 min-h-0 p-5 sm:p-6 bg-[#FAFAFB]/88 dark:bg-[#140D1F]/88 flex flex-col items-center justify-center text-center gap-3.5 overflow-y-auto cs-section-enter">
            <div className="w-12 h-12 rounded-2xl bg-[#9102E0]/15 text-[#BC25FA] flex items-center justify-center">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Connect via Direct ID</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-xs">
                Enter your partner&apos;s 5-digit Direct ID or any shared code (e.g. <span className="font-mono text-[#7C02C0] dark:text-[#BC25FA]">45632</span>). Both users entering this code connect exclusively!
              </p>
            </div>

            <div className="w-full min-h-[34px] flex items-center justify-center" aria-live="polite">
              {codeFeedback ? (
                <p
                  role="alert"
                  className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 px-3 py-1.5 rounded-xl border border-rose-500/20 w-full leading-tight line-clamp-2"
                >
                  {codeFeedback}
                </p>
              ) : (
                <span aria-hidden="true" className="text-xs select-none">&nbsp;</span>
              )}
            </div>

            <input
              type="text"
              value={codeVal}
              onChange={(e) => setCodeVal(e.target.value)}
              placeholder="e.g. 45632"
              required
              autoFocus
              className="w-full text-center tracking-widest font-mono text-xl py-3 px-4 rounded-2xl bg-black/[0.04] dark:bg-black/40 border border-black/12 dark:border-white/15 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]"
            />

            <AdaptiveGlassButton
              type="submit"
              size="lg"
              material="tinted"
              disabled={isSubmittingCode || !codeVal.trim()}
              className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
            >
              {isSubmittingCode ? "Connecting..." : "Pair & Open Chat"}
            </AdaptiveGlassButton>

            <div className="w-full pt-3 border-t border-black/10 dark:border-slate-800">
              <Link
                href="/instant?create=1"
                prefetch={false}
                onClick={(e) => handleOpenInstantRoom(e, "/instant?create=1")}
                className="w-full py-2.5 px-3 rounded-xl font-semibold text-xs text-[#7C02C0] dark:text-[#FAFAFB] bg-[#9102E0]/12 hover:bg-[#9102E0]/20 dark:bg-[#9102E0]/18 dark:hover:bg-[#9102E0]/28 border border-[#9102E0]/30 dark:border-[#BC25FA]/35 transition flex items-center justify-center gap-2"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#7C02C0] dark:text-[#BC25FA]" />
                <span>Create Instant Guest Room</span>
              </Link>
            </div>
          </form>
        )}

        {/* Incognito / Instant Chat Tab (Same Room ID mode as login page) */}
        {tab === "incognito" && (
          <div key="tab-incognito" className="flex-1 min-h-0 p-5 sm:p-6 bg-[#FAFAFB]/88 dark:bg-[#140D1F]/88 flex flex-col items-center justify-center text-center gap-5 overflow-y-auto cs-section-enter">
            <div className="w-14 h-14 rounded-2xl bg-[#9102E0]/15 border border-[#BC25FA]/35 flex items-center justify-center shadow-lg shadow-[#9102E0]/15">
              <EyeOff className="w-7 h-7 text-[#7C02C0] dark:text-[#BC25FA]" aria-hidden="true" />
            </div>

            <div className="space-y-1.5 max-w-xs">
              <h3 className="text-base font-bold text-slate-900 dark:text-[#FAFAFB]">
                Incognito · Instant Chat
              </h3>
              <p className="text-xs text-slate-600 dark:text-[#C0C2D0] leading-relaxed">
                Temporary room chat by Room ID. All messages, media, caches &amp; database room records auto-delete completely after 24 hours.
              </p>
            </div>

            <div className="w-full rounded-2xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] p-4 space-y-3 text-left">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-[#D0D2DC] flex items-center gap-1.5 whitespace-nowrap">
                  <Sparkles className="w-3.5 h-3.5 text-[#7C02C0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                  Instant Chat
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#F1DFFD] border border-[#BC25FA]/25 whitespace-nowrap shrink-0">
                  Auto-deletes 24h
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Link
                  href="/instant"
                  prefetch={false}
                  onClick={(e) => handleOpenInstantRoom(e, "/instant")}
                  className="min-h-[42px] py-2.5 px-3 rounded-xl font-semibold text-xs text-slate-900 dark:text-[#FAFAFB] bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 border border-black/10 dark:border-white/15 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#7C02C0] dark:text-[#BC25FA] shrink-0" aria-hidden="true" />
                  <span>Join by ID</span>
                </Link>
                <Link
                  href="/instant?create=1"
                  prefetch={false}
                  onClick={(e) => handleOpenInstantRoom(e, "/instant?create=1")}
                  className="min-h-[42px] py-2.5 px-3 rounded-xl font-semibold text-xs text-[#FAFAFB] bg-gradient-to-r from-[#9102E0] via-[#7C02C0] to-[#BC25FA] hover:brightness-110 shadow-md shadow-[#9102E0]/25 transition flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Create ID</span>
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Tab 1: Direct Message */}
        {tab === "direct" && (
          <div key="tab-direct" className="flex-1 min-h-0 flex flex-col p-4 bg-[#FAFAFB]/88 dark:bg-[#140D1F]/88 overflow-hidden cs-section-enter">
            <div className="relative mb-3">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find people by name, username, or email..."
                className="w-full bg-black/[0.04] dark:bg-black/40 border border-black/12 dark:border-white/12 rounded-xl py-2 pl-9 pr-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
              {isLoading ? (
                <UserSearchSkeleton count={4} />
              ) : users.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500">No users found</div>
              ) : (
                users.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => {
                      onCreateDirectChat(u.id);
                      onClose();
                    }}
                    className="p-2.5 rounded-xl hover:bg-black/[0.04] dark:hover:bg-slate-800/60 border border-transparent hover:border-black/10 dark:hover:border-slate-800 flex items-center justify-between cursor-pointer transition"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                        <AvatarImage
                          src={u.image}
                          alt={u.name || "User"}
                          fallbackName={u.name || u.username || "User"}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="text-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">{u.name || u.username}</p>
                        <p className="text-slate-500 dark:text-slate-400">@{u.username}</p>
                      </div>
                    </div>
                    <button className="p-1.5 rounded-lg bg-[#9102E0]/20 text-[#BC25FA] hover:bg-[#9102E0] hover:text-[#FAFAFB] transition">
                      <MessageSquare className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Group Creation */}
        {tab === "group" && (
          <form key="tab-group" onSubmit={handleGroupSubmit} className="flex-1 min-h-0 flex flex-col p-4 bg-[#FAFAFB]/88 dark:bg-[#140D1F]/88 overflow-hidden cs-section-enter">
            <div className="space-y-3 mb-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase mb-1">
                  Group Name *
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Design Systems, DevOps Guild"
                  required
                  className="w-full bg-black/[0.04] dark:bg-black/40 border border-black/12 dark:border-white/12 rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={groupDescription}
                  onChange={(e) => setGroupDescription(e.target.value)}
                  placeholder="What is this channel about?"
                  className="w-full bg-black/[0.04] dark:bg-black/40 border border-black/12 dark:border-white/12 rounded-xl py-2 px-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#9102E0]"
                />
              </div>

              <div className="flex items-center justify-between p-2.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.08]">
                <div className="flex items-center gap-2 text-xs">
                  {isPublic ? <Globe className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" /> : <Lock className="w-4 h-4 text-slate-400" />}
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">{isPublic ? "Public Channel" : "Private Group"}</span>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {isPublic ? "Anyone can view and join" : "Only invited members can access"}
                    </p>
                  </div>
                </div>
                <AdaptiveGlassCheckbox
                  checked={isPublic}
                  onChange={setIsPublic}
                  label=""
                />
              </div>
            </div>

            {/* Select Members Section */}
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase mb-2">
              Add Members ({selectedMemberIds.length} selected)
            </label>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-1 mb-3 pr-1">
              {users.map((u) => {
                const isSelected = selectedMemberIds.includes(u.id);
                return (
                  <div
                    key={u.id}
                    onClick={() => toggleSelectMember(u.id)}
                    className={`p-2 rounded-xl border flex items-center justify-between cursor-pointer transition ${
                      isSelected
                        ? "bg-[#9102E0]/14 dark:bg-[#9102E0]/18 border-[#9102E0]/50 dark:border-[#BC25FA]/55"
                        : "border-black/10 dark:border-slate-800 hover:bg-black/[0.04] dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                        <AvatarImage
                          src={u.image}
                          alt={u.name || "User"}
                          fallbackName={u.name || u.username || "User"}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span className="text-xs font-medium text-slate-900 dark:text-white">{u.name || u.username}</span>
                    </div>

                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center ${
                        isSelected ? "bg-[#9102E0] text-[#FAFAFB]" : "border border-slate-300 dark:border-slate-700"
                      }`}
                    >
                      {isSelected && <Check className="w-3.5 h-3.5" />}
                    </div>
                  </div>
                );
              })}
            </div>

            <AdaptiveGlassButton
              type="submit"
              size="lg"
              material="tinted"
              disabled={!groupName.trim()}
              className="w-full shrink-0 bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
            >
              Create Group
            </AdaptiveGlassButton>
          </form>
        )}
      </AdaptiveGlassDialogContent>
    </AdaptiveGlassDialog>
  );
}

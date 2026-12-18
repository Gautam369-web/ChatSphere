"use client";

import React, { useState, useEffect } from "react";
import { UserSummary } from "@/types";
import { useChatStore } from "@/store/useChatStore";
import { getVisibleUserPresence } from "@/lib/privacy";
import { ContactsSkeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import {
  AdaptiveGlassButton,
  AdaptiveGlassButtonGroup,
  AdaptiveGlassButtonGroupItem,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogClose,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogDescription,
  AdaptiveGlassDialogFooter,
  AdaptiveGlassDialogIcon,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassTabs,
} from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
import {
  Users,
  UserPlus,
  MessageSquare,
  Check,
  X,
  Search,
  UserCheck,
  Clock,
  Trash2,
} from "lucide-react";

interface ContactsViewProps {
  onStartChat: (recipientId: string) => void;
}

export function ContactsView({ onStartChat }: ContactsViewProps) {
  const { onlineUsers, presenceSynced, privacySettings, blockedUserIds } = useChatStore();
  const [contacts, setContacts] = useState<any[]>([]);
  const [receivedRequests, setReceivedRequests] = useState<any[]>([]);
  const [sentRequests, setSentRequests] = useState<any[]>([]);
  const [tab, setTab] = useState<"contacts" | "received" | "sent">("contacts");
  const [search, setSearch] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [addStatus, setAddStatus] = useState<string | null>(null);
  const [contactToDelete, setContactToDelete] = useState<any | null>(null);
  const [isDeletingContact, setIsDeletingContact] = useState(false);
  const [isLoadingContacts, setIsLoadingContacts] = useState(true);

  const handleDeleteContact = async () => {
    if (!contactToDelete) return;
    try {
      setIsDeletingContact(true);
      const res = await fetch(`/api/contacts/${contactToDelete.contactId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setContactToDelete(null);
        fetchContacts();
      }
    } catch (err) {
      console.error("Failed to delete contact:", err);
    } finally {
      setIsDeletingContact(false);
    }
  };

  const fetchContacts = async () => {
    try {
      const res = await fetch("/api/contacts");
      if (res.ok) {
        const data = await res.json();
        setContacts(data.contacts || []);
        setReceivedRequests(data.receivedRequests || []);
        setSentRequests(data.sentRequests || []);
      }
    } catch (err) {
      console.error("Error loading contacts:", err);
    } finally {
      setIsLoadingContacts(false);
    }
  };

  useEffect(() => {
    fetchContacts();
  }, []);

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim()) return;

    try {
      setAddStatus(null);
      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUsername: newUsername.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAddStatus(data.error || "Failed to send request");
      } else {
        setAddStatus("Friend request sent!");
        setNewUsername("");
        fetchContacts();
        setTimeout(() => setShowAddModal(false), 1500);
      }
    } catch {
      setAddStatus("An error occurred");
    }
  };

  const handleRequestAction = async (requestId: string, action: "ACCEPT" | "DECLINE") => {
    try {
      const res = await fetch(`/api/contacts/${requestId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        fetchContacts();
      }
    } catch (err) {
      console.error("Error updating request:", err);
    }
  };

  const filteredContacts = contacts.filter((c) => {
    const u = c.user;
    const q = search.toLowerCase();
    return (
      u.name?.toLowerCase().includes(q) ||
      u.username?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex-1 h-full overflow-y-auto overflow-x-hidden bg-transparent p-4 md:p-10 max-w-4xl mx-auto pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-10 transition-colors duration-200">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <UserCheck className="w-6 h-6 text-[#9102E0] dark:text-[#BC25FA]" />
            <span>Contacts & Connections</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Manage friends, requests, and direct connections</p>
        </div>

        <AdaptiveGlassButton
          size="md"
          material="tinted"
          onClick={() => setShowAddModal(true)}
          className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB] self-start"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Contact</span>
        </AdaptiveGlassButton>
      </div>

      {/* Tabs */}
      <AdaptiveGlassTabs
        size="sm"
        aria-label="Contacts filter"
        value={tab}
        onValueChange={(value) => setTab(value as "contacts" | "received" | "sent")}
        className="mb-6 max-w-full overflow-x-auto no-scrollbar"
        options={[
          { value: "contacts", label: `All Contacts (${contacts.length})` },
          {
            value: "received",
            label: receivedRequests.length > 0 ? `Pending (${receivedRequests.length})` : "Pending",
          },
          { value: "sent", label: `Sent (${sentRequests.length})` },
        ]}
      />

      {/* Tab Content 1: Contacts */}
      {tab === "contacts" && (
        <div key="tab-contacts" className="space-y-4 cs-section-enter">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter contacts..."
              className="w-full bg-white/95 dark:bg-[#171024]/95 md:bg-white/75 md:dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.12] md:backdrop-blur-md rounded-full py-2.5 pl-10 pr-4 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-[#9102E0]/60"
            />
          </div>

          {isLoadingContacts ? (
            <ContactsSkeleton count={4} />
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            {filteredContacts.length === 0 ? (
              <SurfaceCard className="col-span-2 p-8 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">No contacts found</p>
              </SurfaceCard>
            ) : (
              filteredContacts.map((c) => {
                const u = c.user;
                const { isOnline } = getVisibleUserPresence({
                  user: u,
                  onlineUsers,
                  presenceSynced,
                  viewerPrivacyLastSeen: privacySettings.privacyLastSeen,
                  blockedUserIds,
                });
                return (
                  <SurfaceCard
                    key={c.contactId}
                    className="p-3.5 flex items-center justify-between hover:brightness-[1.02] active:scale-[0.99] transition-[transform,filter] duration-150"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative w-11 h-11 rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                        <AvatarImage
                          src={u.image}
                          alt={u.name || "User"}
                          fallbackName={u.name || u.username || "User"}
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white dark:ring-[#0E0916] ${
                            isOnline ? "bg-[#9102E0] dark:bg-[#BC25FA]" : "bg-slate-400 dark:bg-slate-600"
                          }`}
                        />
                      </div>
                      <div className="text-xs min-w-0">
                        <h4 className="font-semibold text-slate-900 dark:text-white truncate">{u.name || u.username}</h4>
                        <p className="text-slate-500 dark:text-slate-400 text-[11px] truncate">@{u.username}</p>
                        {u.statusMessage && (
                          <p className="text-slate-500 dark:text-slate-400 text-[10px] truncate max-w-[150px]">
                            {u.statusMessage}
                          </p>
                        )}
                      </div>
                    </div>

                    <AdaptiveGlassButtonGroup size="sm" material="tinted" aria-label={`Actions for ${u.name || u.username}`} className="shrink-0">
                      <AdaptiveGlassButtonGroupItem
                        reveal="Chat"
                        onClick={() => onStartChat(u.id)}
                        aria-label="Open Chat"
                        title="Open Chat"
                      >
                        <MessageSquare className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" aria-hidden="true" />
                      </AdaptiveGlassButtonGroupItem>
                      <AdaptiveGlassButtonGroupItem
                        reveal="Remove"
                        onClick={() => setContactToDelete(c)}
                        aria-label="Delete Contact"
                        title="Delete Contact"
                      >
                        <Trash2 className="w-4 h-4 text-rose-500" aria-hidden="true" />
                      </AdaptiveGlassButtonGroupItem>
                    </AdaptiveGlassButtonGroup>
                  </SurfaceCard>
                );
              })
            )}
          </div>
          )}
        </div>
      )}

      {/* Tab Content 2: Received Requests */}
      {tab === "received" && (
        <div key="tab-received" className="space-y-3 cs-section-enter">
          {receivedRequests.length === 0 ? (
            <SurfaceCard className="p-8 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">No pending friend requests</p>
            </SurfaceCard>
          ) : (
            receivedRequests.map((req) => (
              <SurfaceCard
                key={req.id}
                className="p-3.5 flex items-center justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                    <AvatarImage
                      src={req.sender.image}
                      alt={req.sender.name || "User"}
                      fallbackName={req.sender.name || req.sender.username || "User"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="text-xs min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{req.sender.name || req.sender.username}</p>
                    <p className="text-slate-500 dark:text-slate-400 text-[11px] truncate">@{req.sender.username}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <AdaptiveGlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => handleRequestAction(req.id, "ACCEPT")}
                    className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </AdaptiveGlassButton>
                  <AdaptiveGlassButton
                    size="sm"
                    material="tinted"
                    onClick={() => handleRequestAction(req.id, "DECLINE")}
                    aria-label="Decline request"
                    title="Decline"
                    className="!w-8 !px-0 text-rose-500"
                  >
                    <X className="w-4 h-4" />
                  </AdaptiveGlassButton>
                </div>
              </SurfaceCard>
            ))
          )}
        </div>
      )}

      {/* Tab Content 3: Sent Requests */}
      {tab === "sent" && (
        <div key="tab-sent" className="space-y-3 cs-section-enter">
          {sentRequests.length === 0 ? (
            <SurfaceCard className="p-8 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">No sent requests pending</p>
            </SurfaceCard>
          ) : (
            sentRequests.map((req) => (
              <SurfaceCard
                key={req.id}
                className="p-3.5 flex items-center justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                    <AvatarImage
                      src={req.receiver.image}
                      alt={req.receiver.name || "User"}
                      fallbackName={req.receiver.name || req.receiver.username || "User"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="text-xs min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{req.receiver.name || req.receiver.username}</p>
                    <p className="text-slate-500 dark:text-slate-400 text-[11px] truncate">@{req.receiver.username}</p>
                  </div>
                </div>

                <span className="macos-glass-pill px-2.5 py-1 rounded-full flex items-center gap-1 text-slate-600 dark:text-slate-300 text-xs shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending</span>
                </span>
              </SurfaceCard>
            ))
          )}
        </div>
      )}

      {/* Add Contact Dialog */}
      <AdaptiveGlassDialog open={showAddModal} onOpenChange={setShowAddModal}>
        <AdaptiveGlassDialogContent>
          <div className="flex items-center justify-between gap-2">
            <AdaptiveGlassDialogTitle>Add Friend by Username</AdaptiveGlassDialogTitle>
            <AdaptiveGlassButton
              size="sm"
              material="tinted"
              onClick={() => setShowAddModal(false)}
              aria-label="Close add contact modal"
              className="size-8 !px-0"
            >
              <X className="w-4 h-4" />
            </AdaptiveGlassButton>
          </div>

          {addStatus && (
            <p className="text-xs text-[#430281] dark:text-[#BC25FA] bg-[#9102E0]/10 p-2.5 rounded-2xl border border-[#9102E0]/25">
              {addStatus}
            </p>
          )}

          <form onSubmit={handleSendRequest} className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase mb-1">
                Username
              </label>
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="e.g. bob, charlie"
                required
                autoFocus
                className="w-full bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9102E0]"
              />
            </div>

            <AdaptiveGlassButton
              type="submit"
              size="lg"
              material="tinted"
              className="w-full bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
            >
              Send Request
            </AdaptiveGlassButton>
          </form>
        </AdaptiveGlassDialogContent>
      </AdaptiveGlassDialog>

      {/* Apple-Style Remove Contact Confirmation Alert */}
      <AdaptiveGlassDialog
        alert
        open={Boolean(contactToDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeletingContact) setContactToDelete(null);
        }}
      >
        {contactToDelete && (
          <AdaptiveGlassDialogContent>
            <AdaptiveGlassDialogIcon className="bg-rose-500/12 text-rose-500">
              <Trash2 className="w-5 h-5" />
            </AdaptiveGlassDialogIcon>
            <AdaptiveGlassDialogTitle>Remove contact?</AdaptiveGlassDialogTitle>
            <AdaptiveGlassDialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-semibold text-neutral-900 dark:text-white">
                {contactToDelete.user?.name || contactToDelete.user?.username}
              </span>{" "}
              from your contacts? You can add them back anytime.
            </AdaptiveGlassDialogDescription>
            <AdaptiveGlassDialogFooter>
              <AdaptiveGlassDialogClose disabled={isDeletingContact}>Cancel</AdaptiveGlassDialogClose>
              <AdaptiveGlassDialogClose
                variant="destructive"
                action={handleDeleteContact}
                disabled={isDeletingContact}
              >
                {isDeletingContact ? "Removing..." : "Remove Contact"}
              </AdaptiveGlassDialogClose>
            </AdaptiveGlassDialogFooter>
          </AdaptiveGlassDialogContent>
        )}
      </AdaptiveGlassDialog>
    </div>
  );
}

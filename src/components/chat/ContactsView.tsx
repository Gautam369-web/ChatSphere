"use client";

import React, { useState, useEffect } from "react";
import { UserSummary } from "@/types";
import { useChatStore } from "@/store/useChatStore";
import { ContactsSkeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { AdaptiveGlassTabs } from "@/components/ui/AdaptiveGlass";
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
  const { onlineUsers } = useChatStore();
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
    <div className="flex-1 h-full overflow-y-auto overflow-x-hidden bg-transparent p-4 md:p-10 max-w-4xl mx-auto pb-24 md:pb-10 transition-colors duration-200">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <UserCheck className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            <span>Contacts & Connections</span>
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Manage friends, requests, and direct connections</p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="px-4 py-2.5 rounded-full font-medium text-xs text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 flex items-center gap-2 transition self-start cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add Contact</span>
        </button>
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
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter contacts..."
              className="w-full bg-white/75 dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.12] backdrop-blur-md rounded-full py-2.5 pl-10 pr-4 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/60"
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
                const isOnline = onlineUsers.has(u.id) || u.isOnline;
                return (
                  <SurfaceCard
                    key={c.contactId}
                    className="p-3.5 flex items-center justify-between hover:brightness-[1.02] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative w-11 h-11 rounded-2xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                        <img
                          src={u.image || `https://api.dicebear.com/7.x/initials/svg?seed=${u.name || "U"}`}
                          alt={u.name || "User"}
                          className="w-full h-full object-cover"
                        />
                        <span
                          className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                            isOnline ? "bg-emerald-500" : "bg-slate-400 dark:bg-slate-600"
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

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartChat(u.id)}
                        className="macos-glass-pill p-2 rounded-full text-indigo-600 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white transition cursor-pointer"
                        title="Open Chat"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setContactToDelete(c)}
                        className="macos-glass-pill p-2 rounded-full text-rose-500 dark:text-rose-400 hover:bg-rose-600 hover:text-white transition cursor-pointer"
                        title="Delete Contact"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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
        <div className="space-y-3">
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
                    <img
                      src={req.sender.image || `https://api.dicebear.com/7.x/initials/svg?seed=${req.sender.name || "U"}`}
                      alt={req.sender.name || "User"}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="text-xs min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{req.sender.name || req.sender.username}</p>
                    <p className="text-slate-500 dark:text-slate-400 text-[11px] truncate">@{req.sender.username}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleRequestAction(req.id, "ACCEPT")}
                    className="px-3.5 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestAction(req.id, "DECLINE")}
                    className="macos-glass-pill p-1.5 rounded-full text-slate-500 dark:text-slate-300 hover:text-rose-500 transition cursor-pointer"
                    title="Decline"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </SurfaceCard>
            ))
          )}
        </div>
      )}

      {/* Tab Content 3: Sent Requests */}
      {tab === "sent" && (
        <div className="space-y-3">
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
                    <img
                      src={req.receiver.image || `https://api.dicebear.com/7.x/initials/svg?seed=${req.receiver.name || "U"}`}
                      alt={req.receiver.name || "User"}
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

      {/* Add Contact Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm"
          onClick={() => setShowAddModal(false)}
        >
          <SurfaceCard
            className="w-full max-w-sm p-6 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 dark:text-white text-base">Add Friend by Username</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="macos-glass-pill p-1.5 rounded-full text-slate-500 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addStatus && (
              <p className="text-xs text-indigo-600 dark:text-indigo-300 mb-3 bg-indigo-500/10 p-2.5 rounded-2xl border border-indigo-500/20">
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
                  className="w-full bg-white/75 dark:bg-white/[0.06] border border-black/[0.09] dark:border-white/[0.12] rounded-2xl py-2.5 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-full font-semibold text-xs text-white bg-indigo-600 hover:bg-indigo-500 transition cursor-pointer"
              >
                Send Request
              </button>
            </form>
          </SurfaceCard>
        </div>
      )}

      {/* WhatsApp-Style Delete Contact Confirmation Modal */}
      {contactToDelete && (
        <div
          className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => {
            if (!isDeletingContact) setContactToDelete(null);
          }}
        >
          <SurfaceCard
            className="w-full max-w-sm p-5 space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-full bg-rose-500/15 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-500" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Remove contact?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
                  Are you sure you want to remove{" "}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {contactToDelete.user?.name || contactToDelete.user?.username}
                  </span>{" "}
                  from your contacts? You can add them back anytime.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setContactToDelete(null)}
                disabled={isDeletingContact}
                className="macos-glass-pill px-4 py-2 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteContact}
                disabled={isDeletingContact}
                className="px-4 py-2 rounded-full text-xs font-semibold bg-rose-600 hover:bg-rose-500 active:scale-95 text-white shadow-md shadow-rose-600/30 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingContact ? "Removing..." : "Remove Contact"}</span>
              </button>
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}

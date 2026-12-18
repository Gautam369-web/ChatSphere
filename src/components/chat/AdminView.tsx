"use client";

import React, { useState, useEffect } from "react";
import {
  Shield,
  Users,
  MessageSquare,
  AlertTriangle,
  CheckCircle,
  XCircle,
  TrendingUp,
  Clock,
} from "lucide-react";
import { AdminSkeleton } from "@/components/ui/Skeleton";
import { SurfaceCard } from "@/components/ui/SurfaceCard";
import { AdaptiveGlassButton, AdaptiveGlassTabs } from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";

export function AdminView() {
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<"overview" | "users" | "reports">("overview");
  const [isLoadingData, setIsLoadingData] = useState(true);

  const loadData = async () => {
    try {
      const [statsRes, usersRes, reportsRes] = await Promise.all([
        fetch("/api/admin/stats"),
        fetch("/api/admin/users"),
        fetch("/api/admin/reports"),
      ]);

      if (statsRes.ok) {
        const d = await statsRes.json();
        setStats(d.stats);
      }
      if (usersRes.ok) {
        const d = await usersRes.json();
        setUsers(d.users || []);
      }
      if (reportsRes.ok) {
        const d = await reportsRes.json();
        setReports(d.reports || []);
      }
    } catch (err) {
      console.error("Failed to load admin data:", err);
    } finally {
      setIsLoadingData(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRoleChange = async (userId: string, role: string) => {
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      if (res.ok) {
        loadData();
      }
    } catch (err) {
      console.error("Failed to update role:", err);
    }
  };

  const handleReportAction = async (reportId: string, status: "RESOLVED" | "DISMISSED") => {
    try {
      const res = await fetch("/api/admin/reports", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, status }),
      });
      if (res.ok) {
        loadData();
      }
    } catch (err) {
      console.error("Failed to update report:", err);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto overflow-x-hidden bg-transparent p-4 md:p-10 max-w-5xl mx-auto pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-10">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Shield className="w-6 h-6 text-[#9102E0] dark:text-[#BC25FA]" />
          <span>Platform Administration & Safety</span>
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Monitor user growth, manage permissions, and review reported content
        </p>
      </div>

      {/* Tabs */}
      <AdaptiveGlassTabs
        size="sm"
        aria-label="Administration sections"
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "overview" | "users" | "reports")}
        className="mb-6 max-w-full overflow-x-auto no-scrollbar"
        options={[
          { value: "overview", label: "Overview & Metrics" },
          { value: "users", label: `Users (${users.length})` },
          {
            value: "reports",
            label: `Moderation (${reports.filter((r) => r.status === "PENDING").length})`,
          },
        ]}
      />

      {/* Overview Tab */}
      {isLoadingData && activeTab === "overview" && <AdminSkeleton />}
      {!isLoadingData && activeTab === "overview" && stats && (
        <div key="admin-overview" className="space-y-6 cs-section-enter">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <SurfaceCard className="p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                <span>Total Users</span>
                <Users className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 dark:text-white mt-3 tabular-nums">
                {stats.totalUsers}
              </p>
            </SurfaceCard>

            <SurfaceCard className="p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                <span>Total Messages</span>
                <MessageSquare className="w-4 h-4 text-[#7C02C0] dark:text-[#BC25FA]" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 dark:text-white mt-3 tabular-nums">
                {stats.totalMessages}
              </p>
            </SurfaceCard>

            <SurfaceCard className="p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                <span>Active Chats</span>
                <TrendingUp className="w-4 h-4 text-[#6002A1] dark:text-[#BC25FA]" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 dark:text-white mt-3 tabular-nums">
                {stats.totalConversations}
              </p>
            </SurfaceCard>

            <SurfaceCard className="p-5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
                <span>Pending Reports</span>
                <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 dark:text-white mt-3 tabular-nums">
                {stats.pendingReports}
              </p>
            </SurfaceCard>
          </div>
        </div>
      )}

      {/* Users Tab */}
      {activeTab === "users" && (
        <SurfaceCard key="admin-users" className="overflow-x-auto cs-section-enter">
          <table className="w-full text-left text-xs">
            <thead className="bg-black/[0.03] dark:bg-white/[0.04] text-slate-500 dark:text-slate-400 font-semibold border-b border-black/[0.06] dark:border-white/[0.07]">
              <tr>
                <th className="p-3.5">User</th>
                <th className="p-3.5">Email</th>
                <th className="p-3.5">Role</th>
                <th className="p-3.5">Joined</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.06] dark:divide-white/[0.07]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-black/[0.025] dark:hover:bg-white/[0.03] transition-colors">
                  <td className="p-3.5 flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                      <AvatarImage
                        src={u.image}
                        alt={u.name || "User"}
                        fallbackName={u.name || u.username || "User"}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{u.name || u.username}</p>
                      <p className="text-slate-500 dark:text-slate-400 text-[10px]">@{u.username}</p>
                    </div>
                  </td>
                  <td className="p-3.5 text-slate-600 dark:text-slate-300">{u.email}</td>
                  <td className="p-3.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        u.role === "ADMIN"
                          ? "bg-[#F1DFFD] dark:bg-[#430281]/70 text-[#430281] dark:text-[#BC25FA]"
                          : u.role === "MODERATOR"
                          ? "bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#BC25FA]"
                          : "bg-black/[0.05] dark:bg-white/[0.08] text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="p-3.5 text-slate-500 dark:text-slate-400 tabular-nums">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </td>
                  <td className="p-3.5 text-right">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      aria-label={`Change role for ${u.name || u.username}`}
                      className="macos-glass-pill rounded-xl text-[11px] text-slate-800 dark:text-white px-2.5 py-1 focus:outline-none cursor-pointer"
                    >
                      <option value="USER" className="bg-white dark:bg-slate-900">User</option>
                      <option value="MODERATOR" className="bg-white dark:bg-slate-900">Moderator</option>
                      <option value="ADMIN" className="bg-white dark:bg-slate-900">Admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SurfaceCard>
      )}

      {/* Reports Tab */}
      {activeTab === "reports" && (
        <div key="admin-reports" className="space-y-3 cs-section-enter">
          {reports.length === 0 ? (
            <SurfaceCard className="p-8 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">No reports filed</p>
            </SurfaceCard>
          ) : (
            reports.map((rep) => (
              <SurfaceCard
                key={rep.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Report by @{rep.reporter?.username}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        rep.status === "PENDING"
                          ? "bg-[#E3E5EB] dark:bg-[#2E0260]/60 text-[#240251] dark:text-[#D0D2DC]"
                          : "bg-[#9102E0]/15 text-[#7C02C0] dark:text-[#BC25FA]"
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">Reason: {rep.reason}</p>
                  {rep.message && (
                    <p className="text-slate-600 dark:text-slate-400 text-[11px] mt-1.5 bg-black/[0.04] dark:bg-white/[0.05] p-2 rounded-xl border border-black/[0.05] dark:border-white/[0.07]">
                      &quot;{rep.message.content}&quot;
                    </p>
                  )}
                </div>

                {rep.status === "PENDING" && (
                  <div className="flex items-center gap-2.5 shrink-0">
                    <AdaptiveGlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => handleReportAction(rep.id, "RESOLVED")}
                      className="bg-[#9102E0] hover:bg-[#7C02C0] text-[#FAFAFB]"
                    >
                      Resolve
                    </AdaptiveGlassButton>
                    <AdaptiveGlassButton
                      size="sm"
                      material="tinted"
                      onClick={() => handleReportAction(rep.id, "DISMISSED")}
                    >
                      Dismiss
                    </AdaptiveGlassButton>
                  </div>
                )}
              </SurfaceCard>
            ))
          )}
        </div>
      )}
    </div>
  );
}

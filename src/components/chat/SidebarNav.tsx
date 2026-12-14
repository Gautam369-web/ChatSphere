"use client";

import React from "react";
import Image from "next/image";
import { signOut, useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { GlassLens } from "@/components/liquid-glass";
import { useAdaptiveGlass } from "@/lib/useDesktopGlass";
import { canUseInteractiveWebGLLens } from "@/lib/utils";
import {
  MessageSquare,
  Users,
  UserCheck,
  Settings,
  Shield,
  Moon,
  Sun,
  LogOut,
  Sparkles,
} from "lucide-react";

interface SidebarNavProps {
  currentTab: "chats" | "groups" | "contacts" | "settings" | "admin";
  onTabChange: (tab: "chats" | "groups" | "contacts" | "settings" | "admin") => void;
  unreadTotal: number;
  isChatOpen?: boolean;
}

export function SidebarNav({ currentTab, onTabChange, unreadTotal, isChatOpen }: SidebarNavProps) {
  const { data: session } = useSession();
  const { theme, setTheme } = useTheme();
  const adaptiveGlass = useAdaptiveGlass();
  const enableMobileGlassLens =
    adaptiveGlass.ready &&
    adaptiveGlass.isMobileViewport &&
    canUseInteractiveWebGLLens(adaptiveGlass);

  const user = session?.user;
  const isAdmin = user?.role === "ADMIN";

  const handleToggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  const desktopBtnClass = (active: boolean) =>
    `relative size-11 flex items-center justify-center rounded-full transition-colors duration-150 cursor-pointer ${
      active
        ? "bg-[#D9FDD3] text-[#0B5D2E] dark:bg-[#103629] dark:text-[#25D366] shadow-xs"
        : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-white/[0.08]"
    }`;

  const mobilePillClass = (active: boolean) =>
    `relative flex-1 min-h-[46px] px-2 py-1 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 [[data-glass-moving]_&]:transition-none select-none cursor-pointer ${
      active
        ? "text-[#0B5D2E] dark:text-[#25D366] [[data-glass-traveling]_&]:text-slate-600 dark:[[data-glass-traveling]_&]:text-slate-300"
        : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
    }`;

  return (
    <>
      {/* 1. Desktop Vertical Navigation Sidebar */}
      <aside className="hidden md:flex md:w-[72px] bg-[#f6f7f8] dark:bg-[#0b141a] border-r border-slate-200/80 dark:border-white/10 flex-col items-center py-5 justify-between select-none z-20 shrink-0 h-full transition-colors duration-200">
        {/* Top Logo & Avatar */}
        <div className="flex flex-col items-center gap-5">
          <img
            src="/icons/logo.png"
            alt="ChatSphere"
            className="size-8 object-contain !outline-none"
          />
          <button
            type="button"
            onClick={() => onTabChange("settings")}
            aria-label="Open profile and settings"
            title="Profile & Settings"
            className="relative group cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#25D366]"
          >
            <div className="size-10 rounded-full overflow-hidden ring-2 ring-slate-200 dark:ring-white/15 bg-white dark:bg-slate-800 shadow-xs group-hover:ring-[#25D366] transition-colors">
              {user?.image ? (
                <img
                  src={user.image}
                  alt={user.name || "User"}
                  className="w-full h-full object-cover rounded-full"
                />
              ) : (
                <div className="w-full h-full bg-[#1DAB61] rounded-full flex items-center justify-center text-white font-bold text-sm">
                  {user?.name?.[0]?.toUpperCase() || "U"}
                </div>
              )}
            </div>
            <span className="absolute bottom-0 right-0 size-3 rounded-full bg-[#25D366] ring-2 ring-white dark:ring-[#0b141a]" />
          </button>

          {/* Navigation Tabs */}
          <nav className="flex flex-col items-center gap-2.5 w-full px-2" aria-label="Primary navigation">
            {/* Chats Tab */}
            <button
              type="button"
              onClick={() => onTabChange("chats")}
              aria-label="All Chats"
              aria-current={currentTab === "chats" ? "page" : undefined}
              title="All Chats"
              className={desktopBtnClass(currentTab === "chats")}
            >
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
              {unreadTotal > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-[#25D366] text-[#042f1a] text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-[#0b141a] tabular-nums">
                  {unreadTotal > 99 ? "99+" : unreadTotal}
                </span>
              )}
            </button>

            {/* Groups & Channels Tab */}
            <button
              type="button"
              onClick={() => onTabChange("groups")}
              aria-label="Channels and Groups"
              aria-current={currentTab === "groups" ? "page" : undefined}
              title="Channels & Groups"
              className={desktopBtnClass(currentTab === "groups")}
            >
              <Users className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Contacts & Social Tab */}
            <button
              type="button"
              onClick={() => onTabChange("contacts")}
              aria-label="Contacts and Friends"
              aria-current={currentTab === "contacts" ? "page" : undefined}
              title="Contacts & Friends"
              className={desktopBtnClass(currentTab === "contacts")}
            >
              <UserCheck className="w-5 h-5" aria-hidden="true" />
            </button>

            {/* Admin Dashboard (if admin) */}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onTabChange("admin")}
                aria-label="Admin Portal"
                aria-current={currentTab === "admin" ? "page" : undefined}
                title="Admin Portal"
                className={desktopBtnClass(currentTab === "admin")}
              >
                <Shield className="w-5 h-5" aria-hidden="true" />
              </button>
            )}

            {/* Settings Tab */}
            <button
              type="button"
              onClick={() => onTabChange("settings")}
              aria-label="Settings and Privacy"
              aria-current={currentTab === "settings" ? "page" : undefined}
              title="Settings & Privacy"
              className={desktopBtnClass(currentTab === "settings")}
            >
              <Settings className="w-5 h-5" aria-hidden="true" />
            </button>
          </nav>
        </div>

        {/* Bottom Controls: Theme Toggle */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="size-11 flex items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-5 h-5 text-amber-400" aria-hidden="true" /> : <Moon className="w-5 h-5 text-slate-700" aria-hidden="true" />}
          </button>
        </div>
      </aside>

      {/* 2. Mobile Floating macOS Liquid Glass Pill Tab Bar */}
      {!isChatOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md rounded-full macos-glass-pill flex items-center gap-1 z-50 p-1.5 transition-colors duration-200"
        >
          <div
            role="tablist"
            aria-label="Primary tabs"
            data-glass-host=""
            className="relative isolate flex-1 flex items-center gap-0.5 rounded-full bg-black/[0.03] dark:bg-white/[0.04]"
          >
            {enableMobileGlassLens && (
              <GlassLens
                value={currentTab === "admin" ? null : currentTab}
                orientation="horizontal"
              />
            )}

            {(
              [
                { id: "chats", label: "Chats", Icon: MessageSquare },
                { id: "groups", label: "Groups", Icon: Users },
                { id: "contacts", label: "Contacts", Icon: UserCheck },
                { id: "settings", label: "Settings", Icon: Settings },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = currentTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  onClick={() => onTabChange(id)}
                  aria-label={label}
                  aria-selected={active}
                  className={mobilePillClass(active)}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      data-glass-highlight=""
                      className="absolute inset-0 rounded-full bg-[#D9FDD3] dark:bg-[#103629] [[data-glass-moving]_&]:opacity-0"
                    />
                  )}
                  <Icon className="relative z-20 w-4 h-4" aria-hidden="true" />
                  <span className="relative z-20 text-[10px] font-semibold">
                    {label}
                  </span>
                  {id === "chats" && unreadTotal > 0 && (
                    <span
                      data-glass-skip=""
                      className="z-30 absolute top-1 right-2 min-w-[16px] h-[16px] px-1 bg-[#25D366] text-[#042f1a] text-[9px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-[#1c1c1e] tabular-nums"
                    >
                      {unreadTotal > 99 ? "99+" : unreadTotal}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Theme */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="min-h-[46px] px-3 py-1 rounded-full flex flex-col items-center justify-center gap-0.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.08] transition-colors shrink-0 cursor-pointer"
          >
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
            )}
            <span className="text-[10px] font-semibold">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </nav>
      )}
    </>
  );
}

"use client";

import React from "react";
import Image from "next/image";
import { signOut, useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { GlassLens } from "@/components/liquid-glass";
import { AdaptiveGlassCounter } from "@/components/ui/AdaptiveGlass";
import { AvatarImage } from "@/components/ui/AvatarImage";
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
  fallbackUser?: {
    id?: string;
    name?: string | null;
    username?: string | null;
    image?: string | null;
    role?: string;
  } | null;
}

export function SidebarNav({
  currentTab,
  onTabChange,
  unreadTotal,
  isChatOpen,
  fallbackUser,
}: SidebarNavProps) {
  const { data: session } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const adaptiveGlass = useAdaptiveGlass();
  const canGlass = adaptiveGlass.ready && canUseInteractiveWebGLLens(adaptiveGlass);
  const enableMobileGlassLens = canGlass && adaptiveGlass.isMobileViewport;
  const enableDesktopGlassLens = canGlass && !adaptiveGlass.isMobileViewport;

  const user = session?.user || fallbackUser || undefined;
  const isAdmin = user?.role === "ADMIN";
  const isDark = resolvedTheme === "dark";

  const handleToggleTheme = (e: React.MouseEvent<HTMLElement>) => {
    setTheme(isDark ? "light" : "dark", e.currentTarget);
  };

  const navTabTextClass = (active: boolean) =>
    `transition-colors duration-200 [[data-glass-moving]_&]:transition-none select-none cursor-pointer ${
      active
        ? "text-[#430281] dark:text-[#BC25FA] [[data-glass-traveling]_&]:text-slate-600 dark:[[data-glass-traveling]_&]:text-[#C0C2D0]"
        : "text-slate-600 dark:text-[#C0C2D0] hover:text-[#1A1625] dark:hover:text-[#FAFAFB]"
    }`;

  const desktopBtnClass = (active: boolean) =>
    `relative size-11 flex items-center justify-center rounded-2xl ${navTabTextClass(active)}`;

  const mobilePillClass = (active: boolean) =>
    `relative flex-1 min-h-[46px] px-2 py-1 rounded-full flex flex-col items-center justify-center gap-0.5 ${navTabTextClass(active)}`;

  return (
    <>
      {/* 1. Desktop & Windows Floating Glass Vertical Rail */}
      <aside className="hidden md:flex md:w-[68px] md:m-2 md:mr-0 md:h-[calc(100%-1rem)] rounded-[28px] glass-panel flex-col items-center py-4 justify-between select-none z-20 shrink-0 transition-colors duration-200">
        {/* Top Logo & Avatar */}
        <div className="flex flex-col items-center gap-4">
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
            className="relative group cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9102E0]"
          >
            <div className="size-10 rounded-full overflow-hidden ring-2 ring-white/70 dark:ring-white/15 bg-white dark:bg-[#171024] shadow-xs group-hover:ring-[#9102E0] transition-colors">
              <AvatarImage
                src={user?.image}
                alt={user?.name || "User"}
                fallbackName={user?.name || user?.username || "User"}
                className="w-full h-full object-cover rounded-full"
              />
            </div>
            <span className="absolute bottom-0 right-0 size-3 rounded-full bg-[#9102E0] dark:bg-[#BC25FA] ring-2 ring-white dark:ring-[#0E0916]" />
          </button>

          {/* Navigation Tabs with vertical WebGL Liquid Glass Lens */}
          <nav
            role="tablist"
            aria-orientation="vertical"
            aria-label="Primary navigation"
            data-glass-host=""
            className="relative isolate flex flex-col items-center gap-1.5 w-full px-1.5 py-1 rounded-3xl bg-black/[0.03] dark:bg-white/[0.04]"
          >
            {enableDesktopGlassLens && (
              <GlassLens value={currentTab} orientation="vertical" />
            )}

            {(
              [
                { id: "chats", label: "All Chats", Icon: MessageSquare },
                { id: "groups", label: "Channels and Groups", Icon: Users },
                { id: "contacts", label: "Contacts and Friends", Icon: UserCheck },
                ...(isAdmin
                  ? [{ id: "admin" as const, label: "Admin Portal", Icon: Shield }]
                  : []),
                { id: "settings", label: "Settings and Privacy", Icon: Settings },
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
                  title={label}
                  className={desktopBtnClass(active)}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      data-glass-highlight=""
                      className="absolute inset-0 rounded-2xl bg-[#F1DFFD] dark:bg-[#430281]/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(192,194,208,0.18)] border border-[#9102E0]/20 dark:border-[#BC25FA]/30 [[data-glass-moving]_&]:opacity-0"
                    />
                  )}
                  <Icon className="relative z-20 w-5 h-5" aria-hidden="true" />
                  {id === "chats" && unreadTotal > 0 && (
                    <span
                      data-glass-skip=""
                      className="z-30 absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-[#9102E0] text-[#FAFAFB] text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-[#0E0916] tabular-nums"
                    >
                      <AdaptiveGlassCounter value={Math.min(unreadTotal, 99)} follow />
                      {unreadTotal > 99 ? "+" : ""}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Controls: Theme Toggle */}
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="size-10 rounded-full macos-glass-pill glass-spring-press flex items-center justify-center text-slate-700 hover:text-slate-950 dark:text-slate-200 dark:hover:text-white cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9102E0]"
          >
            {isDark ? <Sun className="w-4 h-4 text-[#BC25FA]" aria-hidden="true" /> : <Moon className="w-4 h-4 text-[#9102E0]" aria-hidden="true" />}
          </button>
        </div>
      </aside>

      {/* 2. Mobile Floating macOS Liquid Glass Pill Tab Bar */}
      {!isChatOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[calc(100%-1.5rem)] max-w-md rounded-full macos-glass-dock flex items-center gap-1 z-50 p-1.5 transition-colors duration-200"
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
                      className="absolute inset-0 rounded-full bg-[#F1DFFD] dark:bg-[#430281]/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] dark:shadow-[inset_0_1px_0_rgba(192,194,208,0.18)] border border-[#9102E0]/20 dark:border-[#BC25FA]/30 [[data-glass-moving]_&]:opacity-0"
                    />
                  )}
                  <Icon className="relative z-20 w-4 h-4" aria-hidden="true" />
                  <span className="relative z-20 text-[10px] font-semibold">
                    {label}
                  </span>
                  {id === "chats" && unreadTotal > 0 && (
                    <span
                      data-glass-skip=""
                      className="z-30 absolute top-1 right-2 min-w-[16px] h-[16px] px-1 bg-[#9102E0] text-[#FAFAFB] text-[9px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-[#171024] tabular-nums"
                    >
                      <AdaptiveGlassCounter value={Math.min(unreadTotal, 99)} follow />
                      {unreadTotal > 99 ? "+" : ""}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Theme toggle kept non-cohering so scrolled page GlassButtons never melt into the fixed nav */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            className="h-[46px] min-w-[54px] px-3 rounded-full macos-glass-pill glass-spring-press text-slate-700 dark:text-slate-200 flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#9102E0]"
          >
            {isDark ? (
              <Sun className="w-4 h-4 text-[#BC25FA]" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4 text-[#9102E0]" aria-hidden="true" />
            )}
            <span className="text-[10px] font-semibold leading-none">{isDark ? "Light" : "Dark"}</span>
          </button>
        </nav>
      )}
    </>
  );
}

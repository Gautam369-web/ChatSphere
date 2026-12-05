"use client";

import React from "react";
import Image from "next/image";
import { signOut, useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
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

  const user = session?.user;
  const isAdmin = user?.role === "ADMIN";

  const handleToggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <>
      {/* 1. Desktop Vertical Navigation Sidebar */}
      <aside className="hidden md:flex md:w-20 bg-slate-100/80 dark:bg-slate-950/90 border-r border-slate-200 dark:border-slate-800/60 flex-col items-center py-5 justify-between select-none z-20 shrink-0 h-full transition-colors duration-200">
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
            className="relative group cursor-pointer rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <div className="size-11 rounded-2xl overflow-hidden ring-2 ring-indigo-500/40 p-0.5 bg-white dark:bg-slate-800 shadow-sm group-hover:ring-indigo-500 transition-colors">
              {user?.image ? (
                <img
                  src={user.image}
                  alt={user.name || "User"}
                  className="w-full h-full object-cover rounded-xl"
                />
              ) : (
                <div className="w-full h-full bg-indigo-600 rounded-xl flex items-center justify-center text-white font-bold text-sm">
                  {user?.name?.[0]?.toUpperCase() || "U"}
                </div>
              )}
            </div>
            <span className="absolute bottom-0 right-0 size-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-950" />
          </button>

          {/* Navigation Tabs */}
          <nav className="flex flex-col items-center gap-3 w-full px-2" aria-label="Primary navigation">
            {/* Chats Tab */}
            <button
              type="button"
              onClick={() => onTabChange("chats")}
              aria-label="All Chats"
              aria-current={currentTab === "chats" ? "page" : undefined}
              title="All Chats"
              className={`relative size-11 flex items-center justify-center rounded-2xl transition-colors duration-150 cursor-pointer ${
                currentTab === "chats"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
              }`}
            >
              <MessageSquare className="w-5 h-5" aria-hidden="true" />
              {unreadTotal > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-slate-950 tabular-nums">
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
              className={`size-11 flex items-center justify-center rounded-2xl transition-colors duration-150 cursor-pointer ${
                currentTab === "groups"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
              }`}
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
              className={`size-11 flex items-center justify-center rounded-2xl transition-colors duration-150 cursor-pointer ${
                currentTab === "contacts"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
              }`}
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
                className={`size-11 flex items-center justify-center rounded-2xl transition-colors duration-150 cursor-pointer ${
                  currentTab === "admin"
                    ? "bg-amber-600 text-white shadow-md shadow-amber-600/20"
                    : "text-amber-500 hover:text-amber-600 dark:text-amber-400/80 dark:hover:text-amber-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
                }`}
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
              className={`size-11 flex items-center justify-center rounded-2xl transition-colors duration-150 cursor-pointer ${
                currentTab === "settings"
                  ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/20"
                  : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/60"
              }`}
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
            className="size-11 flex items-center justify-center rounded-2xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            {theme === "dark" ? <Sun className="w-5 h-5 text-amber-400" aria-hidden="true" /> : <Moon className="w-5 h-5 text-indigo-600" aria-hidden="true" />}
          </button>
        </div>
      </aside>

      {/* 2. Mobile Bottom Navigation Bar (Hidden when inside active chat) */}
      {!isChatOpen && (
        <nav className="md:hidden fixed bottom-0 left-0 right-0 min-h-[4rem] py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] bg-white/95 dark:bg-slate-950/95 border-t border-slate-200 dark:border-slate-800/80 backdrop-blur-xl flex items-center justify-around z-50 px-2 shadow-lg transition-colors duration-200">
          {/* Chats */}
          <button
            onClick={() => onTabChange("chats")}
            className={`relative p-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
              currentTab === "chats"
                ? "text-indigo-600 dark:text-indigo-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Chats</span>
            {unreadTotal > 0 && (
              <span className="absolute top-1 right-2 min-w-[16px] h-[16px] px-1 bg-rose-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-slate-950">
                {unreadTotal > 99 ? "99+" : unreadTotal}
              </span>
            )}
          </button>

          {/* Groups */}
          <button
            onClick={() => onTabChange("groups")}
            className={`p-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
              currentTab === "groups"
                ? "text-indigo-600 dark:text-indigo-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Groups</span>
          </button>

          {/* Contacts */}
          <button
            onClick={() => onTabChange("contacts")}
            className={`p-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
              currentTab === "contacts"
                ? "text-indigo-600 dark:text-indigo-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <UserCheck className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Contacts</span>
          </button>

          {/* Settings */}
          <button
            onClick={() => onTabChange("settings")}
            className={`p-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
              currentTab === "settings"
                ? "text-indigo-600 dark:text-indigo-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[10px] font-semibold">Settings</span>
          </button>

          {/* Theme */}
          <button
            onClick={handleToggleTheme}
            className="p-2 rounded-xl flex flex-col items-center gap-0.5 text-slate-500 dark:text-slate-400 transition"
          >
            {theme === "dark" ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5 text-indigo-600" />}
            <span className="text-[10px] font-semibold">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </nav>
      )}
    </>
  );
}

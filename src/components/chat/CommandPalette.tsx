"use client";

import React, { useMemo } from "react";
import { useSession } from "next-auth/react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { useChatStore } from "@/store/useChatStore";
import { fastLogout } from "@/lib/logout";
import {
  AdaptiveGlassButton,
  AdaptiveGlassDialog,
  AdaptiveGlassDialogContent,
  AdaptiveGlassDialogTitle,
  AdaptiveGlassSearch,
  type GlassSearchLayer,
} from "@/components/ui/AdaptiveGlass";
import { MessageSquare, Users, Moon, Sun, LogOut, Zap, X } from "lucide-react";

interface CommandPaletteProps {
  hiddenIds:string[];
  isOpen: boolean;
  onClose: () => void;
  onOpenNewChat: () => void;
}

export function CommandPalette({ hiddenIds, isOpen, onClose, onOpenNewChat }: CommandPaletteProps) {
  const { data: session } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const { conversations:all, setActiveConversationId } = useChatStore();
  const conversations=useMemo(()=>all.filter(c=>!hiddenIds.includes(c.id)),[all,hiddenIds]);

  const layers = useMemo<GlassSearchLayer[]>(
    () => [
      {
        value: "actions",
        label: "Actions",
        icon: <Zap className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />,
        items: [
          {
            value: "new-chat",
            label: "Start a new conversation",
            description: "Direct chat, group, or Direct ID",
            icon: <MessageSquare className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />,
            keywords: ["chat", "new", "group", "direct"],
          },
          {
            value: "toggle-theme",
            label: `Toggle theme (${resolvedTheme === "dark" ? "Light" : "Dark"})`,
            description: "Switch Light or Dark appearance",
            icon:
              resolvedTheme === "dark" ? (
                <Sun className="w-4 h-4 text-[#BC25FA]" />
              ) : (
                <Moon className="w-4 h-4 text-[#9102E0]" />
              ),
            keywords: ["dark", "light", "appearance", "theme"],
          },
          {
            value: "sign-out",
            label: "Sign out",
            description: "End session on this device",
            icon: <LogOut className="w-4 h-4 text-rose-500" />,
            keywords: ["logout", "exit", "account"],
          },
        ],
      },
      {
        value: "chats",
        label: "Chats",
        icon: <MessageSquare className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />,
        items: conversations.map((c) => ({
          value: c.id,
          label: c.name || "Direct Chat",
          description: c.isGroup ? `${c.members.length} members` : "Direct conversation",
          icon: c.isGroup ? (
            <Users className="w-4 h-4 text-[#7C02C0] dark:text-[#BC25FA]" />
          ) : (
            <MessageSquare className="w-4 h-4 text-[#9102E0] dark:text-[#BC25FA]" />
          ),
          keywords: [c.isGroup ? "group" : "direct"],
        })),
      },
    ],
    [conversations, resolvedTheme]
  );

  return (
    <AdaptiveGlassDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AdaptiveGlassDialogContent className="!p-4 !rounded-[30px] !overflow-visible">
        <div className="flex items-center justify-between gap-2 px-1">
          <AdaptiveGlassDialogTitle>Quick Jump</AdaptiveGlassDialogTitle>
          <AdaptiveGlassButton
            size="sm"
            material="tinted"
            onClick={onClose}
            aria-label="Close command palette"
            className="size-8 !px-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </AdaptiveGlassButton>
        </div>

        <AdaptiveGlassSearch
          arrive
          tempo="quick"
          label="Quick jump search"
          placeholder="Search conversations or commands..."
          layers={layers}
          className="!w-full"
          onAction={(item, layer) => {
            if (layer.value === "actions") {
              if (item.value === "new-chat") {
                onOpenNewChat();
                onClose();
              } else if (item.value === "toggle-theme") {
                onClose();
                window.setTimeout(() => {
                  setTheme(resolvedTheme === "dark" ? "light" : "dark");
                }, 80);
              } else if (item.value === "sign-out") {
                onClose();
                fastLogout(session?.user?.id);
              }
            } else {
              setActiveConversationId(item.value);
              onClose();
            }
          }}
        />
      </AdaptiveGlassDialogContent>
    </AdaptiveGlassDialog>
  );
}

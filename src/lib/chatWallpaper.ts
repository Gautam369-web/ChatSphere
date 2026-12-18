export type ChatWallpaperId = "default" | "violet" | "ocean" | "sunset" | "slate" | "minimal";

export interface ChatWallpaperPreset {
  id: ChatWallpaperId;
  label: string;
  swatch: string;
  className: string;
}

export const CHAT_WALLPAPERS: readonly ChatWallpaperPreset[] = [
  {
    id: "default",
    label: "Doodle",
    swatch: "linear-gradient(135deg, #f3e6fe 0%, #c0c2d0 100%)",
    className: "whatsapp-doodle-bg",
  },
  {
    id: "violet",
    label: "Violet",
    swatch: "linear-gradient(135deg, #9102e0 0%, #2e0260 100%)",
    className: "cs-wp-violet",
  },
  {
    id: "ocean",
    label: "Ocean",
    swatch: "linear-gradient(135deg, #0ea5e9 0%, #1e3a8a 100%)",
    className: "cs-wp-ocean",
  },
  {
    id: "sunset",
    label: "Sunset",
    swatch: "linear-gradient(135deg, #f97316 0%, #be185d 100%)",
    className: "cs-wp-sunset",
  },
  {
    id: "slate",
    label: "Slate",
    swatch: "linear-gradient(135deg, #475569 0%, #0f172a 100%)",
    className: "cs-wp-slate",
  },
  {
    id: "minimal",
    label: "Minimal",
    swatch: "linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%)",
    className: "cs-wp-minimal",
  },
] as const;

const STORAGE_PREFIX = "chatsphere_wallpaper_v1:";
export const WALLPAPER_EVENT = "chatsphere:wallpaper_change";

export function isValidWallpaperId(value: unknown): value is ChatWallpaperId {
  return CHAT_WALLPAPERS.some((wp) => wp.id === value);
}

export function getWallpaperPreset(id?: string | null): ChatWallpaperPreset {
  return CHAT_WALLPAPERS.find((wp) => wp.id === id) ?? CHAT_WALLPAPERS[0];
}

export function readChatWallpaper(userId: string | undefined, conversationId: string | undefined): ChatWallpaperId {
  if (!userId || !conversationId || typeof window === "undefined") return "default";
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}:${conversationId}`);
    return isValidWallpaperId(raw) ? raw : "default";
  } catch {
    return "default";
  }
}

export function saveChatWallpaper(
  userId: string | undefined,
  conversationId: string | undefined,
  wallpaperId: ChatWallpaperId
): void {
  if (!userId || !conversationId || typeof window === "undefined") return;
  try {
    const key = `${STORAGE_PREFIX}${userId}:${conversationId}`;
    if (wallpaperId === "default") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, wallpaperId);
    window.dispatchEvent(
      new CustomEvent(WALLPAPER_EVENT, {
        detail: { userId, conversationId, wallpaperId },
      })
    );
  } catch {
    // Ignore storage quota/private mode errors for non-critical theme prefs
  }
}

export const INCOGNITO_TTL_MS = 24 * 60 * 60 * 1000;

export const INCOGNITO_STORAGE_KEYS = {
  tabId: "chatsphere_instant_tab_id",
  tabName: "chatsphere_instant_tab_name",
  activeRoom: "chatsphere_instant_active_room",
  expiresAt: "chatsphere_instant_expires_at",
  guestName: "chatsphere_guest_name",
  guestNameExpiresAt: "chatsphere_guest_name_expires_at",
} as const;

export function getIncognitoExpiresAt(fromMs: number = Date.now()): Date {
  return new Date(fromMs + INCOGNITO_TTL_MS);
}

export function isIncognitoExpired(
  timestamp: string | number | Date | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (timestamp === null || timestamp === undefined) return false;
  const parsed =
    timestamp instanceof Date
      ? timestamp.getTime()
      : typeof timestamp === "number"
      ? timestamp
      : Date.parse(timestamp);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed >= INCOGNITO_TTL_MS;
}

export function isIncognitoDeadlinePassed(
  expiresAt: string | number | Date | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (expiresAt === null || expiresAt === undefined) return false;
  const deadline =
    expiresAt instanceof Date
      ? expiresAt.getTime()
      : typeof expiresAt === "number"
      ? expiresAt
      : Date.parse(expiresAt);
  if (!Number.isFinite(deadline)) return false;
  return nowMs >= deadline;
}

export function pruneExpiredIncognitoMessages<
  T extends { createdAt?: string | number | Date | null }
>(messages: T[], nowMs: number = Date.now()): T[] {
  return messages.filter((m) => !isIncognitoExpired(m.createdAt, nowMs));
}

export function normalizeIncognitoRoomId(id: string): string {
  return String(id || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);
}

/**
 * Purges expired or all Incognito room/guest tokens and cached `/instant` pages
 * from browser storage so local artifacts disappear cleanly after 24 hours.
 */
export function clearIncognitoBrowserStorage(forceAll = false, nowMs: number = Date.now()): boolean {
  if (typeof window === "undefined") return false;
  let cleared = false;

  try {
    const rawExpiresAt = sessionStorage.getItem(INCOGNITO_STORAGE_KEYS.expiresAt);
    const parsedExpires = rawExpiresAt ? Number(rawExpiresAt) : NaN;
    const sessionExpired =
      forceAll || (Number.isFinite(parsedExpires) && nowMs >= parsedExpires);

    if (sessionExpired) {
      sessionStorage.removeItem(INCOGNITO_STORAGE_KEYS.activeRoom);
      sessionStorage.removeItem(INCOGNITO_STORAGE_KEYS.expiresAt);
      sessionStorage.removeItem(INCOGNITO_STORAGE_KEYS.tabName);
      if (forceAll) {
        sessionStorage.removeItem(INCOGNITO_STORAGE_KEYS.tabId);
      }
      cleared = true;
    }

    const rawGuestExp = localStorage.getItem(INCOGNITO_STORAGE_KEYS.guestNameExpiresAt);
    const parsedGuestExp = rawGuestExp ? Number(rawGuestExp) : NaN;
    const guestExpired =
      forceAll ||
      (localStorage.getItem(INCOGNITO_STORAGE_KEYS.guestName) !== null &&
        (!Number.isFinite(parsedGuestExp) || nowMs >= parsedGuestExp));

    if (guestExpired) {
      localStorage.removeItem(INCOGNITO_STORAGE_KEYS.guestName);
      localStorage.removeItem(INCOGNITO_STORAGE_KEYS.guestNameExpiresAt);
      cleared = true;
    }
  } catch {
    // Ignore storage access errors in restricted webviews.
  }

  if ((forceAll || cleared) && "caches" in window) {
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.map(async (name) => {
            const cache = await caches.open(name);
            const requests = await cache.keys();
            await Promise.all(
              requests
                .filter((req) => {
                  try {
                    return new URL(req.url).pathname.startsWith("/instant");
                  } catch {
                    return false;
                  }
                })
                .map((req) => cache.delete(req))
            );
          })
        )
      )
      .catch(() => {});
  }

  return cleared;
}

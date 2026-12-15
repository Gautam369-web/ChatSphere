export type LastSeenPrivacy = "everyone" | "contacts" | "nobody";

export interface PrivacyPreferences {
  notificationsEnabled: boolean;
  soundEnabled: boolean;
  privacyLastSeen: LastSeenPrivacy;
  privacyReadReceipts: boolean;
}

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  notificationsEnabled: true,
  soundEnabled: true,
  privacyLastSeen: "everyone",
  privacyReadReceipts: true,
};

export function normalizeLastSeenPrivacy(value?: string | null): LastSeenPrivacy {
  if (value === "contacts" || value === "nobody") return value;
  return "everyone";
}

function hasId(
  collection: ReadonlySet<string> | readonly string[] | undefined,
  id: string
): boolean {
  if (!collection) return false;
  if (collection instanceof Set) return collection.has(id);
  return Array.isArray(collection) ? collection.includes(id) : false;
}

/**
 * Resolves whether viewerId is allowed to see targetUserId's online status and last seen time
 * following WhatsApp rules (blocks, "nobody", reciprocal "nobody", and "contacts" whitelist).
 */
export function canViewerSeePresence(params: {
  viewerId: string;
  targetUserId: string;
  targetPrivacy?: string | null;
  viewerPrivacy?: string | null;
  acceptedContactIds?: ReadonlySet<string> | readonly string[];
  blockedUserIds?: ReadonlySet<string> | readonly string[];
}): boolean {
  const {
    viewerId,
    targetUserId,
    targetPrivacy,
    viewerPrivacy,
    acceptedContactIds,
    blockedUserIds,
  } = params;

  if (!viewerId || !targetUserId) return false;
  if (viewerId === targetUserId) return true;
  if (hasId(blockedUserIds, targetUserId)) return false;

  const normalizedViewer = normalizeLastSeenPrivacy(viewerPrivacy);
  const normalizedTarget = normalizeLastSeenPrivacy(targetPrivacy);

  if (normalizedViewer === "nobody" || normalizedTarget === "nobody") {
    return false;
  }

  if (normalizedTarget === "contacts") {
    return hasId(acceptedContactIds, targetUserId);
  }

  return true;
}

/** Strips online status & lastSeen timestamp when viewer cannot view target presence. */
export function applyPresenceMaskToUser<
  T extends {
    id: string;
    isOnline: boolean;
    lastSeen?: Date | string | null;
    presenceHidden?: boolean;
  }
>(
  user: T,
  params: {
    viewerId: string;
    targetPrivacy?: string | null;
    viewerPrivacy?: string | null;
    acceptedContactIds?: ReadonlySet<string> | readonly string[];
    blockedUserIds?: ReadonlySet<string> | readonly string[];
  }
): T & { lastSeen: Date | string | null; presenceHidden: boolean } {
  const visible = canViewerSeePresence({
    viewerId: params.viewerId,
    targetUserId: user.id,
    targetPrivacy: params.targetPrivacy,
    viewerPrivacy: params.viewerPrivacy,
    acceptedContactIds: params.acceptedContactIds,
    blockedUserIds: params.blockedUserIds,
  });

  if (!visible) {
    return {
      ...user,
      isOnline: false,
      lastSeen: null,
      presenceHidden: true,
    };
  }

  return {
    ...user,
    lastSeen: user.lastSeen ?? null,
    presenceHidden: false,
  };
}

/** Client-side presence selector combining server privacy flags, live sockets, and blocks. */
export function getVisibleUserPresence(params: {
  user?: {
    id: string;
    isOnline?: boolean;
    lastSeen?: Date | string | null;
    presenceHidden?: boolean;
  } | null;
  onlineUsers?: ReadonlySet<string>;
  userLastSeen?: Record<string, string>;
  presenceSynced?: boolean;
  viewerPrivacyLastSeen?: string | null;
  blockedUserIds?: ReadonlySet<string>;
}): { isOnline: boolean; lastSeen: Date | string | null; hidden: boolean } {
  const {
    user,
    onlineUsers,
    userLastSeen,
    presenceSynced,
    viewerPrivacyLastSeen,
    blockedUserIds,
  } = params;

  if (!user) {
    return { isOnline: false, lastSeen: null, hidden: false };
  }

  if (
    user.presenceHidden ||
    blockedUserIds?.has(user.id) ||
    normalizeLastSeenPrivacy(viewerPrivacyLastSeen) === "nobody"
  ) {
    return { isOnline: false, lastSeen: null, hidden: true };
  }

  const inOnlineSet = Boolean(onlineUsers?.has(user.id));
  const isOnline = presenceSynced ? inOnlineSet : Boolean(inOnlineSet || user.isOnline);
  const lastSeen = userLastSeen?.[user.id] ?? user.lastSeen ?? null;

  return { isOnline, lastSeen, hidden: false };
}

/** WhatsApp rule: disabling read receipts suppresses 1-on-1 SEEN receipts but keeps groups enabled. */
export function shouldEmitReadReceipt(params: {
  isGroup?: boolean;
  myReadReceiptsEnabled?: boolean | null;
}): boolean {
  if (params.isGroup) return true;
  return params.myReadReceiptsEnabled !== false;
}

/** WhatsApp symmetric rule: with 1-on-1 read receipts disabled, SEEN ticks degrade cleanly to DELIVERED. */
export function capStatusForReadReceiptPrivacy<T extends string | undefined>(
  status: T,
  params: {
    isGroup?: boolean;
    myReadReceiptsEnabled?: boolean | null;
  }
): T {
  if (status !== "SEEN") return status;
  if (params.isGroup || params.myReadReceiptsEnabled !== false) return status;
  return "DELIVERED" as T;
}

/** Ensures NextAuth JWT session cookies never embed inline data-URI images or oversized URLs (prevents HTTP 494). */
export function sanitizeJwtAvatarUrl(image?: string | null): string | null {
  if (typeof image !== "string") return null;
  const trimmed = image.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.length > 1024) {
    return null;
  }
  return trimmed;
}

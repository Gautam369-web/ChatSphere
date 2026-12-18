import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTime(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateDivider(date: Date | string): string {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (d.toDateString() === today.toDateString()) {
    return "Today";
  }
  if (d.toDateString() === yesterday.toDateString()) {
    return "Yesterday";
  }
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: d.getFullYear() !== today.getFullYear() ? "numeric" : undefined,
  });
}

export function formatLastSeen(date: Date | string): string {
  const d = new Date(date);
  if (isNaN(d.getTime())) return "recently";

  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffInMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffInMinutes < 1) return "just now";

  const timeStr = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) {
    return `today at ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) {
    return `yesterday at ${timeStr}`;
  }

  return `${d.toLocaleDateString()} at ${timeStr}`;
}

export type CanonicalDeliveryStatus = "SENT" | "DELIVERED" | "SEEN";

const STATUS_RANK: Record<string, number> = {
  SENDING: 0,
  SENT: 1,
  DELIVERED: 2,
  SEEN: 3,
};

/** Monotonically merges message tick status so ticks never downgrade (SENT < DELIVERED < SEEN). */
export function mergeMonotonicStatus(
  current?: string | null,
  next?: string | null
): CanonicalDeliveryStatus {
  const cRank = current ? (STATUS_RANK[current] ?? 1) : 1;
  const nRank = next ? (STATUS_RANK[next] ?? 0) : 0;
  const winner = nRank >= cRank ? next || current || "SENT" : current || "SENT";
  if (winner === "SEEN" || winner === "DELIVERED") return winner;
  return "SENT";
}

/** Generates a URL-safe client message ID suitable for direct persistence & real-time reconciliation. */
export function createMessageId(): string {
  const ts = Date.now().toString(36);
  const rand =
    typeof globalThis !== "undefined" &&
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `msg_${ts}_${rand}`;
}

export function resolveMessageStatus(
  msg: {
    senderId: string;
    createdAt: Date | string;
    status?: string | null;
    statuses?: { userId: string; status: string }[];
  },
  members: { userId: string; lastReadAt?: Date | string | null }[] = []
): "SENT" | "DELIVERED" | "SEEN" {
  const otherStatuses = (msg.statuses || []).filter((s) => s.userId !== msg.senderId);
  if (otherStatuses.some((s) => s.status === "SEEN") || msg.status === "SEEN") {
    return "SEEN";
  }

  const msgTime = new Date(msg.createdAt).getTime();
  const otherMembers = members.filter((m) => m.userId !== msg.senderId);
  if (
    otherMembers.some(
      (m) => m.lastReadAt && new Date(m.lastReadAt).getTime() >= msgTime
    )
  ) {
    return "SEEN";
  }

  if (otherStatuses.some((s) => s.status === "DELIVERED") || msg.status === "DELIVERED") {
    return "DELIVERED";
  }

  return "SENT";
}

export function mergeChronologicalMessages<
  T extends {
    id: string;
    senderId: string;
    content?: string | null;
    createdAt: Date | string;
    isOptimistic?: boolean;
    status?: string | null;
  }
>(
  existing: T[],
  incoming: T[],
  options?: { mode?: "sync" | "prepend" }
): T[] {
  const mode = options?.mode ?? "sync";
  const byId = new Map<string, T>();

  if (mode === "prepend") {
    for (const msg of incoming) byId.set(msg.id, msg);
    for (const msg of existing) byId.set(msg.id, msg);
  } else {
    const existingById = new Map<string, T>();
    for (const msg of existing) existingById.set(msg.id, msg);

    let newestIncomingTime = 0;
    for (const msg of incoming) {
      const prev = existingById.get(msg.id);
      if (prev && prev.status && mergeMonotonicStatus(prev.status, msg.status) !== (msg.status || "SENT")) {
        byId.set(msg.id, { ...msg, status: mergeMonotonicStatus(prev.status, msg.status) });
      } else {
        byId.set(msg.id, msg);
      }
      const ts = new Date(msg.createdAt).getTime();
      if (ts > newestIncomingTime) newestIncomingTime = ts;
    }

    for (const msg of existing) {
      if (byId.has(msg.id)) continue;
      const msgTs = new Date(msg.createdAt).getTime();
      const matchedCanonical = incoming.find(
        (s) =>
          msg.isOptimistic &&
          s.senderId === msg.senderId &&
          (s.content || "") === (msg.content || "") &&
          Math.abs(new Date(s.createdAt).getTime() - msgTs) < 15000
      );
      if (matchedCanonical) {
        if (msg.status) {
          const cur = byId.get(matchedCanonical.id) || matchedCanonical;
          const mergedStatus = mergeMonotonicStatus(msg.status, cur.status);
          if (mergedStatus !== (cur.status || "SENT")) {
            byId.set(matchedCanonical.id, { ...cur, status: mergedStatus });
          }
        }
        continue;
      }
      if (msg.isOptimistic || msgTs > newestIncomingTime) {
        byId.set(msg.id, msg);
      }
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/** Auto-expands a chat textarea cleanly without inflating for placeholders. */
export function syncTextareaHeight(el: HTMLTextAreaElement | null, maxHeight = 96) {
  if (!el) return;
  el.style.height = "auto";
  if (!el.value) {
    el.style.overflowY = "hidden";
    return;
  }
  const border = Math.max(0, el.offsetHeight - el.clientHeight);
  const contentHeight = el.scrollHeight + border;
  el.style.height = `${Math.min(contentHeight, maxHeight)}px`;
  el.style.overflowY = contentHeight > maxHeight ? "auto" : "hidden";
}

export function formatPushPreview(
  type: string,
  content?: string | null,
  fileName?: string | null
): string {
  if (type === "CALL") {
    return formatCallSummaryText(parseCallLogContent(content));
  }
  const trimmed = content?.trim();
  if (trimmed && !trimmed.startsWith("Sent ") && trimmed !== "Voice note") {
    return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed;
  }
  switch (type) {
    case "IMAGE":
      return "Sent a photo";
    case "VIDEO":
      return "Sent a video";
    case "VOICE":
      return "Sent a voice note";
    case "AUDIO":
      return fileName ? `Audio: ${fileName}` : "Sent an audio file";
    case "FILE":
      return fileName ? `File: ${fileName}` : "Sent an attachment";
    default:
      return trimmed || "New message";
  }
}

export function buildGroupedNotificationContent(params: {
  baseTitle: string;
  incomingLine: string;
  previousLines?: string[];
  previousCount?: number;
  maxLines?: number;
}) {
  const maxLines = params.maxLines ?? 6;
  const prevLines = Array.isArray(params.previousLines) ? params.previousLines : [];
  const nextLines = [...prevLines, params.incomingLine].slice(-maxLines);
  const totalCount = (params.previousCount || prevLines.length || 0) + 1;
  const title = totalCount > 1 ? `${params.baseTitle} (${totalCount} messages)` : params.baseTitle;
  const body = nextLines.join("\n");
  return { title, body, lines: nextLines, totalCount };
}

/** Returns true when a notification key has not been shown recently or in seenIds. */
export function claimNotificationSlot(
  recentMap: Map<string, number>,
  dedupeKey: string | null | undefined,
  seenIds?: string[],
  ttlMs = 120_000,
  now = Date.now()
): boolean {
  for (const [key, ts] of recentMap) {
    if (now - ts > ttlMs) recentMap.delete(key);
  }
  if (!dedupeKey) return true;
  if (seenIds?.includes(dedupeKey) || recentMap.has(dedupeKey)) {
    return false;
  }
  recentMap.set(dedupeKey, now);
  return true;
}

/** Coalesces rapid calls per key into a single trailing execution to cut redundant API bursts. */
export function createKeyedDebouncer(fn: (key: string) => void, defaultDelayMs = 600) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  return {
    trigger(key: string, delayMs = defaultDelayMs) {
      if (!key) return;
      const existing = timers.get(key);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        timers.delete(key);
        fn(key);
      }, delayMs);
      timers.set(key, timer);
    },
    cancel(key?: string) {
      if (key) {
        const existing = timers.get(key);
        if (existing) {
          clearTimeout(existing);
          timers.delete(key);
        }
      } else {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
      }
    },
    pendingCount() {
      return timers.size;
    },
  };
}

/** Emits typing start once per burst (not every keystroke) and auto-stops after idleMs. */
export function createTypingEmitter(
  onStart: () => void,
  onStop: () => void,
  idleMs = 2000,
  refreshMs = 3000
) {
  let active = false;
  let lastStartAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stop = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!active) return;
    active = false;
    lastStartAt = 0;
    onStop();
  };

  const pulse = (hasText = true, now = Date.now()) => {
    if (!hasText) {
      stop();
      return;
    }
    if (!active || now - lastStartAt >= refreshMs) {
      active = true;
      lastStartAt = now;
      onStart();
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(stop, idleMs);
  };

  const dispose = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (active) {
      active = false;
      lastStartAt = 0;
      onStop();
    }
  };

  return { pulse, stop, dispose, isActive: () => active };
}


export function isMutedUntilActive(
  mutedUntil?: Date | string | null,
  nowMs = Date.now()
): boolean {
  if (!mutedUntil) return false;
  const ts = mutedUntil instanceof Date ? mutedUntil.getTime() : Date.parse(mutedUntil);
  return Number.isFinite(ts) && ts > nowMs;
}

export function sortConversationsForSidebar<
  T extends {
    updatedAt: Date | string;
    members?: Array<{
      userId: string;
      isPinned?: boolean;
      pinnedAt?: Date | string | null;
    }>;
  }
>(conversations: T[], currentUserId?: string): T[] {
  const toMs = (value?: Date | string | null) => {
    if (!value) return 0;
    const ms = value instanceof Date ? value.getTime() : Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  };

  return [...conversations].sort((a, b) => {
    const aMember = currentUserId
      ? a.members?.find((m) => m.userId === currentUserId)
      : undefined;
    const bMember = currentUserId
      ? b.members?.find((m) => m.userId === currentUserId)
      : undefined;

    const aPinned = Boolean(aMember?.isPinned);
    const bPinned = Boolean(bMember?.isPinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;

    if (aPinned && bPinned) {
      const diff = toMs(bMember?.pinnedAt) - toMs(aMember?.pinnedAt);
      if (diff !== 0) return diff;
    }

    return toMs(b.updatedAt) - toMs(a.updatedAt);
  });
}


export const DEFAULT_VOICE_WAVEFORM = [
  3, 6, 4, 8, 5, 7, 4, 9, 6, 3, 7, 5, 8, 4, 6, 3, 5, 8, 4, 6, 5, 7, 4, 3,
];

export function downsampleWaveform(samples: number[], barsCount = 24): number[] {
  const count = Math.max(4, Math.min(64, Math.floor(barsCount)));
  const clean = Array.isArray(samples)
    ? samples.filter((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)
    : [];

  if (clean.length === 0) {
    return Array.from({ length: count }, (_, i) => DEFAULT_VOICE_WAVEFORM[i % DEFAULT_VOICE_WAVEFORM.length]);
  }

  const buckets: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = Math.floor((i * clean.length) / count);
    const end = Math.max(start + 1, Math.floor(((i + 1) * clean.length) / count));
    let peak = 0;
    for (let j = start; j < end && j < clean.length; j++) {
      if (clean[j] > peak) peak = clean[j];
    }
    buckets.push(peak);
  }

  const maxPeak = Math.max(...buckets);
  if (maxPeak <= 0) {
    return Array.from({ length: count }, () => 2);
  }

  return buckets.map((val) =>
    Math.max(2, Math.min(10, Math.round(2 + (val / maxPeak) * 8)))
  );
}

export function parseVoiceWaveform(raw?: string | null, barsCount = 20): number[] {
  const count = Math.max(4, Math.min(64, Math.floor(barsCount)));
  if (raw && typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const nums = parsed
          .map((v) => Number(v))
          .filter((v) => Number.isFinite(v) && v >= 0);
        if (nums.length > 0) {
          if (nums.length === count) {
            return nums.map((n) => Math.max(2, Math.min(10, Math.round(n))));
          }
          return downsampleWaveform(nums, count);
        }
      }
    } catch {
      // Fallback below when malformed JSON
    }
  }
  return Array.from({ length: count }, (_, i) => DEFAULT_VOICE_WAVEFORM[i % DEFAULT_VOICE_WAVEFORM.length]);
}


export interface CallLogPayload {
  callType: "audio" | "video";
  outcome: "ended" | "missed" | "declined";
  duration: number;
}

export function formatCallLogContent(payload: CallLogPayload): string {
  return JSON.stringify({
    kind: "CALL_LOG",
    callType: payload.callType === "video" ? "video" : "audio",
    outcome:
      payload.outcome === "missed" || payload.outcome === "declined"
        ? payload.outcome
        : "ended",
    duration: Math.max(0, Math.floor(Number(payload.duration) || 0)),
  });
}

export function parseCallLogContent(raw?: string | null): CallLogPayload {
  if (raw && typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && parsed.kind === "CALL_LOG") {
        return {
          callType: parsed.callType === "video" ? "video" : "audio",
          outcome:
            parsed.outcome === "missed" || parsed.outcome === "declined"
              ? parsed.outcome
              : "ended",
          duration: Math.max(0, Math.floor(Number(parsed.duration) || 0)),
        };
      }
    } catch {
      // Fallback to string matching for plain call messages
    }
    const lower = raw.toLowerCase();
    return {
      callType: lower.includes("video") ? "video" : "audio",
      outcome: lower.includes("missed")
        ? "missed"
        : lower.includes("declined")
        ? "declined"
        : "ended",
      duration: 0,
    };
  }
  return { callType: "audio", outcome: "ended", duration: 0 };
}

export function formatCallDurationLabel(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

export function formatCallSummaryText(payload: CallLogPayload): string {
  const kindLabel = payload.callType === "video" ? "video call" : "voice call";
  if (payload.outcome === "missed") return `Missed ${kindLabel}`;
  if (payload.outcome === "declined") return `Declined ${kindLabel}`;
  const base = payload.callType === "video" ? "Video call" : "Voice call";
  return payload.duration > 0
    ? `${base} • ${formatCallDurationLabel(payload.duration)}`
    : base;
}


export interface OfflineOutboxEntry {
  clientId: string;
  conversationId: string;
  payload: {
    content?: string;
    type?: string;
    replyToId?: string | null;
    mediaUrl?: string | null;
    fileName?: string | null;
    fileSize?: number | null;
    voiceDuration?: number | null;
    voiceWaveform?: string | null;
    isForwarded?: boolean;
  };
  createdAt: string;
}

export function enqueueOutboxEntry(
  queue: OfflineOutboxEntry[],
  entry: OfflineOutboxEntry,
  maxEntries = 50
): OfflineOutboxEntry[] {
  const deduped = queue.filter((q) => q.clientId !== entry.clientId);
  const next = [...deduped, entry].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
  return next.length > maxEntries ? next.slice(next.length - maxEntries) : next;
}

export function removeOutboxEntry(
  queue: OfflineOutboxEntry[],
  clientId: string
): OfflineOutboxEntry[] {
  return queue.filter((q) => q.clientId !== clientId);
}


export function shouldOfferAppUpdate(params: {
  clientBuildId?: string | null;
  serverBuildId?: string | null;
  hasWaitingSw?: boolean;
  dismissedBuildId?: string | null;
}): boolean {
  const serverId = params.serverBuildId?.trim() || "";
  const clientId = params.clientBuildId?.trim() || "";
  const dismissedId = params.dismissedBuildId?.trim() || "";

  if (params.hasWaitingSw) {
    const effectiveKey = serverId && serverId !== "dev" ? serverId : "sw-waiting";
    return dismissedId !== effectiveKey;
  }

  if (!clientId || !serverId || clientId === "dev" || serverId === "dev") {
    return false;
  }

  if (clientId === serverId) {
    return false;
  }

  return dismissedId !== serverId;
}

export function formatAppVersionLabel(
  version?: string | null,
  buildId?: string | null
): string {
  const cleanVersion = (version || "").trim().replace(/^v/i, "") || "1.0.0";
  const rawBuild = (buildId || "").trim();
  if (!rawBuild || rawBuild === "dev") {
    return `v${cleanVersion}`;
  }

  const shortBuild = rawBuild
    .replace(/^dpl_/i, "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 6);

  if (!shortBuild || shortBuild === cleanVersion) {
    return `v${cleanVersion}`;
  }

  return `v${cleanVersion} · ${shortBuild}`;
}

export interface AndroidApkReleaseInfo {
  tag: string;
  versionName: string;
  versionCode: number;
}

export function parseAndroidApkReleaseTag(
  rawTagOrUrl?: string | null
): AndroidApkReleaseInfo | null {
  const input = (rawTagOrUrl || "").trim();
  if (!input) return null;

  const match = input.match(/(?:^|\/)(apk-v([0-9]+(?:\.[0-9]+)*)-b([0-9]+))\/?$/i);
  if (!match) return null;

  const versionCode = Number.parseInt(match[3], 10);
  if (!Number.isFinite(versionCode) || versionCode <= 0) return null;

  return {
    tag: match[1],
    versionName: match[2],
    versionCode,
  };
}

export function shouldOfferAndroidApkUpdate(params: {
  isAndroidApp: boolean;
  installedVersionCode?: number | null;
  latestVersionCode?: number | null;
  dismissedApkCode?: string | null;
  minBridgeVersionCode?: number;
}): boolean {
  if (!params.isAndroidApp) return false;

  const latest = Number(params.latestVersionCode || 0);
  if (!Number.isFinite(latest) || latest <= 0) return false;

  const dismissed = (params.dismissedApkCode || "").trim();
  if (dismissed && dismissed === String(latest)) return false;

  const installed = params.installedVersionCode;
  if (typeof installed === "number" && Number.isFinite(installed) && installed > 0) {
    return latest > installed;
  }

  return latest >= (params.minBridgeVersionCode ?? 6);
}


export type GlassTier = "full" | "frosted" | "light";
export type GlassAdaptationReason =
  | "desktop-webgl"
  | "mobile-device"
  | "low-memory"
  | "low-battery"
  | "save-data"
  | "reduced-motion";

export interface AdaptiveGlassSignals {
  isDesktopWide: boolean;
  hasFinePointer: boolean;
  reducedMotion?: boolean;
  saveData?: boolean;
  deviceMemoryGb?: number | null;
  hardwareConcurrency?: number | null;
  batteryLevel?: number | null;
  batteryCharging?: boolean | null;
}

export interface AdaptiveGlassProfile {
  tier: GlassTier;
  enableWebGL: boolean;
  enableWebGLControls: boolean;
  enableLiveBackdrop: boolean;
  blurPx: number;
  reason: GlassAdaptationReason;
}

export function resolveAdaptiveGlassProfile(
  signals: AdaptiveGlassSignals
): AdaptiveGlassProfile {

  if (signals.saveData) {
    return {
      tier: "light",
      enableWebGL: false,
      enableWebGLControls: false,
      enableLiveBackdrop: false,
      blurPx: 0,
      reason: "save-data",
    };
  }

  const batteryLevel =
    typeof signals.batteryLevel === "number" && Number.isFinite(signals.batteryLevel)
      ? signals.batteryLevel
      : null;
  const unplugged = signals.batteryCharging === false;

  if (unplugged && batteryLevel !== null && batteryLevel <= 0.2) {
    return {
      tier: "light",
      enableWebGL: false,
      enableWebGLControls: false,
      enableLiveBackdrop: false,
      blurPx: 0,
      reason: "low-battery",
    };
  }

  const mem =
    typeof signals.deviceMemoryGb === "number" && Number.isFinite(signals.deviceMemoryGb)
      ? signals.deviceMemoryGb
      : null;
  const cores =
    typeof signals.hardwareConcurrency === "number" &&
    Number.isFinite(signals.hardwareConcurrency)
      ? signals.hardwareConcurrency
      : null;

  if ((mem !== null && mem <= 3) || (cores !== null && cores <= 2)) {
    return {
      tier: "light",
      enableWebGL: false,
      enableWebGLControls: false,
      enableLiveBackdrop: false,
      blurPx: 0,
      reason: "low-memory",
    };
  }

  if (signals.reducedMotion) {
    return {
      tier: "frosted",
      enableWebGL: false,
      enableWebGLControls: false,
      enableLiveBackdrop: false,
      blurPx: 10,
      reason: "reduced-motion",
    };
  }

  if (!signals.isDesktopWide || !signals.hasFinePointer) {
    return {
      tier: "frosted",
      enableWebGL: false,
      enableWebGLControls: true,
      enableLiveBackdrop: false,
      blurPx: 10,
      reason: "mobile-device",
    };
  }

  if (unplugged && batteryLevel !== null && batteryLevel <= 0.35) {
    return {
      tier: "frosted",
      enableWebGL: true,
      enableWebGLControls: true,
      enableLiveBackdrop: false,
      blurPx: 12,
      reason: "low-battery",
    };
  }

  if (mem !== null && mem <= 4) {
    return {
      tier: "frosted",
      enableWebGL: true,
      enableWebGLControls: true,
      enableLiveBackdrop: false,
      blurPx: 12,
      reason: "low-memory",
    };
  }

  return {
    tier: "full",
    enableWebGL: true,
    enableWebGLControls: true,
    enableLiveBackdrop: true,
    blurPx: 14,
    reason: "desktop-webgl",
  };
}


export function canUseInteractiveWebGLLens(
  profile: Pick<AdaptiveGlassProfile, "tier"> &
    Partial<Pick<AdaptiveGlassProfile, "enableWebGLControls">>
): boolean {
  if (typeof profile.enableWebGLControls === "boolean") {
    return profile.enableWebGLControls;
  }
  return profile.tier !== "light";
}

export function resolvePresenceExitDelay(
  durationMs: number,
  reducedMotion: boolean
): number {
  return reducedMotion ? 0 : Math.max(0, durationMs);
}

const AVATAR_PALETTE = [
  ["#9102E0", "#BC25FA"],
  ["#6002A1", "#9F05EF"],
  ["#430281", "#7C02C0"],
  ["#2E0260", "#B41EF2"],
  ["#50028F", "#C0C2D0"],
  ["#7C02C0", "#D0D2DC"],
] as const;

export function isGeneratedPlaceholderAvatar(url?: string | null): boolean {
  if (!url) return false;
  return url.includes("api.dicebear.com") || url.startsWith("data:image/svg+xml");
}

export function buildInitialsAvatarDataUri(name?: string | null): string {
  const clean = (name || "User").trim() || "User";
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const [c1, c2] = AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
  const safeInitials = initials.replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="30" font-weight="700">${safeInitials}</text></svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/** Strips redundant/heavy metadata (e.g. replyTo.mediaUrl, profile bio) before emitting over Socket.IO. */
export function buildSlimSocketMessage<
  T extends {
    sender?: Record<string, any> | null;
    replyTo?: Record<string, any> | null;
    statuses?: unknown;
    attachments?: unknown;
    uploadProgress?: unknown;
    isOptimistic?: unknown;
  }
>(message: T): Omit<T, "statuses" | "attachments" | "uploadProgress" | "isOptimistic"> {
  const { statuses: _s, attachments: _a, uploadProgress: _u, isOptimistic: _o, ...rest } = message;
  const slimSender = message.sender
    ? {
        id: message.sender.id,
        name: message.sender.name ?? null,
        username: message.sender.username,
        image:
          typeof message.sender.image === "string" &&
          message.sender.image.startsWith("data:") &&
          message.sender.image.length > 8192
            ? null
            : message.sender.image ?? null,
        role: message.sender.role,
      }
    : undefined;

  const slimReply = message.replyTo
    ? {
        id: message.replyTo.id,
        type: message.replyTo.type,
        content:
          typeof message.replyTo.content === "string" && message.replyTo.content.length > 300
            ? `${message.replyTo.content.slice(0, 297)}...`
            : message.replyTo.content ?? null,
        sender: message.replyTo.sender
          ? {
              id: message.replyTo.sender.id,
              name: message.replyTo.sender.name ?? null,
              username: message.replyTo.sender.username,
            }
          : { name: null, username: "User" },
      }
    : message.replyTo;

  return {
    ...rest,
    ...(slimSender !== undefined && { sender: slimSender }),
    ...(message.replyTo !== undefined && { replyTo: slimReply }),
  } as Omit<T, "statuses" | "attachments" | "uploadProgress" | "isOptimistic">;
}

/** Keeps local caches lightweight by trimming inline data URIs above `maxMediaChars`. */
export function compactMessagesForCache<
  T extends {
    mediaUrl?: string | null;
    content?: string | null;
    replyTo?: { content?: string | null; mediaUrl?: string | null } | null;
  }
>(messages: T[], maxCount = 25, maxMediaChars = 16384): T[] {
  const slice = messages.length > maxCount ? messages.slice(-maxCount) : messages;
  return slice.map((msg) => {
    const heavyMedia =
      typeof msg.mediaUrl === "string" &&
      msg.mediaUrl.startsWith("data:") &&
      msg.mediaUrl.length > maxMediaChars;
    const heavyReplyMedia =
      typeof msg.replyTo?.mediaUrl === "string" && msg.replyTo.mediaUrl.length > 0;
    const longReplyText =
      typeof msg.replyTo?.content === "string" && msg.replyTo.content.length > 240;

    if (!heavyMedia && !heavyReplyMedia && !longReplyText) {
      return msg;
    }

    return {
      ...msg,
      ...(heavyMedia && { mediaUrl: null }),
      ...(msg.replyTo &&
        (heavyReplyMedia || longReplyText) && {
          replyTo: {
            ...msg.replyTo,
            mediaUrl: undefined,
            content: longReplyText
              ? `${msg.replyTo.content!.slice(0, 237)}...`
              : msg.replyTo.content,
          },
        }),
    };
  });
}

/** Skips redundant background /messages fetches when cached IndexedDB/store already holds the latest conversation message. */
export function shouldPrefetchConversationMessages(params: {
  cachedMessages?: Array<{ id: string }>;
  latestServerMessageId?: string | null;
  unreadCount?: number;
}): boolean {
  const cached = params.cachedMessages || [];
  if (cached.length === 0) return true;
  if ((params.unreadCount || 0) > 0) return true;
  if (!params.latestServerMessageId) return false;
  return !cached.some((m) => m.id === params.latestServerMessageId);
}

/** Updates a conversation list entry's preview message & timestamp from synced chronological messages. */
export function syncConversationPreviewFromMessages<
  TMsg extends { id: string; createdAt: Date | string; status?: string | null },
  TConv extends { id: string; updatedAt: Date | string; messages: TMsg[] }
>(conversations: TConv[], conversationId: string, syncedMessages: TMsg[]): TConv[] | null {
  if (!syncedMessages || syncedMessages.length === 0) return null;
  const newest = syncedMessages[syncedMessages.length - 1];
  let changed = false;

  const updated = conversations.map((conv) => {
    if (conv.id !== conversationId) return conv;
    const prevLast = conv.messages[0];
    const newestTime = new Date(newest.createdAt).getTime();
    const prevTime = prevLast ? new Date(prevLast.createdAt).getTime() : 0;

    if (prevLast && prevLast.id === newest.id) {
      const mergedStatus = mergeMonotonicStatus(prevLast.status, newest.status);
      if (mergedStatus === prevLast.status) return conv;
      changed = true;
      return {
        ...conv,
        messages: [{ ...prevLast, ...newest, status: mergedStatus }, ...conv.messages.slice(1)],
      };
    }

    if (!prevLast || newestTime >= prevTime) {
      changed = true;
      return {
        ...conv,
        updatedAt: newest.createdAt,
        messages: [newest],
      };
    }

    return conv;
  });

  return changed ? updated : null;
}

export interface NetworkInfoLike {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
}

export interface NetworkProfile {
  isConstrained: boolean;
  isSlow: boolean;
  prefetchLimit: number;
  pollBaseMs: number;
  requestTimeoutMs: number;
  uploadStallTimeoutMs: number;
}

/** Adapts prefetching, polling cadence, and timeouts for Save-Data and 2G/3G cellular links. */
export function resolveNetworkProfile(connection?: NetworkInfoLike | null): NetworkProfile {
  const conn =
    connection !== undefined
      ? connection
      : typeof navigator !== "undefined"
      ? ((navigator as Navigator & { connection?: NetworkInfoLike }).connection ?? null)
      : null;

  const effectiveType =
    typeof conn?.effectiveType === "string" ? conn.effectiveType.toLowerCase() : "";
  const downlink =
    typeof conn?.downlink === "number" && Number.isFinite(conn.downlink)
      ? conn.downlink
      : null;
  const isConstrained =
    Boolean(conn?.saveData) || effectiveType === "slow-2g" || effectiveType === "2g";
  const isSlow =
    isConstrained ||
    effectiveType === "3g" ||
    (downlink !== null && downlink > 0 && downlink < 1.5);

  if (isConstrained) {
    return {
      isConstrained: true,
      isSlow: true,
      prefetchLimit: 0,
      pollBaseMs: 8000,
      requestTimeoutMs: 25000,
      uploadStallTimeoutMs: 45000,
    };
  }
  if (isSlow) {
    return {
      isConstrained: false,
      isSlow: true,
      prefetchLimit: 3,
      pollBaseMs: 5500,
      requestTimeoutMs: 20000,
      uploadStallTimeoutMs: 35000,
    };
  }
  return {
    isConstrained: false,
    isSlow: false,
    prefetchLimit: 6,
    pollBaseMs: 3500,
    requestTimeoutMs: 15000,
    uploadStallTimeoutMs: 25000,
  };
}

/** Computes capped exponential retry delay in milliseconds. */
export function computeRetryDelayMs(attempt: number, baseMs = 2000, maxMs = 30000): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxMs, Math.round(baseMs * 2 ** Math.min(safeAttempt, 10)));
}

/** Fetch wrapper with AbortController timeout (compatible with older Android WebViews). */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export interface SharedLinkItem {
  url: string;
  host: string;
  messageId: string;
  createdAt: string;
}

/** Extracts unique safe http/https URLs from non-deleted messages for InfoPanel Links view. */
export function extractSharedLinks(
  messages: ReadonlyArray<{
    id?: string;
    content?: string | null;
    deletedAt?: string | Date | null;
    createdAt?: string | Date;
    type?: string;
  }>
): SharedLinkItem[] {
  const seen = new Set<string>();
  const links: SharedLinkItem[] = [];
  const urlPattern = /https?:\/\/[^\s<>"'`]+/gi;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.deletedAt || msg.type === "CALL" || !msg.content) continue;
    const matches = msg.content.match(urlPattern);
    if (!matches) continue;
    for (const raw of matches) {
      const trimmed = raw.replace(/[.,;:!?)\]]+$/, "");
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
        const normalized = parsed.href;
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        links.push({
          url: normalized,
          host: parsed.hostname.replace(/^www\./i, ""),
          messageId: msg.id || `${i}-${links.length}`,
          createdAt: msg.createdAt ? new Date(msg.createdAt).toISOString() : "",
        });
      } catch {
        // Ignore malformed URLs
      }
    }
  }
  return links;
}

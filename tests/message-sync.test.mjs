import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  mergeChronologicalMessages,
  syncTextareaHeight,
  formatPushPreview,
  buildGroupedNotificationContent,
  claimNotificationSlot,
  createKeyedDebouncer,
  createTypingEmitter,
  isMutedUntilActive,
  sortConversationsForSidebar,
  downsampleWaveform,
  parseVoiceWaveform,
  formatCallLogContent,
  parseCallLogContent,
  enqueueOutboxEntry,
  removeOutboxEntry,
  shouldOfferAppUpdate,
  formatAppVersionLabel,
  parseAndroidApkReleaseTag,
  shouldOfferAndroidApkUpdate,
  resolveAdaptiveGlassProfile,
  canUseInteractiveWebGLLens,
  isGeneratedPlaceholderAvatar,
  buildInitialsAvatarDataUri,
  mergeMonotonicStatus,
  resolveMessageStatus,
  buildSlimSocketMessage,
  compactMessagesForCache,
  shouldPrefetchConversationMessages,
  syncConversationPreviewFromMessages,
  resolvePresenceExitDelay,
  resolveNetworkProfile,
  computeRetryDelayMs,
  fetchWithTimeout,
} from "../src/lib/utils.ts";
import { buildZipBlob, getSendingProgressLabel, MAX_ATTACHMENT_BYTES } from "../src/lib/fileSharing.ts";
import {
  saveOfflinePinVerifier,
  verifyOfflinePin,
  clearOfflinePinVerifiers,
} from "../src/lib/offlinePin.ts";
import { COHESION, cohesionSoftness } from "../src/components/liquid-glass/engine.ts";

test("sync preserves unsent optimistic and newer real-time messages while deduplicating matched DB rows", () => {
  const existing = [
    { id: "m1", senderId: "u1", content: "first", createdAt: "2026-01-01T10:00:00.000Z" },
    { id: "temp-1", senderId: "u1", content: "matched send", createdAt: "2026-01-01T10:01:00.000Z", isOptimistic: true },
    { id: "temp-2", senderId: "u1", content: "still sending", createdAt: "2026-01-01T10:01:05.000Z", isOptimistic: true },
    { id: "m-live", senderId: "u2", content: "live socket reply", createdAt: "2026-01-01T10:02:00.000Z" },
  ];

  const incoming = [
    { id: "m1", senderId: "u1", content: "first", createdAt: "2026-01-01T10:00:00.000Z" },
    { id: "m2", senderId: "u1", content: "matched send", createdAt: "2026-01-01T10:01:01.000Z" },
  ];

  const merged = mergeChronologicalMessages(existing, incoming, { mode: "sync" });

  assert.deepEqual(
    merged.map((m) => m.id),
    ["m1", "m2", "temp-2", "m-live"]
  );
});

test("prepend merges older page without duplicating boundary IDs", () => {
  const existing = [
    { id: "m3", senderId: "u2", content: "three", createdAt: "2026-01-01T10:03:00.000Z" },
    { id: "m4", senderId: "u1", content: "four", createdAt: "2026-01-01T10:04:00.000Z" },
  ];

  const olderPage = [
    { id: "m1", senderId: "u1", content: "one", createdAt: "2026-01-01T10:01:00.000Z" },
    { id: "m2", senderId: "u2", content: "two", createdAt: "2026-01-01T10:02:00.000Z" },
    { id: "m3", senderId: "u2", content: "three", createdAt: "2026-01-01T10:03:00.000Z" },
  ];

  const merged = mergeChronologicalMessages(existing, olderPage, { mode: "prepend" });

  assert.deepEqual(
    merged.map((m) => m.id),
    ["m1", "m2", "m3", "m4"]
  );
});

test("syncTextareaHeight hides scrollbars, ignores placeholder wrapping, and caps at maxHeight", () => {
  const emptyEl = {
    value: "",
    offsetHeight: 38,
    clientHeight: 36,
    scrollHeight: 64,
    style: { height: "", overflowY: "" },
  };
  syncTextareaHeight(emptyEl, 96);
  assert.equal(emptyEl.style.height, "auto");
  assert.equal(emptyEl.style.overflowY, "hidden");

  const shortEl = {
    value: "hello\nworld",
    offsetHeight: 38,
    clientHeight: 36,
    scrollHeight: 60,
    style: { height: "", overflowY: "" },
  };
  syncTextareaHeight(shortEl, 96);
  assert.equal(shortEl.style.height, "62px");
  assert.equal(shortEl.style.overflowY, "hidden");

  const longEl = {
    value: "a\nb\nc\nd\ne\nf",
    offsetHeight: 38,
    clientHeight: 36,
    scrollHeight: 150,
    style: { height: "", overflowY: "" },
  };
  syncTextareaHeight(longEl, 96);
  assert.equal(longEl.style.height, "96px");
  assert.equal(longEl.style.overflowY, "auto");
});

test("formatPushPreview formats media fallbacks and truncates long text cleanly", () => {
  assert.equal(formatPushPreview("IMAGE", "Sent pic.png", "pic.png"), "Sent a photo");
  assert.equal(formatPushPreview("VOICE", "Voice note", null), "Sent a voice note");
  assert.equal(formatPushPreview("FILE", null, "report.pdf"), "File: report.pdf");
  const longMsg = "x".repeat(150);
  assert.equal(formatPushPreview("TEXT", longMsg), `${"x".repeat(137)}...`);
});

test("buildGroupedNotificationContent stacks messages per conversation in WhatsApp style", () => {
  const first = buildGroupedNotificationContent({
    baseTitle: "Dairy Farm",
    incomingLine: "hii",
  });
  assert.equal(first.title, "Dairy Farm");
  assert.equal(first.body, "hii");
  assert.equal(first.totalCount, 1);

  const fourth = buildGroupedNotificationContent({
    baseTitle: "Dairy Farm",
    incomingLine: "goo",
    previousLines: ["hii", "ok", "ok"],
    previousCount: 3,
  });
  assert.equal(fourth.title, "Dairy Farm (4 messages)");
  assert.equal(fourth.body, "hii\nok\nok\ngoo");
  assert.equal(fourth.totalCount, 4);
});

test("createKeyedDebouncer coalesces rapid bursts per key and tracks independent keys", async () => {
  const calls = [];
  const debouncer = createKeyedDebouncer((key) => calls.push(key), 20);

  debouncer.trigger("conv-1");
  debouncer.trigger("conv-1");
  debouncer.trigger("conv-2");
  assert.equal(debouncer.pendingCount(), 2);

  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(calls.sort(), ["conv-1", "conv-2"]);
  assert.equal(debouncer.pendingCount(), 0);

  debouncer.trigger("conv-3", 50);
  debouncer.cancel("conv-3");
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(calls.includes("conv-3"), false);
});

test("claimNotificationSlot blocks duplicate messageIds across memory cache and persisted seenIds", () => {
  const recentMap = new Map();
  assert.equal(claimNotificationSlot(recentMap, "id:m1", [], 60_000, 1000), true);
  assert.equal(claimNotificationSlot(recentMap, "id:m1", [], 60_000, 1500), false);
  assert.equal(claimNotificationSlot(new Map(), "id:m1", ["id:m1"], 60_000, 1500), false);
  assert.equal(claimNotificationSlot(recentMap, "id:m2", ["id:m1"], 60_000, 1500), true);
  assert.equal(claimNotificationSlot(recentMap, "id:m1", [], 60_000, 62_000), true);
});

test("createTypingEmitter sends start once per burst, stops on empty text or idle", async () => {
  let starts = 0;
  let stops = 0;
  const typing = createTypingEmitter(
    () => {
      starts += 1;
    },
    () => {
      stops += 1;
    },
    25,
    1000
  );

  // Rapid burst of 4 characters only emits start once
  typing.pulse(true, 100);
  typing.pulse(true, 120);
  typing.pulse(true, 140);
  typing.pulse(true, 160);
  assert.equal(starts, 1);
  assert.equal(stops, 0);
  assert.equal(typing.isActive(), true);

  // Deleting all text stops immediately
  typing.pulse(false, 180);
  assert.equal(stops, 1);
  assert.equal(typing.isActive(), false);

  // New burst stops automatically after idleMs
  typing.pulse(true, 200);
  assert.equal(starts, 2);
  await new Promise((resolve) => setTimeout(resolve, 55));
  assert.equal(stops, 2);
  assert.equal(typing.isActive(), false);
});

test("isMutedUntilActive validates future vs past or null mute timestamps", () => {
  const now = Date.parse("2026-06-01T12:00:00.000Z");
  assert.equal(isMutedUntilActive(null, now), false);
  assert.equal(isMutedUntilActive("2026-06-01T11:59:59.000Z", now), false);
  assert.equal(isMutedUntilActive("2026-06-01T12:00:01.000Z", now), true);
  assert.equal(isMutedUntilActive("not-a-date", now), false);
});

test("sortConversationsForSidebar keeps pinned chats on top ordered by pinnedAt then updatedAt", () => {
  const list = [
    {
      id: "c1",
      updatedAt: "2026-06-01T12:05:00.000Z",
      members: [{ userId: "u1", isPinned: false }],
    },
    {
      id: "c2",
      updatedAt: "2026-06-01T10:00:00.000Z",
      members: [{ userId: "u1", isPinned: true, pinnedAt: "2026-06-01T09:00:00.000Z" }],
    },
    {
      id: "c3",
      updatedAt: "2026-06-01T10:01:00.000Z",
      members: [{ userId: "u1", isPinned: true, pinnedAt: "2026-06-01T11:00:00.000Z" }],
    },
  ];
  const sorted = sortConversationsForSidebar(list, "u1");
  assert.deepEqual(
    sorted.map((c) => c.id),
    ["c3", "c2", "c1"]
  );
});

test("downsampleWaveform and parseVoiceWaveform normalize microphone levels cleanly", () => {
  const silent = downsampleWaveform([0, 0, 0, 0], 8);
  assert.deepEqual(silent, [2, 2, 2, 2, 2, 2, 2, 2]);

  const bars = downsampleWaveform([0.1, 0.5, 1.0, 0.25], 4);
  assert.equal(bars.length, 4);
  assert.equal(bars[2], 10);
  assert.ok(bars.every((b) => b >= 2 && b <= 10));

  assert.deepEqual(parseVoiceWaveform(JSON.stringify(bars), 4), bars);
  const fallback = parseVoiceWaveform("corrupt-json", 12);
  assert.equal(fallback.length, 12);
});

test("call log helpers format, parse, and summarize CALL messages without exposing raw JSON", () => {
  const encoded = formatCallLogContent({
    callType: "video",
    outcome: "ended",
    duration: 125,
  });
  assert.deepEqual(parseCallLogContent(encoded), {
    callType: "video",
    outcome: "ended",
    duration: 125,
  });
  assert.equal(formatPushPreview("CALL", encoded), "Video call • 2:05");
  const missed = formatCallLogContent({ callType: "audio", outcome: "missed", duration: 0 });
  assert.equal(formatPushPreview("CALL", missed), "Missed voice call");
});

test("offline outbox enqueue deduplicates, orders chronologically, caps size, and removes synced items", () => {
  let queue = [];
  queue = enqueueOutboxEntry(queue, {
    clientId: "msg-2",
    conversationId: "c1",
    payload: { content: "second" },
    createdAt: "2026-06-01T10:02:00.000Z",
  });
  queue = enqueueOutboxEntry(queue, {
    clientId: "msg-1",
    conversationId: "c1",
    payload: { content: "first" },
    createdAt: "2026-06-01T10:01:00.000Z",
  });
  queue = enqueueOutboxEntry(queue, {
    clientId: "msg-1",
    conversationId: "c1",
    payload: { content: "first-deduped" },
    createdAt: "2026-06-01T10:01:00.000Z",
  });

  assert.deepEqual(
    queue.map((e) => e.clientId),
    ["msg-1", "msg-2"]
  );
  assert.equal(queue[0].payload.content, "first-deduped");

  queue = removeOutboxEntry(queue, "msg-1");
  assert.deepEqual(
    queue.map((e) => e.clientId),
    ["msg-2"]
  );
});

test("shouldOfferAppUpdate handles waiting SW, build mismatches, dev skips, and dismissal", () => {
  assert.equal(
    shouldOfferAppUpdate({ clientBuildId: "dev", serverBuildId: "abc123" }),
    false
  );
  assert.equal(
    shouldOfferAppUpdate({ clientBuildId: "abc123", serverBuildId: "abc123" }),
    false
  );
  assert.equal(
    shouldOfferAppUpdate({ clientBuildId: "abc123", serverBuildId: "def456" }),
    true
  );
  assert.equal(
    shouldOfferAppUpdate({
      clientBuildId: "abc123",
      serverBuildId: "def456",
      dismissedBuildId: "def456",
    }),
    false
  );
  assert.equal(
    shouldOfferAppUpdate({
      clientBuildId: "abc123",
      serverBuildId: "ghi789",
      dismissedBuildId: "def456",
    }),
    true
  );
  assert.equal(
    shouldOfferAppUpdate({
      clientBuildId: "dev",
      serverBuildId: "dev",
      hasWaitingSw: true,
    }),
    true
  );
  assert.equal(
    shouldOfferAppUpdate({
      hasWaitingSw: true,
      dismissedBuildId: "sw-waiting",
    }),
    false
  );
});

test("formatAppVersionLabel appends short unique build tag so deploys are distinguishable", () => {
  assert.equal(
    formatAppVersionLabel("1.0.0", "dpl_3SVJQCnHNTG5W21hPmBseUNVzhsc"),
    "v1.0.0 · 3SVJQC"
  );
  assert.equal(
    formatAppVersionLabel("1.0.0", "3e102ca9"),
    "v1.0.0 · 3e102c"
  );
  assert.equal(formatAppVersionLabel("v1.2.0", "dev"), "v1.2.0");
  assert.equal(formatAppVersionLabel("1.0.0", ""), "v1.0.0");
  assert.equal(formatAppVersionLabel(null, null), "v1.0.0");
});

test("syncConversationPreviewFromMessages updates chat panel preview and monotonic tick status", () => {
  const initialConvs = [
    {
      id: "conv-1",
      updatedAt: "2026-01-01T10:00:00.000Z",
      messages: [
        { id: "m1", createdAt: "2026-01-01T10:00:00.000Z", status: "SENT", content: "old" },
      ],
    },
  ];

  // Upgrade tick on existing preview message monotonically without replacing content
  const tickUpgraded = syncConversationPreviewFromMessages(initialConvs, "conv-1", [
    { id: "m1", createdAt: "2026-01-01T10:00:00.000Z", status: "SEEN", content: "old" },
  ]);
  assert.ok(tickUpgraded);
  assert.equal(tickUpgraded[0].messages[0].status, "SEEN");

  // Newer message updates sidebar preview immediately
  const withNewer = syncConversationPreviewFromMessages(tickUpgraded, "conv-1", [
    { id: "m1", createdAt: "2026-01-01T10:00:00.000Z", status: "SEEN", content: "old" },
    { id: "m2", createdAt: "2026-01-01T10:01:00.000Z", status: "DELIVERED", content: "new reply" },
  ]);
  assert.ok(withNewer);
  assert.equal(withNewer[0].messages[0].id, "m2");
  assert.equal(withNewer[0].messages[0].status, "DELIVERED");
  assert.equal(withNewer[0].updatedAt, "2026-01-01T10:01:00.000Z");

  // Identical state returns null to avoid unnecessary sidebar re-renders
  assert.equal(
    syncConversationPreviewFromMessages(withNewer, "conv-1", [
      { id: "m2", createdAt: "2026-01-01T10:01:00.000Z", status: "DELIVERED", content: "new reply" },
    ]),
    null
  );
});

test("parseAndroidApkReleaseTag and shouldOfferAndroidApkUpdate validate tags and version upgrades", () => {
  assert.deepEqual(
    parseAndroidApkReleaseTag(
      "https://github.com/Gautam369-web/ChatSphere/releases/tag/apk-v1.0.5-b6"
    ),
    {
      tag: "apk-v1.0.5-b6",
      versionName: "1.0.5",
      versionCode: 6,
    }
  );
  assert.equal(parseAndroidApkReleaseTag("https://github.com/Gautam369-web/ChatSphere/releases"), null);

  assert.equal(
    shouldOfferAndroidApkUpdate({
      isAndroidApp: false,
      installedVersionCode: 4,
      latestVersionCode: 6,
    }),
    false
  );
  assert.equal(
    shouldOfferAndroidApkUpdate({
      isAndroidApp: true,
      installedVersionCode: 6,
      latestVersionCode: 6,
    }),
    false
  );
  assert.equal(
    shouldOfferAndroidApkUpdate({
      isAndroidApp: true,
      installedVersionCode: 5,
      latestVersionCode: 6,
    }),
    true
  );
  assert.equal(
    shouldOfferAndroidApkUpdate({
      isAndroidApp: true,
      installedVersionCode: 0,
      latestVersionCode: 6,
    }),
    true
  );
  assert.equal(
    shouldOfferAndroidApkUpdate({
      isAndroidApp: true,
      installedVersionCode: 5,
      latestVersionCode: 6,
      dismissedApkCode: "6",
    }),
    false
  );
});

test("resolveAdaptiveGlassProfile adapts glass tier cleanly for RAM, battery, motion, and device", () => {
  // Desktop with generous RAM and plugged-in / healthy battery gets full macOS WebGL clear glass
  assert.deepEqual(
    resolveAdaptiveGlassProfile({
      isDesktopWide: true,
      hasFinePointer: true,
      deviceMemoryGb: 8,
      hardwareConcurrency: 8,
      batteryLevel: 0.8,
      batteryCharging: false,
    }),
    {
      tier: "full",
      enableWebGL: true,
      enableWebGLControls: true,
      enableLiveBackdrop: true,
      blurPx: 14,
      reason: "desktop-webgl",
    }
  );

  // Mobile/touch device with healthy specs uses lightweight WebGL controls while keeping card snapshots off
  const calm = resolveAdaptiveGlassProfile({ reducedMotion: true, isDesktopWide: true, hasFinePointer: true });
  assert.equal(calm.tier, "frosted");
  assert.ok(calm.blurPx > 0);
  assert.equal(calm.enableWebGLControls || calm.enableWebGL || calm.enableLiveBackdrop, false);

  const mobileProfile = resolveAdaptiveGlassProfile({
    isDesktopWide: false,
    hasFinePointer: false,
    deviceMemoryGb: 6,
    hardwareConcurrency: 6,
    batteryLevel: 0.75,
    batteryCharging: false,
  });
  assert.equal(mobileProfile.tier, "frosted");
  assert.equal(mobileProfile.enableWebGL, false);
  assert.equal(mobileProfile.enableWebGLControls, true);
  assert.equal(mobileProfile.blurPx, 10);
  assert.equal(canUseInteractiveWebGLLens(mobileProfile), true);

  // Low-RAM phone (<= 3GB) drops to zero-blur light tier with WebGL controls disabled
  assert.deepEqual(
    resolveAdaptiveGlassProfile({
      isDesktopWide: false,
      hasFinePointer: false,
      deviceMemoryGb: 2,
      hardwareConcurrency: 4,
      batteryLevel: 0.9,
      batteryCharging: false,
    }),
    {
      tier: "light",
      enableWebGL: false,
      enableWebGLControls: false,
      enableLiveBackdrop: false,
      blurPx: 0,
      reason: "low-memory",
    }
  );

  // Low battery while unplugged (<= 20%) drops to light tier, but charging restores capability
  assert.equal(
    resolveAdaptiveGlassProfile({
      isDesktopWide: true,
      hasFinePointer: true,
      deviceMemoryGb: 16,
      hardwareConcurrency: 8,
      batteryLevel: 0.15,
      batteryCharging: false,
    }).reason,
    "low-battery"
  );
  assert.equal(
    resolveAdaptiveGlassProfile({
      isDesktopWide: true,
      hasFinePointer: true,
      deviceMemoryGb: 16,
      hardwareConcurrency: 8,
      batteryLevel: 0.15,
      batteryCharging: true,
    }).tier,
    "full"
  );
  assert.equal(canUseInteractiveWebGLLens({ tier: "full" }), true);
  assert.equal(canUseInteractiveWebGLLens({ tier: "frosted" }), true);
  assert.equal(canUseInteractiveWebGLLens({ tier: "light" }), false);
});

test("avatar fallback detects placeholder URLs and builds safe local SVG initials", () => {
  assert.equal(
    isGeneratedPlaceholderAvatar("https://api.dicebear.com/7.x/initials/svg?seed=Test"),
    true
  );
  assert.equal(
    isGeneratedPlaceholderAvatar("https://lh3.googleusercontent.com/a/photo=s96-c"),
    false
  );
  assert.equal(isGeneratedPlaceholderAvatar(null), false);

  const uri = buildInitialsAvatarDataUri("Dairy Farm");
  assert.ok(uri.startsWith("data:image/svg+xml;charset=UTF-8,"));
  assert.ok(decodeURIComponent(uri).includes(">DF<"));

  const escaped = buildInitialsAvatarDataUri("<Test>");
  assert.ok(!decodeURIComponent(escaped).includes("<Test>"));
});

test("resolvePresenceExitDelay preserves exit timing normally and collapses under reduced motion", () => {
  assert.equal(resolvePresenceExitDelay(220, false), 220);
  assert.equal(resolvePresenceExitDelay(-10, false), 0);
  assert.equal(resolvePresenceExitDelay(220, true), 0);
});

test("mergeMonotonicStatus and sync preserve higher SENT/DELIVERED/SEEN ticks without downgrades", () => {
  assert.equal(mergeMonotonicStatus("SENT", "DELIVERED"), "DELIVERED");
  assert.equal(mergeMonotonicStatus("DELIVERED", "SENT"), "DELIVERED");
  assert.equal(mergeMonotonicStatus("DELIVERED", "SEEN"), "SEEN");
  assert.equal(mergeMonotonicStatus("SEEN", "DELIVERED"), "SEEN");

  const existing = [
    { id: "m1", senderId: "u1", content: "hi", createdAt: "2026-01-01T10:00:00.000Z", status: "SEEN" },
    { id: "m2", senderId: "u1", content: "yo", createdAt: "2026-01-01T10:00:05.000Z", status: "DELIVERED" },
  ];
  const staleIncoming = [
    { id: "m1", senderId: "u1", content: "hi", createdAt: "2026-01-01T10:00:00.000Z", status: "SENT" },
    { id: "m2", senderId: "u1", content: "yo", createdAt: "2026-01-01T10:00:05.000Z", status: "SENT" },
  ];

  const synced = mergeChronologicalMessages(existing, staleIncoming, { mode: "sync" });
  assert.equal(synced.find((m) => m.id === "m1")?.status, "SEEN");
  assert.equal(synced.find((m) => m.id === "m2")?.status, "DELIVERED");
});

test("resolveMessageStatus handles SENT, DELIVERED, SEEN statuses and lastReadAt accurately", () => {
  const members = [
    { userId: "u1", lastReadAt: "2026-01-01T10:05:00.000Z" },
    { userId: "u2", lastReadAt: "2026-01-01T09:50:00.000Z" },
  ];
  assert.equal(
    resolveMessageStatus(
      { senderId: "u1", createdAt: "2026-01-01T10:00:00.000Z", statuses: [{ userId: "u1", status: "SENT" }] },
      members
    ),
    "SENT"
  );
  assert.equal(
    resolveMessageStatus(
      {
        senderId: "u1",
        createdAt: "2026-01-01T10:00:00.000Z",
        statuses: [{ userId: "u1", status: "SENT" }, { userId: "u2", status: "DELIVERED" }],
      },
      members
    ),
    "DELIVERED"
  );
  assert.equal(
    resolveMessageStatus(
      {
        senderId: "u1",
        createdAt: "2026-01-01T10:00:00.000Z",
        statuses: [{ userId: "u1", status: "SENT" }, { userId: "u2", status: "SEEN" }],
      },
      members
    ),
    "SEEN"
  );
  assert.equal(
    resolveMessageStatus(
      { senderId: "u1", createdAt: "2026-01-01T09:45:00.000Z", statuses: [] },
      members
    ),
    "SEEN"
  );
});

test("buildSlimSocketMessage and compactMessagesForCache strip heavy unused blobs", () => {
  const slim = buildSlimSocketMessage({
    id: "m1",
    content: "large ".repeat(500),
    sender: {
      id: "u1",
      name: "Alice",
      username: "alice",
      bio: "long bio",
      email: "a@b.c",
      image: "https://example.com/a.png",
    },
    replyTo: {
      id: "m0",
      type: "IMAGE",
      content: "y".repeat(600),
      mediaUrl: "data:image/png;base64," + "A".repeat(50000),
      sender: { id: "u2", name: "Bob", username: "bob" },
    },
    statuses: [{ userId: "u1", status: "SENT" }],
    uploadProgress: 45,
    isOptimistic: true,
  });

  assert.equal("statuses" in slim, false);
  assert.equal("uploadProgress" in slim, false);
  assert.equal("isOptimistic" in slim, false);
  assert.equal("bio" in (slim.sender || {}), false);
  assert.equal("mediaUrl" in (slim.replyTo || {}), false);
  assert.equal(slim.replyTo?.content?.length, 300);

  const compacted = compactMessagesForCache(
    [
      {
        id: "m1",
        mediaUrl: "data:image/png;base64," + "B".repeat(25000),
        content: "Photo",
        replyTo: { content: "z".repeat(400), mediaUrl: "data:image/png;base64,abc" },
      },
    ],
    25
  );
  assert.equal(compacted[0].mediaUrl, null);
  assert.equal(compacted[0].replyTo?.mediaUrl, undefined);
  assert.equal(compacted[0].replyTo?.content?.length, 240);
});

test("buildZipBlob reports folder zipping progress and getSendingProgressLabel classifies files and folders", async () => {
  const progressEvents = [];
  const blob = await buildZipBlob(
    [
      { path: "project/readme.txt", file: new File(["hello"], "readme.txt", { type: "text/plain" }) },
      { path: "project/data.json", file: new File(['{"ok":true}'], "data.json", { type: "application/json" }) },
    ],
    (info) => progressEvents.push(info)
  );

  assert.ok(blob.size > 0);
  assert.equal(progressEvents.length, 2);
  assert.equal(progressEvents[0].done, 1);
  assert.equal(progressEvents[1].done, 2);
  assert.equal(progressEvents[1].percent, 100);

  assert.equal(getSendingProgressLabel("FILE", "Folder: src.zip (3 files)", "src.zip"), "Sending folder");
  assert.equal(getSendingProgressLabel("IMAGE", "Sent photo.png", "photo.png"), "Sending photo");
  assert.equal(getSendingProgressLabel("VIDEO", "Sent clip.mp4", "clip.mp4"), "Sending video");
  assert.equal(getSendingProgressLabel("VOICE", "Voice note", "voice.webm"), "Sending audio");
  assert.equal(getSendingProgressLabel("FILE", "Sent spec.pdf", "spec.pdf"), "Sending file");
});

test("compactMessagesForCache keeps media under generous IndexedDB limit", () => {
  const largeDataUrl = `data:image/png;base64,${"A".repeat(25_000)}`;
  const sample = [{ id: "m1", mediaUrl: largeDataUrl, content: "pic" }];
  const idbCompacted = compactMessagesForCache(sample, 120, 6 * 1024 * 1024);
  assert.equal(idbCompacted[0].mediaUrl, largeDataUrl);
});

test("offline PBKDF2 PIN verifier saves hashed pin, validates offline matches/mismatches, and clears cleanly", async () => {
  const store = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    get length() {
      return store.size;
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null;
    },
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
  const origKeys = Object.keys;
  Object.keys = (obj) =>
    obj === globalThis.localStorage ? Array.from(store.keys()) : origKeys(obj);

  try {
    assert.equal(await verifyOfflinePin("u1", "7739"), "unavailable");
    const saved = await saveOfflinePinVerifier("u1", "7739");
    assert.equal(saved, true);
    const rawStored = globalThis.localStorage.getItem("chatsphere_offline_pin_u1");
    assert.ok(rawStored && !rawStored.includes("7739"));

    assert.equal(await verifyOfflinePin("u1", "7739"), "matched");
    assert.equal(await verifyOfflinePin("u1", "0000"), "invalid");

    clearOfflinePinVerifiers("u1");
    assert.equal(await verifyOfflinePin("u1", "7739"), "unavailable");
  } finally {
    Object.keys = origKeys;
    globalThis.localStorage = prevStorage;
  }
});

test("shouldPrefetchConversationMessages skips synced chats and fetches missing or behind chats", () => {
  assert.equal(
    shouldPrefetchConversationMessages({
      cachedMessages: [{ id: "m1" }, { id: "m2" }],
      latestServerMessageId: "m2",
      unreadCount: 0,
    }),
    false
  );
  assert.equal(
    shouldPrefetchConversationMessages({
      cachedMessages: [{ id: "m1" }],
      latestServerMessageId: "m2",
      unreadCount: 0,
    }),
    true
  );
  assert.equal(
    shouldPrefetchConversationMessages({
      cachedMessages: [{ id: "m1" }],
      latestServerMessageId: "m1",
      unreadCount: 2,
    }),
    true
  );
  assert.equal(
    shouldPrefetchConversationMessages({
      cachedMessages: [],
      latestServerMessageId: "m1",
      unreadCount: 0,
    }),
    true
  );
});

test("COHESION is disabled globally so adjacent header and dock controls never metaball-merge or tear", () => {
  assert.equal(COHESION.on, false);
  assert.equal(cohesionSoftness(32), 0);
  assert.equal(cohesionSoftness(48), 0);
});

test("app package version is bumped beyond 1.0.0 and formats cleanly with build tags", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.notEqual(pkg.version, "1.0.0");
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(
    formatAppVersionLabel(pkg.version, "dpl_6RtD4e77nVMNSwtisLcZcsLM6SdW"),
    `v${pkg.version} · 6RtD4e`
  );
});

test("resolveNetworkProfile adapts prefetch, polling, and timeouts for Save-Data, 2G, 3G, and fast links", () => {
  const constrained = resolveNetworkProfile({ effectiveType: "2g", saveData: false });
  assert.equal(constrained.isConstrained, true);
  assert.equal(constrained.isSlow, true);
  assert.equal(constrained.prefetchLimit, 0);
  assert.equal(constrained.pollBaseMs, 8000);
  assert.equal(constrained.requestTimeoutMs, 25000);
  assert.equal(constrained.uploadStallTimeoutMs, 45000);

  const saveData = resolveNetworkProfile({ effectiveType: "4g", saveData: true });
  assert.equal(saveData.isConstrained, true);
  assert.equal(saveData.prefetchLimit, 0);

  const threeG = resolveNetworkProfile({ effectiveType: "3g", downlink: 1.2 });
  assert.equal(threeG.isConstrained, false);
  assert.equal(threeG.isSlow, true);
  assert.equal(threeG.prefetchLimit, 3);
  assert.equal(threeG.requestTimeoutMs, 20000);

  const fast = resolveNetworkProfile({ effectiveType: "4g", downlink: 10 });
  assert.equal(fast.isConstrained, false);
  assert.equal(fast.isSlow, false);
  assert.equal(fast.prefetchLimit, 6);
  assert.equal(fast.pollBaseMs, 3500);
  assert.equal(fast.requestTimeoutMs, 15000);

  const unknown = resolveNetworkProfile(null);
  assert.equal(unknown.prefetchLimit, 6);
});

test("free-tier attachment cap stays below Vercel Hobby 4.5 MB body limit after base64 expansion", () => {
  const estimatedBase64Bytes = Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3);
  assert.ok(estimatedBase64Bytes < 4.5 * 1024 * 1024);
});

test("computeRetryDelayMs applies capped exponential backoff safely", () => {
  assert.equal(computeRetryDelayMs(0, 2000, 30000), 2000);
  assert.equal(computeRetryDelayMs(1, 2000, 30000), 4000);
  assert.equal(computeRetryDelayMs(2, 2000, 30000), 8000);
  assert.equal(computeRetryDelayMs(3, 2000, 30000), 16000);
  assert.equal(computeRetryDelayMs(4, 2000, 30000), 30000);
  assert.equal(computeRetryDelayMs(99, 2000, 30000), 30000);
  assert.equal(computeRetryDelayMs(-3, 2000, 30000), 2000);
});

test("fetchWithTimeout aborts stalled fetches cleanly and honors external signals", async () => {
  const origFetch = globalThis.fetch;
  try {
    let seenSignal = null;
    globalThis.fetch = async (_input, init) => {
      seenSignal = init?.signal ?? null;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    };

    const external = new AbortController();
    const pending = fetchWithTimeout("https://example.test/slow", { signal: external.signal }, 5000);
    external.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.ok(seenSignal?.aborted);

    await assert.rejects(
      fetchWithTimeout("https://example.test/hang", {}, 1000),
      { name: "AbortError" }
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

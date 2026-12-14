import test from "node:test";
import assert from "node:assert/strict";
import {
  mergeChronologicalMessages,
  syncTextareaHeight,
  formatPushPreview,
  buildGroupedNotificationContent,
  claimNotificationSlot,
  createKeyedDebouncer,
  createTypingEmitter,
} from "../src/lib/utils.ts";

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

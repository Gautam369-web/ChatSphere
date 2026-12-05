import test from "node:test";
import assert from "node:assert/strict";
import { mergeChronologicalMessages, syncTextareaHeight } from "../src/lib/utils.ts";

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

test("syncTextareaHeight hides scrollbars while growing up to maxHeight and enables scroll above it", () => {
  const shortEl = {
    offsetHeight: 42,
    clientHeight: 40,
    scrollHeight: 64,
    style: { height: "", overflowY: "" },
  };
  syncTextareaHeight(shortEl, 128);
  assert.equal(shortEl.style.height, "66px");
  assert.equal(shortEl.style.overflowY, "hidden");

  const longEl = {
    offsetHeight: 42,
    clientHeight: 40,
    scrollHeight: 180,
    style: { height: "", overflowY: "" },
  };
  syncTextareaHeight(longEl, 128);
  assert.equal(longEl.style.height, "128px");
  assert.equal(longEl.style.overflowY, "auto");
});

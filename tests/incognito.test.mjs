import test from "node:test";
import assert from "node:assert/strict";
import {
  INCOGNITO_TTL_MS,
  getIncognitoExpiresAt,
  isIncognitoDeadlinePassed,
  isIncognitoExpired,
  normalizeIncognitoRoomId,
  pruneExpiredIncognitoMessages,
} from "../src/lib/incognito.ts";
import { maybePurgeExpiredIncognitoData, purgeExpiredIncognitoData } from "../src/lib/incognitoServer.ts";

test("Incognito 24h TTL helpers expire messages and deadlines accurately", () => {
  const now = Date.UTC(2026, 11, 16, 12, 0, 0);
  const exp = getIncognitoExpiresAt(now);
  assert.equal(exp.getTime() - now, INCOGNITO_TTL_MS);

  assert.equal(isIncognitoExpired(now - INCOGNITO_TTL_MS + 1000, now), false);
  assert.equal(isIncognitoExpired(now - INCOGNITO_TTL_MS, now), true);

  assert.equal(isIncognitoDeadlinePassed(now + 1000, now), false);
  assert.equal(isIncognitoDeadlinePassed(now, now), true);

  const pruned = pruneExpiredIncognitoMessages(
    [
      { id: "old", createdAt: new Date(now - INCOGNITO_TTL_MS - 60_000).toISOString() },
      { id: "fresh", createdAt: new Date(now - 60_000).toISOString() },
    ],
    now
  );
  assert.deepEqual(
    pruned.map((m) => m.id),
    ["fresh"]
  );

  assert.equal(normalizeIncognitoRoomId("  room #11-ab! "), "ROOM11-AB");
});

test("purgeExpiredIncognitoData deletes expired rooms, conversations, and instant notifications", async () => {
  const calls = [];
  const fakeDb = {
    incognitoRoom: {
      deleteMany: async (args) => {
        calls.push(["incognitoRoom", args]);
        return { count: 2 };
      },
    },
    conversation: {
      deleteMany: async (args) => {
        calls.push(["conversation", args]);
        return { count: 1 };
      },
    },
    notification: {
      deleteMany: async (args) => {
        calls.push(["notification", args]);
        return { count: 3 };
      },
    },
  };

  const now = new Date(Date.UTC(2026, 11, 16, 12, 0, 0));
  const res = await purgeExpiredIncognitoData(fakeDb, now);

  assert.deepEqual(res, { rooms: 2, conversations: 1, notifications: 3 });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], ["incognitoRoom", { where: { expiresAt: { lte: now } } }]);
  assert.deepEqual(calls[1], ["conversation", { where: { expiresAt: { not: null, lte: now } } }]);
  assert.deepEqual(calls[2], [
    "notification",
    {
      where: {
        link: { startsWith: "/instant" },
        createdAt: { lte: new Date(now.getTime() - INCOGNITO_TTL_MS) },
      },
    },
  ]);

  // Throttling skips redundant back-to-back sweeps within 10m
  const first = await maybePurgeExpiredIncognitoData(fakeDb, now.getTime());
  assert.deepEqual(first, { rooms: 2, conversations: 1, notifications: 3 });
  const throttled = await maybePurgeExpiredIncognitoData(fakeDb, now.getTime() + 60_000);
  assert.equal(throttled, null);
});

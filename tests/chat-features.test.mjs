import test from "node:test";
import assert from "node:assert/strict";
import { extractSharedLinks } from "../src/lib/utils.ts";
import {
  signPushAckToken,
  signPushReadToken,
  signPushReplyToken,
  verifyPushReplyToken,
} from "../src/lib/pushAck.ts";
import { getWallpaperPreset, isValidWallpaperId } from "../src/lib/chatWallpaper.ts";

test("extractSharedLinks returns unique safe http(s) links newest-first and skips unsafe or deleted items", () => {
  const links = extractSharedLinks([
    {
      id: "m1",
      type: "TEXT",
      content: "Old https://example.org/docs, and javascript:alert(1) and data:text/html,hi",
      createdAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "m2",
      type: "TEXT",
      deletedAt: "2026-12-02T10:00:00.000Z",
      content: "Deleted https://deleted.example.com",
      createdAt: "2026-12-02T09:00:00.000Z",
    },
    {
      id: "m3",
      type: "CALL",
      content: "https://call.example.com",
      createdAt: "2026-12-02T11:00:00.000Z",
    },
    {
      id: "m4",
      type: "TEXT",
      content: "Check https://www.dosox.vercel.app/chat)! Duplicate https://example.org/docs.",
      createdAt: "2026-12-03T12:00:00.000Z",
    },
  ]);

  assert.equal(links.length, 2);
  assert.equal(links[0].url, "https://www.dosox.vercel.app/chat");
  assert.equal(links[0].host, "dosox.vercel.app");
  assert.equal(links[0].messageId, "m4");
  assert.equal(links[1].url, "https://example.org/docs");
  assert.equal(links[1].host, "example.org");
});

test("push reply HMAC tokens are scoped and cannot interchange with read/ack tokens", () => {
  const secret = "test-vapid-private-key";
  const replyToken = signPushReplyToken("conv-1", "user-2", secret);
  const readToken = signPushReadToken("conv-1", "user-2", secret);
  const ackToken = signPushAckToken("conv-1", "user-2", secret);

  assert.equal(verifyPushReplyToken("conv-1", "user-2", replyToken, secret), true);
  assert.equal(verifyPushReplyToken("conv-1", "user-3", replyToken, secret), false);
  assert.equal(verifyPushReplyToken("conv-9", "user-2", replyToken, secret), false);
  assert.equal(verifyPushReplyToken("conv-1", "user-2", readToken, secret), false);
  assert.equal(verifyPushReplyToken("conv-1", "user-2", ackToken, secret), false);
  assert.equal(verifyPushReplyToken("conv-1", "user-2", replyToken + "x", secret), false);
});

test("chat wallpaper helpers validate presets and fall back to default safely", () => {
  assert.equal(isValidWallpaperId("violet"), true);
  assert.equal(isValidWallpaperId("ocean"), true);
  assert.equal(isValidWallpaperId("url(https://evil.example)"), false);
  assert.equal(getWallpaperPreset("sunset").className, "cs-wp-sunset");
  assert.equal(getWallpaperPreset("unknown").id, "default");
});

import test from "node:test";
import assert from "node:assert/strict";
import sanitizeHtml from "sanitize-html";
import { sendMessageSchema, editMessageSchema, MAX_TEXT_MESSAGE_LENGTH } from "../src/lib/validations/message.ts";
import { sanitizeMessageText } from "../src/lib/sanitize.ts";
import { createMessageId } from "../src/lib/utils.ts";
import {
  signPushAckToken,
  verifyPushAckToken,
  signPushReadToken,
  verifyPushReadToken,
  signPushCallToken,
  verifyPushCallToken,
} from "../src/lib/pushAck.ts";
import { buildFcmEndpoint, extractFcmToken, isFcmEndpoint } from "../src/lib/fcm.ts";

test("Messages - XSS sanitization strips dangerous tags and scripts", () => {
  const maliciousInput = "<script>alert('xss')</script>Hello <b>World</b><img src=x onerror=alert(1)>";
  const sanitized = sanitizeHtml(maliciousInput, {
    allowedTags: [],
    allowedAttributes: {},
  });

  assert.equal(sanitized, "Hello World");
  assert.equal(sanitized.includes("<script>"), false);
  assert.equal(sanitized.includes("onerror"), false);
});

test("Messages - Validation for message types and payloads", () => {
  const validText = sendMessageSchema.safeParse({
    content: "Hello from ChatSphere!",
    type: "TEXT",
  });
  assert.equal(validText.success, true);

  const validVoice = sendMessageSchema.safeParse({
    type: "VOICE",
    voiceDuration: 12,
  });
  assert.equal(validVoice.success, true);

  const validImageDataUrl = sendMessageSchema.safeParse({
    type: "IMAGE",
    content: "Check out this screenshot",
    mediaUrl: "data:image/png;base64,iVBORw0KGgo=",
    fileName: "screenshot.png",
    fileSize: 2048,
  });
  assert.equal(validImageDataUrl.success, true);

  const validFolderZip = sendMessageSchema.safeParse({
    type: "FILE",
    content: "Folder: project-assets.zip (4 files)",
    mediaUrl: "data:application/zip;base64,UEsFBg==",
    fileName: "project-assets.zip",
    fileSize: 1048576,
  });
  assert.equal(validFolderZip.success, true);

  const invalidMediaUrl = sendMessageSchema.safeParse({
    type: "FILE",
    mediaUrl: "javascript:alert(1)",
  });
  assert.equal(invalidMediaUrl.success, false);

  const invalidType = sendMessageSchema.safeParse({
    content: "Test",
    type: "UNKNOWN_TYPE",
  });
  assert.equal(invalidType.success, false);
});

test("Messages - Edit message requires non-empty content", () => {
  const valid = editMessageSchema.safeParse({
    content: "Updated message text",
  });
  assert.equal(valid.success, true);

  const empty = editMessageSchema.safeParse({
    content: "",
  });
  assert.equal(empty.success, false);
});

test("Messages - Large text payloads up to limit and canonical client ID validation", () => {
  const largeText = "Hello ChatSphere! ".repeat(800); // ~14,400 chars (> old 4000 limit)
  const generatedId = createMessageId();
  const parsedLarge = sendMessageSchema.safeParse({
    id: generatedId,
    content: largeText,
    type: "TEXT",
  });
  assert.equal(parsedLarge.success, true);

  const oversized = sendMessageSchema.safeParse({
    content: "x".repeat(MAX_TEXT_MESSAGE_LENGTH + 1),
    type: "TEXT",
  });
  assert.equal(oversized.success, false);
});

test("Messages - sanitizeMessageText preserves plain text symbols and strips HTML tags", () => {
  const plain = "x & y && 100% safe text";
  assert.equal(sanitizeMessageText(plain), plain);
  assert.equal(sanitizeMessageText("Hi <b>there</b><script>bad()</script>!"), "Hi there!");
});

test("Messages - Web Push HMAC ack token verifies matching recipient and rejects tampering", () => {
  const token = signPushAckToken("msg_123", "user_bob", "vapid-secret-xyz");
  assert.equal(verifyPushAckToken("msg_123", "user_bob", token, "vapid-secret-xyz"), true);
  assert.equal(verifyPushAckToken("msg_123", "user_mallory", token, "vapid-secret-xyz"), false);
  assert.equal(verifyPushAckToken("msg_other", "user_bob", token, "vapid-secret-xyz"), false);
  assert.equal(verifyPushAckToken("msg_123", "user_bob", "wrong_token", "vapid-secret-xyz"), false);
});

test("Messages - Read receipt HMAC token and FCM endpoint helpers isolate scopes cleanly", () => {
  const readTok = signPushReadToken("conv_abc", "user_bob", "vapid-secret-xyz");
  assert.equal(verifyPushReadToken("conv_abc", "user_bob", readTok, "vapid-secret-xyz"), true);
  assert.equal(verifyPushReadToken("conv_abc", "user_mallory", readTok, "vapid-secret-xyz"), false);
  // Delivery ACK token cannot be reused as a read-receipt token
  const ackTok = signPushAckToken("conv_abc", "user_bob", "vapid-secret-xyz");
  assert.equal(verifyPushReadToken("conv_abc", "user_bob", ackTok, "vapid-secret-xyz"), false);

  const ep = buildFcmEndpoint("token_xyz_123");
  assert.equal(ep, "fcm://token_xyz_123");
  assert.equal(isFcmEndpoint(ep), true);
  assert.equal(extractFcmToken(ep), "token_xyz_123");
  assert.equal(isFcmEndpoint("https://fcm.googleapis.com/fcm/send/abc"), false);
  assert.equal(extractFcmToken("https://fcm.googleapis.com/fcm/send/abc"), null);
});

test("Messages - Call push HMAC token isolates call scope and verifies recipient", () => {
  const tok = signPushCallToken("call_123", "user_alice", "user_bob", "vapid-secret-xyz");
  assert.equal(verifyPushCallToken("call_123", "user_alice", "user_bob", tok, "vapid-secret-xyz"), true);
  assert.equal(verifyPushCallToken("call_123", "user_alice", "user_mallory", tok, "vapid-secret-xyz"), false);
  assert.equal(verifyPushCallToken("call_other", "user_alice", "user_bob", tok, "vapid-secret-xyz"), false);
  const ackTok = signPushAckToken("call_123", "user_bob", "vapid-secret-xyz");
  assert.equal(verifyPushCallToken("call_123", "user_alice", "user_bob", ackTok, "vapid-secret-xyz"), false);
});

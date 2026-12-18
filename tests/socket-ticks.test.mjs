import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
const secret = randomUUID();
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { io } from "socket.io-client";

const TEST_PORT = 33991;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

async function startSocketServer() {
  const proc = spawn(process.execPath, ["server/socket.mjs"], {
    env: { ...process.env, SOCKET_INTERNAL_SECRET: secret, PORT: String(TEST_PORT), RENDER_EXTERNAL_URL: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Socket server start timed out")), 8000);
    proc.stdout.on("data", (chunk) => {
      if (chunk.toString().includes("ChatSphere Socket.IO Server running")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString();
      if (text.includes("EADDRINUSE")) {
        clearTimeout(timeout);
        reject(new Error(`Port ${TEST_PORT} already in use: ${text}`));
      }
    });
    proc.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Socket server exited early with code ${code}`));
    });
  });

  return proc;
}

function connectClient(userId, username, guest = false) {
  return new Promise((resolve, reject) => {
    const client = io(SERVER_URL, {
      auth: guest ? { guest, guestKey: randomUUID(), username } : { token: jwt.sign({ username, rooms: ["conv-123"] }, secret, { subject: userId, audience: "chat-socket", expiresIn: "60s" }) },
      transports: ["websocket", "polling"],
      tryAllTransports: true,
      reconnection: false,
      timeout: 5000,
    });
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });
}

test("Socket.IO ticks: no fake DELIVERED/SEEN, real ACKs, .except dedupe, batch ACKs, and sidebar SEEN", async (t) => {
  const serverProc = await startSocketServer();
  const clients = [];

  t.after(() => {
    for (const c of clients) c.disconnect();
    serverProc.kill("SIGTERM");
  });

  const unsigned = io(SERVER_URL, { auth: { userId: "user-alice" }, reconnection: false });
  clients.push(unsigned);
  await new Promise((resolve, reject) => {
    unsigned.once("connect_error", resolve);
    unsigned.once("connect", () => reject(new Error("Unsigned identity accepted")));
  });

  const alice = await connectClient("user-alice", "Alice");
  const bob = await connectClient("user-bob", "Bob");
  clients.push(alice, bob);

  const convId = "conv-123";
  const members = ["user-alice", "user-bob"];

  // Both join room (simulating e.g. Bob has tab open or backgrounded in room)
  alice.emit("join_conversation", convId);
  bob.emit("join_conversation", convId);
  await new Promise((r) => setTimeout(r, 80));

  const aliceStatusEvents = [];
  alice.on("message_status_update", (ev) => aliceStatusEvents.push(ev));

  let bobRoomCount = 0;
  let bobNotifCount = 0;
  const bobReceived = [];
  bob.on("receive_message", (m) => {
    bobRoomCount += 1;
    bobReceived.push(m);
  });
  bob.on("new_message_notification", () => {
    bobNotifCount += 1;
  });

  // 1. Alice sends a large message -> must NOT receive fake DELIVERED or fake SEEN before Bob ACKs
  const largeContent = "Large message check ".repeat(700);
  alice.emit("send_message", {
    id: "msg_tick_test_1",
    conversationId: convId,
    senderId: "user-alice",
    content: largeContent,
    conversationMembers: members,
  });

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(bobReceived.length, 1);
  assert.equal(bobReceived[0].content, largeContent);
  // No fake duplicate new_message_notification sent to Bob while Bob is in conversation room!
  assert.equal(bobRoomCount, 1);
  assert.equal(bobNotifCount, 0);
  assert.equal(aliceStatusEvents.length, 0);

  // 2. Bob sends message_delivered ACK -> Alice gets DELIVERED
  bob.emit("message_delivered", {
    conversationId: convId,
    messageId: "msg_tick_test_1",
    senderId: "user-alice",
  });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(aliceStatusEvents.length, 1);
  assert.equal(aliceStatusEvents[0].status, "DELIVERED");
  assert.equal(aliceStatusEvents[0].messageId, "msg_tick_test_1");

  // 3. Alice leaves room (simulating back to chat list), then Bob reads -> Alice STILL gets messages_seen via user room!
  alice.emit("leave_conversation", convId);
  await new Promise((r) => setTimeout(r, 50));

  const aliceSeenPromise = new Promise((resolve) => {
    alice.once("messages_seen", resolve);
  });
  bob.emit("mark_messages_read", {
    conversationId: convId,
    readerId: "user-bob",
    memberIds: members,
    messageIds: ["msg_tick_test_1"],
    upToMessageId: "msg_tick_test_1",
  });
  const seenPayload = await aliceSeenPromise;
  assert.equal(seenPayload.conversationId, convId);
  assert.equal(seenPayload.readerId, "user-bob");
  assert.deepEqual(seenPayload.messageIds, ["msg_tick_test_1"]);

  // 4. Batched offline delivery ACKs reach sender in one message_status_batch_update
  const batchPromise = new Promise((resolve) => {
    alice.once("message_status_batch_update", resolve);
  });
  bob.emit("messages_delivered_batch", {
    acks: [
      { conversationId: convId, messageId: "msg_offline_1", senderId: "user-alice" },
      { conversationId: convId, messageId: "msg_offline_2", senderId: "user-alice" },
    ],
  });
  const batchPayload = await batchPromise;
  assert.equal(batchPayload.updates.length, 2);
  assert.equal(batchPayload.updates[0].status, "DELIVERED");

  // 5. Instant room: ACK confirms server receipt for file sends and tracks SENT -> DELIVERED -> SEEN
  const guestAlice = await connectClient("user-alice", "Alice", true);
  const guestBob = await connectClient("user-bob", "Bob", true);
  clients.push(guestAlice, guestBob);
  const roomJoinedPromise = new Promise((resolve) => {
    guestAlice.once("instant_room_joined", resolve);
  });
  guestAlice.emit("instant_create_room", { roomId: "TEST99", name: "Alice" });
  await roomJoinedPromise;

  const bobRoomJoinedPromise = new Promise((resolve) => {
    guestBob.once("instant_room_joined", resolve);
  });
  guestBob.emit("instant_join_room", { roomId: "TEST99", name: "Bob" });
  await bobRoomJoinedPromise;

  const aliceInstantRecv = new Promise((resolve) => {
    guestAlice.once("instant_receive_message", resolve);
  });
  const instantAck = await new Promise((resolve) => {
    guestAlice.emit(
      "instant_send_message",
      {
        roomId: "TEST99",
        message: {
          id: "imsg_test_1",
          senderId: "user-alice",
          senderName: "Alice",
          type: "FILE",
          content: "Sent archive.zip",
          fileName: "archive.zip",
          createdAt: new Date().toISOString(),
        },
      },
      resolve
    );
  });
  assert.deepEqual(instantAck, { ok: true, id: "imsg_test_1" });
  const receivedInstant = await aliceInstantRecv;
  assert.equal(receivedInstant.message.status, "SENT");

  const instantDelivered = new Promise((resolve) => {
    guestAlice.once("instant_message_status_update", resolve);
  });
  guestBob.emit("instant_message_delivered", { roomId: "TEST99", messageId: "imsg_test_1" });
  assert.equal((await instantDelivered).status, "DELIVERED");

  const instantSeen = new Promise((resolve) => {
    guestAlice.once("instant_messages_seen", resolve);
  });
  guestBob.emit("instant_messages_read", { roomId: "TEST99", messageIds: ["imsg_test_1"] });
  assert.deepEqual((await instantSeen).messageIds, ["imsg_test_1"]);

  // Only the instant room admin may clear room messages
  let cleared = null;
  guestAlice.once("instant_room_cleared", (p) => {
    cleared = p;
  });
  guestBob.emit("instant_clear_room", { roomId: "TEST99" });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(cleared, null);
  const adminCleared = new Promise((resolve) => {
    guestAlice.once("instant_room_cleared", resolve);
  });
  guestAlice.emit("instant_clear_room", { roomId: "TEST99" });
  assert.equal((await adminCleared).roomId, "TEST99");

  // 6. Server-to-socket /internal/delivered & /internal/seen bridge delivers push notification ACKs to online sender
  const pushDeliveredPromise = new Promise((resolve) => {
    alice.once("message_status_batch_update", resolve);
  });
  const deliveredHttp = await fetch(`${SERVER_URL}/internal/delivered`, {
    method: "POST",
    headers: { "x-socket-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      updates: [
        {
          conversationId: convId,
          messageId: "msg_push_notif_1",
          senderId: "user-alice",
          deliveredBy: "user-bob",
        },
      ],
    }),
  });
  assert.equal(deliveredHttp.status, 200);
  const pushDeliveredPayload = await pushDeliveredPromise;
  assert.equal(pushDeliveredPayload.updates[0].messageId, "msg_push_notif_1");
  assert.equal(pushDeliveredPayload.updates[0].status, "DELIVERED");

  const pushSeenPromise = new Promise((resolve) => {
    alice.once("messages_seen", resolve);
  });
  const seenHttp = await fetch(`${SERVER_URL}/internal/seen`, {
    method: "POST",
    headers: { "x-socket-secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: convId,
      readerId: "user-bob",
      memberIds: members,
      messageIds: ["msg_push_notif_1"],
    }),
  });
  assert.equal(seenHttp.status, 200);
  const pushSeenPayload = await pushSeenPromise;
  assert.equal(pushSeenPayload.readerId, "user-bob");
  assert.deepEqual(pushSeenPayload.messageIds, ["msg_push_notif_1"]);
});

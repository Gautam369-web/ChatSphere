import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import jwt from "jsonwebtoken";
import { PrismaClient } from "@prisma/client";
import { createServer } from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";

function readServerPackageVersion() {
  try {
    const raw = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    const parsed = JSON.parse(raw);
    return typeof parsed?.version === "string" && parsed.version ? parsed.version : "1.0.11";
  } catch {
    return "1.0.11";
  }
}
const SERVER_VERSION = readServerPackageVersion();

// A hosting platform may supply PORT. In the shared .env, PORT belongs to Next.js.
const hostPort = process.env.PORT;
dotenv.config();
const prisma = new PrismaClient();

const port = hostPort || process.env.SOCKET_PORT || process.env.PORT || 3001;
let io;

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function dispatchDeliveredBatch(acks, fallbackDeliveredBy) {
  if (!io || !Array.isArray(acks) || acks.length === 0) return;
  const bySender = new Map();
  for (const ack of acks.slice(0, 100)) {
    const convId = typeof ack?.conversationId === "string" ? ack.conversationId.slice(0, 64) : "";
    const msgId = typeof ack?.messageId === "string" ? ack.messageId.slice(0, 64) : "";
    const senderId = typeof ack?.senderId === "string" ? ack.senderId.slice(0, 64) : "";
    const deliveredBy =
      typeof ack?.deliveredBy === "string" ? ack.deliveredBy.slice(0, 64) : fallbackDeliveredBy;
    if (!convId || !msgId || !senderId || senderId === deliveredBy) continue;
    if (!bySender.has(senderId)) bySender.set(senderId, []);
    bySender.get(senderId).push({
      conversationId: convId,
      messageId: msgId,
      status: "DELIVERED",
      ...(deliveredBy ? { deliveredBy } : {}),
    });
  }
  for (const [senderId, updates] of bySender.entries()) {
    const senderSockets = userSockets.get(senderId);
    if (senderSockets && senderSockets.size > 0) {
      io.to(`user:${senderId}`).emit("message_status_batch_update", { updates });
    }
  }
}

function dispatchMessagesSeen({ conversationId, readerId, memberIds, messageIds, upToMessageId }) {
  if (!io || !conversationId || !readerId) return;
  let target = io.to(`conversation:${conversationId}`);
  if (Array.isArray(memberIds)) {
    for (const mid of memberIds.slice(0, 200)) {
      if (mid && mid !== readerId) {
        target = target.to(`user:${mid}`);
      }
    }
  }
  target.emit("messages_seen", {
    conversationId,
    readerId,
    ...(Array.isArray(messageIds) && messageIds.length > 0 && { messageIds: messageIds.slice(0, 100) }),
    ...(upToMessageId && { upToMessageId }),
    seenAt: new Date().toISOString(),
  });
}

const CALL_RING_TTL_MS = 60_000;
// Map of recipientId -> Map<callId, ringing call snapshot> for cold-wake push + connect replay
const pendingIncomingCalls = new Map();

function resolvePushWebhookBaseUrl() {
  const raw = (process.env.NEXTAUTH_URL || "").trim();
  if (!raw) return "";
  return raw.replace(/\/$/, "");
}

async function dispatchCallPushNotification(payload) {
  const baseUrl = resolvePushWebhookBaseUrl();
  const secret = process.env.SOCKET_INTERNAL_SECRET;
  if (!baseUrl || !secret) return { sent: 0, failed: 0 };
  try {
    const res = await fetch(`${baseUrl}/api/push/call`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-socket-secret": secret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return { sent: 0, failed: 1 };
    const json = await res.json().catch(() => ({}));
    return {
      sent: typeof json.sent === "number" ? json.sent : 0,
      failed: typeof json.failed === "number" ? json.failed : 0,
      blockedOrMuted: Boolean(json.blockedOrMuted),
    };
  } catch {
    return { sent: 0, failed: 1 };
  }
}

function pruneExpiredIncomingCalls(now = Date.now()) {
  for (const [uid, callMap] of pendingIncomingCalls.entries()) {
    for (const [cid, entry] of callMap.entries()) {
      if (now - entry.createdAt > CALL_RING_TTL_MS) {
        callMap.delete(cid);
      }
    }
    if (callMap.size === 0) pendingIncomingCalls.delete(uid);
  }
  for (const [k, v] of pendingCallSignals.entries()) {
    if (now - v.createdAt > 120000) pendingCallSignals.delete(k);
  }
}

function popPendingIncomingCallsBetween(callerId, recipientId) {
  const callMap = pendingIncomingCalls.get(recipientId);
  if (!callMap) return [];
  const popped = [];
  for (const [cid, entry] of callMap.entries()) {
    if (entry.caller?.id === callerId) {
      popped.push(entry);
      callMap.delete(cid);
    }
  }
  if (callMap.size === 0) pendingIncomingCalls.delete(recipientId);
  return popped;
}

function handleInternalCallAction(body) {
  const action = body?.action;
  const callerId = typeof body?.callerId === "string" ? body.callerId : "";
  const recipientId = typeof body?.recipientId === "string" ? body.recipientId : "";
  const conversationId = typeof body?.conversationId === "string" ? body.conversationId : "";
  if (!callerId || !recipientId || action !== "reject") return false;

  popPendingIncomingCallsBetween(callerId, recipientId);
  pendingCallSignals.delete(`${callerId}->${recipientId}`);
  pendingCallSignals.delete(`${recipientId}->${callerId}`);

  if (io) {
    io.to(`user:${callerId}`).emit("call_rejected", { from: recipientId });
    io.to(`user:${recipientId}`).emit("call_ended", {
      from: callerId,
      conversationId,
    });
  }
  return true;
}

const httpServer = createServer(async (req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  if (
    req.method === "POST" &&
    (urlPath === "/internal/delivered" ||
      urlPath === "/internal/seen" ||
      urlPath === "/internal/message" ||
      urlPath === "/internal/call-action")
  ) {
    const expectedSecret = process.env.SOCKET_INTERNAL_SECRET;
    if (!expectedSecret || req.headers["x-socket-secret"] !== expectedSecret) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }
    try {
      const body = await readJsonBody(req);
      if (urlPath === "/internal/delivered") {
        dispatchDeliveredBatch(body?.updates, undefined);
      } else if (urlPath === "/internal/seen") {
        dispatchMessagesSeen({
          conversationId: body?.conversationId,
          readerId: body?.readerId,
          memberIds: body?.memberIds,
          messageIds: body?.messageIds,
          upToMessageId: body?.upToMessageId,
        });
      } else if (urlPath === "/internal/message") {
        if (body?.id && body?.conversationId && body?.senderId) {
          const roomName = `conversation:${body.conversationId}`;
          // Push inline notification replies to open rooms and sidebar previews instantly.
          io.to(roomName).emit("receive_message", body);
          if (Array.isArray(body.conversationMembers)) {
            for (const memberId of body.conversationMembers) {
              if (memberId && memberId !== body.senderId) {
                io.to(`user:${memberId}`).except(roomName).emit("new_message_notification", body);
              }
            }
          }
        }
      } else {
        handleInternalCallAction(body);
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid request" }));
    }
    return;
  }

  if (req.method === "HEAD") {
    res.writeHead(200);
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      status: "ok",
      name: "ChatSphere Socket Server",
      version: SERVER_VERSION,
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    })
  );
});

io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
  pingTimeout: 60000,
  maxHttpBufferSize: 6 * 1024 * 1024, // 6 MB cap protects Render Free 512 MB RAM while fitting 3 MB raw base64 uploads
  perMessageDeflate: {
    threshold: 1024, // Compress large text/payloads >1KB to save Render egress & speed delivery
  },
  httpCompression: {
    threshold: 1024,
  },
});

const MAX_LAST_SEEN_ENTRIES = 5000;
function recordLastSeen(uid, iso) {
  if (userLastSeen.has(uid)) userLastSeen.delete(uid);
  userLastSeen.set(uid, iso);
  if (userLastSeen.size > MAX_LAST_SEEN_ENTRIES) {
    const oldestKey = userLastSeen.keys().next().value;
    if (oldestKey !== undefined) userLastSeen.delete(oldestKey);
  }
}

// Map of userId -> Set of active socket IDs
const userSockets = new Map();
// Map of socketId -> userId
const socketToUser = new Map();
// Map of userId -> ISO lastSeen timestamp
const userLastSeen = new Map();
// Map of normalized roomId -> Instant Guest Chat Room state
const instantRooms = new Map();
const INSTANT_ROOM_TTL_MS = 24 * 60 * 60 * 1000;
// Map of `${callerId}->${recipientId}` -> cached pre-offer signals while ringing
const pendingCallSignals = new Map();

function normalizeRoomId(id) {
  return String(id || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
}

function purgeInstantRoomIfExpired(normalized, room, now = Date.now()) {
  if (!room) return null;
  if (typeof room.expiresAtMs === "number" && now >= room.expiresAtMs) {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    room.messages = [];
    room.participants.clear();
    instantRooms.delete(normalized);
    if (io) {
      io.to(`instant:${normalized}`).emit("instant_room_ended", {
        roomId: normalized,
        reason: "expired_24h",
      });
    }
    return null;
  }
  if (Array.isArray(room.messages) && room.messages.length > 0) {
    room.messages = room.messages.filter((msg) => {
      const ts = msg?.createdAt ? Date.parse(msg.createdAt) : NaN;
      return !Number.isFinite(ts) || now - ts < INSTANT_ROOM_TTL_MS;
    });
  }
  return room;
}

setInterval(() => {
  const now = Date.now();
  for (const [rId, rm] of instantRooms.entries()) {
    purgeInstantRoomIfExpired(rId, rm, now);
  }
}, 5 * 60 * 1000).unref?.();

function getRoomParticipantsList(room) {
  const unique = new Map();
  for (const p of room.participants.values()) {
    unique.set(p.id, p);
  }
  return Array.from(unique.values());
}

io.use((socket, next) => {
  const auth = socket.handshake.auth;
  if (auth?.guest === true && typeof auth.guestKey === "string" && /^[a-f0-9-]{36}$/.test(auth.guestKey)) {
    socket.data.guest = true;
    socket.data.userId = createHash("sha256").update(auth.guestKey).digest("hex");
    socket.data.username = typeof auth.username === "string" ? auth.username : "Guest";
  } else {
    try {
      const claims = jwt.verify(auth?.token, process.env.SOCKET_INTERNAL_SECRET, {
        algorithms: ["HS256"], audience: "chat-socket",
      });
      if (!claims.sub || !Array.isArray(claims.rooms)) throw new Error();
      socket.data.userId = claims.sub;
      socket.data.username = claims.username || "Anonymous";
      socket.data.rooms = new Set(claims.rooms);
    } catch {
      return next(new Error("Authentication failed"));
    }
  }
  socket.data.typingConvs = new Map();
  next();
});

io.on("connection", (socket) => {
  const userId = socket.data.userId;
  const username = socket.data.username;

  console.log(`[Socket] User connected: ${username} (${userId}) - Socket: ${socket.id}`);

  socket.use(async ([event, payload], next) => {
    if (typeof event !== "string" || !payload) return;
    if (socket.data.guest) {
      if (!event.startsWith("instant_") || typeof payload !== "object") return;
      if (payload.roomId != null && (typeof payload.roomId !== "string" || payload.roomId.length > 100)) return;
      if (payload.name != null && typeof payload.name !== "string") return;
      if (!["instant_create_room", "instant_join_room"].includes(event)) {
        const room = instantRooms.get(normalizeRoomId(payload.roomId));
        if (!room?.participants.has(socket.id)) return;
      }
    } else {
      if (event.startsWith("instant_")) return;
      const id = event === "join_conversation" ? payload : payload.conversationId;
      if (id && !socket.data.rooms.has(id)) {
        if (typeof id !== "string" || !process.env.DATABASE_URL) return;
        try {
          const member = await prisma.conversationMember.findUnique({
            where: { conversationId_userId: { conversationId: id, userId } },
            select: { id: true },
          });
          if (!member) return;
          socket.data.rooms.add(id);
        } catch { return; }
      }
    }
    next();
  });

  if (!socket.data.guest) {
    socket.join("authenticated");
    // Track socket mappings
    const hadSockets = userSockets.has(userId) && userSockets.get(userId).size > 0;
    if (!userSockets.has(userId)) {
      userSockets.set(userId, new Set());
    }
    userSockets.get(userId).add(socket.id);
    socketToUser.set(socket.id, userId);

    // Join personal room for direct user notifications
    socket.join(`user:${userId}`);

    // Broadcast presence online only on offline -> online transition
    if (!hadSockets) {
      io.to("authenticated").emit("presence_update", {
        userId,
        isOnline: true,
        lastSeen: new Date().toISOString(),
      });
    }

    // Return currently online users & recent lastSeen timestamps to freshly connected socket
    socket.emit("online_users_list", Array.from(userSockets.keys()));
    socket.emit("user_last_seen_map", Object.fromEntries(userLastSeen));

    // Replay any active ringing call so an app waking from push sees who is calling immediately
    pruneExpiredIncomingCalls();
    const pendingForUser = pendingIncomingCalls.get(userId);
    if (pendingForUser && pendingForUser.size > 0) {
      for (const entry of pendingForUser.values()) {
        const queuedSignals = pendingCallSignals.get(`${entry.caller.id}->${userId}`)?.signals || [];
        const offerItem = queuedSignals.find((item) => item?.signal?.type === "offer");
        socket.emit("incoming_call", {
          callId: entry.callId,
          caller: entry.caller,
          callType: entry.callType,
          conversationId: entry.conversationId,
          ...(offerItem?.signal?.offer ? { offer: offerItem.signal.offer } : {}),
        });
        queuedSignals.forEach((item) => {
          if (item?.signal && item.signal.type !== "offer") {
            socket.emit("call_signal", item);
          }
        });
      }
    }
  }

  // 1. Join Conversation Room
  socket.on("join_conversation", (conversationId) => {
    socket.join(`conversation:${conversationId}`);
    console.log(`[Socket] ${username} joined conversation:${conversationId}`);
  });

  // 2. Leave Conversation Room
  socket.on("leave_conversation", (conversationId) => {
    socket.leave(`conversation:${conversationId}`);
    console.log(`[Socket] ${username} left conversation:${conversationId}`);
  });

  // 3. Typing & Recording Indicators (deduplicated across open chat room + recipient personal rooms)
  const relayTyping = (conversationId, memberIds, isTyping, mode = "typing") => {
    if (!conversationId) return;
    if (isTyping) {
      socket.data.typingConvs.set(
        conversationId,
        Array.isArray(memberIds) ? memberIds : []
      );
    } else {
      socket.data.typingConvs.delete(conversationId);
    }
    let target = socket.to(`conversation:${conversationId}`);
    if (Array.isArray(memberIds)) {
      for (const mid of memberIds) {
        if (mid && mid !== userId) {
          target = target.to(`user:${mid}`);
        }
      }
    }
    target.emit("user_typing", {
      conversationId,
      userId,
      username,
      isTyping,
      mode,
    });
  };

  socket.on("typing_start", ({ conversationId, memberIds, mode }) => {
    relayTyping(conversationId, memberIds, true, mode === "recording" ? "recording" : "typing");
  });

  socket.on("typing_stop", ({ conversationId, memberIds, mode }) => {
    relayTyping(conversationId, memberIds, false, mode === "recording" ? "recording" : "typing");
  });

  // 4. Send Message (broadcast to conversation & notify members without 3x duplication)
  socket.on("send_message", (message) => {
    if (!message || message.senderId !== userId || !message.conversationId) return;
    if (socket.data.typingConvs.has(message.conversationId)) {
      relayTyping(message.conversationId, message.conversationMembers, false, "all");
    }

    const roomName = `conversation:${message.conversationId}`;
    // Broadcast message to everyone ELSE actively in the conversation room immediately
    socket.to(roomName).emit("receive_message", message);

    // Notify members NOT currently inside the conversation room (avoids double/triple delivery overhead)
    if (message.conversationMembers && Array.isArray(message.conversationMembers)) {
      for (const memberId of message.conversationMembers) {
        if (memberId && memberId !== userId) {
          io.to(`user:${memberId}`).except(roomName).emit("new_message_notification", message);
        }
      }
    }
  });

  // Acknowledgment when recipient client genuinely receives/delivers message
  socket.on("message_delivered", ({ conversationId, messageId, senderId }) => {
    if (!conversationId || !messageId || !senderId || senderId === userId) return;
    io.to(`user:${senderId}`).emit("message_status_update", {
      conversationId,
      messageId,
      status: "DELIVERED",
      deliveredBy: userId,
    });
  });

  // Batched delivery ACKs (e.g. when offline recipient opens app and fetches conversations)
  socket.on("messages_delivered_batch", ({ acks }) => {
    if (Array.isArray(acks)) dispatchDeliveredBatch(acks.slice(0, 100)
      .filter(ack => socket.data.rooms.has(ack?.conversationId))
      .map(ack => ({ ...ack, deliveredBy: userId })), userId);
  });

  // 5. Message Read / Seen (Double blue tick — notifies both room viewers & sender's sidebar tabs)
  socket.on("mark_messages_read", ({ conversationId, readerId, memberIds, messageIds, upToMessageId }) => {
    dispatchMessagesSeen({
      conversationId,
      readerId: userId,
      memberIds,
      messageIds,
      upToMessageId,
    });
  });

  // 6. Message Reactions
  socket.on("reaction_update", (reactionPayload) => {
    const { conversationId } = reactionPayload;
    if (conversationId) {
      io.to(`conversation:${conversationId}`).emit("reaction_updated", reactionPayload);
    }
  });

  // 7. Message Edit / Delete
  socket.on("message_edit", ({ conversationId, messageId, content, editedAt }) => {
    io.to(`conversation:${conversationId}`).emit("message_edited", {
      conversationId,
      messageId,
      content,
      editedAt,
    });
  });

  socket.on("message_delete", ({ conversationId, messageId, deletedForEveryone, deletedFor }) => {
    io.to(`conversation:${conversationId}`).emit("message_deleted", {
      conversationId,
      messageId,
      deletedForEveryone,
      deletedFor,
    });
  });

  // 8. Pinned Message
  socket.on("pin_update", (pinPayload) => {
    const { conversationId } = pinPayload;
    io.to(`conversation:${conversationId}`).emit("pin_updated", pinPayload);
  });

  // 8b. Clear Full Chat For Everyone (both sides in real time)
  socket.on("clear_chat", ({ conversationId, memberIds }) => {
    if (!conversationId) return;
    const payload = { conversationId, clearedBy: userId };
    io.to(`conversation:${conversationId}`).emit("chat_cleared", payload);
    if (Array.isArray(memberIds)) {
      memberIds.forEach((memberId) => {
        io.to(`user:${memberId}`).emit("chat_cleared", payload);
      });
    }
  });

  // 8c. Delete Entire Conversation For Both Sides
  socket.on("delete_conversation", ({ conversationId, memberIds }) => {
    if (!conversationId) return;
    const payload = { conversationId, deletedBy: userId };
    io.to(`conversation:${conversationId}`).emit("conversation_deleted", payload);
    if (Array.isArray(memberIds)) {
      memberIds.forEach((memberId) => {
        io.to(`user:${memberId}`).emit("conversation_deleted", payload);
      });
    }
  });

  // 9. WebRTC 1-to-1 Audio/Video Call Signaling
  socket.on("call_initiate", async ({ callId: rawCallId, recipientId, callType, caller, conversationId, offer }) => {
    console.log(`[Socket Call] Initiate ${callType} from ${caller?.name || userId} to ${recipientId}`);
    if (!recipientId || recipientId === userId) {
      socket.emit("call_unavailable", {
        recipientId,
        reason: "Cannot call your own account.",
      });
      return;
    }

    const now = Date.now();
    pruneExpiredIncomingCalls(now);

    const resolvedCallId =
      typeof rawCallId === "string" && rawCallId.trim().length >= 4
        ? rawCallId.trim().slice(0, 120)
        : `call_${randomUUID()}`;
    const resolvedCallType = callType === "video" ? "video" : "audio";
    const resolvedCaller = { ...caller, id: userId };

    const callKey = `${userId}->${recipientId}`;
    pendingCallSignals.set(callKey, {
      callId: resolvedCallId,
      signals: offer ? [{ from: userId, signal: { type: "offer", offer } }] : [],
      createdAt: now,
    });

    if (!pendingIncomingCalls.has(recipientId)) {
      pendingIncomingCalls.set(recipientId, new Map());
    }
    pendingIncomingCalls.get(recipientId).set(resolvedCallId, {
      callId: resolvedCallId,
      caller: resolvedCaller,
      callerName: resolvedCaller.name || resolvedCaller.username || username,
      callType: resolvedCallType,
      conversationId,
      createdAt: now,
    });

    const targetSockets = userSockets.get(recipientId);
    if (targetSockets && targetSockets.size > 0) {
      io.to(`user:${recipientId}`).emit("incoming_call", {
        callId: resolvedCallId,
        caller: resolvedCaller,
        callType: resolvedCallType,
        conversationId,
        offer,
      });
    }

    const pushResult = await dispatchCallPushNotification({
      event: "incoming_call",
      callId: resolvedCallId,
      callerId: userId,
      callerName: resolvedCaller.name || username,
      callerUsername: resolvedCaller.username || username,
      callerImage:
        typeof resolvedCaller.image === "string" && !resolvedCaller.image.startsWith("data:")
          ? resolvedCaller.image
          : null,
      recipientId,
      conversationId,
      callType: resolvedCallType,
    });

    if (pushResult.blockedOrMuted) {
      const latestSockets = userSockets.get(recipientId);
      if (!latestSockets || latestSockets.size === 0) {
        popPendingIncomingCallsBetween(userId, recipientId);
        pendingCallSignals.delete(callKey);
        socket.emit("call_unavailable", {
          recipientId,
          reason: "Recipient is currently unavailable.",
        });
      }
      return;
    }

    const latestSockets = userSockets.get(recipientId);
    if ((!latestSockets || latestSockets.size === 0) && pushResult.sent === 0) {
      popPendingIncomingCallsBetween(userId, recipientId);
      pendingCallSignals.delete(callKey);
      socket.emit("call_unavailable", {
        recipientId,
        reason: "Recipient is currently offline or has alerts disabled.",
      });
    }
  });

  socket.on("call_signal", ({ to, signal }) => {
    if (!to || !signal) return;
    const outgoingKey = `${userId}->${to}`;
    const entry = pendingCallSignals.get(outgoingKey);
    if (entry && entry.signals.length < 40) {
      entry.signals.push({ from: userId, signal });
    }
    io.to(`user:${to}`).emit("call_signal", {
      from: userId,
      signal,
    });
  });

  // Fallback media relay for NAT/firewall-blocked WebRTC connections
  socket.on("call_media_relay", ({ to, kind, data, sampleRate }) => {
    if (!to || !kind) return;
    io.to(`user:${to}`).volatile.emit("call_media_relay", {
      from: userId,
      kind,
      data,
      sampleRate,
    });
  });

  socket.on("call_accept", ({ to, answer }) => {
    if (!to) return;
    const popped = popPendingIncomingCallsBetween(to, userId);
    pendingCallSignals.delete(`${to}->${userId}`);
    io.to(`user:${to}`).emit("call_accept_ack", { from: userId });
    io.to(`user:${to}`).emit("call_accepted", {
      from: userId,
      answer,
    });
    // Dismiss ringing notification on recipient's other devices cleanly
    socket.to(`user:${userId}`).emit("call_ended", {
      from: to,
      conversationId: popped[0]?.conversationId || "",
      callId: popped[0]?.callId || "",
      reason: "answered_elsewhere",
    });
    for (const entry of popped) {
      void dispatchCallPushNotification({
        event: "call_ended",
        reason: "answered_elsewhere",
        callId: entry.callId,
        callerId: to,
        callerName: entry.callerName || entry.caller?.name || "Contact",
        recipientId: userId,
        conversationId: entry.conversationId,
        callType: entry.callType || "audio",
      });
    }
  });

  socket.on("call_request_pending", ({ callerId }) => {
    if (!callerId) return;
    const entry = pendingCallSignals.get(`${callerId}->${userId}`);
    if (entry?.signals?.length) {
      entry.signals.forEach((item) => {
        socket.emit("call_signal", item);
      });
    }
  });

  socket.on("call_reject", ({ to }) => {
    if (!to) return;
    const popped = popPendingIncomingCallsBetween(to, userId);
    pendingCallSignals.delete(`${to}->${userId}`);
    pendingCallSignals.delete(`${userId}->${to}`);
    io.to(`user:${to}`).emit("call_rejected", {
      from: userId,
    });
    socket.to(`user:${userId}`).emit("call_ended", {
      from: to,
      conversationId: popped[0]?.conversationId || "",
      callId: popped[0]?.callId || "",
      reason: "declined",
    });
    for (const entry of popped) {
      void dispatchCallPushNotification({
        event: "call_ended",
        reason: "declined",
        callId: entry.callId,
        callerId: to,
        callerName: entry.callerName || entry.caller?.name || "Contact",
        recipientId: userId,
        conversationId: entry.conversationId,
        callType: entry.callType || "audio",
      });
    }
  });

  socket.on("call_end", ({ to, conversationId }) => {
    if (!to) return;
    const poppedForRecipient = popPendingIncomingCallsBetween(userId, to);
    popPendingIncomingCallsBetween(to, userId);
    pendingCallSignals.delete(`${to}->${userId}`);
    pendingCallSignals.delete(`${userId}->${to}`);
    io.to(`user:${to}`).emit("call_ended", {
      from: userId,
      conversationId,
      callId: poppedForRecipient[0]?.callId || "",
      reason: "ended",
    });
    for (const entry of poppedForRecipient) {
      void dispatchCallPushNotification({
        event: "call_ended",
        reason: "missed",
        callId: entry.callId,
        callerId: userId,
        callerName: entry.callerName || entry.caller?.name || username,
        recipientId: to,
        conversationId: entry.conversationId || conversationId,
        callType: entry.callType || "audio",
      });
    }
  });

  // 10. Instant Guest Chat Rooms (No Login Required, Room ID Based)
  socket.on("instant_create_room", ({ roomId, name }) => {
    let normalized = normalizeRoomId(roomId);
    if (!normalized) {
      normalized = Math.floor(100000 + Math.random() * 900000).toString();
      while (instantRooms.has(normalized)) {
        normalized = Math.floor(100000 + Math.random() * 900000).toString();
      }
    }

    const displayName = (name || username || "Admin").trim().slice(0, 30) || "Admin";
    const now = Date.now();
    let room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized), now);
    if (!room) {
      room = {
        id: normalized,
        adminId: userId,
        adminName: displayName,
        createdAt: new Date(now).toISOString(),
        createdAtMs: now,
        expiresAtMs: now + INSTANT_ROOM_TTL_MS,
        messages: [],
        participants: new Map(),
        cleanupTimer: null,
      };
      instantRooms.set(normalized, room);
    } else if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    socket.join(`instant:${normalized}`);
    room.participants.set(socket.id, {
      id: userId,
      name: displayName,
      isAdmin: room.adminId === userId,
    });

    const participants = getRoomParticipantsList(room);
    socket.emit("instant_room_joined", {
      roomId: normalized,
      isAdmin: room.adminId === userId,
      adminName: room.adminName,
      expiresAt: new Date(room.expiresAtMs).toISOString(),
      participants,
      messages: room.messages,
    });
    io.to(`instant:${normalized}`).emit("instant_participants_update", {
      roomId: normalized,
      participants,
    });
  });

  socket.on("instant_join_room", ({ roomId, name }) => {
    const normalized = normalizeRoomId(roomId);
    if (!normalized) {
      socket.emit("instant_room_error", { message: "Please enter a valid Room ID." });
      return;
    }

    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room) {
      socket.emit("instant_room_error", {
        roomId: normalized,
        notFound: true,
        message: `Room "${normalized}" does not exist or expired after 24 hours. Ask the admin to create a fresh room.`,
      });
      return;
    }

    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }

    const displayName = (name || username || "Guest").trim().slice(0, 30) || "Guest";
    socket.join(`instant:${normalized}`);
    room.participants.set(socket.id, {
      id: userId,
      name: displayName,
      isAdmin: room.adminId === userId,
    });

    const participants = getRoomParticipantsList(room);
    socket.emit("instant_room_joined", {
      roomId: normalized,
      isAdmin: room.adminId === userId,
      adminName: room.adminName,
      expiresAt: new Date(room.expiresAtMs || Date.now() + INSTANT_ROOM_TTL_MS).toISOString(),
      participants,
      messages: room.messages,
    });
    io.to(`instant:${normalized}`).emit("instant_participants_update", {
      roomId: normalized,
      participants,
    });
  });

  socket.on("instant_send_message", ({ roomId, message }, ack) => {
    const normalized = normalizeRoomId(roomId);
    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room || !message) {
      if (typeof ack === "function") ack({ ok: false });
      return;
    }

    const enrichedMessage = {
      ...message,
      senderId: userId,
      createdAt: message.createdAt || new Date().toISOString(),
      status: "SENT",
    };

    room.messages.push(enrichedMessage);
    if (room.messages.length > 300) {
      room.messages = room.messages.slice(-300);
    }

    io.to(`instant:${normalized}`).emit("instant_receive_message", {
      roomId: normalized,
      message: enrichedMessage,
    });
    if (typeof ack === "function") ack({ ok: true, id: enrichedMessage.id });
  });

  socket.on("instant_message_delivered", ({ roomId, messageId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room || !messageId) return;
    const msg = room.messages.find((m) => m.id === messageId);
    if (msg && msg.senderId !== userId && msg.status !== "SEEN" && msg.status !== "DELIVERED") {
      msg.status = "DELIVERED";
      io.to(`instant:${normalized}`).emit("instant_message_status_update", {
        roomId: normalized,
        messageId,
        status: "DELIVERED",
      });
    }
  });

  socket.on("instant_messages_read", ({ roomId, messageIds }) => {
    const normalized = normalizeRoomId(roomId);
    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room) return;
    const idSet = Array.isArray(messageIds) && messageIds.length > 0 ? new Set(messageIds) : null;
    const updatedIds = [];
    for (const m of room.messages) {
      if (m.senderId !== userId && (!idSet || idSet.has(m.id)) && m.status !== "SEEN") {
        m.status = "SEEN";
        updatedIds.push(m.id);
      }
    }
    if (updatedIds.length > 0) {
      io.to(`instant:${normalized}`).emit("instant_messages_seen", {
        roomId: normalized,
        readerId: userId,
        messageIds: updatedIds,
      });
    }
  });

  socket.on("instant_typing", ({ roomId, name, isTyping }) => {
    const normalized = normalizeRoomId(roomId);
    if (!normalized) return;
    socket.to(`instant:${normalized}`).emit("instant_user_typing", {
      roomId: normalized,
      userId,
      name: name || username,
      isTyping: !!isTyping,
    });
  });

  socket.on("instant_delete_message", ({ roomId, messageId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room) return;
    if (room.adminId !== userId && !room.messages.some(m => m.id === messageId && m.senderId === userId)) return;
    room.messages = room.messages.filter((m) => m.id !== messageId);
    io.to(`instant:${normalized}`).emit("instant_message_deleted", {
      roomId: normalized,
      messageId,
    });
  });

  socket.on("instant_clear_room", ({ roomId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = purgeInstantRoomIfExpired(normalized, instantRooms.get(normalized));
    if (!room) return;
    if (room.adminId !== userId) return;
    room.messages = [];
    io.to(`instant:${normalized}`).emit("instant_room_cleared", {
      roomId: normalized,
      clearedBy: userId,
    });
  });

  socket.on("instant_end_room", ({ roomId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = instantRooms.get(normalized);
    if (!room) return;
    if (room.adminId === userId) {
      io.to(`instant:${normalized}`).emit("instant_room_ended", {
        roomId: normalized,
        reason: "admin_ended",
      });
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      room.messages = [];
      room.participants.clear();
      instantRooms.delete(normalized);
    }
  });

  socket.on("instant_leave_room", ({ roomId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = instantRooms.get(normalized);
    if (!room) return;
    socket.leave(`instant:${normalized}`);
    room.participants.delete(socket.id);
    const participants = getRoomParticipantsList(room);
    io.to(`instant:${normalized}`).emit("instant_participants_update", {
      roomId: normalized,
      participants,
    });
    if (room.participants.size === 0 && !room.cleanupTimer) {
      room.cleanupTimer = setTimeout(() => {
        instantRooms.delete(normalized);
      }, 30 * 60 * 1000);
    }
  });

  // Privacy policy updates (Last Seen visibility changes trigger peer refresh without polling)
  socket.on("privacy_updated", ({ privacyLastSeen } = {}) => {
    socket.broadcast.emit("peer_presence_policy_changed", {
      userId,
      privacyLastSeen: privacyLastSeen || undefined,
    });
  });

  // Disconnection handler
  socket.on("disconnect", () => {
    console.log(`[Socket] User disconnected: ${username} (${userId})`);
    for (const [convId, memberIds] of socket.data.typingConvs.entries()) {
      relayTyping(convId, memberIds, false, "all");
    }
    for (const [rId, room] of instantRooms.entries()) {
      if (room.participants.has(socket.id)) {
        room.participants.delete(socket.id);
        const participants = getRoomParticipantsList(room);
        io.to(`instant:${rId}`).emit("instant_participants_update", {
          roomId: rId,
          participants,
        });
        if (room.participants.size === 0 && !room.cleanupTimer) {
          room.cleanupTimer = setTimeout(() => {
            instantRooms.delete(rId);
          }, 30 * 60 * 1000);
        }
      }
    }
    if (socket.data.guest) return;
    const sockets = userSockets.get(userId);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        userSockets.delete(userId);
        const nowIso = new Date().toISOString();
        recordLastSeen(userId, nowIso);
        io.to("authenticated").emit("presence_update", {
          userId,
          isOnline: false,
          lastSeen: nowIso,
        });
      }
    }
    socketToUser.delete(socket.id);
  });
});

httpServer.listen(port, () => {
  console.log(`> ChatSphere Socket.IO Server running on http://localhost:${port}`);

  // Automatic Render / Free-tier Keep-Alive
  // Render spins down instances after 15 minutes of HTTP inactivity.
  // Pinging the public external URL every 10 minutes keeps the server awake 24/7.
  const externalUrl =
    process.env.RENDER_EXTERNAL_URL ||
    process.env.PUBLIC_URL ||
    process.env.SELF_URL;

  if (externalUrl) {
    const PING_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes (well under Render's 15m limit)
    console.log(`[KeepAlive] Service active. Auto self-ping scheduled for: ${externalUrl}`);

    setInterval(async () => {
      try {
        const pingUrl = externalUrl.replace(/\/$/, "");
        const res = await fetch(pingUrl, { signal: AbortSignal.timeout(10000) });
        console.log(`[KeepAlive] Sent self-ping to ${pingUrl} - Status: ${res.status}`);
      } catch (err) {
        console.warn(`[KeepAlive] Ping attempt to ${externalUrl} notice:`, err.message);
      }
    }, PING_INTERVAL_MS);
  } else {
    console.log(
      `[KeepAlive] Tip: Set RENDER_EXTERNAL_URL or SELF_URL in environment to enable auto 24/7 keep-alive.`
    );
  }
});

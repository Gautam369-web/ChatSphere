import { createServer } from "http";
import { Server } from "socket.io";
import dotenv from "dotenv";

dotenv.config();

const port = process.env.PORT || process.env.SOCKET_PORT || 3001;
const httpServer = createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(
    JSON.stringify({
      status: "ok",
      name: "ChatSphere Socket Server",
      version: "1.0.0",
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    })
  );
});

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
  pingTimeout: 60000,
  maxHttpBufferSize: 25 * 1024 * 1024, // 25 MB for pictures, documents, videos, and zipped folders
});

// Map of userId -> Set of active socket IDs
const userSockets = new Map();
// Map of socketId -> userId
const socketToUser = new Map();
// Map of userId -> ISO lastSeen timestamp
const userLastSeen = new Map();
// Map of normalized roomId -> Instant Guest Chat Room state
const instantRooms = new Map();
// Map of `${callerId}->${recipientId}` -> cached pre-offer signals while ringing
const pendingCallSignals = new Map();

function normalizeRoomId(id) {
  return String(id || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
}

function getRoomParticipantsList(room) {
  const unique = new Map();
  for (const p of room.participants.values()) {
    unique.set(p.id, p);
  }
  return Array.from(unique.values());
}

io.use((socket, next) => {
  const userId = socket.handshake.auth?.userId || socket.handshake.query?.userId;
  const username = socket.handshake.auth?.username || socket.handshake.query?.username;

  if (!userId) {
    return next(new Error("Authentication failed: Missing userId"));
  }

  socket.data.userId = userId;
  socket.data.username = username || "Anonymous";
  socket.data.typingConvs = new Map();
  next();
});

io.on("connection", (socket) => {
  const userId = socket.data.userId;
  const username = socket.data.username;

  console.log(`[Socket] User connected: ${username} (${userId}) - Socket: ${socket.id}`);

  // Track socket mappings
  if (!userSockets.has(userId)) {
    userSockets.set(userId, new Set());
  }
  userSockets.get(userId).add(socket.id);
  socketToUser.set(socket.id, userId);

  // Join personal room for direct user notifications
  socket.join(`user:${userId}`);

  // Broadcast presence online
  io.emit("presence_update", {
    userId,
    isOnline: true,
    lastSeen: new Date().toISOString(),
  });

  // Return currently online users & recent lastSeen timestamps to freshly connected socket
  socket.emit("online_users_list", Array.from(userSockets.keys()));
  socket.emit("user_last_seen_map", Object.fromEntries(userLastSeen));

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

  // 4. Send Message (broadcast to conversation & notify members)
  socket.on("send_message", (message) => {
    if (!message || !message.conversationId) return;
    if (socket.data.typingConvs.has(message.conversationId)) {
      relayTyping(message.conversationId, message.conversationMembers, false, "all");
    }

    // Check if another user is currently in this conversation room
    const convRoom = io.sockets.adapter.rooms.get(`conversation:${message.conversationId}`);
    let otherSocketsInRoom = 0;
    if (convRoom) {
      for (const sId of convRoom) {
        if (sId !== socket.id) otherSocketsInRoom++;
      }
    }

    // Check if any recipient is connected to the socket server
    let isRecipientOnline = false;
    if (message.conversationMembers && Array.isArray(message.conversationMembers)) {
      isRecipientOnline = message.conversationMembers.some((memberId) => {
        return memberId !== userId && userSockets.has(memberId) && userSockets.get(memberId).size > 0;
      });
    }

    // Instant status feedback to sender (0ms latency!)
    if (otherSocketsInRoom > 0) {
      socket.emit("message_status_update", {
        conversationId: message.conversationId,
        messageId: message.id,
        status: "SEEN",
      });
    } else if (isRecipientOnline) {
      socket.emit("message_status_update", {
        conversationId: message.conversationId,
        messageId: message.id,
        status: "DELIVERED",
      });
    }

    // Broadcast message to everyone ELSE in the conversation room immediately
    socket.to(`conversation:${message.conversationId}`).emit("receive_message", message);
    
    // Also notify individual user rooms for conversation list preview updates and live notifications
    if (message.conversationMembers && Array.isArray(message.conversationMembers)) {
      message.conversationMembers.forEach((memberId) => {
        if (memberId !== userId) {
          io.to(`user:${memberId}`).emit("conversation_preview_update", {
            conversationId: message.conversationId,
            lastMessage: message,
          });
          io.to(`user:${memberId}`).emit("new_message_notification", message);
        }
      });
    }
  });

  // Acknowledgment when recipient receives/delivers message
  socket.on("message_delivered", ({ conversationId, messageId, senderId }) => {
    io.to(`user:${senderId}`).emit("message_status_update", {
      conversationId,
      messageId,
      status: "DELIVERED",
    });
  });

  // 5. Message Read / Seen (Double blue tick)
  socket.on("mark_messages_read", ({ conversationId, readerId }) => {
    io.to(`conversation:${conversationId}`).emit("messages_seen", {
      conversationId,
      readerId: readerId || userId,
      seenAt: new Date().toISOString(),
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
  socket.on("call_initiate", ({ recipientId, callType, caller, conversationId, offer }) => {
    console.log(`[Socket Call] Initiate ${callType} from ${caller?.name || userId} to ${recipientId}`);
    if (!recipientId || recipientId === userId) {
      socket.emit("call_unavailable", {
        recipientId,
        reason: "Cannot call your own account.",
      });
      return;
    }

    const targetSockets = userSockets.get(recipientId);
    if (!targetSockets || targetSockets.size === 0) {
      socket.emit("call_unavailable", {
        recipientId,
        reason: "Recipient is currently offline or not connected.",
      });
      return;
    }

    const now = Date.now();
    for (const [k, v] of pendingCallSignals.entries()) {
      if (now - v.createdAt > 120000) pendingCallSignals.delete(k);
    }
    const callKey = `${userId}->${recipientId}`;
    pendingCallSignals.set(callKey, {
      signals: offer ? [{ from: userId, signal: { type: "offer", offer } }] : [],
      createdAt: now,
    });

    io.to(`user:${recipientId}`).emit("incoming_call", {
      caller,
      callType,
      conversationId,
      offer,
    });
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
    pendingCallSignals.delete(`${to}->${userId}`);
    io.to(`user:${to}`).emit("call_accept_ack", { from: userId });
    io.to(`user:${to}`).emit("call_accepted", {
      from: userId,
      answer,
    });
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
    pendingCallSignals.delete(`${to}->${userId}`);
    pendingCallSignals.delete(`${userId}->${to}`);
    io.to(`user:${to}`).emit("call_rejected", {
      from: userId,
    });
  });

  socket.on("call_end", ({ to, conversationId }) => {
    if (!to) return;
    pendingCallSignals.delete(`${to}->${userId}`);
    pendingCallSignals.delete(`${userId}->${to}`);
    io.to(`user:${to}`).emit("call_ended", {
      from: userId,
      conversationId,
    });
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
    let room = instantRooms.get(normalized);
    if (!room) {
      room = {
        id: normalized,
        adminId: userId,
        adminName: displayName,
        createdAt: new Date().toISOString(),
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

    const room = instantRooms.get(normalized);
    if (!room) {
      socket.emit("instant_room_error", {
        roomId: normalized,
        notFound: true,
        message: `Room "${normalized}" does not exist yet. Ask the admin to create it, or create it yourself.`,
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
      participants,
      messages: room.messages,
    });
    io.to(`instant:${normalized}`).emit("instant_participants_update", {
      roomId: normalized,
      participants,
    });
  });

  socket.on("instant_send_message", ({ roomId, message }) => {
    const normalized = normalizeRoomId(roomId);
    const room = instantRooms.get(normalized);
    if (!room || !message) return;

    const participants = getRoomParticipantsList(room);
    const enrichedMessage = {
      ...message,
      status: participants.length > 1 ? "SEEN" : "SENT",
    };

    room.messages.push(enrichedMessage);
    if (room.messages.length > 300) {
      room.messages = room.messages.slice(-300);
    }

    io.to(`instant:${normalized}`).emit("instant_receive_message", {
      roomId: normalized,
      message: enrichedMessage,
    });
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
    const room = instantRooms.get(normalized);
    if (!room) return;
    room.messages = room.messages.filter((m) => m.id !== messageId);
    io.to(`instant:${normalized}`).emit("instant_message_deleted", {
      roomId: normalized,
      messageId,
    });
  });

  socket.on("instant_clear_room", ({ roomId }) => {
    const normalized = normalizeRoomId(roomId);
    const room = instantRooms.get(normalized);
    if (!room) return;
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
      });
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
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
    const sockets = userSockets.get(userId);
    if (sockets) {
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        userSockets.delete(userId);
        const nowIso = new Date().toISOString();
        userLastSeen.set(userId, nowIso);
        io.emit("presence_update", {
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
        const res = await fetch(pingUrl);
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

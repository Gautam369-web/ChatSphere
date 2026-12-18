import { NextResponse, after } from "next/server";
import { getServerSession } from "next-auth";
import { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendMessageSchema } from "@/lib/validations/message";
import { resolveMessageStatus } from "@/lib/utils";
import { capStatusForReadReceiptPrivacy } from "@/lib/privacy";
import { findBlockBetween } from "@/lib/privacyServer";
import { sanitizeMessageText } from "@/lib/sanitize";
import { notifySocketServer } from "@/lib/socketNotify";
import { getVapidConfig, sendPushToConversationRecipients, verifyPushReplyToken } from "@/lib/webpush";

const MESSAGE_SENDER_SELECT = {
  id: true,
  name: true,
  username: true,
  image: true,
  role: true,
} as const;

const MESSAGE_REPLY_SELECT = {
  id: true,
  type: true,
  content: true,
  sender: {
    select: {
      id: true,
      name: true,
      username: true,
    },
  },
} as const;

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId } = await context.params;
  const { searchParams } = new URL(req.url);
  const cursor = searchParams.get("cursor");
  const q = searchParams.get("q")?.trim() || "";
  const rawLimit = parseInt(searchParams.get("limit") || "40", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 40;

  try {
    const [conversationMeta, viewerProfile] = await Promise.all([
      prisma.conversation.findUnique({
        where: { id: conversationId },
        select: {
          isGroup: true,
          members: { select: { userId: true, lastReadAt: true } },
        },
      }),
      prisma.profile.findUnique({
        where: { userId: session.user.id },
        select: { privacyReadReceipts: true },
      }),
    ]);

    const members = conversationMeta?.members || [];
    if (!members.some((m) => m.userId === session.user.id)) {
      return NextResponse.json({ error: "Forbidden: Not a member" }, { status: 403 });
    }

    const messages = await prisma.message.findMany({
      where: {
        conversationId,
        ...(q && {
          deletedAt: null,
          OR: [
            { content: { contains: q, mode: "insensitive" } },
            { fileName: { contains: q, mode: "insensitive" } },
          ],
        }),
        // Exclude messages deleted for this user
        NOT: {
          deletedFor: {
            has: session.user.id,
          },
        },
      },
      take: limit + 1,
      ...(cursor && {
        cursor: { id: cursor },
        skip: 1,
      }),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: {
        sender: {
          select: MESSAGE_SENDER_SELECT,
        },
        replyTo: {
          select: MESSAGE_REPLY_SELECT,
        },
        reactions: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                username: true,
              },
            },
          },
        },
        attachments: true,
        statuses: {
          select: {
            userId: true,
            status: true,
          },
        },
      },
    });

    let nextCursor: string | null = null;
    if (messages.length > limit) {
      messages.pop(); // drop extra lookahead row; cursor is the oldest row actually returned
      nextCursor = messages[messages.length - 1]?.id || null;
    }

    const readReceiptsEnabled = viewerProfile?.privacyReadReceipts ?? true;
    // Return messages in chronological ascending order with privacy-capped tick status
    const formattedMessages = messages.reverse().map((msg) => ({
      ...msg,
      status: capStatusForReadReceiptPrivacy(resolveMessageStatus(msg, members), {
        isGroup: Boolean(conversationMeta?.isGroup),
        myReadReceiptsEnabled: readReceiptsEnabled,
      }),
    }));

    return NextResponse.json({
      messages: formattedMessages,
      nextCursor,
    });
  } catch (error: any) {
    console.error("Error fetching messages:", error);
    return NextResponse.json({ error: "Failed to load messages" }, { status: 500 });
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id: conversationId } = await context.params;
  const session = await getServerSession(authOptions);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid message payload" }, { status: 400 });
  }

  let userId = session?.user?.id || null;
  let viaPushReplyToken = false;

  if (!userId) {
    const recipientId = body.recipientId;
    const replyToken = body.replyToken;
    if (typeof recipientId === "string" && typeof replyToken === "string") {
      const vapid = await getVapidConfig();
      if (verifyPushReplyToken(conversationId, recipientId, replyToken, vapid.privateKey)) {
        userId = recipientId;
        viaPushReplyToken = true;
      }
    }
  }

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const conversationMeta = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        isGroup: true,
        members: { select: { userId: true } },
      },
    });

    if (!conversationMeta || !conversationMeta.members.some((m) => m.userId === userId)) {
      return NextResponse.json({ error: "Forbidden: Not a member of this chat" }, { status: 403 });
    }

    if (!conversationMeta.isGroup) {
      const otherMember = conversationMeta.members.find((m) => m.userId !== userId);
      if (otherMember) {
        const activeBlock = await findBlockBetween(userId, otherMember.userId);
        if (activeBlock) {
          return NextResponse.json(
            {
              error:
                activeBlock.blockerId === userId
                  ? "You blocked this contact. Unblock them to send messages."
                  : "You cannot send messages to this user.",
            },
            { status: 403 }
          );
        }
      }
    }

    const result = sendMessageSchema.safeParse(
      viaPushReplyToken
        ? { content: body.content, type: "TEXT" }
        : body
    );

    if (!result.success) {
      return NextResponse.json({ error: "Invalid message payload", details: result.error.flatten() }, { status: 400 });
    }

    const { id: clientId, content, type, replyToId, mediaUrl, fileName, fileSize, voiceDuration, voiceWaveform, isForwarded } =
      result.data;

    if (viaPushReplyToken && (!content || !content.trim())) {
      return NextResponse.json({ error: "Reply text cannot be empty" }, { status: 400 });
    }

    if (!content && !mediaUrl) {
      return NextResponse.json({ error: "Message must contain text or media" }, { status: 400 });
    }

    const sanitizedContent = content ? sanitizeMessageText(content) : null;

    const messageInclude = {
      sender: { select: MESSAGE_SENDER_SELECT },
      replyTo: { select: MESSAGE_REPLY_SELECT },
    } as const;

    let createdMessage;
    let isDuplicateRetry = false;
    try {
      createdMessage = await prisma.message.create({
        data: {
          ...(clientId && { id: clientId }),
          conversationId,
          senderId: userId,
          content: sanitizedContent,
          type,
          replyToId: replyToId || null,
          mediaUrl: mediaUrl || null,
          fileName: fileName || null,
          fileSize: fileSize || null,
          voiceDuration: voiceDuration || null,
          voiceWaveform: voiceWaveform || null,
          isForwarded: Boolean(isForwarded),
          statuses: {
            create: {
              userId,
              status: "SENT",
            },
          },
        },
        include: messageInclude,
      });
    } catch (createErr) {
      // Idempotent retry recovery: if offline outbox retried the same clientId, return the saved row
      if (
        clientId &&
        createErr instanceof Prisma.PrismaClientKnownRequestError &&
        createErr.code === "P2002"
      ) {
        const existing = await prisma.message.findUnique({
          where: { id: clientId },
          include: {
            ...messageInclude,
            reactions: true,
            statuses: { select: { userId: true, status: true } },
          },
        });
        if (existing && existing.conversationId === conversationId && existing.senderId === userId) {
          isDuplicateRetry = true;
          createdMessage = existing;
        } else {
          createdMessage = await prisma.message.create({
            data: {
              conversationId,
              senderId: userId,
              content: sanitizedContent,
              type,
              replyToId: replyToId || null,
              mediaUrl: mediaUrl || null,
              fileName: fileName || null,
              fileSize: fileSize || null,
              voiceDuration: voiceDuration || null,
              voiceWaveform: voiceWaveform || null,
              isForwarded: Boolean(isForwarded),
              statuses: {
                create: { userId, status: "SENT" },
              },
            },
            include: messageInclude,
          });
        }
      } else {
        throw createErr;
      }
    }

    const message = {
      reactions: [],
      attachments: [],
      statuses: [{ userId, status: "SENT" as const }],
      ...createdMessage,
    };

    if (!isDuplicateRetry) {
      // Update conversation timestamp & sender's lastReadAt in parallel
      const now = new Date();
      await Promise.all([
        prisma.conversation.update({
          where: { id: conversationId },
          data: { updatedAt: now },
        }),
        prisma.conversationMember.update({
          where: {
            conversationId_userId: {
              conversationId,
              userId,
            },
          },
          data: { lastReadAt: now, unreadMarked: false },
        }),
      ]);

      // Run real-time socket relay (for cookie-less notification replies) and push after returning 201
      const conversationMembers = conversationMeta.members.map((m) => m.userId);
      after(async () => {
        const tasks: Promise<unknown>[] = [
          sendPushToConversationRecipients({
            conversationId,
            senderId: userId,
            senderName: message.sender?.name || message.sender?.username || "ChatSphere",
            senderAvatar: message.sender?.image || null,
            messageType: type,
            content: sanitizedContent,
            fileName: fileName || null,
            messageId: message.id,
          }).catch((pushErr) => {
            console.error("Web Push send error:", pushErr);
          }),
        ];
        if (viaPushReplyToken) {
          tasks.push(
            notifySocketServer("/internal/message", {
              ...message,
              conversationMembers,
            })
          );
        }
        await Promise.all(tasks);
      });
    }

    return NextResponse.json({ message }, { status: isDuplicateRetry ? 200 : 201 });
  } catch (error: any) {
    console.error("Error creating message:", error);
    return NextResponse.json({ error: "Failed to send message" }, { status: 500 });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId } = await context.params;
  const userId = session.user.id;

  try {
    const membership = await prisma.conversationMember.findUnique({
      where: {
        conversationId_userId: {
          conversationId,
          userId,
        },
      },
    });

    if (!membership) {
      return NextResponse.json({ error: "Forbidden: Not a member of this chat" }, { status: 403 });
    }

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { isGroup: true },
    });

    if (conversation?.isGroup && membership.role !== "OWNER" && membership.role !== "ADMIN") {
      return NextResponse.json(
        { error: "Only group owners or admins can clear group chat for everyone" },
        { status: 403 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.chatDrop.deleteMany({ where: { conversationId } });
      await tx.poll.deleteMany({ where: { conversationId } });
      await tx.pinnedMessage.deleteMany({ where: { conversationId } });
      await tx.message.updateMany({
        where: { conversationId, replyToId: { not: null } },
        data: { replyToId: null },
      });
      const deleted = await tx.message.deleteMany({ where: { conversationId } });
      await tx.conversationMember.updateMany({
        where: { conversationId },
        data: { lastReadAt: new Date(), unreadMarked: false },
      });
      return deleted;
    });

    return NextResponse.json({ success: true, clearedCount: result.count });
  } catch (error: any) {
    console.error("Error clearing conversation messages:", error);
    return NextResponse.json({ error: "Failed to clear chat" }, { status: 500 });
  }
}

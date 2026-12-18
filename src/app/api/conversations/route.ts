import { NextResponse, after } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createConversationSchema } from "@/lib/validations/message";
import { resolveMessageStatus, sortConversationsForSidebar } from "@/lib/utils";
import { findBlockBetween, getViewerPrivacyContext, sanitizeConversationForViewer } from "@/lib/privacyServer";
import { maybePurgeExpiredIncognitoData } from "@/lib/incognitoServer";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  try {
    const now = new Date();
    after(() => {
      void maybePurgeExpiredIncognitoData(prisma).catch(() => {});
    });

    const conversations = await prisma.conversation.findMany({
      where: {
        AND: [
          { members: { some: { userId } } },
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
        ],
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                email: true,
                image: true,
                bio: true,
                statusMessage: true,
                role: true,
                isOnline: true,
                lastSeen: true,
                profile: { select: { privacyLastSeen: true } },
              },
            },
          },
        },
          messages: {
            where: {
              NOT: {
                deletedFor: { has: userId },
              },
            },
            take: 1,
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              conversationId: true,
              senderId: true,
              type: true,
              content: true,
              fileName: true,
              fileSize: true,
              voiceDuration: true,
              voiceWaveform: true,
              isPinned: true,
              isStarred: true,
              isForwarded: true,
              deletedAt: true,
              editedAt: true,
              createdAt: true,
              updatedAt: true,
              replyToId: true,
              sender: {
                select: {
                  id: true,
                  name: true,
                  username: true,
                  image: true,
                  role: true,
                },
              },
              reactions: true,
              statuses: {
                select: {
                  userId: true,
                  status: true,
                },
              },
            },
          },
        pinnedMessages: {
          include: {
            message: {
              select: {
                id: true,
                type: true,
                content: true,
                fileName: true,
                createdAt: true,
                sender: {
                  select: { id: true, name: true, username: true, image: true, role: true },
                },
                reactions: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    // Verify deleted-account stale JWTs only when empty to avoid extra queries on active users
    if (conversations.length === 0) {
      const userExists = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!userExists) {
        return NextResponse.json({ error: "Account not found" }, { status: 401 });
      }
    }

    // Aggregate unread counts directly in PostgreSQL via indexed GROUP BY (avoids scanning full history in JS)
    const unreadCountsMap = new Map<string, number>();
    if (conversations.length > 0) {
      const unreadRows = await prisma.$queryRaw<Array<{ conversationId: string; unread: bigint }>>`
        SELECT m."conversationId", COUNT(*)::bigint AS unread
        FROM "Message" m
        INNER JOIN "ConversationMember" cm
          ON cm."conversationId" = m."conversationId"
         AND cm."userId" = ${userId}
        WHERE m."senderId" <> ${userId}
          AND m."createdAt" > cm."lastReadAt"
          AND m."deletedAt" IS NULL
          AND NOT (${userId} = ANY(m."deletedFor"))
        GROUP BY m."conversationId"
      `;
      for (const row of unreadRows) {
        unreadCountsMap.set(row.conversationId, Number(row.unread));
      }
    }

    const privacyCtx = await getViewerPrivacyContext(userId);
    const formatted = conversations.map((conv) => {
      const formattedMessages = conv.messages.map((msg) => ({
        ...msg,
        status: resolveMessageStatus(msg, conv.members),
      }));
      const myMember = conv.members.find((m) => m.userId === session.user.id);
      const rawUnread = unreadCountsMap.get(conv.id) || 0;

      return sanitizeConversationForViewer(
        {
          ...conv,
          messages: formattedMessages,
          unreadCount: Math.max(rawUnread, myMember?.unreadMarked ? 1 : 0),
        },
        userId,
        privacyCtx
      );
    });

    const sorted = sortConversationsForSidebar(formatted, session.user.id);

    // Mark offline-queued unread messages as DELIVERED without adding DB write latency to response
    let deliveredAcks: Array<{ conversationId: string; messageId: string; senderId: string }> = [];
    if (unreadCountsMap.size > 0) {
      const unreadConvIds = Array.from(unreadCountsMap.keys());
      const lastReadByConv = new Map<string, number>();
      for (const conv of conversations) {
        const myM = conv.members.find((m) => m.userId === userId);
        if (myM?.lastReadAt) {
          lastReadByConv.set(conv.id, new Date(myM.lastReadAt).getTime());
        }
      }
      const candidates = await prisma.message.findMany({
        where: {
          conversationId: { in: unreadConvIds },
          senderId: { not: userId },
          deletedAt: null,
          NOT: [
            { deletedFor: { has: userId } },
            { statuses: { some: { userId, status: { in: ["DELIVERED", "SEEN"] } } } },
          ],
        },
        select: { id: true, conversationId: true, senderId: true, createdAt: true },
        take: 100,
        orderBy: { createdAt: "desc" },
      });

      const undelivered = candidates.filter((m) => {
        const lr = lastReadByConv.get(m.conversationId) ?? 0;
        return new Date(m.createdAt).getTime() > lr;
      });

      if (undelivered.length > 0) {
        deliveredAcks = undelivered.map((m) => ({
          conversationId: m.conversationId,
          messageId: m.id,
          senderId: m.senderId,
        }));
        const idsToPersist = undelivered.map((m) => m.id);
        after(async () => {
          try {
            await prisma.messageStatus.createMany({
              data: idsToPersist.map((messageId) => ({
                messageId,
                userId,
                status: "DELIVERED" as const,
              })),
              skipDuplicates: true,
            });
          } catch (err) {
            console.error("Background delivery persist error:", err);
          }
        });
      }
    }

    return NextResponse.json({
      conversations: sorted,
      deliveredAcks,
      myPrivacy: privacyCtx.myPrivacy,
      blockedUserIds: Array.from(privacyCtx.blockedByMeIds),
    });
  } catch (error: any) {
    console.error("Failed to fetch conversations:", error);
    return NextResponse.json({ error: "Failed to load chats" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  try {
    const body = await req.json();
    const result = createConversationSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({ error: "Invalid data", details: result.error.flatten() }, { status: 400 });
    }

    const { recipientId, isGroup, name, description, memberIds, isPublic, isChannel } = result.data;

    // Handle 1-to-1 conversation
    if (!isGroup) {
      if (!recipientId) {
        return NextResponse.json({ error: "Recipient ID is required for direct chat" }, { status: 400 });
      }

      if (recipientId === userId) {
        return NextResponse.json({ error: "Cannot create chat with yourself" }, { status: 400 });
      }

      // Check if direct conversation already exists
      const existing = await prisma.conversation.findFirst({
        where: {
          isGroup: false,
          AND: [
            { members: { some: { userId } } },
            { members: { some: { userId: recipientId } } },
          ],
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  username: true,
                  email: true,
                  image: true,
                  bio: true,
                  statusMessage: true,
                  role: true,
                  isOnline: true,
                  lastSeen: true,
                  profile: { select: { privacyLastSeen: true } },
                },
              },
            },
          },
          messages: {
            take: 1,
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              conversationId: true,
              senderId: true,
              type: true,
              content: true,
              fileName: true,
              fileSize: true,
              voiceDuration: true,
              isPinned: true,
              isStarred: true,
              isForwarded: true,
              deletedAt: true,
              editedAt: true,
              createdAt: true,
              updatedAt: true,
              replyToId: true,
              sender: {
                select: { id: true, name: true, username: true, email: true, image: true, role: true, isOnline: true, lastSeen: true },
              },
              reactions: true,
            },
          },
        },
      });

      const privacyCtx = await getViewerPrivacyContext(userId);
      if (existing) {
        return NextResponse.json({
          conversation: sanitizeConversationForViewer(existing, userId, privacyCtx),
        });
      }

      const activeBlock = await findBlockBetween(userId, recipientId);
      if (activeBlock) {
        return NextResponse.json(
          { error: "Cannot start a new chat while a block is active" },
          { status: 403 }
        );
      }

      // Create new 1-to-1 conversation
      const newConv = await prisma.conversation.create({
        data: {
          isGroup: false,
          members: {
            create: [
              { userId, role: "MEMBER" },
              { userId: recipientId, role: "MEMBER" },
            ],
          },
        },
        include: {
          members: {
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  username: true,
                  email: true,
                  image: true,
                  bio: true,
                  statusMessage: true,
                  role: true,
                  isOnline: true,
                  lastSeen: true,
                  profile: { select: { privacyLastSeen: true } },
                },
              },
            },
          },
          messages: true,
        },
      });

      return NextResponse.json(
        { conversation: sanitizeConversationForViewer(newConv, userId, privacyCtx) },
        { status: 201 }
      );
    }

    // Handle Group conversation
    if (!name?.trim()) {
      return NextResponse.json({ error: "Group name is required" }, { status: 400 });
    }

    const uniqueMemberIds = Array.from(new Set([userId, ...(memberIds || [])]));

    const newGroup = await prisma.conversation.create({
      data: {
        name: name.trim(),
        description: description?.trim() || null,
        isGroup: true,
        isChannel: isChannel || false,
        isPublic: isPublic || false,
        avatar: `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(name)}`,
        inviteCode: Math.random().toString(36).substring(2, 10).toUpperCase(),
        members: {
          create: uniqueMemberIds.map((mId) => ({
            userId: mId,
            role: mId === userId ? "OWNER" : "MEMBER",
          })),
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                username: true,
                email: true,
                image: true,
                bio: true,
                statusMessage: true,
                role: true,
                isOnline: true,
                lastSeen: true,
                profile: { select: { privacyLastSeen: true } },
              },
            },
          },
        },
        messages: true,
      },
    });

    const privacyCtx = await getViewerPrivacyContext(userId);
    return NextResponse.json(
      { conversation: sanitizeConversationForViewer(newGroup, userId, privacyCtx) },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Conversation creation error:", error);
    return NextResponse.json({ error: "Failed to create conversation" }, { status: 500 });
  }
}

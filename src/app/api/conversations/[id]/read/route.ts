import { NextResponse, after } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getVapidConfig, verifyPushReadToken } from "@/lib/webpush";
import { notifySocketServer } from "@/lib/socketNotify";
import { shouldEmitReadReceipt } from "@/lib/privacy";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id: conversationId } = await context.params;
  const session = await getServerSession(authOptions);
  let userId = session?.user?.id || null;

  if (!userId) {
    const body = (await req.json().catch(() => ({}))) as {
      recipientId?: unknown;
      readToken?: unknown;
    };
    if (typeof body?.recipientId === "string" && typeof body?.readToken === "string") {
      const vapid = await getVapidConfig();
      if (verifyPushReadToken(conversationId, body.recipientId, body.readToken, vapid.privateKey)) {
        userId = body.recipientId;
      }
    }
  }

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const now = new Date();
    // Run member timestamp update, read-receipt privacy check, and unread lookup in parallel
    const [, conversationMeta, readerProfile, unreadMessages] = await Promise.all([
      prisma.conversationMember.update({
        where: {
          conversationId_userId: {
            conversationId,
            userId,
          },
        },
        data: { lastReadAt: now, unreadMarked: false },
      }),
      prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { isGroup: true },
      }),
      prisma.profile.findUnique({
        where: { userId },
        select: { privacyReadReceipts: true },
      }),
      prisma.message.findMany({
        where: {
          conversationId,
          senderId: { not: userId },
          NOT: {
            statuses: {
              some: { userId, status: "SEEN" },
            },
          },
        },
        select: { id: true, senderId: true },
        take: 100,
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const emitReadReceipt = shouldEmitReadReceipt({
      isGroup: Boolean(conversationMeta?.isGroup),
      myReadReceiptsEnabled: readerProfile?.privacyReadReceipts ?? true,
    });

    if (!emitReadReceipt) {
      return NextResponse.json({ success: true, count: 0, readReceiptsSuppressed: true });
    }

    if (unreadMessages.length > 0) {
      const messageIds = unreadMessages.map((msg) => msg.id);
      const memberIds = Array.from(new Set(unreadMessages.map((msg) => msg.senderId)));
      await prisma.$transaction([
        prisma.messageStatus.updateMany({
          where: {
            userId,
            messageId: { in: messageIds },
            status: { not: "SEEN" },
          },
          data: { status: "SEEN" },
        }),
        prisma.messageStatus.createMany({
          data: messageIds.map((messageId) => ({
            messageId,
            userId,
            status: "SEEN" as const,
          })),
          skipDuplicates: true,
        }),
      ]);

      after(async () => {
        await notifySocketServer("/internal/seen", {
          conversationId,
          readerId: userId,
          memberIds,
          messageIds,
        });
      });
    }

    return NextResponse.json({ success: true, count: unreadMessages.length });
  } catch (error: any) {
    console.error("Error marking messages read:", error);
    return NextResponse.json({ error: "Failed to mark as read" }, { status: 500 });
  }
}

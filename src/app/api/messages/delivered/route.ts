import { NextResponse, after } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getVapidConfig, verifyPushAckToken } from "@/lib/webpush";
import { notifySocketServer } from "@/lib/socketNotify";

const deliveredSchema = z.object({
  messageIds: z.array(z.string().min(1).max(64)).min(1).max(100),
  recipientId: z.string().min(1).max(64).optional(),
  ackToken: z.string().min(16).max(200).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = deliveredSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid messageIds payload" }, { status: 400 });
    }

    const uniqueIds = Array.from(new Set(parsed.data.messageIds));
    const session = await getServerSession(authOptions);
    let userId = session?.user?.id || null;

    if (!userId && uniqueIds.length === 1 && parsed.data.recipientId && parsed.data.ackToken) {
      const vapid = await getVapidConfig();
      if (verifyPushAckToken(uniqueIds[0], parsed.data.recipientId, parsed.data.ackToken, vapid.privateKey)) {
        userId = parsed.data.recipientId;
      }
    }

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const deliverable = await prisma.message.findMany({
      where: {
        id: { in: uniqueIds },
        senderId: { not: userId },
        conversation: {
          members: {
            some: { userId },
          },
        },
        NOT: {
          statuses: {
            some: {
              userId,
              status: { in: ["DELIVERED", "SEEN"] },
            },
          },
        },
      },
      select: { id: true, conversationId: true, senderId: true },
    });

    if (deliverable.length === 0) {
      return NextResponse.json({ success: true, count: 0 });
    }

    const targetIds = deliverable.map((m) => m.id);
    await prisma.$transaction([
      prisma.messageStatus.updateMany({
        where: {
          userId,
          messageId: { in: targetIds },
          status: "SENT",
        },
        data: { status: "DELIVERED" },
      }),
      prisma.messageStatus.createMany({
        data: targetIds.map((messageId) => ({
          messageId,
          userId,
          status: "DELIVERED" as const,
        })),
        skipDuplicates: true,
      }),
    ]);

    const deliveredBy = userId;
    const updates = deliverable.map((m) => ({
      conversationId: m.conversationId,
      messageId: m.id,
      senderId: m.senderId,
      deliveredBy,
    }));
    after(async () => {
      await notifySocketServer("/internal/delivered", { updates });
    });

    return NextResponse.json({ success: true, count: targetIds.length });
  } catch (error) {
    console.error("Error marking messages delivered:", error);
    return NextResponse.json({ error: "Failed to mark delivered" }, { status: 500 });
  }
}

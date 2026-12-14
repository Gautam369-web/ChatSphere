import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: conversationId } = await context.params;
  const userId = session.user.id;

  try {
    const now = new Date();
    // Run member timestamp update and unread lookup in parallel, skipping messages already SEEN
    const [, unreadMessages] = await Promise.all([
      prisma.conversationMember.update({
        where: {
          conversationId_userId: {
            conversationId,
            userId,
          },
        },
        data: { lastReadAt: now, unreadMarked: false },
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
        select: { id: true },
        take: 100,
        orderBy: { createdAt: "desc" },
      }),
    ]);

    if (unreadMessages.length > 0) {
      const messageIds = unreadMessages.map((msg) => msg.id);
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
    }

    return NextResponse.json({ success: true, count: unreadMessages.length });
  } catch (error: any) {
    console.error("Error marking messages read:", error);
    return NextResponse.json({ error: "Failed to mark as read" }, { status: 500 });
  }
}

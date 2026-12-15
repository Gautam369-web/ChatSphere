import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getViewerPrivacyContext, sanitizeConversationForViewer } from "@/lib/privacyServer";
import { z } from "zod";

const patchConversationSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  avatar: z.string().nullable().optional(),
  isPublic: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  unreadMarked: z.boolean().optional(),
  mutedUntil: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid mutedUntil timestamp")
    .nullable()
    .optional(),
});

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const conversation = await prisma.conversation.findUnique({
      where: { id },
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
        pinnedMessages: {
          include: {
            message: {
              include: {
                sender: {
                  select: { id: true, name: true, username: true, email: true, image: true, role: true, isOnline: true, lastSeen: true },
                },
                reactions: true,
              },
            },
          },
        },
      },
    });

    if (!conversation) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }

    // Check membership
    const isMember = conversation.members.some((m) => m.userId === session.user.id);
    if (!isMember && !conversation.isPublic) {
      return NextResponse.json({ error: "You are not a member of this chat" }, { status: 403 });
    }

    const privacyCtx = await getViewerPrivacyContext(session.user.id);
    return NextResponse.json({
      conversation: sanitizeConversationForViewer(conversation, session.user.id, privacyCtx),
    });
  } catch (error: any) {
    console.error("Error fetching conversation:", error);
    return NextResponse.json({ error: "Failed to fetch conversation" }, { status: 500 });
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const rawBody = await req.json();
    const parsedResult = patchConversationSchema.safeParse(rawBody);
    if (!parsedResult.success) {
      return NextResponse.json(
        { error: parsedResult.error.issues[0]?.message || "Invalid update payload" },
        { status: 400 }
      );
    }

    const {
      name,
      description,
      avatar,
      isPublic,
      isPinned,
      isArchived,
      unreadMarked,
      mutedUntil,
    } = parsedResult.data;

    const member = await prisma.conversationMember.findUnique({
      where: {
        conversationId_userId: {
          conversationId: id,
          userId: session.user.id,
        },
      },
    });

    if (!member) {
      return NextResponse.json({ error: "Not a member of this conversation" }, { status: 403 });
    }

    let updatedMember = member;
    const hasMemberUpdates =
      isPinned !== undefined ||
      isArchived !== undefined ||
      unreadMarked !== undefined ||
      mutedUntil !== undefined;

    if (hasMemberUpdates) {
      updatedMember = await prisma.conversationMember.update({
        where: { id: member.id },
        data: {
          ...(isPinned !== undefined
            ? { isPinned, pinnedAt: isPinned ? new Date() : null }
            : {}),
          ...(isArchived !== undefined ? { isArchived } : {}),
          ...(mutedUntil !== undefined
            ? { mutedUntil: mutedUntil ? new Date(mutedUntil) : null }
            : {}),
          ...(unreadMarked !== undefined
            ? {
                unreadMarked,
                ...(unreadMarked ? {} : { lastReadAt: new Date() }),
              }
            : {}),
        },
      });
    }

    const hasGroupUpdates =
      name !== undefined ||
      description !== undefined ||
      avatar !== undefined ||
      isPublic !== undefined;

    if (!hasGroupUpdates) {
      return NextResponse.json({ member: updatedMember });
    }

    if (member.role !== "OWNER" && member.role !== "ADMIN") {
      return NextResponse.json({ error: "Only admins can edit group details" }, { status: 403 });
    }

    const updated = await prisma.conversation.update({
      where: { id },
      data: {
        ...(name && { name: name.trim() }),
        ...(description !== undefined && { description: description?.trim() || null }),
        ...(avatar !== undefined && { avatar }),
        ...(isPublic !== undefined && { isPublic }),
      },
    });

    return NextResponse.json({ conversation: updated });
  } catch (error: any) {
    console.error("Error updating conversation:", error);
    return NextResponse.json({ error: "Failed to update conversation" }, { status: 500 });
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;

  try {
    const member = await prisma.conversationMember.findUnique({
      where: {
        conversationId_userId: {
          conversationId: id,
          userId: session.user.id,
        },
      },
    });

    if (!member) {
      return NextResponse.json({ error: "Not a member" }, { status: 404 });
    }

    const conversation = await prisma.conversation.findUnique({
      where: { id },
      select: { isGroup: true },
    });

    // If 1-to-1 direct chat OR group owner, delete conversation entirely
    if (!conversation?.isGroup || member.role === "OWNER") {
      await prisma.conversation.delete({ where: { id } });
      return NextResponse.json({ message: "Conversation deleted" });
    }

    // Otherwise leave the group
    await prisma.conversationMember.delete({
      where: {
        conversationId_userId: {
          conversationId: id,
          userId: session.user.id,
        },
      },
    });

    return NextResponse.json({ message: "Left conversation" });
  } catch (error: any) {
    console.error("Error leaving conversation:", error);
    return NextResponse.json({ error: "Failed to leave conversation" }, { status: 500 });
  }
}

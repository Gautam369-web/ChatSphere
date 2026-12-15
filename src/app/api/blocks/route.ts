import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const blockPayloadSchema = z.object({
  targetUserId: z.string().trim().min(1, "targetUserId is required").max(64),
});

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const blocks = await prisma.block.findMany({
      where: { blockerId: session.user.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        blockedId: true,
        createdAt: true,
        blocked: {
          select: {
            id: true,
            name: true,
            username: true,
            image: true,
            bio: true,
            statusMessage: true,
            connectCode: true,
          },
        },
      },
    });

    return NextResponse.json({
      blocks,
      blockedUserIds: blocks.map((b) => b.blockedId),
    });
  } catch (error) {
    console.error("Failed to fetch blocked contacts:", error);
    return NextResponse.json({ error: "Failed to load blocked contacts" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blockerId = session.user.id;
  try {
    const body = await req.json();
    const parsed = blockPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid block request" }, { status: 400 });
    }

    const { targetUserId } = parsed.data;
    if (targetUserId === blockerId) {
      return NextResponse.json({ error: "Cannot block your own account" }, { status: 400 });
    }

    const targetExists = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true },
    });
    if (!targetExists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const block = await prisma.block.upsert({
      where: {
        blockerId_blockedId: {
          blockerId,
          blockedId: targetUserId,
        },
      },
      update: {},
      create: {
        blockerId,
        blockedId: targetUserId,
      },
      select: {
        id: true,
        blockedId: true,
        createdAt: true,
        blocked: {
          select: {
            id: true,
            name: true,
            username: true,
            image: true,
            bio: true,
            statusMessage: true,
            connectCode: true,
          },
        },
      },
    });

    return NextResponse.json({ success: true, block }, { status: 201 });
  } catch (error) {
    console.error("Failed to block user:", error);
    return NextResponse.json({ error: "Failed to block user" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blockerId = session.user.id;
  try {
    const { searchParams } = new URL(req.url);
    let targetUserId = searchParams.get("targetUserId");

    if (!targetUserId) {
      const body = await req.json().catch(() => ({}));
      const parsed = blockPayloadSchema.safeParse(body);
      if (parsed.success) {
        targetUserId = parsed.data.targetUserId;
      }
    }

    if (!targetUserId) {
      return NextResponse.json({ error: "targetUserId is required" }, { status: 400 });
    }

    await prisma.block.deleteMany({
      where: {
        blockerId,
        blockedId: targetUserId,
      },
    });

    return NextResponse.json({ success: true, unblockedUserId: targetUserId });
  } catch (error) {
    console.error("Failed to unblock user:", error);
    return NextResponse.json({ error: "Failed to unblock user" }, { status: 500 });
  }
}

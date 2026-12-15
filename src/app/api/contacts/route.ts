import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { applyPresenceMaskToUser } from "@/lib/privacy";
import { findBlockBetween, getViewerPrivacyContext } from "@/lib/privacyServer";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  try {
    // 1. Accepted Contacts
    const contacts = await prisma.contact.findMany({
      where: {
        status: "ACCEPTED",
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      include: {
        sender: {
          select: { id: true, name: true, username: true, email: true, image: true, bio: true, statusMessage: true, isOnline: true, lastSeen: true, profile: { select: { privacyLastSeen: true } } },
        },
        receiver: {
          select: { id: true, name: true, username: true, email: true, image: true, bio: true, statusMessage: true, isOnline: true, lastSeen: true, profile: { select: { privacyLastSeen: true } } },
        },
      },
    });

    // 2. Pending Received Requests
    const receivedRequests = await prisma.contact.findMany({
      where: {
        receiverId: userId,
        status: "PENDING",
      },
      include: {
        sender: {
          select: { id: true, name: true, username: true, email: true, image: true, bio: true, statusMessage: true, isOnline: true, lastSeen: true, profile: { select: { privacyLastSeen: true } } },
        },
      },
    });

    // 3. Pending Sent Requests
    const sentRequests = await prisma.contact.findMany({
      where: {
        senderId: userId,
        status: "PENDING",
      },
      include: {
        receiver: {
          select: { id: true, name: true, username: true, email: true, image: true, bio: true, statusMessage: true, isOnline: true, lastSeen: true, profile: { select: { privacyLastSeen: true } } },
        },
      },
    });

    const formattedContacts = contacts.map((c) => {
      const friend = c.senderId === userId ? c.receiver : c.sender;
      return {
        contactId: c.id,
        user: friend,
      };
    });

    const privacyCtx = await getViewerPrivacyContext(userId);
    const maskUser = <T extends { id: string; isOnline: boolean; lastSeen: Date | string | null; profile?: { privacyLastSeen?: string | null } | null }>(u: T) => {
      const { profile, ...pub } = u;
      return applyPresenceMaskToUser(pub, {
        viewerId: userId,
        targetPrivacy: profile?.privacyLastSeen,
        viewerPrivacy: privacyCtx.myPrivacy.privacyLastSeen,
        acceptedContactIds: privacyCtx.acceptedContactIds,
        blockedUserIds: privacyCtx.eitherBlockedIds,
      });
    };

    return NextResponse.json({
      contacts: formattedContacts.map((c) => ({ ...c, user: maskUser(c.user) })),
      receivedRequests: receivedRequests.map((r) => ({ ...r, sender: maskUser(r.sender) })),
      sentRequests: sentRequests.map((r) => ({ ...r, receiver: maskUser(r.receiver) })),
    });
  } catch (error: any) {
    console.error("Error fetching contacts:", error);
    return NextResponse.json({ error: "Failed to load contacts" }, { status: 500 });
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
    const { targetUsername, targetUserId } = body;

    let target = null;
    if (targetUserId) {
      target = await prisma.user.findUnique({ where: { id: targetUserId } });
    } else if (targetUsername) {
      target = await prisma.user.findUnique({ where: { username: targetUsername.toLowerCase().trim() } });
    }

    if (!target) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (target.id === userId) {
      return NextResponse.json({ error: "Cannot add yourself as a contact" }, { status: 400 });
    }

    const activeBlock = await findBlockBetween(userId, target.id);
    if (activeBlock) {
      return NextResponse.json(
        { error: "Cannot send contact request while a block is active" },
        { status: 403 }
      );
    }

    // Check existing relationship
    const existing = await prisma.contact.findFirst({
      where: {
        OR: [
          { senderId: userId, receiverId: target.id },
          { senderId: target.id, receiverId: userId },
        ],
      },
    });

    if (existing) {
      if (existing.status === "ACCEPTED") {
        return NextResponse.json({ message: "You are already connected with this user" });
      }
      return NextResponse.json({ message: "A request is already pending between you" });
    }

    const newRequest = await prisma.contact.create({
      data: {
        senderId: userId,
        receiverId: target.id,
        status: "PENDING",
      },
      include: {
        receiver: {
          select: { id: true, name: true, username: true, image: true },
        },
      },
    });

    return NextResponse.json({ message: "Friend request sent!", request: newRequest }, { status: 201 });
  } catch (error: any) {
    console.error("Error sending contact request:", error);
    return NextResponse.json({ error: "Failed to send request" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getIncognitoExpiresAt, normalizeIncognitoRoomId } from "@/lib/incognito";
import { maybePurgeExpiredIncognitoData, purgeExpiredIncognitoData } from "@/lib/incognitoServer";

export async function GET() {
  try {
    const purged = await purgeExpiredIncognitoData(prisma);
    return NextResponse.json({ ok: true, purged });
  } catch (error) {
    console.error("Incognito cleanup error:", error);
    return NextResponse.json({ error: "Failed to clean incognito history" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const roomId = normalizeIncognitoRoomId(body?.roomId);
    if (!roomId) {
      return NextResponse.json({ error: "Invalid Room ID" }, { status: 400 });
    }

    const adminId = String(body?.adminId || "guest").trim().slice(0, 64) || "guest";
    const adminName = String(body?.adminName || "Admin").trim().slice(0, 40) || "Admin";
    const now = new Date();
    const requestedExpiresAt =
      typeof body?.expiresAt === "string" || typeof body?.expiresAt === "number"
        ? new Date(body.expiresAt)
        : null;
    const maxExpiresAt = getIncognitoExpiresAt(now.getTime());
    const expiresAt =
      requestedExpiresAt &&
      Number.isFinite(requestedExpiresAt.getTime()) &&
      requestedExpiresAt.getTime() > now.getTime() &&
      requestedExpiresAt.getTime() <= maxExpiresAt.getTime()
        ? requestedExpiresAt
        : maxExpiresAt;

    // Remove any already-expired record for this roomId cleanly before registering
    await prisma.incognitoRoom.deleteMany({
      where: {
        roomId,
        expiresAt: { lte: now },
      },
    });

    const record = await prisma.incognitoRoom.upsert({
      where: { roomId },
      update: {},
      create: {
        roomId,
        adminId,
        adminName,
        expiresAt,
      },
    });

    await maybePurgeExpiredIncognitoData(prisma).catch(() => null);

    return NextResponse.json({
      ok: true,
      roomId: record.roomId,
      expiresAt: record.expiresAt.toISOString(),
    });
  } catch (error) {
    console.error("Incognito room track error:", error);
    return NextResponse.json({ error: "Failed to register incognito room" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const roomId = normalizeIncognitoRoomId(searchParams.get("roomId") || "");

    let deletedRoomCount = 0;
    if (roomId) {
      const res = await prisma.incognitoRoom.deleteMany({
        where: { roomId },
      });
      deletedRoomCount = res.count;
    }

    const purged = await purgeExpiredIncognitoData(prisma);
    return NextResponse.json({
      ok: true,
      deletedRoomCount,
      purged,
    });
  } catch (error) {
    console.error("Incognito room delete error:", error);
    return NextResponse.json({ error: "Failed to delete incognito data" }, { status: 500 });
  }
}

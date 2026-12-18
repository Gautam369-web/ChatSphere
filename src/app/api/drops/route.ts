import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { findBlockBetween } from "@/lib/privacyServer";
import { limited } from "@/lib/authLimits";
import { z } from "zod";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("note"), text: z.string().trim().min(1).max(2000), minutes: z.union([z.literal(1), z.literal(60), z.literal(1440)]) }),
  z.object({ kind: z.literal("photo"), image: z.string().max(1400000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/) }),
  z.object({ kind: z.literal("open"), id: z.string().min(1) }),
  z.object({ kind: z.literal("location"), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  z.object({ kind: z.literal("stop") }),
]);

async function access(req: Request) {
  const { dbUser } = await getValidatedSessionUser();
  const conversationId = new URL(req.url).searchParams.get("chat");
  if (!dbUser || !conversationId) return null;
  const chat = await prisma.conversation.findFirst({
    where: { id: conversationId, isGroup: false, isChannel: false, expiresAt: null, members: { some: { userId: dbUser.id } } },
    select: { members: { select: { userId: true } } },
  });
  const peer = chat?.members.find(m => m.userId !== dbUser.id)?.userId;
  if (!peer || chat?.members.length !== 2 || await findBlockBetween(dbUser.id, peer)) return null;
  return { conversationId, senderId: dbUser.id, recipientId: peer };
}
const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const pair = await access(req);
  if (!pair) return new Response(null, { status: 403 });
  const { conversationId, senderId, recipientId } = pair;
  const where = { conversationId, expiresAt: { gt: new Date() },
    OR: [{ senderId, recipientId }, { senderId: recipientId, recipientId: senderId }] };
  const select = { id: true, senderId: true, kind: true, createdAt: true, expiresAt: true };
  const [photos, messages] = await Promise.all([
    prisma.chatDrop.findMany({ where: { ...where, kind: "photo" }, select, orderBy: { createdAt: "desc" }, take: 30 }),
    prisma.chatDrop.findMany({ where: { ...where, kind: { in: ["note", "location"] } }, select: { ...select, body: true }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return Response.json([...photos, ...messages].sort((a,b) => +b.createdAt - +a.createdAt)
    .map(row => ({ ...row, mine: row.senderId === senderId })), { headers });
}

export async function POST(req: Request) {
  const pair = await access(req);
  if (!pair) return new Response(null, { status: 403 });
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const data = result.data;
  const { senderId, conversationId, recipientId } = pair;
  if (data.kind === "open") {
    try {
      // A single conditional DELETE returns the photo to only one request.
      const photo = await prisma.chatDrop.delete({
        where: { id: data.id, conversationId, kind: "photo", senderId: recipientId, recipientId: senderId, expiresAt: { gt: new Date() } },
        select: { body: true },
      });
      return Response.json(photo, { headers });
    } catch (error) {
      if ((error as {code?: string}).code !== "P2025") throw error;
      return new Response(null, { status: 410 });
    }
  }
  if (data.kind === "stop") {
    await prisma.chatDrop.deleteMany({ where: { ...pair, kind: "location" } });
    return new Response(null, { status: 204 });
  }
  if (limited("drop-"+data.kind, senderId, data.kind === "photo" ? 5 : 30)) return new Response(null, { status: 429 });
  const body = data.kind === "note" ? data.text : data.kind === "photo" ? data.image : [data.lat.toFixed(5), data.lng.toFixed(5)].join(",");
  const seconds = data.kind === "note" ? data.minutes * 60 : data.kind === "photo" ? 86400 : 30;
  await prisma.$transaction(async tx => {
    await tx.chatDrop.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    if (data.kind === "location") await tx.chatDrop.deleteMany({ where: { ...pair, kind: "location" } });
    await tx.chatDrop.create({ data: { ...pair, kind: data.kind, body, expiresAt: new Date(Date.now() + seconds * 1000) } });
  });
  return new Response(null, { status: 201 });
}

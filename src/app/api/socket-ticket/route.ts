import jwt from "jsonwebtoken";
import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const secret = process.env.SOCKET_INTERNAL_SECRET;
  if (!secret) return new Response(null, { status: 503 });
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const memberships = await prisma.conversationMember.findMany({
    where: { userId: dbUser.id }, select: { conversationId: true },
  });
  const token = jwt.sign({
    username: dbUser.username || dbUser.name,
    rooms: memberships.map(m => m.conversationId),
  }, secret, { subject: dbUser.id, audience: "chat-socket", expiresIn: "60s" });
  return Response.json({ token }, { headers: { "Cache-Control": "private, no-store" } });
}

import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseCallLogContent } from "@/lib/utils";

export async function GET(req: Request) {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const cursor = new URL(req.url).searchParams.get("cursor");
  const rows = await prisma.message.findMany({
    where: {
      type: "CALL", deletedAt: null, NOT: { deletedFor: { has: dbUser.id } },
      conversation: {
        members: { some: { userId: dbUser.id } },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
    },
    select: { id: true, senderId: true, conversationId: true, createdAt: true, content: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    take: 51,
  });
  const calls = rows.slice(0, 50).map(({ content, senderId, ...row }) => ({
    ...row, outgoing: senderId === dbUser.id, ...parseCallLogContent(content),
  }));
  return Response.json({ calls, next: rows.length > 50 ? calls[49].id : null },
    { headers: { "Cache-Control": "private, no-store" } });
}

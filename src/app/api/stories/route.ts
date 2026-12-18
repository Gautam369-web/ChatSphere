import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limited } from "@/lib/authLimits";
import { z } from "zod";

export async function GET() {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const id = dbUser.id;
  const stories = await prisma.story.findMany({
    where: {
      expiresAt: { gt: new Date() },
      OR: [
        { authorId: id },
        { author: {
          blockedUsers: { none: { blockedId: id } },
          blockedBy: { none: { blockerId: id } },
          OR: [
            { sentFriendRequests: { some: { receiverId: id, status: "ACCEPTED" } } },
            { receivedFriendRequests: { some: { senderId: id, status: "ACCEPTED" } } },
          ],
        } },
      ],
    },
    select: { id: true, text: true, expiresAt: true, authorId: true, author: { select: { name: true, username: true } } },
    orderBy: { createdAt: "desc" }, take: 100,
  });
  return Response.json(stories.map(({authorId, ...story}) => ({ ...story, mine: authorId === id })),
    { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const data = z.object({ text: z.string().trim().min(1).max(500) }).safeParse(await req.json().catch(() => null));
  if (!data.success) return new Response(null, { status: 400 });
  if (limited("story", dbUser.id, 5)) return new Response(null, { status: 429 });
  await prisma.$transaction([
    prisma.story.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
    prisma.story.create({ data: { text: data.data.text, authorId: dbUser.id, expiresAt: new Date(Date.now() + 86400000) } }),
  ]);
  return new Response(null, { status: 201 });
}

export async function DELETE(req: Request) {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return new Response(null, { status: 400 });
  await prisma.story.deleteMany({ where: { id, authorId: dbUser.id } });
  return new Response(null, { status: 204 });
}

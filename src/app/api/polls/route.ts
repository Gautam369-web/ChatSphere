import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { limited } from "@/lib/authLimits";

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), conversationId: z.string().min(1),
    question: z.string().trim().min(1).max(160),
    options: z.array(z.string().trim().min(1).max(80)).min(2).max(6)
      .refine(values => new Set(values.map(v => v.toLowerCase())).size === values.length) }),
  z.object({ action: z.literal("vote"), id: z.string(), choice: z.number().int().min(0).max(5) }),
  z.object({ action: z.literal("close"), id: z.string() }),
]);

function accessible(userId: string) {
  return {
    isGroup: true, isChannel: false, expiresAt: null,
    members: { some: { userId } },
  };
}

export async function GET() {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const polls = await prisma.poll.findMany({
    where: { conversation: accessible(dbUser.id) },
    select: { id: true, conversationId: true, question: true, options: true, closed: true,
      authorId: true, votes: { select: { userId: true, choice: true } } },
    take: 100, orderBy: { createdAt: "desc" },
  });
  return Response.json(polls.map(({ votes, authorId, ...poll }) => ({
    ...poll, mine: authorId === dbUser.id, choice: votes.find(v => v.userId === dbUser.id)?.choice,
    totals: poll.options.map((_, index) => votes.filter(v => v.choice === index).length),
  })), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const { dbUser } = await getValidatedSessionUser();
  if (!dbUser) return new Response(null, { status: 401 });
  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const data = parsed.data;
  const userId = dbUser.id;
  const status = await prisma.$transaction(async tx => {
    if (data.action === "create") {
      if (limited("poll", userId, 5)) return 429;
      const { conversationId, question, options } = data;
      if (!await tx.conversation.findFirst({ where: { id: conversationId, ...accessible(userId) } })) return 403;
      await tx.poll.create({ data: { conversationId, authorId: userId, question, options } });
      return 201;
    }
    const poll = await tx.poll.findFirst({
      where: { id: data.id, closed: false, conversation: accessible(userId) },
    });
    if (!poll) return 404;
    if (data.action === "close") {
      if (poll.authorId !== userId) return 403;
      await tx.poll.update({ where: { id: poll.id }, data: { closed: true } });
    } else {
      if (data.choice >= poll.options.length) return 400;
      const pollId = poll.id;
      await tx.pollVote.upsert({
        where: { pollId_userId: { pollId, userId } },
        create: { pollId, userId, choice: data.choice }, update: { choice: data.choice },
      });
    }
    return 204;
  }, { isolationLevel: "Serializable" });
  return new Response(null, { status });
}

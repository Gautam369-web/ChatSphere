import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { getVapidConfig, verifyPushCallToken } from "@/lib/webpush";
import { notifySocketServer } from "@/lib/socketNotify";

const signalActionSchema = z.object({
  action: z.enum(["decline"]),
  callId: z.string().min(4).max(120),
  callerId: z.string().min(1).max(64),
  recipientId: z.string().min(1).max(64),
  conversationId: z.string().max(64).optional(),
  callToken: z.string().min(16).max(200).optional(),
});

export async function POST(req: Request) {
  try {
    const raw = await req.json();
    const parsed = signalActionSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid call action payload" }, { status: 400 });
    }

    const data = parsed.data;
    const session = await getServerSession(authOptions);
    let authorized = Boolean(session?.user?.id && session.user.id === data.recipientId);

    if (!authorized && data.callToken) {
      const vapid = await getVapidConfig();
      authorized = verifyPushCallToken(
        data.callId,
        data.callerId,
        data.recipientId,
        data.callToken,
        vapid.privateKey
      );
    }

    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    await notifySocketServer("/internal/call-action", {
      action: "reject",
      callId: data.callId,
      callerId: data.callerId,
      recipientId: data.recipientId,
      conversationId: data.conversationId || "",
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Call signal action error:", error);
    return NextResponse.json({ error: "Failed to process call action" }, { status: 500 });
  }
}

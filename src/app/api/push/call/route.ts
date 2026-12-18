import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sendCallPushToUser } from "@/lib/webpush";

const callPushSchema = z.object({
  event: z.enum(["incoming_call", "call_ended"]),
  reason: z.enum(["missed", "answered_elsewhere", "declined", "cancelled"]).optional(),
  callId: z.string().min(4).max(120),
  callerId: z.string().min(1).max(64),
  callerName: z.string().max(120).nullable().optional(),
  callerUsername: z.string().max(80).nullable().optional(),
  callerImage: z.string().max(1024).nullable().optional(),
  recipientId: z.string().min(1).max(64),
  conversationId: z.string().min(1).max(64),
  callType: z.enum(["audio", "video"]),
});

function verifyInternalSecret(provided: string | null): boolean {
  const expected = process.env.SOCKET_INTERNAL_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!verifyInternalSecret(req.headers.get("x-socket-secret"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const raw = await req.json();
    const parsed = callPushSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid call push payload" }, { status: 400 });
    }

    const result = await sendCallPushToUser(parsed.data);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("Call push dispatch error:", error);
    return NextResponse.json({ error: "Failed to dispatch call push" }, { status: 500 });
  }
}

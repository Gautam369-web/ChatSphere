import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendTestPushToUser } from "@/lib/webpush";
import { isFcmConfigured, isFcmEndpoint } from "@/lib/fcm";

const endpointSchema = z
  .string()
  .min(10)
  .max(2000)
  .refine((val) => isFcmEndpoint(val) || /^https?:\/\/.+/i.test(val), "Invalid push endpoint");

const subscribeSchema = z.object({
  endpoint: endpointSchema,
  previousEndpoint: endpointSchema.optional(),
  keys: z.object({
    p256dh: z.string().min(6).max(500),
    auth: z.string().min(4).max(200),
  }),
});

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: session.user.id },
      select: { endpoint: true },
    });
    const fcmCount = subs.filter((s) => isFcmEndpoint(s.endpoint)).length;
    return NextResponse.json({
      serverFcmConfigured: isFcmConfigured(),
      fcmCount,
      webPushCount: subs.length - fcmCount,
    });
  } catch (err) {
    console.error("Failed to inspect push diagnostics:", err);
    return NextResponse.json({ error: "Failed to inspect push diagnostics" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });
    }

    const { endpoint, previousEndpoint, keys } = parsed.data;
    const userAgent = req.headers.get("user-agent")?.slice(0, 200) || null;

    if (previousEndpoint && previousEndpoint !== endpoint) {
      await prisma.pushSubscription.deleteMany({
        where: { endpoint: previousEndpoint, userId: session.user.id },
      });
    }

    await prisma.pushSubscription.upsert({
      where: { endpoint },
      update: {
        userId: session.user.id,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
      create: {
        userId: session.user.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        userAgent,
      },
    });

    return NextResponse.json({ subscribed: true });
  } catch (err) {
    console.error("Failed to save push subscription:", err);
    return NextResponse.json({ error: "Failed to save subscription" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
    if (!endpoint) {
      return NextResponse.json({ error: "Endpoint required" }, { status: 400 });
    }

    await prisma.pushSubscription.deleteMany({
      where: { endpoint, userId: session.user.id },
    });

    return NextResponse.json({ unsubscribed: true });
  } catch (err) {
    console.error("Failed to delete push subscription:", err);
    return NextResponse.json({ error: "Failed to unsubscribe" }, { status: 500 });
  }
}

export async function PUT() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await sendTestPushToUser(session.user.id);
    if (result.noSubscription) {
      return NextResponse.json(
        { error: "No push subscription registered for this device yet." },
        { status: 400 }
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("Test push error:", err);
    return NextResponse.json({ error: "Failed to send test push" }, { status: 500 });
  }
}

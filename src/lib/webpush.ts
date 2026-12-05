import { generateVAPIDKeys, sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/prisma";
import { formatPushPreview } from "@/lib/utils";

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapid: VapidConfig | null = null;

export async function getVapidConfig(): Promise<VapidConfig> {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
      subject: process.env.VAPID_SUBJECT || "mailto:notifications@chatsphere.app",
    };
  }

  if (cachedVapid) return cachedVapid;

  const existing = await prisma.pushConfig.findUnique({ where: { id: "default" } });
  if (existing) {
    cachedVapid = {
      publicKey: existing.publicKey,
      privateKey: existing.privateKey,
      subject: existing.subject,
    };
    return cachedVapid;
  }

  const keys = generateVAPIDKeys();
  const saved = await prisma.pushConfig.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      subject: process.env.VAPID_SUBJECT || "mailto:notifications@chatsphere.app",
    },
  });

  cachedVapid = {
    publicKey: saved.publicKey,
    privateKey: saved.privateKey,
    subject: saved.subject,
  };
  return cachedVapid;
}

export async function sendPushToConversationRecipients(params: {
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string | null;
  messageType: string;
  content?: string | null;
  fileName?: string | null;
  messageId: string;
}) {
  const [conversation, members, vapid] = await Promise.all([
    prisma.conversation.findUnique({
      where: { id: params.conversationId },
      select: { isGroup: true, name: true },
    }),
    prisma.conversationMember.findMany({
      where: {
        conversationId: params.conversationId,
        userId: { not: params.senderId },
      },
      select: {
        user: {
          select: {
            id: true,
            profile: { select: { notificationsEnabled: true } },
            pushSubscriptions: {
              select: { id: true, endpoint: true, p256dh: true, auth: true },
            },
          },
        },
      },
    }),
    getVapidConfig(),
  ]);

  const subscriptions = members
    .filter((m) => m.user.profile?.notificationsEnabled !== false)
    .flatMap((m) => m.user.pushSubscriptions);

  if (subscriptions.length === 0) return;

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  const title =
    conversation?.isGroup && conversation.name
      ? `${params.senderName} • ${conversation.name}`
      : params.senderName;

  const payload = JSON.stringify({
    title,
    body: formatPushPreview(params.messageType, params.content, params.fileName),
    icon: params.senderAvatar || "/icons/icon-192x192.png",
    badge: "/icons/icon-192x192.png",
    tag: `conv-${params.conversationId}`,
    url: `/chat?c=${encodeURIComponent(params.conversationId)}`,
    conversationId: params.conversationId,
    messageId: params.messageId,
    timestamp: Date.now(),
  });

  const staleIds: string[] = [];

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 86400, urgency: "high" }
        );
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          staleIds.push(sub.id);
        }
      }
    })
  );

  if (staleIds.length > 0) {
    await prisma.pushSubscription.deleteMany({
      where: { id: { in: staleIds } },
    });
  }
}

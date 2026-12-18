import { generateVAPIDKeys, sendNotification, setVapidDetails } from "web-push";
import { prisma } from "@/lib/prisma";
import { formatPushPreview, isMutedUntilActive } from "@/lib/utils";
import { signPushAckToken, signPushReadToken, signPushReplyToken, signPushCallToken } from "@/lib/pushAck";
import { extractFcmToken, isFcmEndpoint, sendFcmDataMessage } from "@/lib/fcm";

export {
  signPushAckToken,
  verifyPushAckToken,
  signPushReadToken,
  verifyPushReadToken,
  signPushReplyToken,
  verifyPushReplyToken,
  signPushCallToken,
  verifyPushCallToken,
} from "@/lib/pushAck";

interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

interface StoredSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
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

async function dispatchPushToSubscriptions(
  subscriptions: StoredSubscription[],
  payloadObj: Record<string, unknown>,
  vapid: VapidConfig,
  options?: { ttlSeconds?: number; collapseKey?: string }
): Promise<{ sent: number; failed: number }> {
  if (subscriptions.length === 0) return { sent: 0, failed: 0 };

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const payload = JSON.stringify(payloadObj);
  const staleIds: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      if (isFcmEndpoint(sub.endpoint)) {
        const fcmToken = extractFcmToken(sub.endpoint);
        if (!fcmToken) {
          staleIds.push(sub.id);
          return;
        }
        try {
          const res = await sendFcmDataMessage(fcmToken, payloadObj, options);
          if (res.ok) {
            sent += 1;
          } else {
            failed += 1;
            if (res.removeToken) staleIds.push(sub.id);
            else if (res.error) console.warn("FCM delivery warning:", res.error);
          }
        } catch (err: any) {
          failed += 1;
          console.error("FCM delivery error:", err?.message || err);
        }
        return;
      }

      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: options?.ttlSeconds ?? 86400, urgency: "high" }
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          staleIds.push(sub.id);
        } else {
          console.error("Web Push delivery failed:", err?.statusCode, err?.body || err?.message);
        }
      }
    })
  );

  if (staleIds.length > 0) {
    await prisma.pushSubscription.deleteMany({
      where: { id: { in: staleIds } },
    });
  }

  return { sent, failed };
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
  const [conversation, blocks] = await Promise.all([
    prisma.conversation.findUnique({
      where: { id: params.conversationId },
      select: {
        isGroup: true,
        name: true,
        members: {
          where: { userId: { not: params.senderId } },
          select: {
            mutedUntil: true,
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
        },
      },
    }),
    prisma.block.findMany({
      where: {
        OR: [{ blockerId: params.senderId }, { blockedId: params.senderId }],
      },
      select: { blockerId: true, blockedId: true },
    }),
  ]);

  if (!conversation) return { sent: 0, failed: 0 };

  const blockedUserIds = new Set(
    blocks.map((b) => (b.blockerId === params.senderId ? b.blockedId : b.blockerId))
  );

  const seenEndpoints = new Set<string>();
  const recipientBuckets: Array<{ recipientId: string; subscriptions: StoredSubscription[] }> = [];
  for (const member of conversation.members) {
    if (blockedUserIds.has(member.user.id)) continue;
    if (member.user.profile?.notificationsEnabled === false) continue;
    if (isMutedUntilActive(member.mutedUntil)) continue;
    const subs: StoredSubscription[] = [];
    for (const sub of member.user.pushSubscriptions) {
      if (seenEndpoints.has(sub.endpoint)) continue;
      seenEndpoints.add(sub.endpoint);
      subs.push(sub);
    }
    if (subs.length > 0) {
      recipientBuckets.push({ recipientId: member.user.id, subscriptions: subs });
    }
  }
  if (recipientBuckets.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const vapid = await getVapidConfig();
  const isGroup = Boolean(conversation.isGroup && conversation.name);
  const preview = formatPushPreview(params.messageType, params.content, params.fileName);
  const baseTitle = isGroup ? conversation.name! : params.senderName;
  const lineText = isGroup ? `${params.senderName}: ${preview}` : preview;
  const title = isGroup ? `${params.senderName} • ${conversation!.name}` : params.senderName;
  const basePayload = {
    title,
    baseTitle,
    lineText,
    body: preview,
    icon: params.senderAvatar || "/icons/icon-192x192.png",
    badge: "/icons/badge-96x96.png",
    tag: `conv-${params.conversationId}`,
    url: `/chat?c=${encodeURIComponent(params.conversationId)}`,
    conversationId: params.conversationId,
    messageId: params.messageId,
    timestamp: Date.now(),
  };

  const baseOrigin =
    process.env.NEXTAUTH_URL && !process.env.NEXTAUTH_URL.includes("localhost")
      ? process.env.NEXTAUTH_URL.replace(/\/$/, "")
      : "https://dosox.vercel.app";

  const results = await Promise.all(
    recipientBuckets.map((bucket) =>
      dispatchPushToSubscriptions(
        bucket.subscriptions,
        {
          ...basePayload,
          baseOrigin,
          recipientId: bucket.recipientId,
          ackToken: signPushAckToken(params.messageId, bucket.recipientId, vapid.privateKey),
          readToken: signPushReadToken(params.conversationId, bucket.recipientId, vapid.privateKey),
          replyToken: signPushReplyToken(params.conversationId, bucket.recipientId, vapid.privateKey),
        },
        vapid
      )
    )
  );

  return results.reduce(
    (acc, r) => ({ sent: acc.sent + r.sent, failed: acc.failed + r.failed }),
    { sent: 0, failed: 0 }
  );
}

export async function sendTestPushToUser(userId: string) {
  const [subscriptions, vapid] = await Promise.all([
    prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    }),
    getVapidConfig(),
  ]);

  if (subscriptions.length === 0) {
    return { sent: 0, failed: 0, noSubscription: true };
  }

  const res = await dispatchPushToSubscriptions(
    subscriptions,
    {
      title: "ChatSphere Alerts Active",
      body: "You received a ChatSphere test push.",
      icon: "/icons/icon-192x192.png",
      badge: "/icons/badge-96x96.png",
      tag: `test-${Date.now()}`,
      url: "/chat",
      timestamp: Date.now(),
    },
    vapid
  );

  return { ...res, noSubscription: false };
}

export async function sendCallPushToUser(params: {
  event: "incoming_call" | "call_ended";
  reason?: "missed" | "answered_elsewhere" | "declined" | "cancelled";
  callId: string;
  callerId: string;
  callerName?: string | null;
  callerUsername?: string | null;
  callerImage?: string | null;
  recipientId: string;
  conversationId: string;
  callType: "audio" | "video";
}): Promise<{ sent: number; failed: number; blockedOrMuted?: boolean }> {
  const [membershipCount, blockRecord, callerUser, recipientUser] = await Promise.all([
    prisma.conversationMember.count({
      where: {
        conversationId: params.conversationId,
        userId: { in: [params.callerId, params.recipientId] },
      },
    }),
    prisma.block.findFirst({
      where: {
        OR: [
          { blockerId: params.recipientId, blockedId: params.callerId },
          { blockerId: params.callerId, blockedId: params.recipientId },
        ],
      },
      select: { id: true },
    }),
    prisma.user.findUnique({
      where: { id: params.callerId },
      select: { name: true, username: true, image: true },
    }),
    prisma.user.findUnique({
      where: { id: params.recipientId },
      select: {
        id: true,
        profile: { select: { notificationsEnabled: true } },
        pushSubscriptions: {
          select: { id: true, endpoint: true, p256dh: true, auth: true },
        },
      },
    }),
  ]);

  if (membershipCount < 2 || blockRecord || !recipientUser) {
    return { sent: 0, failed: 0, blockedOrMuted: true };
  }

  if (recipientUser.profile?.notificationsEnabled === false) {
    return { sent: 0, failed: 0, blockedOrMuted: true };
  }

  const seenEndpoints = new Set<string>();
  const subs = recipientUser.pushSubscriptions.filter((sub) => {
    if (seenEndpoints.has(sub.endpoint)) return false;
    seenEndpoints.add(sub.endpoint);
    return true;
  });
  if (subs.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const vapid = await getVapidConfig();
  const resolvedName =
    (callerUser?.name || params.callerName || callerUser?.username || params.callerUsername || "Contact").trim() ||
    "Contact";
  const resolvedUsername = (callerUser?.username || params.callerUsername || "").trim();
  const resolvedImage = callerUser?.image || params.callerImage || "";
  const isVideo = params.callType === "video";
  const baseOrigin =
    process.env.NEXTAUTH_URL && !process.env.NEXTAUTH_URL.includes("localhost")
      ? process.env.NEXTAUTH_URL.replace(/\/$/, "")
      : "https://dosox.vercel.app";

  const callToken = signPushCallToken(
    params.callId,
    params.callerId,
    params.recipientId,
    vapid.privateKey
  );

  const openParams = new URLSearchParams({
    c: params.conversationId,
    callId: params.callId,
    callerId: params.callerId,
    callerName: resolvedName,
    callType: params.callType,
    callAction: "open",
  });
  if (resolvedUsername) openParams.set("callerUsername", resolvedUsername);
  if (resolvedImage && !resolvedImage.startsWith("data:")) {
    openParams.set("callerImage", resolvedImage);
  }

  const title =
    params.event === "incoming_call"
      ? `${resolvedName} · Incoming ${isVideo ? "video" : "voice"} call`
      : `Missed ${isVideo ? "video" : "voice"} call`;
  const body =
    params.event === "incoming_call"
      ? isVideo
        ? "Tap to answer video call"
        : "Tap to answer voice call"
      : `${resolvedName} called you`;

  return dispatchPushToSubscriptions(
    subs,
    {
      type: params.event,
      reason: params.reason || (params.event === "call_ended" ? "missed" : "ringing"),
      callId: params.callId,
      callerId: params.callerId,
      callerName: resolvedName,
      callerUsername: resolvedUsername,
      callerImage: resolvedImage && !resolvedImage.startsWith("data:") ? resolvedImage : "",
      recipientId: params.recipientId,
      conversationId: params.conversationId,
      callType: params.callType,
      title,
      baseTitle: resolvedName,
      body,
      lineText: body,
      icon: resolvedImage || "/icons/icon-192x192.png",
      badge: "/icons/badge-96x96.png",
      tag: `call-${params.callId}`,
      url: `/chat?${openParams.toString()}`,
      callToken,
      baseOrigin,
      timestamp: Date.now(),
    },
    vapid,
    {
      ttlSeconds: 60,
      collapseKey: `call-${params.callId}`,
    }
  );
}

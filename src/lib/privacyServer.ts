import { prisma } from "@/lib/prisma";
import {
  applyPresenceMaskToUser,
  capStatusForReadReceiptPrivacy,
  DEFAULT_PRIVACY_PREFERENCES,
  normalizeLastSeenPrivacy,
  type PrivacyPreferences,
} from "@/lib/privacy";

export interface ViewerPrivacyContext {
  myPrivacy: PrivacyPreferences;
  acceptedContactIds: Set<string>;
  blockedByMeIds: Set<string>;
  eitherBlockedIds: Set<string>;
}

/** Loads viewer privacy settings, accepted contacts, and active blocks in one parallel batch. */
export async function getViewerPrivacyContext(userId: string): Promise<ViewerPrivacyContext> {
  const [profile, contacts, blocks] = await Promise.all([
    prisma.profile.findUnique({
      where: { userId },
      select: {
        notificationsEnabled: true,
        soundEnabled: true,
        privacyLastSeen: true,
        privacyReadReceipts: true,
      },
    }),
    prisma.contact.findMany({
      where: {
        status: "ACCEPTED",
        OR: [{ senderId: userId }, { receiverId: userId }],
      },
      select: { senderId: true, receiverId: true },
    }),
    prisma.block.findMany({
      where: {
        OR: [{ blockerId: userId }, { blockedId: userId }],
      },
      select: { blockerId: true, blockedId: true },
    }),
  ]);

  const acceptedContactIds = new Set<string>();
  for (const c of contacts) {
    acceptedContactIds.add(c.senderId === userId ? c.receiverId : c.senderId);
  }

  const blockedByMeIds = new Set<string>();
  const eitherBlockedIds = new Set<string>();
  for (const b of blocks) {
    if (b.blockerId === userId) {
      blockedByMeIds.add(b.blockedId);
      eitherBlockedIds.add(b.blockedId);
    } else {
      eitherBlockedIds.add(b.blockerId);
    }
  }

  return {
    myPrivacy: profile
      ? {
          notificationsEnabled: profile.notificationsEnabled,
          soundEnabled: profile.soundEnabled,
          privacyLastSeen: normalizeLastSeenPrivacy(profile.privacyLastSeen),
          privacyReadReceipts: profile.privacyReadReceipts,
        }
      : { ...DEFAULT_PRIVACY_PREFERENCES },
    acceptedContactIds,
    blockedByMeIds,
    eitherBlockedIds,
  };
}

/** Applies Last Seen privacy masking and symmetric 1-on-1 read-receipt status caps cleanly. */
export function sanitizeConversationForViewer<
  T extends {
    isGroup: boolean;
    members: Array<{
      user: {
        id: string;
        isOnline: boolean;
        lastSeen: Date | string | null;
        profile?: { privacyLastSeen?: string | null } | null;
      };
    }>;
    messages?: Array<{
      id: string;
      status?: string;
    }>;
  }
>(conversation: T, viewerId: string, ctx: ViewerPrivacyContext) {
  const sanitizedMembers = conversation.members.map((member) => {
    const { profile, ...publicUser } = member.user;
    const maskedUser = applyPresenceMaskToUser(publicUser, {
      viewerId,
      targetPrivacy: profile?.privacyLastSeen,
      viewerPrivacy: ctx.myPrivacy.privacyLastSeen,
      acceptedContactIds: ctx.acceptedContactIds,
      blockedUserIds: ctx.eitherBlockedIds,
    });
    return {
      ...member,
      user: maskedUser,
    };
  });

  const sanitizedMessages = Array.isArray(conversation.messages)
    ? conversation.messages.map((msg) =>
        msg && typeof msg.status === "string"
          ? {
              ...msg,
              status: capStatusForReadReceiptPrivacy(msg.status, {
                isGroup: conversation.isGroup,
                myReadReceiptsEnabled: ctx.myPrivacy.privacyReadReceipts,
              }),
            }
          : msg
      )
    : conversation.messages;

  return {
    ...conversation,
    members: sanitizedMembers,
    messages: sanitizedMessages,
  };
}

/** Checks whether either user has blocked the other. */
export async function findBlockBetween(userA: string, userB: string) {
  return prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { blockerId: true, blockedId: true },
  });
}

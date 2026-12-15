const INCOGNITO_TTL_MS = 24 * 60 * 60 * 1000;
const PURGE_THROTTLE_MS = 10 * 60 * 1000;
let lastPurgeAt = 0;

export interface IncognitoPurgePrisma {
  incognitoRoom: {
    deleteMany: (args: { where: { expiresAt: { lte: Date } } }) => Promise<{ count: number }>;
  };
  conversation: {
    deleteMany: (args: {
      where: { expiresAt: { not: null; lte: Date } };
    }) => Promise<{ count: number }>;
  };
  notification: {
    deleteMany: (args: {
      where: { link: { startsWith: string }; createdAt: { lte: Date } };
    }) => Promise<{ count: number }>;
  };
}

export async function purgeExpiredIncognitoData(
  db: IncognitoPurgePrisma,
  now: Date = new Date()
) {
  const cutoff = new Date(now.getTime() - INCOGNITO_TTL_MS);

  const [rooms, conversations, notifications] = await Promise.all([
    db.incognitoRoom.deleteMany({
      where: { expiresAt: { lte: now } },
    }),
    db.conversation.deleteMany({
      where: { expiresAt: { not: null, lte: now } },
    }),
    db.notification.deleteMany({
      where: {
        link: { startsWith: "/instant" },
        createdAt: { lte: cutoff },
      },
    }),
  ]);

  return {
    rooms: rooms.count,
    conversations: conversations.count,
    notifications: notifications.count,
  };
}

export async function maybePurgeExpiredIncognitoData(
  db: IncognitoPurgePrisma,
  nowMs: number = Date.now()
) {
  if (nowMs - lastPurgeAt < PURGE_THROTTLE_MS) {
    return null;
  }
  lastPurgeAt = nowMs;
  return purgeExpiredIncognitoData(db, new Date(nowMs));
}

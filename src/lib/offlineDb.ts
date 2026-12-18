"use client";

import type { ConversationItem, MessageItem } from "@/types";
import { compactMessagesForCache, type OfflineOutboxEntry } from "@/lib/utils";

const DB_NAME = "chatsphere_offline_v1";
const DB_VERSION = 1;
const STORE_SNAPSHOTS = "snapshots";
const STORE_MESSAGES = "messages";
const STORE_OUTBOX = "outbox";

// Keep inline media up to ~3 MB raw (4.3 MB base64) inside IndexedDB to stay lean on mobile storage
const IDB_MAX_MESSAGES_PER_CHAT = 100;
const IDB_MAX_MEDIA_CHARS = 4_300_000;
const IDB_MAX_CONVERSATIONS = 100;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "userId" });
        }
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          const msgStore = db.createObjectStore(STORE_MESSAGES, { keyPath: "key" });
          msgStore.createIndex("byUser", "userId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: "userId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveOfflineConversationsSnapshot(
  userId: string,
  conversations: ConversationItem[]
): Promise<void> {
  if (!userId) return;
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readwrite");
      tx.objectStore(STORE_SNAPSHOTS).put({
        userId,
        conversations: conversations.slice(0, IDB_MAX_CONVERSATIONS),
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadOfflineConversationsSnapshot(
  userId: string
): Promise<ConversationItem[] | null> {
  if (!userId) return null;
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const req = tx.objectStore(STORE_SNAPSHOTS).get(userId);
      req.onsuccess = () => {
        const record = req.result as { conversations?: ConversationItem[] } | undefined;
        resolve(Array.isArray(record?.conversations) ? record.conversations : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineMessagesBatch(
  userId: string,
  conversationId: string,
  messages: MessageItem[],
  nextCursor?: string | null
): Promise<void> {
  if (!userId || !conversationId) return;
  const db = await openOfflineDb();
  if (!db) return;

  const compacted = compactMessagesForCache(
    messages,
    IDB_MAX_MESSAGES_PER_CHAT,
    IDB_MAX_MEDIA_CHARS
  );

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, "readwrite");
      tx.objectStore(STORE_MESSAGES).put({
        key: `${userId}:${conversationId}`,
        userId,
        conversationId,
        messages: compacted,
        nextCursor: nextCursor ?? null,
        updatedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadAllOfflineMessagesForUser(
  userId: string
): Promise<Record<string, { messages: MessageItem[]; nextCursor: string | null }>> {
  if (!userId) return {};
  const db = await openOfflineDb();
  if (!db) return {};

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESSAGES, "readonly");
      const idx = tx.objectStore(STORE_MESSAGES).index("byUser");
      const req = idx.getAll(userId);
      req.onsuccess = () => {
        const result: Record<
          string,
          { messages: MessageItem[]; nextCursor: string | null }
        > = {};
        const rows = Array.isArray(req.result) ? req.result : [];
        for (const row of rows) {
          if (row?.conversationId && Array.isArray(row.messages)) {
            result[row.conversationId] = {
              messages: row.messages,
              nextCursor: row.nextCursor ?? null,
            };
          }
        }
        resolve(result);
      };
      req.onerror = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

export async function saveOfflineOutbox(
  userId: string,
  entries: OfflineOutboxEntry[]
): Promise<void> {
  if (!userId) return;
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readwrite");
      const store = tx.objectStore(STORE_OUTBOX);
      if (entries.length === 0) {
        store.delete(userId);
      } else {
        store.put({ userId, entries: entries.slice(-200), updatedAt: Date.now() });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadOfflineOutbox(userId: string): Promise<OfflineOutboxEntry[] | null> {
  if (!userId) return null;
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_OUTBOX, "readonly");
      const req = tx.objectStore(STORE_OUTBOX).get(userId);
      req.onsuccess = () => {
        const row = req.result as { entries?: OfflineOutboxEntry[] } | undefined;
        resolve(Array.isArray(row?.entries) ? row.entries : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function clearOfflineStores(storeNames: string[], userId?: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeNames, "readwrite");
      for (const storeName of storeNames) {
        const store = tx.objectStore(storeName);
        if (userId) {
          if (storeName === STORE_MESSAGES) {
            const req = store.index("byUser").getAllKeys(userId);
            req.onsuccess = () => {
              const keys = Array.isArray(req.result) ? req.result : [];
              keys.forEach((k) => store.delete(k));
            };
          } else {
            store.delete(userId);
          }
        } else {
          store.clear();
        }
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearOfflineUserData(userId?: string): Promise<void> {
  await clearOfflineStores([STORE_SNAPSHOTS, STORE_MESSAGES, STORE_OUTBOX], userId);
}

/** Clears cached conversation snapshots & messages without dropping pending offline outbox items. */
export async function clearOfflineCacheOnly(userId?: string): Promise<void> {
  await clearOfflineStores([STORE_SNAPSHOTS, STORE_MESSAGES], userId);
}

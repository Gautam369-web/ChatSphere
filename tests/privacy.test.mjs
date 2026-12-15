import test from "node:test";
import assert from "node:assert/strict";
import {
  canViewerSeePresence,
  applyPresenceMaskToUser,
  getVisibleUserPresence,
  shouldEmitReadReceipt,
  capStatusForReadReceiptPrivacy,
  sanitizeJwtAvatarUrl,
} from "../src/lib/privacy.ts";
import {
  updateProfileSchema,
  isSafeAvatarImageValue,
  MAX_AVATAR_DATA_URI_LENGTH,
} from "../src/lib/validations/auth.ts";

test("canViewerSeePresence enforces nobody, contacts, reciprocal rule, and blocks", () => {
  const contacts = new Set(["contact-1"]);
  const blocked = new Set(["blocked-1"]);

  // Self always visible
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "me",
      targetPrivacy: "nobody",
      viewerPrivacy: "nobody",
    }),
    true
  );

  // Blocked users never show presence even if target privacy is everyone
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "blocked-1",
      targetPrivacy: "everyone",
      viewerPrivacy: "everyone",
      acceptedContactIds: new Set(["blocked-1"]),
      blockedUserIds: blocked,
    }),
    false
  );

  // Target set to nobody
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "contact-1",
      targetPrivacy: "nobody",
      viewerPrivacy: "everyone",
      acceptedContactIds: contacts,
    }),
    false
  );

  // WhatsApp reciprocal rule: viewer set to nobody cannot see others' Last Seen / Online
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "contact-1",
      targetPrivacy: "everyone",
      viewerPrivacy: "nobody",
      acceptedContactIds: contacts,
    }),
    false
  );

  // Target set to contacts: allowed for accepted contact, hidden for non-contact
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "contact-1",
      targetPrivacy: "contacts",
      viewerPrivacy: "everyone",
      acceptedContactIds: contacts,
    }),
    true
  );
  assert.equal(
    canViewerSeePresence({
      viewerId: "me",
      targetUserId: "stranger-1",
      targetPrivacy: "contacts",
      viewerPrivacy: "everyone",
      acceptedContactIds: contacts,
    }),
    false
  );
});

test("applyPresenceMaskToUser and getVisibleUserPresence strip online status & lastSeen when masked", () => {
  const masked = applyPresenceMaskToUser(
    { id: "u2", name: "Bob", isOnline: true, lastSeen: "2026-12-15T10:00:00.000Z" },
    {
      viewerId: "u1",
      targetPrivacy: "nobody",
      viewerPrivacy: "everyone",
    }
  );
  assert.equal(masked.isOnline, false);
  assert.equal(masked.lastSeen, null);
  assert.equal(masked.presenceHidden, true);

  // Client overlay respects server presenceHidden flag & viewer nobody setting & blocks even when socket says online
  const liveVisible = getVisibleUserPresence({
    user: masked,
    onlineUsers: new Set(["u2"]),
    userLastSeen: { u2: "2026-12-15T11:00:00.000Z" },
    presenceSynced: true,
    viewerPrivacyLastSeen: "everyone",
  });
  assert.deepEqual(liveVisible, { isOnline: false, lastSeen: null, hidden: true });

  const unmasked = getVisibleUserPresence({
    user: { id: "u3", isOnline: false, lastSeen: "2026-12-15T09:00:00.000Z", presenceHidden: false },
    onlineUsers: new Set(["u3"]),
    userLastSeen: { u3: "2026-12-15T11:30:00.000Z" },
    presenceSynced: true,
    viewerPrivacyLastSeen: "contacts",
  });
  assert.deepEqual(unmasked, {
    isOnline: true,
    lastSeen: "2026-12-15T11:30:00.000Z",
    hidden: false,
  });
});

test("read receipts honor symmetric 1-on-1 rule while keeping groups always enabled", () => {
  assert.equal(shouldEmitReadReceipt({ isGroup: false, myReadReceiptsEnabled: false }), false);
  assert.equal(shouldEmitReadReceipt({ isGroup: false, myReadReceiptsEnabled: true }), true);
  assert.equal(shouldEmitReadReceipt({ isGroup: true, myReadReceiptsEnabled: false }), true);

  assert.equal(
    capStatusForReadReceiptPrivacy("SEEN", { isGroup: false, myReadReceiptsEnabled: false }),
    "DELIVERED"
  );
  assert.equal(
    capStatusForReadReceiptPrivacy("SENT", { isGroup: false, myReadReceiptsEnabled: false }),
    "SENT"
  );
  assert.equal(
    capStatusForReadReceiptPrivacy("SEEN", { isGroup: true, myReadReceiptsEnabled: false }),
    "SEEN"
  );
  assert.equal(
    capStatusForReadReceiptPrivacy("SEEN", { isGroup: false, myReadReceiptsEnabled: true }),
    "SEEN"
  );
});

test("avatar image validator accepts URLs, safe data images, and rejects unsafe schemes or oversized payloads", () => {
  assert.equal(isSafeAvatarImageValue(""), true);
  assert.equal(isSafeAvatarImageValue(null), true);
  assert.equal(isSafeAvatarImageValue("/icons/icon-192x192.png"), true);
  assert.equal(isSafeAvatarImageValue("https://example.com/avatar.jpg"), true);
  assert.equal(isSafeAvatarImageValue("data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA="), true);
  assert.equal(isSafeAvatarImageValue("data:image/jpeg;base64,/9j/4AAQSkZJRg=="), true);

  // Reject unsafe schemes (SVG/HTML/javascript/protocol-relative)
  assert.equal(isSafeAvatarImageValue("javascript:alert(1)"), false);
  assert.equal(isSafeAvatarImageValue("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), false);
  assert.equal(isSafeAvatarImageValue("//evil.com/x.png"), false);

  // Reject oversized data URI
  const oversized = `data:image/png;base64,${"A".repeat(MAX_AVATAR_DATA_URI_LENGTH)}`;
  assert.equal(isSafeAvatarImageValue(oversized), false);

  // Schema integrates validator
  assert.equal(
    updateProfileSchema.safeParse({ image: "data:image/png;base64,iVBORw0KGgo=" }).success,
    true
  );
  assert.equal(
    updateProfileSchema.safeParse({ image: "javascript:alert(1)" }).success,
    false
  );
});

test("sanitizeJwtAvatarUrl strips data URIs and oversized URLs from JWT session cookies", () => {
  assert.equal(
    sanitizeJwtAvatarUrl("data:image/webp;base64,UklGRu5HAABXRUJQ"),
    null
  );
  assert.equal(
    sanitizeJwtAvatarUrl(`https://example.com/${"a".repeat(1100)}.png`),
    null
  );
  assert.equal(
    sanitizeJwtAvatarUrl("https://lh3.googleusercontent.com/a/avatar"),
    "https://lh3.googleusercontent.com/a/avatar"
  );
  assert.equal(sanitizeJwtAvatarUrl(""), null);
  assert.equal(sanitizeJwtAvatarUrl(null), null);
});

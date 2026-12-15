# WhatsApp-Style Settings & Enforcement Implementation Plan

> **For agentic workers:** Use TDD (`test-driven-development`) for all new pure helpers & validation logic, and `verification-before-completion` before declaring done.

**Goal:** Upgrade ChatSphere Settings into a WhatsApp-organized, instant-auto-saving Settings experience backed by real server/client enforcement of Last Seen privacy, symmetric 1-on-1 Read Receipts, Blocked Contacts, Chat Sounds, Notifications, Device Photo Upload, and Offline Cache Clearing.

**Architecture:** Extract pure framework-free privacy/blocking/avatar validation rules into `src/lib/privacy.ts` + `src/lib/validations/auth.ts`, verify them with `node --test`, enforce them cleanly across `/api/conversations`, `/api/contacts`, `/api/blocks`, `/api/conversations/[id]/messages`, `/api/conversations/[id]/read`, `src/lib/webpush.ts`, `src/lib/sound.ts`, `src/lib/offlineDb.ts`, `src/hooks/useSocket.ts`, and restructure `src/components/chat/SettingsView.tsx` + `src/components/chat/InfoPanel.tsx` using existing `AdaptiveGlass*` + `SurfaceCard` + metallic silver/violet palette tokens.

**Tech Stack:** Next.js 16, React 19, TypeScript, Prisma (PostgreSQL), Zustand, Socket.IO, Zod, Node built-in `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-15-whatsapp-settings-design.md`

**Global Constraints:**
- Never add extra startup HTTP requests (`myPrivacy` + `blockedUserIds` piggyback on `GET /api/conversations`).
- Never modify files under `src/components/liquid-glass/` or `mobile/` (existing Android APK v1.0.6 receives web updates live).
- Preserve all metallic silver + violet palette tokens (`#9102E0`, `#7C02C0`, `#BC25FA`, `#430281`, `#2E0260`, `#F1DFFD`, `#FAFAFB`, `#F5F6F9`, `#E3E5EB`, `#0E0916`, `#171024`) with zero green/teal/blue/amber utility classes.

**Review Focus:** Privacy reciprocity/group exceptions, idempotent blocking checks on sends/pushes, offline outbox preservation during cache clear, client image compression/validation bounds, and optimistic toggle rollback.

---

### Task 1: Pure Privacy, Presence Masking & Validation Helpers (TDD)

**Files:**
- Modify: `src/lib/validations/auth.ts`
- Create: `src/lib/privacy.ts`
- Create: `tests/privacy.test.mjs`

- [ ] **Step 1: Write failing tests in `tests/privacy.test.mjs`**
  Cover:
  - `canViewerSeePresence`: `everyone`, `contacts` (accepted vs non-accepted), `nobody` (target OR viewer reciprocal rule), and blocked users in either direction.
  - `applyPresenceMaskToUser`: clears `isOnline: false`, `lastSeen: null`, sets `presenceHidden: true` when hidden; preserves otherwise.
  - `capStatusForReadReceiptPrivacy`: caps `SEEN` -> `DELIVERED` when `!isGroup && !myReadReceiptsEnabled`; preserves `SEEN` in group chats even when `myReadReceiptsEnabled === false`.
  - `shouldEmitReadReceipt`: returns `true` for groups always, `true` for 1-on-1 when `myReadReceiptsEnabled !== false`, `false` for 1-on-1 when disabled.
  - `isSafeAvatarImageValue`: accepts `""`, `null`, `https://...`, `/icons/...`, valid `data:image/(png|jpeg|jpg|webp);base64,...` within limit; rejects `javascript:`, SVG scripts, oversized payloads (`> 140_000` chars).

- [ ] **Step 2: Run `node --test tests/privacy.test.mjs` and confirm RED failure**

- [ ] **Step 3: Implement `src/lib/privacy.ts` and update `src/lib/validations/auth.ts`**
  Update `image` schema in `updateProfileSchema` using `isSafeAvatarImageValue`.

- [ ] **Step 4: Run `node --test tests/privacy.test.mjs` and confirm GREEN**

---

### Task 2: Blocked Contacts API (`/api/blocks`) & Server Enforcement

**Files:**
- Create: `src/app/api/blocks/route.ts`
- Modify: `src/app/api/conversations/route.ts`
- Modify: `src/app/api/contacts/route.ts`
- Modify: `src/app/api/conversations/[id]/messages/route.ts`
- Modify: `src/app/api/conversations/[id]/read/route.ts`
- Modify: `src/lib/webpush.ts`

- [ ] **Step 1: Create `/api/blocks/route.ts`**
  - `GET`: lists current user's blocked records with target user summary (`id`, `name`, `username`, `image`, `bio`, `connectCode`).
  - `POST`: validates `{ targetUserId }`, prevents self-block, verifies user exists, upserts `prisma.block`.
  - `DELETE`: reads `targetUserId` from query `?targetUserId=` or JSON body, deletes `prisma.block`.

- [ ] **Step 2: Enforce Privacy, Read Receipts & Blocks across APIs**
  - `GET /api/conversations`: fetch current user `Profile`, accepted contact IDs, and both-direction `Block` rows in parallel; attach per-user privacy select on `members.user` (`profile.privacyLastSeen`, stripped before returning); mask `members[].user` with `applyPresenceMaskToUser`; cap 1-on-1 outgoing `SEEN` ticks with `capStatusForReadReceiptPrivacy`; return `{ conversations, deliveredAcks, myPrivacy, blockedUserIds }`.
  - `POST /api/conversations` (1-on-1): check block when creating brand-new 1-on-1 thread (allow opening existing thread if already exists so user sees history + blocked banner).
  - `GET /api/contacts` & `POST /api/contacts`: mask presence in `GET` via `applyPresenceMaskToUser`, reject contact requests with `403` when blocked either way in `POST`.
  - `POST /api/conversations/[id]/messages`: verify not blocked either way in 1-on-1 conversations (`403` with clear message); fetch conversation `isGroup` + `members`.
  - `GET /api/conversations/[id]/messages`: also check viewer `privacyReadReceipts` for capping outgoing 1-on-1 `SEEN` status cleanly via `capStatusForReadReceiptPrivacy`.
  - `POST /api/conversations/[id]/read`: check `conversation.isGroup` + reader `profile.privacyReadReceipts`; always update `lastReadAt` & `unreadMarked: false` so own unread badge clears, but only persist `MessageStatus = SEEN` & notify `/internal/seen` if `shouldEmitReadReceipt({ isGroup, myReadReceiptsEnabled })`.
  - `src/lib/webpush.ts`: filter out recipients in 1-on-1 chats (or blocked senders) where `prisma.block` exists between sender and recipient.

---

### Task 3: Sound, Offline Cache, Store & Socket Client Wiring

**Files:**
- Modify: `src/types/index.ts`
- Modify: `src/lib/sound.ts`
- Modify: `src/lib/offlineDb.ts`
- Modify: `src/store/useChatStore.ts`
- Modify: `src/hooks/useSocket.ts`
- Modify: `src/components/chat/ChatLayout.tsx`
- Modify: `server/socket.mjs`

- [ ] **Step 1: Add sound & notification gating**
  - `src/lib/sound.ts`: persist & check `enabled` (`chatsphere_sound_enabled`); short-circuit `playSent()` / `playReceived()` when `false`.
  - `src/lib/offlineDb.ts`: export `clearOfflineCacheOnly(userId)` clearing snapshots + messages IndexedDB stores while keeping `outbox` untouched.

- [ ] **Step 2: Extend Zustand Store & Types**
  - `src/types/index.ts`: add `PrivacySettings` interface & optional `presenceHidden?: boolean` on `UserSummary`, nullable `lastSeen?: Date | string | null`.
  - `src/store/useChatStore.ts`: add `privacySettings`, `blockedUserIds`, `setPrivacySettings`, `setBlockedUserIds`, `blockUserLocal`, `unblockUserLocal`; enforce `!privacySettings.privacyReadReceipts` cap in `addMessage` / `applyMessageStatusUpdates` / `markMessagesAsSeen` for 1-on-1 chats!

- [ ] **Step 3: Sync Preferences & Presence Masking across Socket & Chat UI**
  - `server/socket.mjs`: relay lightweight `privacy_updated` (`socket.broadcast.emit("peer_presence_policy_changed", { userId })`).
  - `src/hooks/useSocket.ts`: respect `privacySettings.notificationsEnabled` before showing live banner or local notification; skip `mark_messages_read` socket emit when `!isGroup && !privacySettings.privacyReadReceipts`; drop incoming banners/typing from blocked senders; trigger silent conversation refresh on `peer_presence_policy_changed`.
  - `src/components/chat/ChatLayout.tsx`: hydrate `privacySettings`, `blockedUserIds`, and `sounds.setEnabled(...)` directly from `GET /api/conversations` response; pass `privacySettings` read receipt check in `syncReadStateIfNeeded`; show clean `"You blocked this contact"` unblock banner in active blocked 1-on-1 chat.

---

### Task 4: Presence Selector, Chat Header/List/InfoPanel & WhatsApp Settings UI

**Files:**
- Modify: `src/components/chat/ChatHeader.tsx`
- Modify: `src/components/chat/ConversationList.tsx`
- Modify: `src/components/chat/ContactsView.tsx`
- Modify: `src/components/chat/InfoPanel.tsx`
- Modify: `src/components/chat/SettingsView.tsx`

- [ ] **Step 1: Shared Client Presence Visibility Helper (`getVisibleUserPresence`)**
  Export `getVisibleUserPresence` from `src/lib/privacy.ts` and use it in `ChatHeader`, `ConversationList`, `ContactsView`, and `InfoPanel` (hiding subtitle when `lastSeen` is `null` and `!isOnline` instead of misleading "Offline").

- [ ] **Step 2: Add Working Block / Unblock Control in `InfoPanel.tsx`**
  Replace the dead `"Report User"` stub / add Block toggle backed by `/api/blocks` and Zustand `blockedUserIds` for 1-on-1 chats.

- [ ] **Step 3: Redesign `SettingsView.tsx` into WhatsApp Sections**
  - **Profile Section**: Circular avatar preview + native file picker (`accept="image/*"`, compressed on `<canvas>` to `256x256` WebP/JPEG data URL) + remove photo button + optional URL field + Display Name, `@username`, Bio/About + tap-to-copy Connect ID + Save Profile button.
  - **Account & Privacy Section**: 4-digit Security PIN updater; `Last Seen & Online` selector (auto-saves + emits `privacy_updated`); `Read Receipts` switch (auto-saves + explains WhatsApp rule); `Blocked Contacts` row opening modal listing blocked users with instant Unblock buttons.
  - **Notifications & Sounds Section**: Instant auto-save `Message Notifications` switch, instant auto-save `Chat Sounds` switch (updates `sounds.setEnabled` immediately + previews ping when toggled ON), `Test Push Notification` action button, and **collapsed-by-default** `Notification Diagnostics` accordion.
  - **Appearance & Storage Section**: Wave Theme pills (`System`, `Light`, `Dark`) auto-saving to Profile + Glass Tier info badge + `Clear Offline Cache` button with cached item clear confirmation (preserves unsent outbox messages).
  - **Account Actions**: `Log Out` & `Delete Account Permanently` confirmation modal.

---

### Task 5: End-to-End Verification & Production Deployment

- [ ] **Step 1:** Run color-sweep check across modified files (`#0E0916`/`#9102E0`/no off-palette emerald/blue/indigo/amber).
- [ ] **Step 2:** Run `npx tsc --noEmit`.
- [ ] **Step 3:** Run `npm test` (expect all existing tests + new `tests/privacy.test.mjs` to pass, zero failures/skips).
- [ ] **Step 4:** Run `npm run build` (`prisma generate && next build`, exit code 0).
- [ ] **Step 5:** Commit & push to `origin/main` so `dosox.vercel.app` & Socket server update cleanly, and verify live deployment response!

# ChatSphere WhatsApp-Style Settings Design Spec

**Date:** 2026-12-15  
**Scope:** End-to-end WhatsApp-parity Settings redesign (`SettingsView`, `InfoPanel`, privacy/sound/notification/block/cache enforcement across API, Prisma, Zustand, and Socket.IO) using the approved Approach A layout and metallic silver + violet palette.

---

## 1. Goals
1. **Reorganize Settings like WhatsApp**:
   - **Profile Card**: Tap-to-upload device avatar photo (client-compressed WebP/JPEG `<= 80 KB` data URI or URL), Display Name, `@username` validation, About / Status Message (`bio`), plus tap-to-copy 8-char Connect ID.
   - **Account & Privacy**:
     - `4-Digit Security PIN` update with reveal toggle.
     - `Last Seen & Online` visibility (`Everyone`, `My Contacts`, `Nobody`) with genuine reciprocal WhatsApp enforcement.
     - `Read Receipts` switch with symmetric WhatsApp 1-on-1 enforcement (groups always show read receipts).
     - `Blocked Contacts` manager sheet/modal allowing instant View + Unblock, plus 1-on-1 Block/Unblock in `InfoPanel` and chat banner.
   - **Notifications & Sounds**:
     - `Message Notifications` switch gating both server Web Push/FCM AND client in-app dropdown banner + socket local tray notifications.
     - `Chat Sounds` switch gating `SoundEffects` (`playSent`, `playReceived`) with local persistence synced from Profile.
     - `Send Test Notification` action + **collapsible** `Notification Diagnostics` accordion (collapsed by default).
   - **Appearance & Storage**:
     - Instant Wave Theme switcher (`System`, `Light`, `Dark`) + Glass Tier info badge.
     - `Clear Offline Cache` action wiping local snapshots, IndexedDB cached messages, and Service Worker caches while preserving unsent offline outbox messages.
   - **Account Actions**: `Log Out` and `Delete Account Permanently` confirmation modal.
2. **Instant Auto-Save Preferences**:
   - Toggles and selects (`theme`, `notificationsEnabled`, `soundEnabled`, `privacyLastSeen`, `privacyReadReceipts`) persist automatically via `PATCH /api/user/profile` with optimistic UI rollback on error.
   - Text/avatar profile edits use an explicit `Save Profile` button so typing doesn't spam requests.
3. **Zero Added Baseline Server Requests**:
   - Piggyback `myPrivacy` (`notificationsEnabled`, `soundEnabled`, `privacyLastSeen`, `privacyReadReceipts`) and `blockedUserIds` onto `GET /api/conversations` so app startup adds zero extra HTTP calls.

---

## 2. Privacy & Blocking Rules
- **Last Seen & Online (`privacyLastSeen`)**:
  - Viewer cannot see target's online/lastSeen if blocked in either direction, OR viewer's own `privacyLastSeen === "nobody"` (WhatsApp reciprocal rule), OR target's `privacyLastSeen === "nobody"`, OR target's `privacyLastSeen === "contacts"` and target & viewer do not have an `ACCEPTED` contact row.
  - When masked: API returns `isOnline: false, lastSeen: null, presenceHidden: true`; client selectors suppress live socket `onlineUsers` / `userLastSeen` overlays and `ChatHeader` / `InfoPanel` omit the online/last-seen subtitle cleanly.
- **Read Receipts (`privacyReadReceipts`)**:
  - Applies strictly to 1-on-1 (`!isGroup`) conversations. Group chats always exchange read receipts.
  - When reader has `privacyReadReceipts === false`: `POST /api/conversations/[id]/read` updates `lastReadAt` & clears `unreadMarked` (clearing the reader's unread badge), but does **not** write `MessageStatus = SEEN` or emit `/internal/seen`.
  - Client `ChatLayout` / `useSocket` skips `mark_messages_read` socket emission for 1-on-1 chats when own `privacyReadReceipts === false` (still calling `/read` so own unread count clears).
  - Sender view: while own `privacyReadReceipts === false`, any `SEEN` status on own outgoing 1-on-1 messages is capped to `DELIVERED` both on API payloads and client UI ticks.
- **Blocking (`Block` model)**:
  - `GET /api/blocks`, `POST /api/blocks`, `DELETE /api/blocks`.
  - Blocked users cannot send 1-on-1 messages (`403`), initiate 1-on-1 conversations if blocked (existing chat opens read-only with blocked notice; sending fails with `403`), send contact requests (`403`), or trigger push notifications from the blocker.
  - Client suppresses incoming real-time banners/messages/calls from users in `blockedUserIds`.

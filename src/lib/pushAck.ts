import crypto from "node:crypto";

function signScopedToken(scope: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(scope).digest("base64url");
}

function verifyScopedToken(scope: string, token: string, secret: string): boolean {
  if (!scope || !token || !secret) return false;
  const expected = signScopedToken(scope, secret);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Signs a per-recipient push delivery ACK token so background handlers can report DELIVERED without cookies. */
export function signPushAckToken(
  messageId: string,
  recipientId: string,
  secret: string
): string {
  return signScopedToken(`${messageId}:${recipientId}`, secret);
}

/** Verifies a push delivery ACK token in constant time. */
export function verifyPushAckToken(
  messageId: string,
  recipientId: string,
  token: string,
  secret: string
): boolean {
  if (!messageId || !recipientId) return false;
  return verifyScopedToken(`${messageId}:${recipientId}`, token, secret);
}

/** Signs a per-recipient read-receipt token so notification "Mark as read" buttons can report SEEN without cookies. */
export function signPushReadToken(
  conversationId: string,
  recipientId: string,
  secret: string
): string {
  return signScopedToken(`read:${conversationId}:${recipientId}`, secret);
}

/** Verifies a push read-receipt token in constant time. */
export function verifyPushReadToken(
  conversationId: string,
  recipientId: string,
  token: string,
  secret: string
): boolean {
  if (!conversationId || !recipientId) return false;
  return verifyScopedToken(`read:${conversationId}:${recipientId}`, token, secret);
}

/** Signs a per-recipient inline reply token so Android RemoteInput notifications can send text replies without cookies. */
export function signPushReplyToken(
  conversationId: string,
  recipientId: string,
  secret: string
): string {
  return signScopedToken(`reply:${conversationId}:${recipientId}`, secret);
}

/** Verifies a push inline reply token in constant time. */
export function verifyPushReplyToken(
  conversationId: string,
  recipientId: string,
  token: string,
  secret: string
): boolean {
  if (!conversationId || !recipientId) return false;
  return verifyScopedToken(`reply:${conversationId}:${recipientId}`, token, secret);
}

/** Signs a per-call token so notification Answer/Decline actions work cleanly when the app is closed. */
export function signPushCallToken(
  callId: string,
  callerId: string,
  recipientId: string,
  secret: string
): string {
  return signScopedToken(`call:${callId}:${callerId}:${recipientId}`, secret);
}

/** Verifies a push call token in constant time. */
export function verifyPushCallToken(
  callId: string,
  callerId: string,
  recipientId: string,
  token: string,
  secret: string
): boolean {
  if (!callId || !callerId || !recipientId) return false;
  return verifyScopedToken(`call:${callId}:${callerId}:${recipientId}`, token, secret);
}

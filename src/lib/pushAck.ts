import crypto from "node:crypto";

/** Signs a per-recipient push delivery ACK token so Service Workers can report DELIVERED even without cookies. */
export function signPushAckToken(
  messageId: string,
  recipientId: string,
  secret: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${messageId}:${recipientId}`)
    .digest("base64url");
}

/** Verifies a push delivery ACK token in constant time. */
export function verifyPushAckToken(
  messageId: string,
  recipientId: string,
  token: string,
  secret: string
): boolean {
  if (!messageId || !recipientId || !token || !secret) return false;
  const expected = signPushAckToken(messageId, recipientId, secret);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

import crypto from "node:crypto";

export const MOBILE_AUTH_IDENTIFIER_PREFIX = "mobile-google:";
const MOBILE_CODE_REGEX = /^[a-f0-9]{64}$/i;

export function generateMobileAuthCode(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function isValidMobileAuthCode(code?: string | null): code is string {
  return typeof code === "string" && MOBILE_CODE_REGEX.test(code.trim());
}

export function buildMobileAuthIdentifier(userId: string): string {
  return `${MOBILE_AUTH_IDENTIFIER_PREFIX}${userId}`;
}

export function extractUserIdFromMobileIdentifier(identifier?: string | null): string | null {
  if (typeof identifier !== "string" || !identifier.startsWith(MOBILE_AUTH_IDENTIFIER_PREFIX)) {
    return null;
  }
  const userId = identifier.slice(MOBILE_AUTH_IDENTIFIER_PREFIX.length).trim();
  return userId || null;
}

export function buildMobileDeepLink(code: string): string {
  return `chatsphere://auth?code=${encodeURIComponent(code)}`;
}

export function doesOAuthProfileMatchUser(
  userEmail?: string | null,
  profileEmail?: string | null
): boolean {
  const cleanProfile = typeof profileEmail === "string" ? profileEmail.trim().toLowerCase() : "";
  const cleanUser = typeof userEmail === "string" ? userEmail.trim().toLowerCase() : "";
  if (!cleanProfile || !cleanUser) return false;
  return cleanProfile === cleanUser;
}

export function mobileChallenge(verifier: string) {
  return crypto.createHash("sha256").update(verifier).digest("hex");
}

export function mobileToken(code: string, challenge: string) {
  return crypto.createHash("sha256").update("mobile:" + code + ":" + challenge).digest("hex");
}

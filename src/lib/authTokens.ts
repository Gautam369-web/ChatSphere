import { createHash, randomInt } from "node:crypto";

export function newOtp() {
  return randomInt(100000, 1000000).toString();
}

export function tokenDigest(purpose: "otp" | "reset" | "pin-reset", value: string) {
  return createHash("sha256").update(purpose + ":" + value).digest("hex");
}

export function otpDigest(email: string, code: string) {
  return tokenDigest("otp", email + ":" + code);
}

export function pinResetOtpDigest(userId: string, code: string) {
  return tokenDigest("pin-reset", userId + ":" + code);
}

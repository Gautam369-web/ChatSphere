import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { registerSchema, loginSchema, passcodeActionSchema } from "../src/lib/validations/auth.ts";
import {
  buildMobileAuthIdentifier,
  buildMobileDeepLink,
  doesOAuthProfileMatchUser,
  extractUserIdFromMobileIdentifier,
  generateMobileAuthCode,
  mobileChallenge,
  mobileToken,
  isValidMobileAuthCode,
} from "../src/lib/mobileAuth.ts";

test("Auth Validation - Register schema requires valid fields", () => {
  // Valid registration
  const valid = registerSchema.safeParse({
    name: "Alice Johnson",
    username: "alice_j",
    email: "alice@chatsphere.io",
    password: "password123",
    passcode: "4829",
  });
  assert.equal(valid.success, true);

  // Invalid email
  const invalidEmail = registerSchema.safeParse({
    name: "Alice Johnson",
    username: "alice_j",
    email: "not-an-email",
    password: "password123",
    passcode: "4829",
  });
  assert.equal(invalidEmail.success, false);

  // Password too short (<6 chars)
  const shortPass = registerSchema.safeParse({
    name: "Alice Johnson",
    username: "alice_j",
    email: "alice@chatsphere.io",
    password: "123",
    passcode: "4829",
  });
  assert.equal(shortPass.success, false);

  // Passcode must be 4 digits
  const badPin = registerSchema.safeParse({
    name: "Alice Johnson",
    username: "alice_j",
    email: "alice@chatsphere.io",
    password: "password123",
    passcode: "12a4",
  });
  assert.equal(badPin.success, false);
});

test("Auth - Password hashing and bcrypt comparison", async () => {
  const plain = "SuperSecretP@ss123";
  const hashed = await bcrypt.hash(plain, 10);

  const isMatch = await bcrypt.compare(plain, hashed);
  assert.equal(isMatch, true);

  const isWrongMatch = await bcrypt.compare("WrongPassword", hashed);
  assert.equal(isWrongMatch, false);
});

test("Auth Validation - Login schema requires non-empty email and password", () => {
  const valid = loginSchema.safeParse({
    email: "bob@chatsphere.io",
    password: "password123",
  });
  assert.equal(valid.success, true);

  const empty = loginSchema.safeParse({
    email: "bob@chatsphere.io",
    password: "",
  });
  assert.equal(empty.success, false);
});

test("Auth Validation - 4-digit passcode verify and setup schemas", () => {
  assert.equal(passcodeActionSchema.safeParse({ action: "verify", passcode: "0429" }).success, true);
  assert.equal(
    passcodeActionSchema.safeParse({ action: "setup", currentPasscode: "0429", passcode: "9182" }).success,
    true
  );
  assert.equal(passcodeActionSchema.safeParse({ action: "verify", passcode: "123" }).success, false);
  assert.equal(passcodeActionSchema.safeParse({ action: "verify", passcode: "12345" }).success, false);
  assert.equal(passcodeActionSchema.safeParse({ action: "verify", passcode: "abcd" }).success, false);
});

test("Mobile Auth Handoff - generates valid single-use hex codes, identifiers, and deep links", async () => {
  const code = generateMobileAuthCode();
  assert.equal(isValidMobileAuthCode(code), true);
  assert.equal(code.length, 64);
  const verifier = generateMobileAuthCode();
  const challenge = mobileChallenge(verifier);
  const webDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  assert.equal(challenge, Buffer.from(webDigest).toString("hex"));
  assert.notEqual(mobileToken(code, challenge), mobileToken(code, mobileChallenge(generateMobileAuthCode())));

  assert.equal(isValidMobileAuthCode("not-hex"), false);
  assert.equal(isValidMobileAuthCode("a".repeat(63)), false);
  assert.equal(isValidMobileAuthCode(null), false);

  const identifier = buildMobileAuthIdentifier("user_123");
  assert.equal(identifier, "mobile-google:user_123");
  assert.equal(extractUserIdFromMobileIdentifier(identifier), "user_123");
  assert.equal(extractUserIdFromMobileIdentifier("other:user_123"), null);

  assert.equal(buildMobileDeepLink(code), `chatsphere://auth?code=${code}`);

  assert.equal(doesOAuthProfileMatchUser("gkk.devx@gmail.com", "GKK.DevX@gmail.com"), true);
  assert.equal(doesOAuthProfileMatchUser("test@gmail.com", "gkk.devx@gmail.com"), false);
  assert.equal(doesOAuthProfileMatchUser("test@gmail.com", null), false);
});

import { otpDigest, pinResetOtpDigest, tokenDigest, newOtp } from "../src/lib/authTokens.ts";
import { limited } from "../src/lib/authLimits.ts";
import { resetPasswordSchema } from "../src/lib/validations/auth.ts";

test("Verification and reset secrets are scoped and cannot be interchanged", () => {
  const code = newOtp();
  assert.match(code, /^\d{6}$/);
  assert.notEqual(otpDigest("a@example.org", code), otpDigest("b@example.org", code));
  assert.notEqual(tokenDigest("otp", code), tokenDigest("reset", code));
  assert.notEqual(pinResetOtpDigest("user-1", code), otpDigest("user-1", code));
  assert.notEqual(pinResetOtpDigest("user-1", code), tokenDigest("reset", "user-1:" + code));
  assert.notEqual(pinResetOtpDigest("user-1", code), pinResetOtpDigest("user-2", code));
  assert.equal(passcodeActionSchema.safeParse({ action: "request_reset_otp" }).success, true);
  assert.equal(passcodeActionSchema.safeParse({ action: "reset_with_otp", otp: code, passcode: "4321" }).success, true);
  assert.equal(passcodeActionSchema.safeParse({ action: "reset_with_otp", otp: "123", passcode: "4321" }).success, false);
  assert.equal(passcodeActionSchema.safeParse({ action: "reset_with_otp", otp: code, passcode: "43a1" }).success, false);
  const password = "test-pass";
  assert.equal(resetPasswordSchema.safeParse({ token: code, password }).success, false);
  assert.equal(resetPasswordSchema.safeParse({ token: "a".repeat(64), password }).success, true);
});

test("Sign-in limits expire and do not block verification", () => {
  assert.equal(limited("login", "user", 1, 0), false);
  assert.equal(limited("login", "user", 1, 1), true);
  assert.equal(limited("verify", "user", 1, 1), false);
  assert.equal(limited("login", "user", 1, 60000), false);
});

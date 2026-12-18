import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import bcrypt from "bcryptjs";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { limited } from "@/lib/authLimits";
import { newOtp, pinResetOtpDigest } from "@/lib/authTokens";
import { sendPinResetOtpEmail } from "@/lib/email";
import { passcodeActionSchema } from "@/lib/validations/auth";

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
// shortcut: in-memory attempt tracking resets per cold serverless instance; move to Redis/DB if multi-instance strict lockout is needed
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

function getLockoutRemainingSec(userId: string): number {
  const entry = failedAttempts.get(userId);
  if (!entry) return 0;
  const now = Date.now();
  if (now >= entry.resetAt) {
    failedAttempts.delete(userId);
    return 0;
  }
  if (entry.count >= MAX_ATTEMPTS) {
    return Math.ceil((entry.resetAt - now) / 1000);
  }
  return 0;
}

function recordFailure(userId: string): number {
  const now = Date.now();
  const prev = failedAttempts.get(userId);
  const entry =
    prev && now < prev.resetAt
      ? { count: prev.count + 1, resetAt: prev.resetAt }
      : { count: 1, resetAt: now + LOCKOUT_MS };
  failedAttempts.set(userId, entry);
  return Math.max(0, MAX_ATTEMPTS - entry.count);
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  try {
    const body = await req.json();
    const parsed = passcodeActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Passcode must be exactly 4 digits" },
        { status: 400 }
      );
    }

    const payload = parsed.data;
    if (payload.action !== "request_reset_otp") {
      const lockoutSec = getLockoutRemainingSec(userId);
      if (lockoutSec > 0) {
        return NextResponse.json(
          { error: `Too many wrong attempts. Try again in ${lockoutSec}s.` },
          { status: 429 }
        );
      }
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, passcodeHash: true },
    });

    if (!user) {
      return NextResponse.json({ error: "Account not found" }, { status: 401 });
    }

    if (payload.action === "request_reset_otp") {
      if (limited("pin-reset-send", userId, 3)) {
        return NextResponse.json(
          { error: "Please wait a minute before requesting another OTP." },
          { status: 429 }
        );
      }

      const otp = newOtp();
      const identifier = "pin-reset:" + userId;
      await prisma.$transaction([
        prisma.verificationToken.deleteMany({ where: { identifier } }),
        prisma.verificationToken.create({
          data: {
            identifier,
            token: pinResetOtpDigest(userId, otp),
            expires: new Date(Date.now() + 600_000),
          },
        }),
      ]);

      try {
        await sendPinResetOtpEmail({
          to: user.email,
          name: user.name || "User",
          otp,
        });
      } catch (emailErr: any) {
        await prisma.verificationToken.deleteMany({ where: { identifier } }).catch(() => {});
        if (emailErr?.message === "Verification email unavailable") {
          return NextResponse.json(
            { error: "Email OTP is not available right now. Check SMTP configuration on the server." },
            { status: 503 }
          );
        }
        throw emailErr;
      }

      return NextResponse.json({
        success: true,
        message: "A 6-digit OTP has been sent to your registered email.",
      });
    }

    if (payload.action === "reset_with_otp") {
      if (limited("pin-reset-verify", userId, 6)) {
        return NextResponse.json(
          { error: "Too many OTP attempts. Try again in a minute." },
          { status: 429 }
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        const claim = await tx.verificationToken.deleteMany({
          where: {
            identifier: "pin-reset:" + userId,
            token: pinResetOtpDigest(userId, payload.otp),
            expires: { gt: new Date() },
          },
        });
        if (claim.count !== 1) return false;
        const passcodeHash = await bcrypt.hash(payload.passcode, 10);
        await tx.user.update({
          where: { id: userId },
          data: { passcodeHash },
        });
        return true;
      });

      if (!updated) {
        const remaining = recordFailure(userId);
        return NextResponse.json(
          {
            error:
              remaining > 0
                ? `Invalid or expired OTP code (${remaining} attempts left)`
                : "Too many wrong attempts. Try again in 5 minutes.",
          },
          { status: 400 }
        );
      }

      failedAttempts.delete(userId);
      return NextResponse.json({ success: true });
    }

    const { action, passcode } = payload;
    const currentPasscode = payload.action === "setup" ? payload.currentPasscode : undefined;

    if (action === "setup") {
      if (user.passcodeHash) {
        if (!currentPasscode || !(await bcrypt.compare(currentPasscode, user.passcodeHash))) {
          const remaining = recordFailure(userId);
          return NextResponse.json(
            {
              error:
                remaining > 0
                  ? `Current 4-digit passcode is incorrect (${remaining} attempts left)`
                  : "Too many wrong attempts. Try again in 5 minutes.",
            },
            { status: 401 }
          );
        }
      }

      const passcodeHash = await bcrypt.hash(passcode, 10);
      await prisma.user.update({
        where: { id: userId },
        data: { passcodeHash },
      });
      failedAttempts.delete(userId);
      return NextResponse.json({ success: true });
    }

    // action === "verify"
    if (!user.passcodeHash) {
      return NextResponse.json(
        { error: "Please create a 4-digit passcode first", needsSetup: true },
        { status: 400 }
      );
    }

    const isMatch = await bcrypt.compare(passcode, user.passcodeHash);
    if (!isMatch) {
      const remaining = recordFailure(userId);
      return NextResponse.json(
        {
          error:
            remaining > 0
              ? `Incorrect 4-digit passcode (${remaining} attempts left)`
              : "Too many wrong attempts. Try again in 5 minutes.",
        },
        { status: 401 }
      );
    }

    failedAttempts.delete(userId);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Passcode verification error:", err);
    return NextResponse.json({ error: "Failed to process passcode" }, { status: 500 });
  }
}

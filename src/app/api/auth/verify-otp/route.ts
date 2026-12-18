import { limited } from "@/lib/authLimits";
import { otpDigest } from "@/lib/authTokens";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendLoginAlertEmail } from "@/lib/email";

export async function POST(req: Request) {
  try {
    const { email, otp } = await req.json();

    if (typeof email !== "string" || email.length > 254 || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return NextResponse.json(
        { error: "Email and 6-digit OTP code are required" },
        { status: 400 }
      );
    }

    const lowerEmail = email.toLowerCase().trim();
    if (limited("verify", lowerEmail, 6)) {
      return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
    }
    const verifiedUser = await prisma.$transaction(async (tx) => {
      const claim = await tx.verificationToken.deleteMany({
        where: { identifier: "otp:" + lowerEmail, token: otpDigest(lowerEmail, otp), expires: { gt: new Date() } },
      });
      if (claim.count !== 1) return null;
      return tx.user.update({
        where: { email: lowerEmail },
        data: { emailVerified: new Date() },
        select: { name: true, email: true, username: true },
      });
    });
    if (!verifiedUser) {
      return NextResponse.json({ error: "Invalid or expired code. Check your latest email." }, { status: 400 });
    }

    await sendLoginAlertEmail({
      eventType: "USER_VERIFIED",
      name: verifiedUser.name,
      email: verifiedUser.email,
      username: verifiedUser.username,
      provider: "Email OTP Verified",
    }).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Email verified successfully! You can now log in." },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("OTP Verification error:", err);
    return NextResponse.json(
      { error: "Internal server error occurred during verification" },
      { status: 500 }
    );
  }
}

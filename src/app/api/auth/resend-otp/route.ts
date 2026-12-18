import { limited } from "@/lib/authLimits";
import { newOtp, otpDigest } from "@/lib/authTokens";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendOtpEmail } from "@/lib/email";

export async function POST(req: Request) {
  try {
    const { email } = await req.json();

    if (typeof email !== "string" || !email.trim() || email.length > 254) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 });
    }

    const lowerEmail = email.toLowerCase().trim();
    if (limited("send", lowerEmail, 3)) {
      return NextResponse.json({ error: "Wait a minute before requesting another code." }, { status: 429 });
    }

    const user = await prisma.user.findUnique({
      where: { email: lowerEmail },
    });

    if (!user || user.emailVerified) {
      return NextResponse.json({ error: "No pending verification. Sign in or register first." }, { status: 400 });
    }

    const otp = newOtp();
    const identifier = "otp:" + lowerEmail;
    await prisma.$transaction([
      prisma.verificationToken.deleteMany({ where: { identifier } }),
      prisma.verificationToken.create({ data: {
        identifier, token: otpDigest(lowerEmail, otp), expires: new Date(Date.now() + 600000),
      } }),
    ]);

    try {
      await sendOtpEmail({
        to: lowerEmail,
        name: user.name || "User",
        otp,
      });
    } catch (sendErr) {
      await prisma.verificationToken.deleteMany({ where: { identifier } }).catch(() => {});
      throw sendErr;
    }

    return NextResponse.json({
      success: true,
      message: "A new 6-digit verification code has been sent to your email.",
    });
  } catch (err: any) {
    if (err?.message === "Verification email unavailable") {
      return NextResponse.json({ error: "We couldn't email your code. Please try again later." }, { status: 503 });
    }
    console.error("Resend OTP error:", err);
    return NextResponse.json(
      { error: "Internal server error occurred while resending code" },
      { status: 500 }
    );
  }
}

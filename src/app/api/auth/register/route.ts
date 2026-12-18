import { limited } from "@/lib/authLimits";
import { newOtp, otpDigest } from "@/lib/authTokens";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { registerSchema } from "@/lib/validations/auth";
import { sendOtpEmail, sendLoginAlertEmail } from "@/lib/email";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = registerSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: "Validation failed", details: result.error.flatten().fieldErrors },
        { status: 400 }
      );
    }

    const { name, username, email, password, passcode } = result.data;
    const lowerEmail = email.toLowerCase().trim();
    if (limited("send", lowerEmail, 3)) {
      return NextResponse.json({ error: "Wait a minute before requesting another code." }, { status: 429 });
    }
    const lowerUsername = username.toLowerCase().trim();

    // Check existing email
    const existingEmail = await prisma.user.findUnique({
      where: { email: lowerEmail },
    });

    if (existingEmail && (existingEmail.emailVerified || !existingEmail.password)) {
      return NextResponse.json({ error: "Email is already registered" }, { status: 409 });
    }

    // Check existing username
    const existingUsername = await prisma.user.findUnique({
      where: { username: lowerUsername },
    });

    if (existingUsername && existingUsername.id !== existingEmail?.id) {
      return NextResponse.json({ error: "Username is already taken" }, { status: 409 });
    }

    // Hash login password and 4-digit security passcode concurrently
    const [hashedPassword, hashedPasscode] = await Promise.all([
      bcrypt.hash(password, 10),
      bcrypt.hash(passcode, 10),
    ]);
    const connectCode = Math.floor(10000 + Math.random() * 90000).toString();

    const otp = newOtp();
    await prisma.$transaction(async (tx) => {
      // Create or update unverified user
      if (existingEmail && !existingEmail.emailVerified) {
        await tx.user.update({
          where: { id: existingEmail.id, emailVerified: null },
          data: {
            name,
            username: lowerUsername,
            password: hashedPassword,
            passcodeHash: hashedPasscode,
            connectCode: existingEmail.connectCode || connectCode,
          },
        });
      } else {
        await tx.user.create({
          data: {
            name,
            username: lowerUsername,
            email: lowerEmail,
            connectCode,
            password: hashedPassword,
            passcodeHash: hashedPasscode,
            emailVerified: null,
            image: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}`,
            profile: {
              create: {
                theme: "dark",
                notificationsEnabled: true,
                soundEnabled: true,
                privacyLastSeen: "everyone",
                privacyReadReceipts: true,
              },
            },
          },
        });
      }

      // Clean any prior tokens for this email
      await tx.verificationToken.deleteMany({
        where: { identifier: "otp:" + lowerEmail },
      });

      await tx.verificationToken.create({
        data: {
          identifier: "otp:" + lowerEmail,
          token: otpDigest(lowerEmail, otp),
          expires: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
        },
      });
    });

    // Send verification email & admin alert email before serverless response returns
    try {
      await Promise.all([
        sendOtpEmail({
          to: lowerEmail,
          name,
          otp,
        }),
        sendLoginAlertEmail({
          eventType: "NEW_USER_REGISTERED",
          name,
          email: lowerEmail,
          username: lowerUsername,
          provider: "Email Registration",
        }).catch(() => {}),
      ]);
    } catch (sendErr) {
      await prisma.verificationToken.deleteMany({ where: { identifier: "otp:" + lowerEmail } }).catch(() => {});
      throw sendErr;
    }

    return NextResponse.json(
      {
        message: "Verification code sent to your email",
        email: lowerEmail,
        requiresOtp: true,
      },
      { status: 200 }
    );
  } catch (error: any) {
    if (error?.message === "Verification email unavailable") {
      return NextResponse.json({ error: "Could not send a verification code. Please try again later." }, { status: 503 });
    }
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Internal server error occurred while creating account" },
      { status: 500 }
    );
  }
}

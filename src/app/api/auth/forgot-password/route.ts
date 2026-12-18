import { limited } from "@/lib/authLimits";
import { tokenDigest } from "@/lib/authTokens";
import { sendResetEmail } from "@/lib/email";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { forgotPasswordSchema } from "@/lib/validations/auth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = forgotPasswordSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400 });
    }

    const email = result.data.email.toLowerCase().trim();
    const response = NextResponse.json({
      message: "If your account is eligible, check your inbox and spam folder for a reset link.",
    });
    if (limited("reset", email, 3)) return response;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.emailVerified || !user.password) return response;

    const token = crypto.randomBytes(32).toString("hex");
    const link = new URL("/reset-password", process.env.NEXTAUTH_URL);
    link.searchParams.set("token", token);
    const identifier = "reset:" + email;
    await prisma.$transaction([
      prisma.verificationToken.deleteMany({ where: { identifier } }),
      prisma.verificationToken.create({ data: {
        identifier, token: tokenDigest("reset", token), expires: new Date(Date.now() + 3600000),
      } }),
    ]);
    await sendResetEmail(email, link.href).catch(() => console.error("Reset email delivery failed"));
    return response;
  } catch (error: any) {
    console.error("Forgot password error:", error);
    return NextResponse.json({ error: "Failed to process password reset" }, { status: 500 });
  }
}

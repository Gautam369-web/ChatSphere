import { tokenDigest } from "@/lib/authTokens";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { resetPasswordSchema } from "@/lib/validations/auth";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const result = resetPasswordSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json({ error: "Invalid token or password" }, { status: 400 });
    }

    const { token, password } = result.data;

    const digest = tokenDigest("reset", token);
    const record = await prisma.verificationToken.findUnique({ where: { token: digest } });
    const invalid = NextResponse.json({ error: "Invalid or expired reset link" }, { status: 400 });
    if (!record?.identifier.startsWith("reset:") || record.expires <= new Date()) return invalid;
    const hashed = await bcrypt.hash(password, 10);
    const changed = await prisma.$transaction(async (tx) => {
      const claimed = await tx.verificationToken.deleteMany({
        where: { token: digest, identifier: record.identifier, expires: { gt: new Date() } },
      });
      if (claimed.count !== 1) return false;
      await tx.user.update({
        where: { email: record.identifier.slice(6) },
        data: { password: hashed },
      });
      return true;
    });
    if (!changed) return invalid;

    return NextResponse.json({ message: "Password updated successfully! You can now log in." });
  } catch (error: any) {
    console.error("Reset password error:", error);
    return NextResponse.json({ error: "Failed to reset password" }, { status: 500 });
  }
}

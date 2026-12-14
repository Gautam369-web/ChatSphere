import { redirect } from "next/navigation";
import { getValidatedSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  buildMobileAuthIdentifier,
  buildMobileDeepLink,
  generateMobileAuthCode,
  MOBILE_AUTH_IDENTIFIER_PREFIX,
} from "@/lib/mobileAuth";
import { MobileAuthReturnClient } from "./MobileAuthReturnClient";

export const dynamic = "force-dynamic";

export default async function MobileAuthCompletePage() {
  const { session, dbUser } = await getValidatedSessionUser();

  if (!session?.user || !dbUser) {
    redirect("/mobile-auth/start");
  }

  const code = generateMobileAuthCode();
  const now = new Date();

  await Promise.all([
    prisma.verificationToken
      .deleteMany({
        where: {
          identifier: { startsWith: MOBILE_AUTH_IDENTIFIER_PREFIX },
          expires: { lt: now },
        },
      })
      .catch(() => {}),
    prisma.verificationToken.create({
      data: {
        identifier: buildMobileAuthIdentifier(dbUser.id),
        token: code,
        expires: new Date(now.getTime() + 2 * 60 * 1000),
      },
    }),
  ]);

  return (
    <MobileAuthReturnClient
      deepLink={buildMobileDeepLink(code)}
      email={dbUser.email}
    />
  );
}

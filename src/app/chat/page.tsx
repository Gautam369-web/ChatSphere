import { redirect } from "next/navigation";
import { getValidatedSessionUser } from "@/lib/auth";
import { StaleSessionReset } from "@/components/auth/StaleSessionReset";
import { PasscodeGate } from "@/components/auth/PasscodeGate";
import { UserSummary } from "@/types";

export default async function ChatPage() {
  const { session, dbUser } = await getValidatedSessionUser();

  if (!session?.user) {
    redirect("/login");
  }

  if (!dbUser) {
    return <StaleSessionReset userId={session.user.id} />;
  }

  const initialUser: UserSummary = {
    id: dbUser.id,
    name: dbUser.name ?? null,
    username: dbUser.username || dbUser.email.split("@")[0] || "user",
    connectCode: dbUser.connectCode ?? null,
    email: dbUser.email,
    image: dbUser.image ?? null,
    role: dbUser.role,
    isOnline: true,
    lastSeen: new Date().toISOString(),
  };

  return (
    <PasscodeGate
      initialUser={initialUser}
      hasPasscode={Boolean(dbUser.passcodeHash)}
    />
  );
}

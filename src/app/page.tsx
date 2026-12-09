import { redirect } from "next/navigation";
import { getValidatedSessionUser } from "@/lib/auth";
import { StaleSessionReset } from "@/components/auth/StaleSessionReset";

export default async function HomePage() {
  const { session, dbUser } = await getValidatedSessionUser();

  if (!session?.user) {
    redirect("/login");
  }

  if (!dbUser) {
    return <StaleSessionReset userId={session.user.id} />;
  }

  redirect("/chat");
}

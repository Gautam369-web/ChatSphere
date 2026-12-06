import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ChatLayout } from "@/components/chat/ChatLayout";
import { UserSummary } from "@/types";
import { UserRole } from "@prisma/client";

export default async function ChatPage() {
  const session = await getServerSession(authOptions);

  if (!session?.user) {
    redirect("/login");
  }

  const initialUser: UserSummary = {
    id: session.user.id,
    name: session.user.name ?? null,
    username: session.user.username || session.user.email?.split("@")[0] || "user",
    connectCode: session.user.connectCode ?? null,
    email: session.user.email || "",
    image: session.user.image ?? null,
    role: (session.user.role as UserRole) || UserRole.USER,
    isOnline: true,
    lastSeen: new Date().toISOString(),
  };

  return <ChatLayout initialUser={initialUser} />;
}

import { InstantChatClient } from "@/components/chat/InstantChatClient";

export default async function InstantChatPage({
  searchParams,
}: {
  searchParams: Promise<{ room?: string; create?: string }>;
}) {
  const params = await searchParams;
  return (
    <InstantChatClient
      initialRoomId={params.room || ""}
      autoCreate={params.create === "1"}
    />
  );
}

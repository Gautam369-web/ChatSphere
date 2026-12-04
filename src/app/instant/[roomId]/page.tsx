import { InstantChatClient } from "@/components/chat/InstantChatClient";

export default async function InstantRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>;
}) {
  const { roomId } = await params;
  return <InstantChatClient initialRoomId={roomId} />;
}

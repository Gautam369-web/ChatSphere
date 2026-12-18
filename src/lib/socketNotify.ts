export function resolveSocketServerHttpUrl(): string {
  return (process.env.SOCKET_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001").replace(/\/$/, "");
}

/** Relays real-time delivery/read status updates from serverless API routes to Socket.IO. */
export async function notifySocketServer(
  path: "/internal/delivered" | "/internal/seen" | "/internal/message" | "/internal/call-action",
  payload: Record<string, unknown>
): Promise<void> {
  const baseUrl = resolveSocketServerHttpUrl();
  const secret = process.env.SOCKET_INTERNAL_SECRET;
  if (!secret) return;
  try {
    await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-socket-secret": secret,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-blocking: Postgres already holds durable status when socket server is unreachable
  }
}

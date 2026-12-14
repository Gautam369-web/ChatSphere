const PRODUCTION_FALLBACK_SOCKET_URL = "https://chatsphere-socket-fbcz.onrender.com";

export function resolveSocketServerHttpUrl(): string {
  const configured =
    process.env.SOCKET_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL || "";
  if (configured && configured !== "http://localhost:3001") {
    return configured.replace(/\/$/, "");
  }
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    return PRODUCTION_FALLBACK_SOCKET_URL;
  }
  return (configured || "http://localhost:3001").replace(/\/$/, "");
}

/** Relays real-time delivery/read status updates from serverless API routes to Socket.IO. */
export async function notifySocketServer(
  path: "/internal/delivered" | "/internal/seen",
  payload: Record<string, unknown>
): Promise<void> {
  const baseUrl = resolveSocketServerHttpUrl();
  const secret = process.env.SOCKET_INTERNAL_SECRET;
  try {
    await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(secret ? { "x-socket-secret": secret } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Non-blocking: Postgres already holds durable status when socket server is unreachable
  }
}

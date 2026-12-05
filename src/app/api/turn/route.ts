import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:global.stun.twilio.com:3478" },
];

/**
 * Returns WebRTC ICE server configuration, dynamically fetching ephemeral TURN
 * relay credentials when Metered, Cloudflare Calls, or static TURN env vars are set.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const servers: RTCIceServer[] = [...DEFAULT_ICE_SERVERS];

  // 1. Optional Metered.ca dynamic TURN API
  const meteredDomain = process.env.METERED_DOMAIN;
  const meteredKey = process.env.METERED_SECRET_KEY;
  if (meteredDomain && meteredKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredKey)}`,
        { cache: "no-store", signal: AbortSignal.timeout(2500) }
      );
      if (res.ok) {
        const dynamicServers = await res.json();
        if (Array.isArray(dynamicServers) && dynamicServers.length > 0) {
          return NextResponse.json({ iceServers: [...dynamicServers, ...DEFAULT_ICE_SERVERS] });
        }
      }
    } catch {}
  }

  // 2. Optional Cloudflare Calls dynamic TURN API
  const cfTokenId = process.env.CLOUDFLARE_TURN_TOKEN_ID;
  const cfApiToken = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (cfTokenId && cfApiToken) {
    try {
      const res = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${cfTokenId}/credentials/generate-ice-servers`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${cfApiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ ttl: 86400 }),
          cache: "no-store",
          signal: AbortSignal.timeout(2500),
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          return NextResponse.json({ iceServers: [...data.iceServers, ...DEFAULT_ICE_SERVERS] });
        }
      }
    } catch {}
  }

  // 3. Optional static TURN env configuration (supports comma-separated URLs)
  const staticTurnUrl = process.env.TURN_URL || process.env.NEXT_PUBLIC_TURN_URL;
  if (staticTurnUrl) {
    const urls = staticTurnUrl
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      servers.unshift({
        urls: urls.length === 1 ? urls[0] : urls,
        username: process.env.TURN_USERNAME || process.env.NEXT_PUBLIC_TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || process.env.NEXT_PUBLIC_TURN_CREDENTIAL || undefined,
      });
    }
  }

  return NextResponse.json({ iceServers: servers });
}

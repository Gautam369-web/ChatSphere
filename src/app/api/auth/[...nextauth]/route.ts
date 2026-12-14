import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { authOptions } from "@/lib/auth";

const nextAuthHandler = NextAuth(authOptions);
const SESSION_COOKIE_PREFIXES = [
  "next-auth.session-token",
  "__Secure-next-auth.session-token",
];

type NextAuthRouteContext = { params: Promise<{ nextauth: string[] }> };

async function handleAuth(req: NextRequest, context: NextAuthRouteContext) {
  const { nextauth } = await context.params;
  const res: Response = await nextAuthHandler(req, context);

  // Clear any stale browser session cookie before starting Google OAuth so
  // NextAuth never links a different Google account onto a previously signed-in user.
  if (req.method === "POST" && nextauth?.[0] === "signin" && nextauth?.[1] === "google") {
    const out = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: new Headers(res.headers),
    });
    const toExpire = new Set<string>(SESSION_COOKIE_PREFIXES);
    for (const c of req.cookies.getAll()) {
      if (SESSION_COOKIE_PREFIXES.some((prefix) => c.name.startsWith(prefix))) {
        toExpire.add(c.name);
      }
    }
    for (const name of toExpire) {
      const secureAttr = name.startsWith("__Secure-") ? "; Secure" : "";
      out.headers.append(
        "Set-Cookie",
        `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax${secureAttr}`
      );
    }
    return out;
  }

  return res;
}

export { handleAuth as GET, handleAuth as POST };

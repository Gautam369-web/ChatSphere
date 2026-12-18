import { randomBytes, randomInt } from "node:crypto";
import type { AdapterUser } from "next-auth/adapters";
import { NextAuthOptions, getServerSession } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { loginSchema } from "@/lib/validations/auth";
import { limited } from "@/lib/authLimits";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { sendLoginAlertEmail } from "@/lib/email";
import {
  doesOAuthProfileMatchUser,
  extractUserIdFromMobileIdentifier,
  isValidMobileAuthCode,
  mobileChallenge,
  mobileToken,
} from "@/lib/mobileAuth";
import { sanitizeJwtAvatarUrl } from "@/lib/privacy";

const adapter = PrismaAdapter(prisma);

export const authOptions: NextAuthOptions = {
  adapter: {
    ...adapter,
    // Only verified Google profiles reach adapter creation. Credentials register separately.
    async createUser(data: Omit<AdapterUser, "id">) {
      const prefix = data.email.split("@")[0].toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 20);
      for (let attempt = 0; ; attempt++) {
        try {
          return await adapter.createUser!({
            ...data,
            emailVerified: new Date(),
            username: (prefix || "user") + "_" + randomBytes(4).toString("hex"),
            connectCode: randomInt(10000, 100000).toString(),
          });
        } catch (err) {
          const conflict = err as { code?: string; meta?: { target?: string[] } };
          if (attempt >= 4 || conflict.code !== "P2002" ||
              !conflict.meta?.target?.some(field => field === "username" || field === "connectCode")) throw err;
        }
      }
    },
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    ...(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
      ? [
          GoogleProvider({
            clientId: process.env.GOOGLE_CLIENT_ID.trim(),
            clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
            checks: ["pkce", "state"],
            authorization: {
              params: {
                prompt: "select_account",
              },
            },
            profile(profile) {
              return {
                id: profile.sub,
                name: profile.name,
                email: profile.email.trim().toLowerCase(),
                image: profile.picture,
                username: profile.email.split("@")[0],
                role: "USER",
              };
            },
          }),
        ]
      : []),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;
        const email = parsed.data.email.trim().toLowerCase();
        if (limited("login", email, 12)) throw new Error("RateLimited");
        const user = await prisma.user.findUnique({ where: { email } });
        // Keep the bcrypt work comparable even for unknown and Google-only accounts.
        const valid = await bcrypt.compare(parsed.data.password,
          user?.password || "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy");
        if (!user?.password || !valid) return null;

        if (!user.emailVerified) {
          throw new Error("UNVERIFIED_EMAIL");
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username || user.email.split("@")[0],
          connectCode: user.connectCode || Math.floor(10000 + Math.random() * 90000).toString(),
          image: sanitizeJwtAvatarUrl(user.image),
          role: user.role,
        };
      },
    }),
    CredentialsProvider({
      id: "mobile-handoff",
      name: "MobileHandoff",
      credentials: {
        code: { label: "Code", type: "text" },
        verifier: { label: "Verifier", type: "password" },
      },
      async authorize(credentials) {
        const rawCode = credentials?.code?.trim();
        const verifier = credentials?.verifier;
        if (!isValidMobileAuthCode(rawCode) || !isValidMobileAuthCode(verifier)) {
          throw new Error("Invalid or expired Google sign-in code");
        }

        const token = mobileToken(rawCode, mobileChallenge(verifier));
        const record = await prisma.verificationToken.findUnique({
          where: { token },
        });
        const now = new Date();
        const userId = extractUserIdFromMobileIdentifier(record?.identifier);
        if (!record || !userId || record.expires <= now) {
          throw new Error("Google sign-in session expired. Please try again.");
        }

        // Atomic single-use claim so the code cannot be replayed
        const claimed = await prisma.verificationToken.deleteMany({
          where: {
            token,
            identifier: record.identifier,
            expires: { gt: now },
          },
        });
        if (claimed.count !== 1) {
          throw new Error("Google sign-in code was already used.");
        }

        const user = await prisma.user.findUnique({
          where: { id: userId },
        });
        if (!user) {
          throw new Error("Account not found");
        }

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username || user.email.split("@")[0],
          connectCode: user.connectCode || Math.floor(10000 + Math.random() * 90000).toString(),
          image: sanitizeJwtAvatarUrl(user.image),
          role: user.role,
        };
      },
    }),
  ],
  events: {
    async signIn({ account, user, isNewUser }) {
      if (account?.provider !== "google" || !user.email) return;
      await sendLoginAlertEmail({
        eventType: isNewUser ? "NEW_USER_REGISTERED" : "USER_LOGIN",
        name: user.name, email: user.email, provider: "Google",
      }).catch(() => {});
    },
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const google = profile as { email?: string; email_verified?: boolean } | undefined;
        if (google?.email_verified !== true || !doesOAuthProfileMatchUser(user.email, google.email)) {
          return "/login?error=OAuthAccountMismatch";
        }
        // NextAuth otherwise links new providers to the currently signed-in user.
        const current = await getServerSession(authOptions);
        if (current?.user && !doesOAuthProfileMatchUser(current.user.email, google.email)) {
          return "/login?error=OAuthAccountMismatch";
        }
      } else if (user.email && account?.provider !== "mobile-handoff") {
        await sendLoginAlertEmail({
          eventType: "USER_LOGIN",
          name: user.name,
          email: user.email,
          username: (user as any).username,
          provider: account?.provider || "Credentials",
        }).catch(() => {});
      }
      return true;
    },
    async jwt({ token, user, trigger, account }) {
      if (user) {
        token.googleLoginAt = account?.provider === "google" ? Date.now() : undefined;
        token.id = user.id;
        token.username = (user as any).username;
        token.role = (user as any).role;
        token.connectCode = (user as any).connectCode;
        token.picture = sanitizeJwtAvatarUrl((user as any).image ?? token.picture);

        if (!token.connectCode || !token.username) {
          try {
            const dbUser = await prisma.user.findUnique({
              where: { id: user.id },
            });
            if (dbUser) {
              token.username = dbUser.username || dbUser.email.split("@")[0];
              token.connectCode =
                dbUser.connectCode ||
                Math.floor(10000 + Math.random() * 90000).toString();
            }
          } catch {}
        }
      }

      if (trigger === "update" && typeof token.id === "string") {
        const fresh = await prisma.user.findUnique({
          where: { id: token.id },
          select: { name: true, username: true, connectCode: true, image: true },
        });
        if (fresh) Object.assign(token, {
          name: fresh.name, username: fresh.username, connectCode: fresh.connectCode, picture: fresh.image,
        });
      }

      token.picture = sanitizeJwtAvatarUrl(
        typeof token.picture === "string" ? token.picture : null
      );

      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.googleLoginAt = typeof token.googleLoginAt === "number" ? token.googleLoginAt : undefined;
        session.user.id = token.id as string;
        session.user.username = token.username as string;
        session.user.role = token.role as string;
        session.user.connectCode = token.connectCode as string;
        session.user.image = sanitizeJwtAvatarUrl(
          typeof token.picture === "string" ? token.picture : session.user.image
        );
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export async function getValidatedSessionUser() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return { session: null, dbUser: null };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      username: true,
      connectCode: true,
      email: true,
      image: true,
      role: true,
      passcodeHash: true,
    },
  });

  return { session, dbUser };
}

export default authOptions;

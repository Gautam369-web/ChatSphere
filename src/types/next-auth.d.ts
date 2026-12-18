import { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    googleLoginAt?: number;
    user: {
      id: string;
      username: string;
      role: string;
      connectCode?: string;
    } & DefaultSession["user"];
  }

  interface User {
    id: string;
    username: string;
    role: string;
    connectCode?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    username: string;
    role: string;
    connectCode?: string;
  }
}

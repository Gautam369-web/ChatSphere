import { readFileSync } from "node:fs";
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from "next/constants.js";

function readAppPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync("./package.json", "utf8"));
    return typeof pkg?.version === "string" && pkg.version ? pkg.version : "1.0.11";
  } catch {
    return "1.0.11";
  }
}

function readPersistedBuildId() {
  try {
    const id = readFileSync(".next/BUILD_ID", "utf8").trim();
    return id || null;
  } catch {
    return null;
  }
}

/** @type {(phase: string) => import('next').NextConfig} */
export default function nextConfig(phase) {
  const version = readAppPackageVersion();
  const vercelId =
    process.env.VERCEL_DEPLOYMENT_ID ||
    (process.env.VERCEL_GIT_COMMIT_SHA
      ? process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 8)
      : "");

  let buildId = "dev";
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    buildId = "dev";
  } else if (phase === PHASE_PRODUCTION_BUILD) {
    buildId = vercelId || Date.now().toString(36);
  } else {
    buildId = vercelId || readPersistedBuildId() || version;
  }

  return {
    reactStrictMode: true,
    devIndicators: false, // Keep the bottom-left attachment control reachable on phones.
    compress: true,
    poweredByHeader: false,
    ...(phase === PHASE_PRODUCTION_BUILD && buildId !== "dev"
      ? { generateBuildId: async () => buildId }
      : {}),
    env: {
      NEXT_PUBLIC_APP_VERSION: version,
      NEXT_PUBLIC_APP_BUILD_ID: buildId,
    },
    experimental: {
      optimizePackageImports: ["lucide-react", "emoji-picker-react", "framer-motion", "date-fns"],
    },
    images: {
      remotePatterns: [
        { protocol: "https", hostname: "**" },
        { protocol: "http", hostname: "**" },
      ],
    },
    async headers() {
      return [
        {
          source: "/manifest.json",
          headers: [
            { key: "Content-Type", value: "application/manifest+json; charset=utf-8" },
            { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          ],
        },
        {
          source: "/sw.js",
          headers: [
            { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
            { key: "Service-Worker-Allowed", value: "/" },
          ],
        },
      ];
    },
  };
}

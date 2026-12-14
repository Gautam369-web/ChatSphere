import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

function resolveRuntimeBuildId(): string {
  const vercelBuildId =
    process.env.VERCEL_DEPLOYMENT_ID ||
    (process.env.VERCEL_GIT_COMMIT_SHA
      ? process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 8)
      : "");
  if (vercelBuildId) return vercelBuildId;

  try {
    const diskBuildId = readFileSync(
      path.join(process.cwd(), ".next", "BUILD_ID"),
      "utf8"
    ).trim();
    if (diskBuildId) return diskBuildId;
  } catch {
    // Ignore if .next/BUILD_ID is absent in serverless or dev environments
  }

  return process.env.NEXT_PUBLIC_APP_BUILD_ID || "dev";
}

export async function GET() {
  const version = process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0";
  const buildId =
    process.env.NODE_ENV === "development" ? "dev" : resolveRuntimeBuildId();

  return NextResponse.json(
    { version, buildId },
    {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=60",
      },
    }
  );
}

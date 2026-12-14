import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseAndroidApkReleaseTag } from "@/lib/utils";

export const dynamic = "force-dynamic";

const DEFAULT_APK_REPO = "Gautam369-web/ChatSphere";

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

async function resolveLatestAndroidRelease(): Promise<{
  versionCode: number;
  versionName: string;
  apkUrl: string;
} | null> {
  if (process.env.NODE_ENV === "development") {
    return null;
  }

  const repo = (process.env.GITHUB_APK_REPO || DEFAULT_APK_REPO).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }

  try {
    const res = await fetch(`https://github.com/${repo}/releases/latest`, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      const parsed = parseAndroidApkReleaseTag(location);
      if (parsed) {
        return {
          versionCode: parsed.versionCode,
          versionName: parsed.versionName,
          apkUrl: `https://github.com/${repo}/releases/download/${parsed.tag}/chatsphere-android.apk`,
        };
      }
    }
  } catch {
    // Fall back silently if GitHub releases cannot be reached
  }

  return null;
}

export async function GET() {
  const version = process.env.NEXT_PUBLIC_APP_VERSION || "1.0.0";
  const buildId =
    process.env.NODE_ENV === "development" ? "dev" : resolveRuntimeBuildId();
  const android = await resolveLatestAndroidRelease();

  return NextResponse.json(
    { version, buildId, android },
    {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=120, stale-while-revalidate=60",
      },
    }
  );
}

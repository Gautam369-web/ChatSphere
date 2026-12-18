import { NextResponse } from "next/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseAndroidApkReleaseTag } from "@/lib/utils";

export const dynamic = "force-dynamic";

const DEFAULT_APK_REPO = "Gautam369-web/ChatSphere";
const ANDROID_RELEASE_CACHE_TTL_MS = 10 * 60 * 1000;

interface AndroidReleasePayload {
  versionCode: number;
  versionName: string;
  apkUrl: string;
}

let cachedAndroidRelease: {
  repo: string;
  expiresAt: number;
  value: AndroidReleasePayload | null;
} | null = null;

let cachedPackageVersion: string | null = null;
function resolvePackageVersion(): string {
  if (cachedPackageVersion) return cachedPackageVersion;
  try {
    const raw = readFileSync(path.join(process.cwd(), "package.json"), "utf8");
    const pkg = JSON.parse(raw);
    if (typeof pkg?.version === "string" && pkg.version) {
      cachedPackageVersion = pkg.version;
      return pkg.version;
    }
  } catch {
    // Ignore read error in restricted bundles
  }
  return "1.0.11";
}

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

async function resolveLatestAndroidRelease(): Promise<AndroidReleasePayload | null> {
  if (process.env.NODE_ENV === "development") {
    return null;
  }

  const repo = (process.env.GITHUB_APK_REPO || DEFAULT_APK_REPO).trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }

  const now = Date.now();
  if (
    cachedAndroidRelease &&
    cachedAndroidRelease.repo === repo &&
    cachedAndroidRelease.expiresAt > now
  ) {
    return cachedAndroidRelease.value;
  }

  try {
    const res = await fetch(`https://github.com/${repo}/releases/latest`, {
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      const parsed = parseAndroidApkReleaseTag(location);
      if (parsed) {
        const value: AndroidReleasePayload = {
          versionCode: parsed.versionCode,
          versionName: parsed.versionName,
          apkUrl: `https://github.com/${repo}/releases/download/${parsed.tag}/chatsphere-android.apk`,
        };
        cachedAndroidRelease = {
          repo,
          expiresAt: now + ANDROID_RELEASE_CACHE_TTL_MS,
          value,
        };
        return value;
      }
    }
  } catch {
    // Fall back silently if GitHub releases cannot be reached
  }

  cachedAndroidRelease = {
    repo,
    expiresAt: now + 60_000,
    value: null,
  };
  return null;
}

export async function GET() {
  const version = process.env.NEXT_PUBLIC_APP_VERSION || resolvePackageVersion();
  const buildId =
    process.env.NODE_ENV === "development" ? "dev" : resolveRuntimeBuildId();
  const android = await resolveLatestAndroidRelease();

  return NextResponse.json(
    { version, buildId, android },
    {
      headers: {
        // Never let CDN or browser cache a stale buildId across deploys
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}

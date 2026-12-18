import crypto from "node:crypto";

export const FCM_ENDPOINT_PREFIX = "fcm://";

export function isFcmEndpoint(endpoint?: string | null): boolean {
  return typeof endpoint === "string" && endpoint.startsWith(FCM_ENDPOINT_PREFIX);
}

export function buildFcmEndpoint(token: string): string {
  return `${FCM_ENDPOINT_PREFIX}${token.trim()}`;
}

export function extractFcmToken(endpoint?: string | null): string | null {
  if (!isFcmEndpoint(endpoint)) return null;
  const token = endpoint!.slice(FCM_ENDPOINT_PREFIX.length).trim();
  return token || null;
}

interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function readServiceAccountFromEnv(): FirebaseServiceAccount | null {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const decoded = rawJson.startsWith("{")
        ? rawJson
        : Buffer.from(rawJson, "base64").toString("utf8");
      const parsed = JSON.parse(decoded) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
      };
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        return {
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          privateKey: parsed.private_key.replace(/\\n/g, "\n"),
        };
      }
    } catch {
      console.error("Invalid FIREBASE_SERVICE_ACCOUNT_JSON format");
      return null;
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

export function isFcmConfigured(): boolean {
  return readServiceAccountFromEnv() !== null;
}

async function getFcmAccessToken(sa: FirebaseServiceAccount): Promise<string> {
  const now = Date.now();
  if (cachedAccessToken && now < cachedAccessToken.expiresAtMs - 120_000) {
    return cachedAccessToken.token;
  }

  const iat = Math.floor(now / 1000);
  const exp = iat + 3600;
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp,
    })
  ).toString("base64url");
  const signingInput = `${header}.${claims}`;
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(signingInput)
    .sign(sa.privateKey, "base64url");
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
    signal: AbortSignal.timeout(6000),
  });
  if (!tokenRes.ok) {
    throw new Error(`FCM OAuth token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error("FCM OAuth response missing access_token");
  }

  const ttlSec = typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : 3600;
  cachedAccessToken = {
    token: tokenJson.access_token,
    expiresAtMs: Date.now() + ttlSec * 1000,
  };
  return cachedAccessToken.token;
}

export async function sendFcmDataMessage(
  fcmToken: string,
  payloadObj: Record<string, unknown>,
  options?: { ttlSeconds?: number; collapseKey?: string }
): Promise<{ ok: boolean; removeToken?: boolean; error?: string }> {
  const sa = readServiceAccountFromEnv();
  if (!sa) {
    return { ok: false, error: "FCM credentials not configured" };
  }

  // FCM HTTP v1 data values must all be strings (data-only wakes FirebaseMessagingService even when killed)
  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(payloadObj)) {
    if (v !== undefined && v !== null) {
      stringData[k] = typeof v === "string" ? v : String(v);
    }
  }

  const ttlSeconds =
    typeof options?.ttlSeconds === "number" && options.ttlSeconds >= 0
      ? Math.round(options.ttlSeconds)
      : 86400;

  const accessToken = await getFcmAccessToken(sa);
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: fcmToken,
          android: {
            priority: "HIGH",
            ttl: `${ttlSeconds}s`,
            ...(options?.collapseKey ? { collapse_key: options.collapseKey.slice(0, 64) } : {}),
          },
          data: stringData,
        },
      }),
      signal: AbortSignal.timeout(6000),
    }
  );

  if (res.ok) {
    return { ok: true };
  }

  const errBody = await res.text().catch(() => "");
  const isUnregistered =
    res.status === 404 ||
    res.status === 410 ||
    errBody.includes("UNREGISTERED") ||
    errBody.includes("registration-token-not-registered");
  return {
    ok: false,
    removeToken: isUnregistered,
    error: `FCM HTTP ${res.status}: ${errBody.slice(0, 160)}`,
  };
}

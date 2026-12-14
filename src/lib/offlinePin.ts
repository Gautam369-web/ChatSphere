export const OFFLINE_PIN_STORAGE_PREFIX = "chatsphere_offline_pin_";

const PBKDF2_ITERATIONS = 100_000;

interface StoredPinVerifier {
  v: 1;
  salt: string;
  hash: string;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function derivePinHashHex(
  userId: string,
  pin: string,
  saltHex: string
): Promise<string | null> {
  const cryptoObj = typeof globalThis !== "undefined" ? globalThis.crypto : undefined;
  if (!cryptoObj?.subtle || !/^\d{4}$/.test(pin) || !userId || !saltHex) {
    return null;
  }

  const encoder = new TextEncoder();
  const keyMaterial = await cryptoObj.subtle.importKey(
    "raw",
    encoder.encode(`${userId}:${pin}`),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltBytes = fromHex(saltHex);
  const bits = await cryptoObj.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return toHex(new Uint8Array(bits));
}

export async function saveOfflinePinVerifier(
  userId: string,
  pin: string
): Promise<boolean> {
  if (
    typeof globalThis === "undefined" ||
    typeof globalThis.localStorage === "undefined" ||
    !globalThis.crypto?.getRandomValues ||
    !/^\d{4}$/.test(pin) ||
    !userId
  ) {
    return false;
  }

  try {
    const saltBytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(saltBytes);
    const salt = toHex(saltBytes);
    const hash = await derivePinHashHex(userId, pin, salt);
    if (!hash) return false;
    const payload: StoredPinVerifier = { v: 1, salt, hash };
    globalThis.localStorage.setItem(
      `${OFFLINE_PIN_STORAGE_PREFIX}${userId}`,
      JSON.stringify(payload)
    );
    return true;
  } catch {
    return false;
  }
}

export async function verifyOfflinePin(
  userId: string,
  pin: string
): Promise<"matched" | "invalid" | "unavailable"> {
  if (
    typeof globalThis === "undefined" ||
    typeof globalThis.localStorage === "undefined" ||
    !userId ||
    !/^\d{4}$/.test(pin)
  ) {
    return "unavailable";
  }

  try {
    const raw = globalThis.localStorage.getItem(`${OFFLINE_PIN_STORAGE_PREFIX}${userId}`);
    if (!raw) return "unavailable";
    const parsed = JSON.parse(raw) as Partial<StoredPinVerifier>;
    if (parsed.v !== 1 || typeof parsed.salt !== "string" || typeof parsed.hash !== "string") {
      return "unavailable";
    }
    const candidateHash = await derivePinHashHex(userId, pin, parsed.salt);
    if (!candidateHash) return "unavailable";
    return timingSafeEqualHex(candidateHash, parsed.hash) ? "matched" : "invalid";
  } catch {
    return "unavailable";
  }
}

export function clearOfflinePinVerifiers(userId?: string): void {
  if (typeof globalThis === "undefined" || typeof globalThis.localStorage === "undefined") {
    return;
  }
  try {
    if (userId) {
      globalThis.localStorage.removeItem(`${OFFLINE_PIN_STORAGE_PREFIX}${userId}`);
    }
    Object.keys(globalThis.localStorage).forEach((key) => {
      if (key.startsWith(OFFLINE_PIN_STORAGE_PREFIX)) {
        globalThis.localStorage.removeItem(key);
      }
    });
  } catch {}
}

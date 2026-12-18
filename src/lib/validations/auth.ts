import { z } from "zod";

export const MAX_AVATAR_DATA_URI_LENGTH = 160_000;

const SAFE_AVATAR_DATA_URI_RE =
  /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

/** Validates uploaded data-URI avatars, relative app icons, or http(s) URLs without allowing XSS/SVG scripts. */
export function isSafeAvatarImageValue(val?: string | null): boolean {
  if (val == null || val === "") return true;
  const trimmed = val.trim();
  if (!trimmed) return true;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed.length <= 512 && !trimmed.includes("..");
  }

  if (trimmed.startsWith("data:")) {
    return trimmed.length <= MAX_AVATAR_DATA_URI_LENGTH && SAFE_AVATAR_DATA_URI_RE.test(trimmed);
  }

  if (trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const passcodeField = z
  .string()
  .regex(/^\d{4}$/, "Passcode must be exactly 4 digits");

export const registerSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(50),
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores"),
  email: z.string().email("Invalid email address"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(100),
  passcode: passcodeField,
});

export const passcodeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify"),
    passcode: passcodeField,
  }),
  z.object({
    action: z.literal("setup"),
    passcode: passcodeField,
    currentPasscode: passcodeField.optional(),
  }),
  z.object({
    action: z.literal("request_reset_otp"),
  }),
  z.object({
    action: z.literal("reset_with_otp"),
    otp: z.string().regex(/^\d{6}$/, "Enter the 6-digit OTP code"),
    passcode: passcodeField,
  }),
]);

export const loginSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(1, "Password is required").max(100),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(50).optional(),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters")
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores")
    .optional(),
  bio: z.string().max(200).optional().nullable(),
  statusMessage: z.string().max(100).optional().nullable(),
  image: z
    .string()
    .trim()
    .refine((val) => isSafeAvatarImageValue(val), {
      message: "Avatar must be a valid image URL or PNG/JPEG/WebP upload under 120 KB",
    })
    .optional()
    .nullable(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  soundEnabled: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  privacyLastSeen: z.enum(["everyone", "contacts", "nobody"]).optional(),
  privacyReadReceipts: z.boolean().optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email address"),
});

export const resetPasswordSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(6, "Password must be at least 6 characters").max(100),
});

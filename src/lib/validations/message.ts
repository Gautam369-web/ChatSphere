import { z } from "zod";

export const MAX_TEXT_MESSAGE_LENGTH = 25000;
export const MAX_MEDIA_URL_LENGTH = 4_300_000;

export const sendMessageSchema = z.object({
  id: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{8,64}$/, "Invalid message ID format")
    .optional(),
  content: z.string().max(MAX_TEXT_MESSAGE_LENGTH).optional().nullable(),
  type: z
    .enum(["TEXT", "IMAGE", "VIDEO", "AUDIO", "FILE", "VOICE", "SYSTEM", "CALL"])
    .default("TEXT"),
  replyToId: z.string().optional().nullable(),
  mediaUrl: z
    .string()
    .max(MAX_MEDIA_URL_LENGTH, "Attachment exceeds the 3 MB free-plan limit")
    .refine(
      (val) =>
        val === "" ||
        val.startsWith("http://") ||
        val.startsWith("https://") ||
        val.startsWith("data:") ||
        val.startsWith("blob:") ||
        val.startsWith("/"),
      { message: "Invalid media URL format" }
    )
    .optional()
    .nullable(),
  fileName: z.string().max(500).optional().nullable(),
  fileSize: z.number().int().nonnegative().optional().nullable(),
  voiceDuration: z.number().int().nonnegative().optional().nullable(),
  voiceWaveform: z.string().optional().nullable(),
  isForwarded: z.boolean().optional().default(false),
});

export const editMessageSchema = z.object({
  content: z.string().min(1, "Message cannot be empty").max(MAX_TEXT_MESSAGE_LENGTH),
});

export const reactionSchema = z.object({
  emoji: z.string().min(1).max(10),
});

export const createConversationSchema = z.object({
  recipientId: z.string().optional(), // for 1-to-1
  isGroup: z.boolean().default(false),
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
  memberIds: z.array(z.string()).optional(),
  isPublic: z.boolean().default(false),
  isChannel: z.boolean().default(false),
});

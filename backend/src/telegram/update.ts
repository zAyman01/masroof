import { z } from "zod";

const telegramId = z.union([z.number().safe(), z.string()]).transform((id) => String(id));
const optionalNonNegativeInteger = z.number().int().nonnegative().optional();

const telegramUserSchema = z.object({ id: telegramId }).passthrough();
const telegramChatSchema = z.object({ id: telegramId, type: z.string() }).passthrough();

const telegramVoiceSchema = z
  .object({
    file_id: z.string(),
    duration: z.number().int().nonnegative(),
    mime_type: z.string().optional(),
    file_size: optionalNonNegativeInteger,
  })
  .passthrough();

const telegramAudioSchema = telegramVoiceSchema.extend({ file_name: z.string().optional() });
const telegramPhotoSchema = z
  .object({ file_id: z.string(), width: z.number().int(), height: z.number().int(), file_size: optionalNonNegativeInteger })
  .passthrough();
const telegramDocumentSchema = z
  .object({
    file_id: z.string(),
    file_name: z.string().optional(),
    mime_type: z.string().optional(),
    file_size: optionalNonNegativeInteger,
  })
  .passthrough();

const telegramMessageSchema = z
  .object({
    message_id: z.number().int(),
    chat: telegramChatSchema,
    from: telegramUserSchema.optional(),
    text: z.string().optional(),
    caption: z.string().optional(),
    media_group_id: z.string().optional(),
    voice: telegramVoiceSchema.optional(),
    audio: telegramAudioSchema.optional(),
    photo: z.array(telegramPhotoSchema).optional(),
    document: telegramDocumentSchema.optional(),
  })
  .passthrough();

const telegramCallbackQuerySchema = z
  .object({
    id: z.string(),
    from: telegramUserSchema,
    message: telegramMessageSchema.optional(),
    data: z.string().optional(),
  })
  .passthrough();

export const telegramUpdateSchema = z
  .object({
    update_id: z.number().int(),
    message: telegramMessageSchema.optional(),
    callback_query: telegramCallbackQuerySchema.optional(),
  })
  .passthrough();

export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;
export type TelegramMessage = z.infer<typeof telegramMessageSchema>;
export type TelegramCallbackQuery = z.infer<typeof telegramCallbackQuerySchema>;

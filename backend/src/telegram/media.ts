import { CONFIG } from "@masroof/domain/config";
import { MissingWhisperKeyError, transcribeWithWhisper, whisperConfigured, whisperPromptFor } from "../ai/whisper";
import { insertEvidence } from "../db/repo";
import { normalizeEvidenceImage, evidenceStorage, UnsupportedImageError } from "../storage";
import { enforceRateLimit } from "../rate-limit";
import type { TelegramMessage } from "./update";
import type { TelegramDeps } from "./handler";

const TELEGRAM_FILE_LIMIT = 20 * 1024 * 1024;

export type ExtractedAudio = { fileId: string; mimeType: string; fileName: string; durationSec: number; declaredSize?: number };
export type ExtractedImage = { fileId: string; mimeType?: string; fileName?: string; declaredSize?: number };

export function extractAudio(message: TelegramMessage): ExtractedAudio | null {
  if (message.voice) {
    return {
      fileId: message.voice.file_id,
      mimeType: message.voice.mime_type ?? "audio/ogg",
      fileName: "voice.ogg",
      durationSec: message.voice.duration,
      declaredSize: message.voice.file_size,
    };
  }
  if (message.audio) {
    return {
      fileId: message.audio.file_id,
      mimeType: message.audio.mime_type ?? "application/octet-stream",
      fileName: message.audio.file_name ?? "audio",
      durationSec: message.audio.duration,
      declaredSize: message.audio.file_size,
    };
  }
  return null;
}

export function extractImage(message: TelegramMessage): ExtractedImage | null {
  if (message.photo?.length) {
    const photo = [...message.photo].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return { fileId: photo.file_id, mimeType: "image/jpeg", fileName: "receipt.jpg", declaredSize: photo.file_size };
  }
  if (message.document?.mime_type?.toLowerCase().startsWith("image/")) {
    return {
      fileId: message.document.file_id,
      mimeType: message.document.mime_type,
      fileName: message.document.file_name,
      declaredSize: message.document.file_size,
    };
  }
  return null;
}

export async function transcribeTelegramAudio(audio: ExtractedAudio, deps: TelegramDeps, userId: number): Promise<string> {
  if (!whisperConfigured()) throw new MissingWhisperKeyError();
  if (audio.durationSec > CONFIG.capture.maxAudioSeconds || (audio.declaredSize ?? 0) > CONFIG.capture.maxAudioBytes) throw new Error("audio too large");
  if ((audio.declaredSize ?? 0) > TELEGRAM_FILE_LIMIT) throw new Error("audio too large");

  const allowed = await enforceRateLimit(deps.db, `user:${userId}`, "parse_audio", deps.now());
  if (!allowed.allowed) throw new Error("rate limited");

  const file = await deps.telegram.getFile(audio.fileId);
  if ((file.fileSize ?? audio.declaredSize ?? 0) > CONFIG.capture.maxAudioBytes) throw new Error("audio too large");
  const bytes = await deps.telegram.downloadFile(file.filePath);
  if (bytes.length === 0 || bytes.length > CONFIG.capture.maxAudioBytes) throw new Error("audio too large");

  const profile = await deps.db.getUser(userId);
  const lang = profile?.language === "en" ? "en" : "ar";
  return (await transcribeWithWhisper({ data: bytes, mimeType: audio.mimeType, fileName: audio.fileName, prompt: whisperPromptFor(lang) })).text;
}

export async function storeTelegramReceipt(image: ExtractedImage, deps: TelegramDeps, userId: number): Promise<number> {
  if ((image.declaredSize ?? 0) > CONFIG.capture.maxImageBytes || (image.declaredSize ?? 0) > TELEGRAM_FILE_LIMIT) throw new UnsupportedImageError();

  const allowed = await enforceRateLimit(deps.db, `user:${userId}`, "evidence", deps.now());
  if (!allowed.allowed) throw new Error("rate limited");

  const file = await deps.telegram.getFile(image.fileId);
  if ((file.fileSize ?? image.declaredSize ?? 0) > CONFIG.capture.maxImageBytes) throw new UnsupportedImageError();
  const bytes = await deps.telegram.downloadFile(file.filePath);
  if (bytes.length === 0 || bytes.length > CONFIG.capture.maxImageBytes) throw new UnsupportedImageError();

  const normalized = await normalizeEvidenceImage({ data: bytes, mimeType: image.mimeType ?? "application/octet-stream" });
  const storage = evidenceStorage();
  const path = `${userId}/telegram-${crypto.randomUUID()}.${normalized.extension}`;
  await storage.upload(path, normalized.data, normalized.mimeType);
  try {
    const [evidence] = await insertEvidence(deps.db, userId, [{ storagePath: path, mimeType: normalized.mimeType, sizeBytes: normalized.data.length }]);
    if (!evidence) throw new Error("could not record receipt");
    return evidence.id;
  } catch (error) {
    await storage.remove(path).catch(() => undefined);
    throw error;
  }
}

import { InaudibleAudioError, MissingWhisperKeyError, transcribeWithWhisper, whisperConfigured, whisperPromptFor } from "@/ai/whisper";
import { clientIp, enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { getDb, type Db } from "@/db/client";
import { getUser } from "@/db/repo";
import { CONFIG } from "@masroof/domain/config";

export type AudioInput = { data: Buffer; mimeType: string; language?: "ar" | "en"; prompt?: string };

export type TranscribeDeps = {
  getDb: () => Db | Promise<Db>;
  now: () => Date;
  transcribe: (audio: AudioInput) => Promise<string>;
};

async function transcribe(audio: AudioInput): Promise<string> {
  if (!whisperConfigured()) throw new MissingWhisperKeyError();
  return (await transcribeWithWhisper(audio)).text;
}

export const defaultDeps: TranscribeDeps = { getDb: () => getDb(), now: () => new Date(), transcribe };

const MULTIPART_SLACK = 64 * 1024;
const { maxAudioBytes } = CONFIG.capture;

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function readAudio(req: Request): Promise<AudioInput | Response> {
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    return error(415, "use multipart/form-data");
  }
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxAudioBytes + MULTIPART_SLACK) return error(413, "audio too large");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return error(400, "invalid multipart body");
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob)) return error(400, "missing audio field");
  if (audio.size > maxAudioBytes) return error(413, "audio too large");
  if (audio.size === 0) return error(400, "empty audio");
  const mimeType = audio.type.split(";")[0].trim().toLowerCase();
  if (!mimeType.startsWith("audio/")) return error(415, "audio/* upload required");
  return { data: Buffer.from(await audio.arrayBuffer()), mimeType };
}

/**
 * POST /api/transcribe (multipart `audio`) -> `{ text }`. Voice is always transcribed with Groq
 * Whisper; no model is called and nothing is parsed. Missing `WHISPER_API_KEY` -> 503.
 * Errors: 400 bad input, 409 no profile, 413 too large, 415 wrong type, 429 rate limited, 502, 503.
 */
export async function handleTranscribe(req: Request, userId: number | null, deps: TranscribeDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const db = await deps.getDb();
  const now = deps.now();
  const ip = await enforceRateLimit(db, `ip:${clientIp(req)}`, "ai_ip", now);
  if (!ip.allowed) return rateLimitResponse(ip);
  const decision = await enforceRateLimit(db, `user:${userId}`, "parse_audio", now);
  if (!decision.allowed) return rateLimitResponse(decision);

  const audio = await readAudio(req);
  if (audio instanceof Response) return audio;
  let language: "ar" | "en" = "ar";
  try {
    language = (await getUser(db, userId)).language;
  } catch {
    // Fallback to Arabic if user lookup fails unexpectedly.
  }
  try {
    const text = await deps.transcribe({ ...audio, language, prompt: whisperPromptFor(language) });
    return Response.json({ text });
  } catch (e) {
    if (e instanceof MissingWhisperKeyError) return error(503, "WHISPER_API_KEY not set");
    if (e instanceof InaudibleAudioError) return Response.json({ error: "inaudible audio", code: "inaudible" }, { status: 422 });
    console.error("whisper transcription failed", e instanceof Error ? e.name : typeof e);
    return error(502, "transcription unavailable");
  }
}

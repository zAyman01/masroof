const DEFAULT_WHISPER_BASE_URL = "https://api.groq.com/openai/v1";
const DEFAULT_WHISPER_MODEL = "whisper-large-v3-turbo";

export class MissingWhisperKeyError extends Error {
  constructor() {
    super("WHISPER_API_KEY not set");
    this.name = "MissingWhisperKeyError";
  }
}

export type WhisperTranscriptionInput = {
  data: Buffer;
  mimeType: string;
  fileName?: string;
  language?: string;
  prompt?: string;
};

export type WhisperTranscriptionResult = {
  text: string;
  model: string;
};

function extensionForMime(mimeType: string): string {
  const normalized = mimeType.split(";")[0].trim().toLowerCase();
  if (normalized === "audio/mpeg" || normalized === "audio/mp3") return "mp3";
  if (normalized === "audio/wav" || normalized === "audio/wave" || normalized === "audio/x-wav") return "wav";
  if (normalized === "audio/webm") return "webm";
  if (normalized === "audio/mp4" || normalized === "audio/m4a" || normalized === "audio/x-m4a") return "m4a";
  if (normalized === "audio/ogg") return "ogg";
  if (normalized === "audio/flac") return "flac";
  return "audio";
}

/**
 * LangChain-adjacent speech-to-text wrapper for Whisper-compatible APIs.
 * Uses the OpenAI audio transcription endpoint shape, which also works with
 * OpenAI-compatible providers that implement `/audio/transcriptions`.
 */
export async function transcribeWithWhisper(
  input: WhisperTranscriptionInput,
  env: NodeJS.ProcessEnv = process.env,
): Promise<WhisperTranscriptionResult> {
  const apiKey = env.WHISPER_API_KEY?.trim();
  if (!apiKey) throw new MissingWhisperKeyError();

  const baseURL = (env.WHISPER_BASE_URL?.trim() || DEFAULT_WHISPER_BASE_URL).replace(/\/$/, "");
  const model = env.WHISPER_MODEL?.trim() || DEFAULT_WHISPER_MODEL;
  const ext = extensionForMime(input.mimeType);
  const fileName = input.fileName ?? `audio.${ext}`;

  const form = new FormData();
  const bytes = Uint8Array.from(input.data);
  form.append("file", new Blob([bytes], { type: input.mimeType }), fileName);
  form.append("model", model);
  if (input.language) form.append("language", input.language);
  if (input.prompt) form.append("prompt", input.prompt);

  const res = await fetch(`${baseURL}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Whisper transcription failed (${res.status}): ${detail}`);
  }

  const body = (await res.json()) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) throw new Error("Whisper transcription returned empty text");
  return { text, model };
}

export function whisperConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.WHISPER_API_KEY?.trim());
}

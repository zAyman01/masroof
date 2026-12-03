import { z } from "zod";
import { demoEntries, demoFallbackEnabled } from "@/ai/demo-fallback";
import { checkInput } from "@/ai/guard";
import { MissingApiKeyError, type ModelClient } from "@/ai/model";
import { getGuardModel, getModel } from "@/ai/openrouter-agent";
import { parseEntries, ParseError } from "@/ai/parser";
import { postProcess } from "@/ai/postprocess";
import { listMerchantMemoryKeys, listRecentTxns, getUser } from "@/db/repo";
import { getDb, type Db } from "@/db/client";
import { clientIp, enforceRateLimit, rateLimitResponse } from "@/rate-limit";
import { CONFIG } from "@masroof/domain/config";
import { todayCairo } from "@/lib/today";
import { isConfirmation } from "@/ai/confirm";
import { InaudibleAudioError, MissingWhisperKeyError, transcribeWithWhisper, whisperConfigured, whisperPromptFor } from "@/ai/whisper";

type Audio = { data: Buffer; mimeType: string; language?: "ar" | "en"; prompt?: string };

export type ParseDeps = {
  getClient: () => ModelClient;
  getGuard?: () => ModelClient | null;
  getDb: () => Db | Promise<Db>;
  now: () => Date;
  /** Audio -> transcript. Defaults to the mandatory Groq Whisper call. */
  transcribe?: (audio: Audio) => Promise<string>;
};

async function transcribe(audio: Audio): Promise<string> {
  if (!whisperConfigured()) throw new MissingWhisperKeyError();
  return (await transcribeWithWhisper(audio)).text;
}

export const defaultDeps: ParseDeps = {
  getClient: () => getModel(),
  getGuard: () => getGuardModel(),
  getDb: () => getDb(),
  now: () => new Date(),
  transcribe,
};

const { maxAudioBytes, maxTextChars } = CONFIG.capture;
/** Multipart framing on top of the audio bytes; a declared length above cap + this is rejected unread. */
const MULTIPART_SLACK = 64 * 1024;
const MINUTE_MS = 60_000;

const textBody = z.strictObject({ text: z.string().trim().min(1).max(maxTextChars) });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

type ReadInput = { text?: string; audio?: Audio; pendingConfirm: boolean };

/** Reads the request into typed text or audio, or returns the error response. Audio stays in memory. */
async function readInput(req: Request): Promise<ReadInput | Response> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();

  if (contentType.startsWith("application/json")) {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return error(400, "invalid JSON");
    }
    const parsed = textBody.safeParse(body);
    if (!parsed.success) return error(400, `text must be 1..${maxTextChars} characters`);
    return { text: parsed.data.text, pendingConfirm: false };
  }

  if (contentType.startsWith("multipart/form-data")) {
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
    const mimeType = audio.type.split(";")[0].trim().toLowerCase();
    if (!mimeType.startsWith("audio/")) return error(415, "audio/* upload required");
    if (audio.size === 0) return error(400, "empty audio");
    return {
      audio: { data: Buffer.from(await audio.arrayBuffer()), mimeType },
      pendingConfirm: form.get("pendingConfirm") === "1",
    };
  }

  return error(415, "use application/json or multipart/form-data");
}

/**
 * POST /api/parse. JSON `{ text }` (1..1000 chars) or multipart `audio` (audio/*, <= 5 MB)
 * -> `{ drafts }`. Voice is always transcribed by Groq Whisper first; audio never reaches a
 * model. Input passes the layered guard before the answer model. Errors: 400 bad input,
 * 409 no profile, 413 too large, 415 wrong type, 422 model reply invalid, 429 rate limited,
 * 502 model/transcription call failed, 503 OPENROUTER_API_KEY or WHISPER_API_KEY not set.
 * A blocked turn is `200 { drafts: [], blocked: true, reason }`.
 * With DEMO_PARSE_FALLBACK=1 (non-production), a failed model call returns the cached demo
 * drafts plus `demoFallback: true` instead of 502 (see src/ai/demo-fallback.ts).
 */
export async function handleParse(req: Request, userId: number | null, deps: ParseDeps = defaultDeps): Promise<Response> {
  if (userId === null) return error(409, "no profile");
  const db = await deps.getDb();
  const now = deps.now();

  // Counted before any guard or model work. Voice and text have separate budgets.
  const isAudio = (req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data");
  const ipDecision = await enforceRateLimit(db, `ip:${clientIp(req)}`, "ai_ip", now);
  if (!ipDecision.allowed) return rateLimitResponse(ipDecision);
  const decision = await enforceRateLimit(db, `user:${userId}`, isAudio ? "parse_audio" : "parse_text", now);
  if (!decision.allowed) return rateLimitResponse(decision);

  const read = await readInput(req);
  if (read instanceof Response) return read;

  let text = read.text ?? "";
  try {
    if (read.audio) {
      let language: "ar" | "en" = "ar";
      try {
        language = (await getUser(db, userId)).language;
      } catch {}
      text = await (deps.transcribe ?? transcribe)({ ...read.audio, language, prompt: whisperPromptFor(language) });
      // A short "yes" while a confirm card is open confirms it; it is not a new purchase.
      if (read.pendingConfirm && isConfirmation(text)) return Response.json({ drafts: [], confirmIntent: true });
    }
  } catch (e) {
    if (e instanceof MissingWhisperKeyError) return error(503, "WHISPER_API_KEY not set");
    if (e instanceof InaudibleAudioError) return Response.json({ error: "inaudible audio", code: "inaudible" }, { status: 422 });
    console.error("whisper transcription failed", e instanceof Error ? e.name : typeof e);
    return error(502, "transcription unavailable");
  }

  try {
    const verdict = await checkInput(text, { model: deps.getGuard?.() ?? null });
    if (!verdict.allow) {
      console.warn(`parse blocked: ${verdict.reason}`);
      return Response.json({ drafts: [], blocked: true, reason: verdict.reason });
    }

    const client = deps.getClient();
    const nowMs = now.getTime();
    const ctx = {
      today: todayCairo(now),
      memory: await listMerchantMemoryKeys(db, userId),
      recent: await listRecentTxns(db, userId, nowMs - CONFIG.duplicateWindowMin * MINUTE_MS),
      nowMs,
    };
    // Records whether the model call itself failed, so only quota/network/model errors can
    // trigger the demo fallback (never input guards or reply handling).
    let modelFailed = false;
    const tracked: ModelClient = {
      async generateJson(req) {
        try {
          return await client.generateJson(req);
        } catch (e) {
          modelFailed = true;
          throw e;
        }
      },
    };
    let drafts;
    try {
      drafts = await parseEntries(text, ctx, tracked);
    } catch (e) {
      // Demo-only: a failed model call (quota, network) returns the cached demo parse.
      if (!modelFailed || !demoFallbackEnabled()) throw e;
      const why = e instanceof Error ? `${e.name}: ${e.message}` : typeof e;
      console.warn(`parse: model call failed (${why.slice(0, 200)}), serving DEMO_PARSE_FALLBACK drafts`);
      return Response.json({ drafts: postProcess(demoEntries(ctx.today), ctx), demoFallback: true });
    }
    return Response.json({ drafts });
  } catch (e) {
    if (e instanceof MissingApiKeyError) return error(503, "OPENROUTER_API_KEY not set");
    if (e instanceof ParseError) return error(422, "could not understand the model reply");
    console.error("parse failed", e instanceof Error ? e.name : typeof e);
    return error(502, "model unavailable");
  }
}

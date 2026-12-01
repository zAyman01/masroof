import { z } from "zod";
import { getModel, MissingApiKeyError, type ModelClient } from "@/ai/gemini";
import { demoEntries, demoFallbackEnabled } from "@/ai/demo-fallback";
import { parseEntries, ParseError, type ParseInput } from "@/ai/parser";
import { postProcess } from "@/ai/postprocess";
import { getDb, type Db } from "@/db/client";
import { listMerchantMemoryKeys, listRecentTxns } from "@/db/repo";
import { CONFIG } from "@/domain/config";
import { currentUserId, NoProfileError } from "@/lib/session";
import { todayCairo } from "@/lib/today";
import { MissingWhisperKeyError, transcribeWithWhisper, whisperConfigured } from "@/ai/whisper";

export type ParseDeps = {
  getClient: () => ModelClient;
  getDb: () => Db | Promise<Db> | Promise<Db>;
  now: () => Date;
};

const defaultDeps: ParseDeps = { getClient: () => getModel(), getDb: () => getDb(), now: () => new Date() };

const { maxAudioBytes, maxTextChars } = CONFIG.capture;
/** Multipart framing on top of the audio bytes; a declared length above cap + this is rejected unread. */
const MULTIPART_SLACK = 64 * 1024;
const MINUTE_MS = 60_000;

const textBody = z.strictObject({ text: z.string().trim().min(1).max(maxTextChars) });

function error(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/** Reads the request into a `ParseInput`, or returns the error response. Audio stays in memory. */
async function readInput(req: Request): Promise<ParseInput | Response> {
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
    return { text: parsed.data.text };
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
    return { audio: { data: Buffer.from(await audio.arrayBuffer()), mimeType } };
  }

  return error(415, "use application/json or multipart/form-data");
}

/**
 * POST /api/parse. JSON `{ text }` (1..1000 chars) or multipart `audio` (audio/*, <= 5 MB)
 * -> `{ drafts }`. Errors: 400 bad input, 409 no profile, 413 too large, 415 wrong type,
 * 422 model reply invalid, 502 model call failed, 503 GEMINI_API_KEY not set.
 * With DEMO_PARSE_FALLBACK=1 (non-production), a failed model call returns the cached demo
 * drafts plus `demoFallback: true` instead of 502 (see src/ai/demo-fallback.ts).
 */
export async function handleParse(req: Request, deps: ParseDeps = defaultDeps): Promise<Response> {
  const rawInput = await readInput(req);
  if (rawInput instanceof Response) return rawInput;

  let input: ParseInput = rawInput;
  try {
    if ("audio" in input && input.audio && whisperConfigured()) {
      const transcript = await transcribeWithWhisper(input.audio);
      input = { text: transcript.text };
    }
  } catch (e) {
    if (e instanceof MissingWhisperKeyError) return error(503, "WHISPER_API_KEY not set");
    console.error("whisper transcription failed", e instanceof Error ? e.name : typeof e);
    return error(502, "transcription unavailable");
  }

  try {
    const client = deps.getClient();
    const db = await deps.getDb();
    const userId = await currentUserId(db);
    const now = deps.now();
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
      drafts = await parseEntries(input, ctx, tracked);
    } catch (e) {
      // Demo-only: a failed model call (quota, network) returns the cached demo parse.
      if (!modelFailed || !demoFallbackEnabled()) throw e;
      const why = e instanceof Error ? `${e.name}: ${e.message}` : typeof e;
      console.warn(`parse: model call failed (${why.slice(0, 200)}), serving DEMO_PARSE_FALLBACK drafts`);
      return Response.json({ drafts: postProcess(demoEntries(ctx.today), ctx), demoFallback: true });
    }
    return Response.json({ drafts });
  } catch (e) {
    if (e instanceof MissingApiKeyError) return error(503, "GEMINI_API_KEY not set");
    if (e instanceof NoProfileError) return error(409, "no profile");
    if (e instanceof ParseError) return error(422, "could not understand the model reply");
    console.error("parse failed", e instanceof Error ? e.name : typeof e);
    return error(502, "model unavailable");
  }
}

import { beforeEach, describe, expect, it } from "vitest";
import { InaudibleAudioError, MissingWhisperKeyError } from "@/ai/whisper";
import { getDb, migrate, type Db } from "@/db/client";
import { createUser } from "@/db/repo";
import { handleTranscribe, type TranscribeDeps } from "./handler";

const URL_ = "http://localhost/api/transcribe";
const NOW = new Date(Date.UTC(2026, 2, 15, 12));

let db: Db;
let userId: number;

function deps(over: Partial<TranscribeDeps> = {}): TranscribeDeps {
  return { getDb: () => db, now: () => NOW, transcribe: async () => "اوبر ٢٥٠", ...over };
}

function audioReq(bytes = 1000, type = "audio/webm"): Request {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(bytes)], { type }), "clip.webm");
  return new Request(URL_, { method: "POST", body: form });
}

beforeEach(async () => {
  db = await getDb(":memory:");
  await migrate(db);
  userId = await createUser(db, { name: "Mona", language: "ar", salary: 1_000_000, payDay: 25 });
});

describe("POST /api/transcribe", () => {
  it("transcribes audio with Whisper and returns text only, no parsing", async () => {
    const res = await handleTranscribe(audioReq(), userId, deps());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "اوبر ٢٥٠" });
  });

  it("503 when WHISPER_API_KEY is not set", async () => {
    const res = await handleTranscribe(
      audioReq(),
      userId,
      deps({ transcribe: async () => { throw new MissingWhisperKeyError(); } }),
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "WHISPER_API_KEY not set" });
  });

  it("502 when transcription fails", async () => {
    const res = await handleTranscribe(audioReq(), userId, deps({ transcribe: async () => { throw new Error("x"); } }));
    expect(res.status).toBe(502);
  });

  it("415 on non-audio, 400 on empty, 413 on too large", async () => {
    const wrong = new Request(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect((await handleTranscribe(wrong, userId, deps())).status).toBe(415);
    expect((await handleTranscribe(audioReq(0), userId, deps())).status).toBe(400);
    expect((await handleTranscribe(audioReq(5 * 1024 * 1024 + 1), userId, deps())).status).toBe(413);
  });

  it("409 with no profile", async () => {
    expect((await handleTranscribe(audioReq(), null, deps())).status).toBe(409);
  });

  it("422 with code=inaudible when Whisper detects silence/inaudible audio", async () => {
    const res = await handleTranscribe(
      audioReq(),
      userId,
      deps({
        transcribe: async () => {
          throw new InaudibleAudioError();
        },
      }),
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "inaudible" });
  });

  it("passes the user's language and finance prompt to transcribe", async () => {
    let seenLang: string | undefined;
    let seenPrompt: string | undefined;
    const res = await handleTranscribe(
      audioReq(),
      userId,
      deps({
        transcribe: async (input) => {
          seenLang = input.language;
          seenPrompt = input.prompt;
          return "دفعت ٢٠٠";
        },
      }),
    );
    expect(res.status).toBe(200);
    expect(seenLang).toBe("ar");
    expect(seenPrompt).toContain("مصروف");
  });
});

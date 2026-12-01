/**
 * Voice eval: runs each synthetic clip in tests/voice (NN.webm or NN.mp3, from
 * scripts/gen-voice.py) through parseEntries and prints record-count, amount and
 * category accuracy plus a per-case table.
 *
 *   pnpm eval:voice            audio clips
 *   pnpm eval:voice --text     also runs each case's text through the text path
 *   --delay=MS                 pause between cases (default 2000)
 *
 * Transient failures (429, 5xx, network) are retried 3 times with exponential backoff,
 * honouring the server's retryDelay. A missing clip or a failed case scores as a miss;
 * "evaluated X of N" counts the cases that got a model reply.
 *
 * Exits 0 with "SKIPPED: GEMINI_API_KEY not set" when the key is empty.
 */
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { getModel } from "../src/ai/gemini";
import { parseEntries, type ParseInput } from "../src/ai/parser";
import type { Draft } from "../src/ai/postprocess";
import { todayCairo } from "../src/lib/today";
import { sleep, withRetry } from "./eval-retry";
import { pct, scoreCase, totals, type CaseScore, type Expected } from "./voice-score";

type Case = { id: string; text: string; expected: Expected[] };

const VOICE_DIR = path.resolve(process.cwd(), "tests", "voice");
const RETRIES = 3;
const BACKOFF_MS = 2000;
const DELAY_MS = Number(process.argv.find((a) => a.startsWith("--delay="))?.slice(8) ?? 2000);
const MIME: Record<string, string> = { ".webm": "audio/webm", ".mp3": "audio/mp3" };

function clipFor(id: string): { file: string; mimeType: string } | undefined {
  for (const ext of Object.keys(MIME)) {
    const file = path.join(VOICE_DIR, `${id}${ext}`);
    if (existsSync(file)) return { file, mimeType: MIME[ext] };
  }
  return undefined;
}

function show(drafts: Draft[]): string {
  return drafts.map((d) => `${d.amount / 100}:${d.categoryKey}`).join(", ") || "-";
}

async function run(label: string, cases: Case[], inputFor: (c: Case) => Promise<ParseInput | undefined>) {
  const client = getModel();
  const scores: CaseScore[] = [];
  let evaluated = 0;
  console.log(`\n== ${label} ==`);
  console.log("id | count | amounts | categories | expected | got");
  for (const [i, c] of cases.entries()) {
    if (i > 0 && DELAY_MS > 0) await sleep(DELAY_MS);
    const input = await inputFor(c);
    let drafts: Draft[] = [];
    let err = "";
    if (!input) {
      err = "missing clip";
    } else {
      try {
        drafts = await withRetry(
          () => parseEntries(input, { today: todayCairo(), memory: {}, recent: [], nowMs: Date.now() }, client),
          {
            retries: RETRIES,
            baseMs: BACKOFF_MS,
            onRetry: (e, n, ms) =>
              console.log(`   ${c.id} retry ${n}/${RETRIES} in ${ms} ms (${(e as { status?: number }).status ?? "network"})`),
          },
        );
        evaluated++;
      } catch (e) {
        err = e instanceof Error ? `${e.name}: ${e.message.slice(0, 80)}` : String(e);
      }
    }
    const s = scoreCase(c.expected, drafts);
    scores.push(s);
    const expected = c.expected.map((e) => `${e.amount}:${e.categoryKey}`).join(", ");
    console.log(
      `${c.id} | ${s.countOk ? "ok" : "MISS"} | ${s.amountHits}/${s.expectedItems} | ${s.categoryHits}/${s.expectedItems} | ${expected} | ${err || show(drafts)}`,
    );
  }
  const t = totals(scores);
  console.log(`record count: ${t.countOk}/${t.cases} (${pct(t.countOk, t.cases)})`);
  console.log(`amounts:      ${t.amountHits}/${t.items} (${pct(t.amountHits, t.items)})`);
  console.log(`categories:   ${t.categoryHits}/${t.items} (${pct(t.categoryHits, t.items)})`);
  console.log(`evaluated ${evaluated} of ${t.cases}`);
  if (evaluated < t.cases) console.log(`WARNING: ${t.cases - evaluated} case(s) missing or failed, scored as misses`);
}

async function main() {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.log("SKIPPED: GEMINI_API_KEY not set");
    return;
  }
  const cases = JSON.parse(await readFile(path.join(VOICE_DIR, "cases.json"), "utf8")) as Case[];
  console.log(`model: ${process.env.GEMINI_MODEL || "gemini-3.5-flash"}, cases: ${cases.length}`);
  await run("audio", cases, async (c) => {
    const clip = clipFor(c.id);
    return clip ? { audio: { data: await readFile(clip.file), mimeType: clip.mimeType } } : undefined;
  });
  if (process.argv.includes("--text")) await run("text", cases, async (c) => ({ text: c.text }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Voice eval: runs each synthetic clip in tests/voice (NN.webm or NN.mp3, from
 * scripts/gen-voice.py) through parseEntries and prints record-count, amount and
 * category accuracy plus a per-case table.
 *
 *   pnpm eval:voice            audio clips
 *   pnpm eval:voice --text     also runs each case's text through the text path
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
import { pct, scoreCase, totals, type CaseScore, type Expected } from "./voice-score";

type Case = { id: string; text: string; expected: Expected[] };

const VOICE_DIR = path.resolve(process.cwd(), "tests", "voice");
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
  let errors = 0;
  console.log(`\n== ${label} ==`);
  console.log("id | count | amounts | categories | expected | got");
  for (const c of cases) {
    const input = await inputFor(c);
    if (!input) {
      console.log(`${c.id} | missing clip`);
      continue;
    }
    let drafts: Draft[] = [];
    let err = "";
    try {
      const nowMs = Date.now();
      drafts = await parseEntries(input, { today: todayCairo(), memory: {}, recent: [], nowMs }, client);
    } catch (e) {
      err = e instanceof Error ? `${e.name}: ${e.message.slice(0, 80)}` : String(e);
      errors++;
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
  if (errors > 0) console.log(`WARNING: ${errors}/${t.cases} cases failed with an error (scored as misses); numbers are not a valid eval`);
}

async function main() {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.log("SKIPPED: GEMINI_API_KEY not set");
    return;
  }
  const cases = JSON.parse(await readFile(path.join(VOICE_DIR, "cases.json"), "utf8")) as Case[];
  console.log(`model: ${process.env.GEMINI_MODEL || "gemini-flash-latest"}, cases: ${cases.length}`);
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

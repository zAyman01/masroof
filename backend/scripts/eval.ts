/**
 * Agent eval (SPEC §10): runs the 15 cases in tests/eval/cases.ts through runAgent with the real
 * Gemini, each on a fresh seeded :memory: database, and prints a PASS/FAIL table and a total.
 *
 *   pnpm eval                  all cases
 *   --only=1,4,15              a subset
 *   --delay=MS                 pause between cases (default 2000)
 *   --verbose                  also print each reply and its tool calls
 *
 * Transient failures (429, 5xx, network) are retried 3 times with exponential backoff, honouring
 * the server's retryDelay. A case still failing on 429 / RESOURCE_EXHAUSTED is ERROR(quota), not
 * FAIL; if every case hits the quota it prints "QUOTA: re-run later". Exits 0 with
 * "SKIPPED: GEMINI_API_KEY not set" when the key is empty.
 *
 * Exit code: 0 whenever the run completes, even with FAIL rows. This is a report for humans,
 * not a CI gate: it depends on a live model and its quota. Read the TOTAL line.
 */
import { getModel } from "../src/ai/gemini";
import { todayCairo } from "../src/lib/today";
import { CASES, isQuotaError, runCase, summary, unknownIds, type Status } from "../tests/eval/cases";
import { sleep, withRetry } from "./eval-retry";

const RETRIES = 3;
const BACKOFF_MS = 2000;
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const DELAY_MS = Number(arg("delay") ?? 2000);
const ONLY = arg("only")?.split(",").map(Number);
const VERBOSE = process.argv.includes("--verbose");

const oneLine = (s: string, max = 70) => s.replace(/\s+/g, " ").slice(0, max);

async function main() {
  if (!process.env.GEMINI_API_KEY?.trim()) {
    console.log("SKIPPED: GEMINI_API_KEY not set");
    return;
  }
  const base = getModel();
  const today = todayCairo();
  const unknown = unknownIds(ONLY, CASES);
  if (unknown.length > 0) console.log(`WARNING: unknown --only id(s) ignored: ${unknown.join(",")}`);
  const cases = ONLY ? CASES.filter((c) => ONLY.includes(c.id)) : CASES;
  console.log(`model: ${process.env.GEMINI_MODEL || "gemini-3.5-flash"}, today: ${today}, cases: ${cases.length}`);
  console.log("#  | result       | expect | tools | detail");

  const statuses: Status[] = [];
  for (const [i, c] of cases.entries()) {
    if (i > 0 && DELAY_MS > 0) await sleep(DELAY_MS);
    let status: Status;
    let detail: string;
    let tools = "-";
    try {
      const run = await withRetry(() => runCase(c, base, today), {
        retries: RETRIES,
        baseMs: BACKOFF_MS,
        onRetry: (e, n, ms) => console.log(`   case ${c.id} retry ${n}/${RETRIES} in ${ms} ms (${(e as { status?: number }).status ?? "network"})`),
      });
      status = c.check(run.reply, run.calls, run.delta) ? "PASS" : "FAIL";
      tools = run.calls.map((t) => t.name).join(",") || "-";
      detail = `drafts=${run.reply.drafts?.length ?? 0} delta=${run.delta} "${oneLine(run.reply.text)}"`;
      if (VERBOSE) console.log(`   reply: ${run.reply.text}\n   calls: ${JSON.stringify(run.calls).slice(0, 2000)}`);
    } catch (e) {
      status = isQuotaError(e) ? "ERROR(quota)" : "FAIL";
      detail = e instanceof Error ? `${e.name}: ${oneLine(e.message, 100)}` : String(e);
    }
    statuses.push(status);
    console.log(`${String(c.id).padEnd(2)} | ${status.padEnd(12)} | ${c.expect} | ${tools} | ${detail}`);
  }
  for (const line of summary(statuses)) console.log(line);
}

main().catch((e) => {
  console.error(e instanceof Error ? `${e.name}: ${e.message}` : e);
  process.exit(1);
});

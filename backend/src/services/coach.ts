import type { Db } from "../db/client";
import {
  getFeedback,
  getFindingStates,
  getUser,
  incrementFeedback,
  insertTarget,
  listTargets,
  setFindingState,
  type FindingStateRow,
  type Target,
  type TargetKind,
} from "../db/repo";
import { CONFIG } from "@masroof/domain/config";
import { addDays, advanceCycle, daysElapsed } from "@masroof/domain/cycle";
import { runDetectors } from "@masroof/domain/detectors";
import { confidenceFor, type Finding } from "@masroof/domain/finding";
import { rank } from "@masroof/domain/ranker";
import type { LedgerSnapshot } from "@masroof/domain/snapshot";
import type { Piasters } from "@masroof/domain/types";
import { buildSnapshot } from "./ledger";

const DAYS_PER_WEEK = 7;

/**
 * Progress of an accepted target in the current cycle.
 * `category_cap`: `spent` = this cycle's expenses in the category, `limit` = the cap, basis `cycle`.
 * `weekly_allowance`: `spent` = variable spend in the current cycle-aligned week (cycle days 1-7,
 * 8-14, ...) up to today, counting only from the day the target was accepted when that is later
 * than the week start; `limit` = the weekly allowance, basis `week`.
 * `bill_review` and `goal_boost` have no measurable progress (`null`).
 */
export type TargetProgress = { spent: Piasters; limit: Piasters; basis: "cycle" | "week" };
export type CoachTarget = { target: Target; progress: TargetProgress | null };

export type CoachPayload = {
  /** True when there are too few completed cycles for any finding ("not enough data yet"). */
  suppressed: boolean;
  /** Visible findings, ranked. Dismissed, snoozed and accepted ones are not included. */
  findings: Finding[];
  /** Every accepted target with its progress. */
  targets: CoachTarget[];
};

export type FindingAction = "accept" | "dismiss" | "snooze" | "not_helpful";
export type AcceptTarget = { kind: TargetKind; categoryId?: number | null; amount?: Piasters | null };
export type FindingActionInput = { key: string; action: FindingAction; target?: AcceptTarget };

/** The key does not match a finding the coach currently shows. */
export class FindingNotFoundError extends Error {
  constructor() {
    super("No such finding");
    this.name = "FindingNotFoundError";
  }
}

/** `accept` needs a target. */
export class MissingTargetError extends Error {
  constructor() {
    super("accept needs a target");
    this.name = "MissingTargetError";
  }
}

/**
 * A finding key is `${type}:${seriesKey}:${cycleStart}` and the cycle start moves every cycle, so
 * hiding must match the series (`${type}:${seriesKey}`), not the exact key. Otherwise a dismissed
 * finding would come back as a "new" key when the next cycle starts.
 */
export function seriesOf(key: string): string {
  return key.slice(0, key.lastIndexOf(":"));
}

/**
 * Series hidden at `cycleStart`: every accepted one, plus dismissed/snoozed ones whose
 * `until_cycle` (the start of the cycle where they reappear) is still after `cycleStart`.
 */
export function hiddenSeries(states: FindingStateRow[], cycleStart: string): Set<string> {
  const hidden = new Set<string>();
  for (const st of states) {
    if (st.status === "accepted" || st.untilCycle === null || cycleStart < st.untilCycle) {
      hidden.add(seriesOf(st.findingKey));
    }
  }
  return hidden;
}

function progressFor(s: LedgerSnapshot, t: Target): TargetProgress | null {
  if (t.amount === null) return null;
  const expenses = s.current.txns.filter((x) => x.type === "expense");
  if (t.kind === "category_cap" && t.categoryId !== null) {
    const spent = expenses.filter((x) => x.categoryId === t.categoryId).reduce((a, x) => a + x.amount, 0);
    return { spent, limit: t.amount, basis: "cycle" };
  }
  if (t.kind === "weekly_allowance") {
    const elapsed = Math.max(1, daysElapsed(s.today, s.current.cycle));
    const weekStart = addDays(s.current.cycle.start, DAYS_PER_WEEK * Math.floor((elapsed - 1) / DAYS_PER_WEEK));
    const from = t.createdOn !== null && t.createdOn > weekStart ? t.createdOn : weekStart;
    const spent = expenses
      .filter((x) => x.nature === "variable" && x.date >= from && x.date <= s.today)
      .reduce((a, x) => a + x.amount, 0);
    return { spent, limit: t.amount, basis: "week" };
  }
  return null;
}

/**
 * Builds the Pattern Coach payload.
 *
 * `existing` reuses a snapshot that was already built. The actions a user can take on a finding
 * change the finding states, the feedback or the targets, never the transactions, so the
 * expensive half of the work - reading the ledger - does not have to happen twice.
 */
async function compute(
  db: Db,
  userId: number,
  today: string,
  existing?: LedgerSnapshot,
): Promise<{ payload: CoachPayload; snapshot: LedgerSnapshot }> {
  const [snapshot, findingStates, feedback, rawTargets] = await Promise.all([
    existing ? Promise.resolve(existing) : buildSnapshot(db, userId, today),
    getFindingStates(db, userId),
    getFeedback(db, userId),
    listTargets(db, userId),
  ]);
  const hidden = hiddenSeries(findingStates, snapshot.current.cycle.start);
  const findings = rank(
    runDetectors(snapshot).filter((f) => !hidden.has(seriesOf(f.key))),
    feedback,
  );
  const targets = rawTargets.map((target) => ({ target, progress: progressFor(snapshot, target) }));
  return {
    payload: { suppressed: confidenceFor(snapshot) === "suppressed", findings, targets },
    snapshot,
  };
}

/**
 * The Pattern Coach payload at `today` along with its underlying LedgerSnapshot so route handlers
 * such as GET /api/insights do not recompute buildSnapshot a second time.
 */
export async function getFindingsWithSnapshot(
  db: Db,
  userId: number,
  today: string,
): Promise<{ payload: CoachPayload; snapshot: LedgerSnapshot }> {
  return compute(db, userId, today);
}

/**
 * The Pattern Coach payload at `today`: detectors, minus dismissed/snoozed/accepted series, ranked
 * with the user's not-helpful feedback, plus accepted targets with progress.
 */
export async function getFindings(db: Db, userId: number, today: string): Promise<CoachPayload> {
  return (await compute(db, userId, today)).payload;
}

/**
 * Applies a user action to a finding the coach currently shows, then returns the updated payload.
 * - `dismiss` / `snooze`: hide until the cycle that starts `dismissCycles` / `snoozeCycles` cycles
 *   after the current one (stored as `until_cycle`).
 * - `not_helpful`: bump the type's feedback count (affects ranking only).
 * - `accept`: insert the target and set state `accepted` in one transaction.
 * Throws `FindingNotFoundError` when `key` is not a currently shown finding and `MissingTargetError`
 * when `accept` has no target.
 */
export async function applyFindingAction(db: Db, userId: number, today: string, input: FindingActionInput): Promise<CoachPayload> {
  const { payload, snapshot } = await compute(db, userId, today);
  const finding = payload.findings.find((f) => f.key === input.key);
  if (!finding) throw new FindingNotFoundError();

  const current = snapshot.current.cycle;
  const user = await getUser(db, userId);
  const hideFor = (cycles: number) => advanceCycle(current, user.payDay, cycles).start;

  switch (input.action) {
    case "dismiss":
      await setFindingState(db, userId, { findingKey: finding.key, status: "dismissed", untilCycle: hideFor(CONFIG.dismissCycles) });
      break;
    case "snooze":
      await setFindingState(db, userId, { findingKey: finding.key, status: "snoozed", untilCycle: hideFor(CONFIG.snoozeCycles) });
      break;
    case "not_helpful":
      await incrementFeedback(db, userId, finding.type);
      break;
    case "accept": {
      const target = input.target;
      if (!target) throw new MissingTargetError();
      // Same connection, so these run inside the transaction; any throw rolls both back.
      await db.transaction(async (tx) => {
        await setFindingState(tx, userId, { findingKey: finding.key, status: "accepted", untilCycle: null });
        await insertTarget(tx, userId, {
          findingKey: finding.key,
          kind: target.kind,
          categoryId: target.categoryId ?? null,
          amount: target.amount ?? null,
          fromCycle: current.start,
          createdOn: today,
        });
      });
      break;
    }
  }
  return (await compute(db, userId, today, snapshot)).payload;
}

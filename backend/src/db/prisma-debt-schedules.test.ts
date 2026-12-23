import { describe, expect, it } from "vitest";
import { PrismaDb } from "./prisma";

/** The client the Prisma Db is built on. The stub records every call it is asked to make. */
type StubClient = ConstructorParameters<typeof PrismaDb>[0];

type Call = { name: string; args: unknown[] };

/**
 * A Prisma client that records what it is asked and answers like the database would.
 *
 * `present` is what the catalog answers for every optional relation: false before the schedule
 * migration is applied, true after it. The debt schedule tables are added by hand, so the adapter
 * is tested against this stub instead of a live database: what matters is the exact payload it
 * writes, and that nothing is queried before the catalog says the table is there.
 */
function stubClient(present = true) {
  const calls: Call[] = [];
  const record =
    <T>(name: string, value: T) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return Promise.resolve(value);
    };
  const client = {
    $queryRaw: (...args: unknown[]) => {
      calls.push({ name: "$queryRaw", args });
      return Promise.resolve([{ exists: present }]);
    },
    personalDebt: { findFirst: record("personalDebt.findFirst", { id: 4 }) },
    personalDebtSchedule: {
      create: record("personalDebtSchedule.create", { id: 5 }),
      findFirst: record("personalDebtSchedule.findFirst", { id: 5 }),
      findMany: record("personalDebtSchedule.findMany", []),
    },
    personalDebtScheduleRow: {
      createMany: record("personalDebtScheduleRow.createMany", { count: 1 }),
      updateMany: record("personalDebtScheduleRow.updateMany", { count: 1 }),
      findMany: record("personalDebtScheduleRow.findMany", []),
    },
  };
  return { client: client as unknown as StubClient, calls };
}

/** The arguments of the one call made against a model. */
function argsOf(calls: Call[], name: string): Record<string, unknown> {
  const call = calls.find((entry) => entry.name === name);
  if (!call) throw new Error(`${name} was never called`);
  return call.args[0] as Record<string, unknown>;
}

/** The calls made against one model, in order. */
function callsTo(calls: Call[], name: string): Call[] {
  return calls.filter((call) => call.name === name);
}

describe("the debt schedule writes", () => {
  it("persists a nonzero baseline link id when an agreement is made", async () => {
    const { client, calls } = stubClient();
    const db = new PrismaDb(client);

    await db.insertPersonalDebtSchedule(1, {
      debtId: 4,
      activatedOn: "2027-01-10",
      baselineLinkId: 7,
    });

    const data = argsOf(calls, "personalDebtSchedule.create").data as Record<string, unknown>;
    // The column defaults to zero in SQL: leaving it out would make every earlier repayment pay
    // the new dues a second time.
    expect(data.baselineLinkId).toBe(7);
    expect(data).toMatchObject({ userId: 1, debtId: 4, activatedOn: "2027-01-10" });
  });

  it("persists the dues of an agreement with their own fields", async () => {
    const { client, calls } = stubClient();
    const db = new PrismaDb(client);

    await db.insertPersonalDebtScheduleRows(1, 5, [
      { sequence: 1, dueDate: "2027-01-15", plannedAmount: 150_000, waivedOn: null, waivedAtLinkId: null },
    ]);

    const data = argsOf(calls, "personalDebtScheduleRow.createMany").data as Record<string, unknown>[];
    expect(data[0]).toMatchObject({
      userId: 1,
      scheduleId: 5,
      sequence: 1,
      dueDate: "2027-01-15",
      plannedAmount: 150_000,
      waivedOn: null,
    });
    // The boundary is written even when it is empty, so a later waiver never has to guess.
    expect(data[0]).toHaveProperty("waivedAtLinkId", null);
  });

  it("persists the waiver's own boundary", async () => {
    const { client, calls } = stubClient();
    const db = new PrismaDb(client);

    await db.waivePersonalDebtScheduleRows(1, 5, [9], "2027-01-10", 7);

    const query = argsOf(calls, "personalDebtScheduleRow.updateMany");
    expect(query.data).toEqual({ waivedOn: "2027-01-10", waivedAtLinkId: 7 });
    expect(query.where).toMatchObject({ userId: 1, scheduleId: 5, waivedOn: null });
  });
});

describe("the debt schedule tables that are added by hand", () => {
  it("asks the catalog before it queries a table that may not be there", async () => {
    const { client, calls } = stubClient(false);
    const db = new PrismaDb(client);

    await db.listPersonalDebtSchedules(1);
    await db.listPersonalDebtScheduleRows(1);

    // The catalog was asked, and nothing was queried against a table that is not there.
    expect(callsTo(calls, "$queryRaw").length).toBeGreaterThan(0);
    expect(callsTo(calls, "personalDebtSchedule.findMany")).toHaveLength(0);
    expect(callsTo(calls, "personalDebtScheduleRow.findMany")).toHaveLength(0);
  });

  it("reads nothing while the tables are missing", async () => {
    const { client } = stubClient(false);
    const db = new PrismaDb(client);

    expect(await db.listPersonalDebtSchedules(1)).toEqual([]);
    expect(await db.listPersonalDebtScheduleRows(1)).toEqual([]);
  });

  it("asks again when a table is missing, so the migration can still land", async () => {
    const calls: Call[] = [];
    let present = false;
    const client = {
      $queryRaw: (...args: unknown[]) => {
        calls.push({ name: "$queryRaw", args });
        return Promise.resolve([{ exists: present }]);
      },
      personalDebtSchedule: {
        findMany: (...args: unknown[]) => {
          calls.push({ name: "personalDebtSchedule.findMany", args });
          return Promise.resolve([]);
        },
      },
      personalDebtScheduleRow: {
        findMany: (...args: unknown[]) => {
          calls.push({ name: "personalDebtScheduleRow.findMany", args });
          return Promise.resolve([]);
        },
      },
    };
    const db = new PrismaDb(client as unknown as StubClient);

    expect(await db.listPersonalDebtSchedules(1)).toEqual([]);
    expect(await db.listPersonalDebtScheduleRows(1)).toEqual([]);
    expect(callsTo(calls, "personalDebtSchedule.findMany")).toHaveLength(0);
    expect(callsTo(calls, "personalDebtScheduleRow.findMany")).toHaveLength(0);

    // The migration lands: the next reads find the tables.
    present = true;
    expect(await db.listPersonalDebtSchedules(1)).toEqual([]);
    expect(await db.listPersonalDebtScheduleRows(1)).toEqual([]);
    expect(callsTo(calls, "personalDebtSchedule.findMany")).toHaveLength(1);
    expect(callsTo(calls, "personalDebtScheduleRow.findMany")).toHaveLength(1);
  });
});

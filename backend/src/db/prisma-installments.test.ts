import { describe, expect, it } from "vitest";
import { PrismaDb } from "./prisma";

/** The client the Prisma Db is built on. The stub records every call it is asked to make. */
type StubClient = ConstructorParameters<typeof PrismaDb>[0];

type Call = { name: string; args: unknown[] };

/**
 * A Prisma client that records what it is asked and answers the catalog the way the test says.
 *
 * `present` is what the catalog answers for every optional relation: false before the migration
 * is applied, true after it.
 */
function stubClient(present: boolean) {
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
    installmentCancellation: { findMany: record("installmentCancellation.findMany", []) },
    installmentSettlement: {
      findMany: record("installmentSettlement.findMany", []),
      findFirst: record("installmentSettlement.findFirst", null),
    },
    installmentSettlementAllocation: { findMany: record("installmentSettlementAllocation.findMany", []) },
    fixedItemRetirement: {
      findMany: record("fixedItemRetirement.findMany", []),
      findFirst: record("fixedItemRetirement.findFirst", null),
    },
    scheduledInstallment: {
      findMany: record("scheduledInstallment.findMany", []),
      deleteMany: record("scheduledInstallment.deleteMany", { count: 0 }),
    },
    installmentPlan: {
      findFirst: record("installmentPlan.findFirst", null),
      deleteMany: record("installmentPlan.deleteMany", { count: 0 }),
    },
  };
  return { client: client as unknown as StubClient, calls };
}

function dbOf(client: unknown): PrismaDb {
  return new PrismaDb(client as StubClient);
}

/** The calls made against one model, in order. */
function callsTo(calls: Call[], name: string): Call[] {
  return calls.filter((call) => call.name === name);
}

describe("the installment tables that are added by hand", () => {
  it("asks the catalog before it queries a table that may not be there", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    await db.listInstallmentCancellations(1);
    await db.listInstallmentSettlements(1);
    await db.listInstallmentSettlementAllocations(1);

    // The catalog was asked, and nothing was queried against a table that is not there.
    expect(callsTo(calls, "$queryRaw").length).toBeGreaterThan(0);
    expect(callsTo(calls, "installmentCancellation.findMany")).toHaveLength(0);
    expect(callsTo(calls, "installmentSettlement.findMany")).toHaveLength(0);
    expect(callsTo(calls, "installmentSettlementAllocation.findMany")).toHaveLength(0);
  });

  it("reads nothing and finds nothing while the tables are missing", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    expect(await db.listInstallmentCancellations(1)).toEqual([]);
    expect(await db.listInstallmentSettlements(1)).toEqual([]);
    expect(await db.listInstallmentSettlementAllocations(1)).toEqual([]);
    expect(await db.getInstallmentSettlement(1, 5)).toBeNull();
    expect(await db.getInstallmentSettlementByTransaction(1, 9)).toBeNull();
    expect(callsTo(calls, "installmentSettlement.findFirst")).toHaveLength(0);
  });

  it("leaves the allocations filter out of the row deletion while the table is missing", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    await db.deleteScheduledInstallments(1, 2, [7, 8]);
    const where = callsTo(calls, "scheduledInstallment.findMany")[0]?.args[0] as {
      where?: { allocations?: unknown };
    };
    expect(where.where?.allocations).toBeUndefined();
  });

  it("leaves the optional relations out of the plan deletion while the tables are missing", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    await db.deleteInstallmentPlan(1, 2);
    const query = callsTo(calls, "installmentPlan.findFirst")[0]?.args[0] as {
      select?: { settlements?: unknown; schedule?: { allocations?: unknown } };
    };
    expect(query.select?.settlements).toBeUndefined();
    expect(query.select?.schedule?.allocations).toBeUndefined();
  });

  it("asks again when a table is missing, so the migration can still land", async () => {
    const calls: Call[] = [];
    let present = false;
    const client = {
      $queryRaw: (...args: unknown[]) => {
        calls.push({ name: "$queryRaw", args });
        return Promise.resolve([{ exists: present }]);
      },
      installmentCancellation: {
        findMany: (...args: unknown[]) => {
          calls.push({ name: "installmentCancellation.findMany", args });
          return Promise.resolve([]);
        },
      },
    };
    const db = dbOf(client as unknown as StubClient);

    expect(await db.listInstallmentCancellations(1)).toEqual([]);
    expect(callsTo(calls, "installmentCancellation.findMany")).toHaveLength(0);

    // The migration lands: the next read finds the table.
    present = true;
    expect(await db.listInstallmentCancellations(1)).toEqual([]);
    expect(callsTo(calls, "installmentCancellation.findMany")).toHaveLength(1);
  });

  it("keeps the protections when the tables are there", async () => {
    const { client, calls } = stubClient(true);
    const db = dbOf(client);

    await db.deleteScheduledInstallments(1, 2, [7, 8]);
    const query = callsTo(calls, "scheduledInstallment.findMany")[0]?.args[0] as {
      where?: { allocations?: { none: unknown } };
    };
    // A row with a payoff allocation keeps it: the filter is there.
    expect(query.where?.allocations).toEqual({ none: {} });
  });

  it("refuses to delete a plan whose rows still carry a link", async () => {
    const calls: Call[] = [];
    const client = {
      $queryRaw: () => Promise.resolve([{ exists: true }]),
      installmentPlan: {
        findFirst: (...args: unknown[]) => {
          calls.push({ name: "installmentPlan.findFirst", args });
          return Promise.resolve({
            id: 2,
            settlements: [{ id: 1 }],
            schedule: [{ id: 3, payments: [], allocations: [] }],
          });
        },
        deleteMany: () => {
          calls.push({ name: "installmentPlan.deleteMany", args: [] });
          return Promise.resolve({ count: 1 });
        },
      },
    };
    const db = dbOf(client as unknown as StubClient);

    expect(await db.deleteInstallmentPlan(1, 2)).toBe(false);
    expect(callsTo(calls, "installmentPlan.deleteMany")).toHaveLength(0);
  });

  it("asks the catalog before it queries the retirement table, and finds nothing while it is missing", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    expect(await db.listFixedItemRetirements(1)).toEqual([]);
    expect(await db.findFixedItemRetirementByRequest(1, "move-1")).toBeNull();

    // The catalog was asked, and nothing was queried against a table that is not there.
    expect(callsTo(calls, "$queryRaw").length).toBeGreaterThan(0);
    expect(callsTo(calls, "fixedItemRetirement.findMany")).toHaveLength(0);
    expect(callsTo(calls, "fixedItemRetirement.findFirst")).toHaveLength(0);
  });
});

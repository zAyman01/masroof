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
    personalDebt: {
      findMany: record("personalDebt.findMany", []),
      findFirst: record("personalDebt.findFirst", null),
    },
    personalDebtRepayment: {
      findMany: record("personalDebtRepayment.findMany", []),
      findFirst: record("personalDebtRepayment.findFirst", null),
    },
    borrowedMoneyReceipt: {
      findMany: record("borrowedMoneyReceipt.findMany", []),
      findFirst: record("borrowedMoneyReceipt.findFirst", null),
    },
  };
  return { client: client as unknown as StubClient, calls };
}

function dbOf(client: unknown): PrismaDb {
  return new PrismaDb(client as unknown as StubClient);
}

/** The calls made against one model, in order. */
function callsTo(calls: Call[], name: string): Call[] {
  return calls.filter((call) => call.name === name);
}

describe("the debt tables that are added by hand", () => {
  it("asks the catalog before it queries a table that may not be there", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    await db.listPersonalDebts(1);
    await db.listPersonalDebtRepayments(1);

    // The catalog was asked, and nothing was queried against a table that is not there.
    expect(callsTo(calls, "$queryRaw").length).toBeGreaterThan(0);
    expect(callsTo(calls, "personalDebt.findMany")).toHaveLength(0);
    expect(callsTo(calls, "personalDebtRepayment.findMany")).toHaveLength(0);
  });

  it("reads nothing and finds nothing while the tables are missing", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    expect(await db.listPersonalDebts(1)).toEqual([]);
    expect(await db.listPersonalDebtRepayments(1)).toEqual([]);
    expect(await db.getPersonalDebt(1, 5)).toBeNull();
    expect(await db.getPersonalDebtRepayment(1, 5)).toBeNull();
    expect(await db.getPersonalDebtRepaymentByTransaction(1, 9)).toBeNull();
    expect(callsTo(calls, "personalDebt.findFirst")).toHaveLength(0);
    expect(callsTo(calls, "personalDebtRepayment.findFirst")).toHaveLength(0);
  });

  it("asks again when a table is missing, so the migration can still land", async () => {
    const calls: Call[] = [];
    let present = false;
    const client = {
      $queryRaw: (...args: unknown[]) => {
        calls.push({ name: "$queryRaw", args });
        return Promise.resolve([{ exists: present }]);
      },
      personalDebt: {
        findMany: (...args: unknown[]) => {
          calls.push({ name: "personalDebt.findMany", args });
          return Promise.resolve([]);
        },
      },
    };
    const db = dbOf(client as unknown as StubClient);

    expect(await db.listPersonalDebts(1)).toEqual([]);
    expect(callsTo(calls, "personalDebt.findMany")).toHaveLength(0);

    // The migration lands: the next read finds the table.
    present = true;
    expect(await db.listPersonalDebts(1)).toEqual([]);
    expect(callsTo(calls, "personalDebt.findMany")).toHaveLength(1);
  });

  it("asks the catalog before reading the borrowed-money receipt table", async () => {
    const { client, calls } = stubClient(false);
    const db = dbOf(client);

    expect(await db.listBorrowedMoneyReceipts(1)).toEqual([]);
    expect(await db.getBorrowedMoneyReceipt(1, 5)).toBeNull();
    expect(await db.findBorrowedMoneyReceiptByRequest(1, "request")).toBeNull();

    // Nothing was queried against a table that is not there.
    expect(callsTo(calls, "$queryRaw").length).toBeGreaterThan(0);
    expect(callsTo(calls, "borrowedMoneyReceipt.findMany")).toHaveLength(0);
  });

  it("reads the receipts once the receipt table is there", async () => {
    const { client, calls } = stubClient(true);
    const db = dbOf(client);

    expect(await db.listBorrowedMoneyReceipts(1)).toEqual([]);
    expect(callsTo(calls, "borrowedMoneyReceipt.findMany")).toHaveLength(1);
  });
});

// Relative imports only: drizzle-kit cannot resolve the "@/" alias.
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const createdAt = () =>
  integer("created_at").notNull().default(sql`(unixepoch())`);

export const users = sqliteTable(
  "users",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    language: text("language", { enum: ["ar", "en"] }).notNull(),
    salary: integer("salary").notNull(),
    payDay: integer("pay_day").notNull(),
    createdAt: createdAt(),
  },
  (t) => [check("users_pay_day_range", sql`${t.payDay} BETWEEN 1 AND 31`)],
);

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  kind: text("kind", { enum: ["expense", "income"] }).notNull(),
  nature: text("nature", { enum: ["fixed", "variable"] }).notNull(),
  essential: integer("essential", { mode: "boolean" }).notNull(),
});

export const fixedItems = sqliteTable("fixed_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  categoryId: integer("category_id")
    .notNull()
    .references(() => categories.id),
  expectedAmount: integer("expected_amount").notNull(),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    date: text("date").notNull(),
    amount: integer("amount").notNull(),
    type: text("type", { enum: ["income", "expense"] }).notNull(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id),
    merchantNorm: text("merchant_norm").notNull().default(""),
    note: text("note").notNull().default(""),
    natureOverride: text("nature_override", { enum: ["fixed", "variable"] }),
    source: text("source", {
      enum: ["voice", "text", "form", "salary", "seed"],
    }).notNull(),
    // One insertTxns call is one batch: rows share batch_id and differ in batch_index.
    batchId: text("batch_id").notNull(),
    batchIndex: integer("batch_index").notNull().default(0),
    evidencePath: text("evidence_path"),
    deletedAt: integer("deleted_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("transactions_batch_uq").on(t.userId, t.batchId, t.batchIndex),
    index("transactions_user_date_idx").on(t.userId, t.date),
    check("transactions_amount_positive", sql`${t.amount} > 0`),
    check("transactions_note_len", sql`length(${t.note}) <= 200`),
  ],
);

export const merchantMemory = sqliteTable(
  "merchant_memory",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    merchantNorm: text("merchant_norm").notNull(),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.merchantNorm] })],
);

export const goals = sqliteTable("goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(),
  target: integer("target").notNull(),
  saved: integer("saved").notNull().default(0),
  deadline: text("deadline"),
  monthlyContribution: integer("monthly_contribution").notNull().default(0),
});

export const targets = sqliteTable("targets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  findingKey: text("finding_key").notNull(),
  kind: text("kind", {
    enum: ["weekly_allowance", "category_cap", "goal_boost", "bill_review"],
  }).notNull(),
  categoryId: integer("category_id").references(() => categories.id),
  amount: integer("amount"),
  fromCycle: text("from_cycle").notNull(),
  /** Day the target was accepted, `YYYY-MM-DD` Cairo. Null for rows created before this column. */
  createdOn: text("created_on"),
});

export const findingState = sqliteTable(
  "finding_state",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    findingKey: text("finding_key").notNull(),
    status: text("status", {
      enum: ["accepted", "dismissed", "snoozed"],
    }).notNull(),
    untilCycle: text("until_cycle"),
  },
  (t) => [primaryKey({ columns: [t.userId, t.findingKey] })],
);

export const findingFeedback = sqliteTable(
  "finding_feedback",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id),
    findingType: text("finding_type").notNull(),
    notHelpfulCount: integer("not_helpful_count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.findingType] })],
);

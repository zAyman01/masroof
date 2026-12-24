import type { Category, Nature, Piasters, Txn } from "@masroof/domain/types";
import type { TelegramStore } from "../telegram/store";

export type Language = "ar" | "en";
export type TxnSource = "voice" | "text" | "form" | "salary" | "seed";
export type TargetKind = "weekly_allowance" | "category_cap" | "goal_boost" | "bill_review";
export type FindingStatus = "accepted" | "dismissed" | "snoozed";

export type User = {
  id: number;
  name: string;
  language: Language;
  salary: Piasters;
  incomePlan?: import("./income-plan").IncomePlan;
  payDay: number;
  incomeReceivingChannelId: number | null;
  lastSpendingChannelId: number | null;
  legacyGoalsConvertedAt: number | null;
};
export type NewUser = Omit<User, "id" | "incomeReceivingChannelId" | "lastSpendingChannelId" | "legacyGoalsConvertedAt"> & {
  incomeReceivingChannelId?: number | null;
  lastSpendingChannelId?: number | null;
  legacyGoalsConvertedAt?: number | null;
};
export type UpdateUser = Partial<Omit<User, "id">>;

/** A Category plus the ownership facts only the storage layer knows. */
export type CategoryRow = Category & { userId: number | null; archived: boolean };
export type NewCategory = {
  userId: number;
  key: string;
  nameAr: string;
  nameEn: string;
  kind: "expense" | "income";
  nature: Nature;
};
export type CategoryPatch = Partial<{ nameAr: string; nameEn: string; nature: Nature; archived: boolean }>;

export type NewTxn = {
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  categoryId: number;
  spendingChannelId?: number | null;
  merchantNorm: string;
  note: string;
  natureOverride?: Nature | null;
  source: TxnSource;
};

export type TxnPatch = Partial<{
  date: string;
  amount: Piasters;
  type: "income" | "expense";
  categoryId: number;
  spendingChannelId: number | null;
  merchantNorm: string;
  note: string;
}>;

export type SpendingChannel = {
  id: number;
  kindName: string;
  normalizedKindName: string;
  archived: boolean;
  createdAt: number;
};

export type ChannelTransfer = {
  id: number;
  date: string;
  amount: Piasters;
  fromChannelId: number;
  toChannelId: number;
  note: string;
  batchId: string;
  recurringKey: string | null;
  deletedAt: number | null;
  createdAt: number;
  revision: number;
};

export type NewChannelTransfer = {
  date: string;
  amount: Piasters;
  fromChannelId: number;
  toChannelId: number;
  note?: string;
  batchId: string;
  recurringKey?: string | null;
};

export type ChannelTransferPatch = Partial<{
  date: string;
  amount: Piasters;
  fromChannelId: number;
  toChannelId: number;
  note: string;
}> & { expectedRevision?: number };

export type RecurringSplitMode = "percentage" | "flat_amount";
export type RecurringSplitDestination = {
  channelId: number;
  shareBasisPoints?: number;
  flatAmount?: number;
};
export type RecurringChannelSplit = {
  id: number;
  sourceChannelId: number;
  mode: RecurringSplitMode;
  destinations: RecurringSplitDestination[];
};

/** A frozen per-cycle application of an Income Split: what was asked for and what was applied. */
export type ChannelAllocationRow = {
  sourceChannelId: number;
  channelId: number;
  mode: RecurringSplitMode;
  requestedAmount: Piasters;
  appliedAmount: Piasters;
};

/** A one-time conversion of a legacy goal balance into a Savings channel; never income, never a transfer. */
export type ChannelOpeningEntry = {
  id: number;
  channelId: number;
  date: string;
  amount: Piasters;
  label: string;
  createdAt: number;
};
export type NewChannelOpeningEntry = Omit<ChannelOpeningEntry, "id" | "createdAt">;

export type FixedItem = { id: number; name: string; categoryId: number; expectedAmount: Piasters };
export type FixedItemInput = Omit<FixedItem, "id"> & { id?: number };

/**
 * One Fixed Cost that was moved into an installment plan.
 *
 * The record is immutable: it keeps the cost's own facts and the Pay Cycle it stopped reserving
 * from, so a cycle that closed before the move still reports the reserve it had, and a later
 * cancellation of the plan never brings the cost back.
 */
export type FixedItemRetirement = {
  id: number;
  /** The cost's own id: the cost row itself is gone. */
  fixedItemId: number;
  name: string;
  categoryId: number;
  expectedAmount: Piasters;
  /** The day the cost was moved. */
  retiredAt: string;
  /** The Pay Cycle the cost stopped reserving from. */
  retiredFrom: string;
  /** The plan the move activated. */
  planId: number;
  /** The key that makes a retried move safe: one move per request. */
  requestId: string;
  createdAt: number;
};
export type NewFixedItemRetirement = Omit<FixedItemRetirement, "id" | "createdAt">;

// ------------------------------------------------------------ installments

export type InstallmentFrequency = "monthly";

/** A finite purchase or loan plan. Its progress is derived from its schedule and payments. */
export type InstallmentPlan = {
  id: number;
  name: string;
  categoryId: number;
  monthlyAmount: Piasters;
  frequency: InstallmentFrequency;
  /** Day-of-month the schedule follows; short months clamp and later recover it. */
  anchorDay: number;
  nextDueDate: string;
  provider: string | null;
  purchaseDate: string | null;
  cashPrice: Piasters | null;
  financedAmount: Piasters | null;
  downPaymentAmount: Piasters | null;
  downPaymentDate: string | null;
  priorCount: number | null;
  priorAmount: Piasters | null;
  priorLastPaidDate: string | null;
  notes: string | null;
  createdAt: number;
};
export type NewInstallmentPlan = Omit<InstallmentPlan, "id" | "createdAt">;

/** The plan's own facts. The schedule is edited through the scheduled rows, not here. */
export type InstallmentPlanPatch = Partial<
  Pick<
    InstallmentPlan,
    | "name"
    | "categoryId"
    | "monthlyAmount"
    | "frequency"
    | "anchorDay"
    | "nextDueDate"
    | "provider"
    | "purchaseDate"
    | "cashPrice"
    | "financedAmount"
    | "downPaymentAmount"
    | "downPaymentDate"
    | "priorCount"
    | "priorAmount"
    | "priorLastPaidDate"
    | "notes"
  >
>;

/** One dated row of a plan's forward schedule. */
export type ScheduledInstallment = {
  id: number;
  planId: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  voidedAt: number | null;
};
export type NewScheduledInstallment = Omit<ScheduledInstallment, "id">;

/** One row of a rewritten schedule: its terms and its place in the dated schedule. */
export type ScheduledInstallmentRow = {
  id: number;
  dueDate: string;
  plannedAmount: Piasters;
  sequence: number;
};

/**
 * Where the linked expense came from: the plan created it, or the user linked an expense that was
 * already recorded. The origin decides what an Undo does: a plan payment reverses its expense, a
 * link only lets the expense go back to being ordinary spending.
 */
export type InstallmentPaymentOrigin = "payment" | "link";

/**
 * The link between one Ledger expense and one schedule row, with the expense facts needed to
 * derive progress and reserves. A soft-deleted expense keeps its link but stops counting.
 *
 * `origin` is only filled in by the origin-aware read: the ordinary reads leave it out so they
 * keep working before the column is there.
 */
export type InstallmentPaymentRow = {
  id: number;
  scheduleId: number;
  transactionId: number;
  amount: Piasters;
  date: string;
  txnDeletedAt: number | null;
  createdAt: number;
  origin?: InstallmentPaymentOrigin;
};
export type NewInstallmentPayment = {
  scheduleId: number;
  transactionId: number;
  amount: Piasters;
  /**
   * "payment" for an expense the plan created; "link" for an expense the user linked. Left out
   * when the column is not there yet: the column's default says the same thing.
   */
  origin?: InstallmentPaymentOrigin;
};

/** One period during which a plan was cancelled. */
export type InstallmentCancellation = {
  id: number;
  planId: number;
  startedAt: string;
  endedAt: string | null;
  unpaidAmount: Piasters;
  reason: string | null;
  createdAt: number;
};

/** The write side of a cancellation period. */
export type NewInstallmentCancellation = {
  planId: number;
  startedAt: string;
  endedAt: string | null;
  unpaidAmount: Piasters;
  reason: string | null;
};

/** One payoff: a single Ledger expense that settles every row of one plan it covers. */
export type InstallmentSettlement = {
  id: number;
  planId: number;
  transactionId: number;
  amount: Piasters;
  /** The expense's date: it decides the Pay Cycle the payment counts in. */
  date: string;
  txnDeletedAt: number | null;
  createdAt: number;
};
export type NewInstallmentSettlement = {
  planId: number;
  transactionId: number;
  amount: Piasters;
};

/** One row a payoff covers, and what it pays there. */
export type InstallmentSettlementAllocation = {
  id: number;
  settlementId: number;
  scheduleId: number;
  amount: Piasters;
  /** The expense the payoff was paid with. */
  transactionId: number;
  /** The expense's date: it decides the Pay Cycle the payment counts in. */
  date: string;
  txnDeletedAt: number | null;
};
export type NewInstallmentSettlementAllocation = {
  settlementId: number;
  scheduleId: number;
  amount: Piasters;
};

// ------------------------------------------------------------ personal debts

/**
 * A flexible personal debt: money owed to a person, with no agreed dates.
 *
 * The record keeps the original amount and the user's note. What was actually repaid lives in the
 * linked Ledger expenses, and the unpaid balance is derived from them: no due date, no payment
 * count and no reserve are ever stored for a debt.
 */
export type PersonalDebt = {
  id: number;
  /** The person the money is owed to, or what it was borrowed for. */
  name: string;
  /** The amount that was owed to begin with. */
  originalAmount: Piasters;
  /** The user's own note. A promise or a note is never a payment. */
  notes: string | null;
  createdAt: number;
};
export type NewPersonalDebt = Omit<PersonalDebt, "id" | "createdAt">;

/**
 * Where a repayment's expense came from: the debt created it, or the user linked an expense that
 * was already recorded. The origin decides what an Undo does.
 */
export type PersonalDebtRepaymentOrigin = "payment" | "link";

/**
 * One repayment of a debt: the Ledger expense that reduced what the debt owed.
 *
 * A soft-deleted expense keeps its repayment but stops counting, so the unpaid balance follows
 * the Ledger.
 */
export type PersonalDebtRepaymentRow = {
  id: number;
  debtId: number;
  transactionId: number;
  amount: Piasters;
  /** The expense's date: it decides the Pay Cycle the repayment counts in. */
  date: string;
  txnDeletedAt: number | null;
  createdAt: number;
  /** Only the origin-aware read fills it in; the ordinary reads leave it out. */
  origin?: PersonalDebtRepaymentOrigin;
};
export type NewPersonalDebtRepayment = {
  debtId: number;
  transactionId: number;
  amount: Piasters;
  /** Left out when the column is not there yet: the column's default says the same thing. */
  origin?: PersonalDebtRepaymentOrigin;
};

/**
 * One agreement about a personal debt's repayment: the dated dues and the day it started.
 *
 * A debt keeps its earlier agreements as history: the activation date keeps the Pay Cycles
 * straight, since a cycle that closed before an agreement reserved nothing from it.
 */
export type PersonalDebtSchedule = {
  id: number;
  debtId: number;
  /** The day the schedule was agreed. */
  activatedOn: string;
  /**
   * The last repayment link id recorded when it was agreed.
   *
   * The dues cover what was left after those repayments, so they never pay them again: the
   * same-day repayment that came first is not counted twice.
   */
  baselineLinkId: number;
  createdAt: number;
};
export type NewPersonalDebtSchedule = Omit<PersonalDebtSchedule, "id" | "createdAt">;

/**
 * One dated due of one agreement about a debt.
 *
 * A waived due keeps its record: it stops reserving from the day the lender waived it, and the
 * money it covered goes back to flexible repayment.
 */
export type PersonalDebtScheduleRow = {
  id: number;
  scheduleId: number;
  sequence: number;
  dueDate: string;
  plannedAmount: Piasters;
  /** The day the lender waived this date; null while the due still stands. */
  waivedOn: string | null;
  /**
   * The last repayment link id recorded when it was waived.
   *
   * A repayment at or below it was made before the waiver and keeps this due; a later one goes
   * to the next date that stands.
   */
  waivedAtLinkId: number | null;
  createdAt: number;
};
export type NewPersonalDebtScheduleRow = Omit<PersonalDebtScheduleRow, "id" | "createdAt" | "scheduleId">;

/**
 * A Borrowed-Money Receipt: money actually received for one personal debt.
 *
 * It is a distinct channel inflow, never income and never an expense. It holds its own amount,
 * date and channel, so editing it never touches the debt's original amount or its repayments.
 * A soft-deleted receipt keeps its row and stops counting until it is restored.
 */
export type BorrowedMoneyReceipt = {
  transactionId?: number | null;
  convertedAt?: number | null;
  id: number;
  debtId: number;
  amount: Piasters;
  date: string;
  /** The channel the money arrived in; null only when the user has no channels. */
  channelId: number | null;
  note: string | null;
  /** The key that makes a retried Confirm safe. */
  requestId: string;
  deletedAt: number | null;
  createdAt: number;
};
export type NewBorrowedMoneyReceipt = Omit<BorrowedMoneyReceipt, "id" | "createdAt" | "deletedAt"> & {
  deletedAt?: number | null;
};
export type BorrowedMoneyReceiptPatch = Partial<Pick<BorrowedMoneyReceipt, "amount" | "date" | "channelId" | "note">>;

export type Goal = {
  id: number;
  name: string;
  target: Piasters;
  saved: Piasters;
  deadline: string | null;
  monthlyContribution: Piasters;
  savingsChannelId: number | null;
  savingsConvertedAt: number | null;
};
export type GoalInput = Omit<Goal, "id" | "savingsChannelId" | "savingsConvertedAt"> & {
  id?: number;
  savingsChannelId?: number | null;
  savingsConvertedAt?: number | null;
};

export type Target = {
  id: number;
  findingKey: string;
  kind: TargetKind;
  categoryId: number | null;
  amount: Piasters | null;
  fromCycle: string;
  createdOn: string | null;
};
export type NewTarget = Omit<Target, "id" | "categoryId" | "amount" | "createdOn"> & {
  categoryId?: number | null;
  amount?: Piasters | null;
  createdOn?: string | null;
};

export type FindingStateRow = { findingKey: string; status: FindingStatus; untilCycle: string | null };
export type FindingStateInput = { findingKey: string; status: FindingStatus; untilCycle?: string | null };

/** A saved txn as the duplicate check needs it. `createdAtMs` has second precision. */
export type RecentTxnRow = { amount: Piasters; categoryKey: string; createdAtMs: number };

export type TableName =
  | "users"
  | "categories"
  | "fixedItems"
  | "transactions"
  | "transactionEvidence"
  | "usageCounters"
  | "merchantMemory"
  | "goals"
  | "targets"
  | "findingState"
  | "findingFeedback";

/** A receipt photo attached to a transaction, or a pending upload before Confirm. */
export type Evidence = {  id: number;
  userId: number;
  /** Null until the photo is attached to a saved transaction. */
  transactionId: number | null;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
};

export type NewEvidence = { storagePath: string; mimeType: string; sizeBytes: number };

/**
 * A position in the ledger, used to resume a page.
 *
 * The date and the id are both needed: a record can be back-dated, so the id alone does not
 * order the ledger.
 */
export type TxnCursor = { date: string; id: number };

/** One page of ledger rows, newest first, with the cursor that resumes after the last row. */
export type TxnPage = { rows: Txn[]; nextCursor: TxnCursor | null };

/** Totals for a period, and the same totals per calendar year and per calendar month. */
export type LedgerTotals = {
  count: number;
  spent: number;
  income: number;
  net: number;
  years: Array<{ year: string; count: number; spent: number; income: number }>;
  months: Array<{ month: string; count: number; spent: number; income: number }>;
};

export type AuthTokenPurpose = "verify_email" | "reset_password";

/** The sign-in identity: an email and a password hash. Separate from the User profile. */
export type AuthAccountRow = {
  id: string;
  email: string;
  passwordHash: string;
  emailVerifiedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

/** One signed-in device; `refreshTokenHash` is the SHA-256 of the refresh token in the cookie. */
export type AuthSessionRow = {
  id: string;
  authAccountId: string;
  familyId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: number;
  lastUsedAt: number;
  expiresAt: number;
  absoluteExpiresAt: number;
  revokedAt: number | null;
};

/** A single-use emailed link token, stored only as its SHA-256 hash. */
export type AuthTokenRow = {
  id: string;
  authAccountId: string;
  purpose: AuthTokenPurpose;
  tokenHash: string;
  expiresAt: number;
  usedAt: number | null;
  createdAt: number;
};

export type NewAuthAccount = { id: string; email: string; passwordHash: string; nowSec: number };

export type NewAuthToken = {
  id: string;
  authAccountId: string;
  purpose: AuthTokenPurpose;
  tokenHash: string;
  expiresAt: number;
  createdAt: number;
};

export type Gameya = {
  planId: number;
  frequency: "monthly" | "weekly";
  expectedGross: number | null;
  turnDate: string | null;
  completedGross: number | null;
  requestId: string;
};

export type GameyaPayout = {
  id: number;
  planId: number;
  date: string;
  amount: number;
  spendingChannelId: number | null;
  withheldRowId: number | null;
  withheldAmount: number;
  requestId: string;
};

export type Statement = {
  id: number;
  amount: number;
  dueDate: string;
  matches: { rowId: number; amount: number }[];
  recorded: number;
  debited: number;
  fresh: number;
  requestId: string;
  payment: null | {
    date: string;
    channelId: number | null;
    transactionId: number | null;
    requestId: string;
    linked: boolean;
  };
};

/**
 * Storage seam used by every repository function. The memory implementation powers the
 * deterministic offline tests; the Prisma implementation talks to PostgreSQL in the server.
 * All reads/writes are async so the same domain code works against a remote database.
 */
export interface Db {
  statementRequestUsed(userId: number, requestId: string): Promise<boolean>;
  rememberStatementRequest(userId: number, requestId: string, transactionId: number | null): Promise<void>;
  isStatementExpense(userId: number, transactionId: number): Promise<boolean>;
  listStatements(userId: number): Promise<Statement[]>;
  insertStatement(userId: number, data: Omit<Statement, "id">): Promise<number>;
  updateStatement(userId: number, data: Statement): Promise<void>;
  deleteStatement(userId: number, id: number): Promise<void>;
  listGameyas(userId: number): Promise<Gameya[]>;
  insertGameya(userId: number, data: Gameya): Promise<void>;
  updateGameya(userId: number, planId: number, patch: Partial<Pick<Gameya, "expectedGross" | "completedGross">>): Promise<void>;
  listGameyaPayouts(userId: number, planId?: number): Promise<GameyaPayout[]>;
  insertGameyaPayout(userId: number, data: Omit<GameyaPayout, "id">): Promise<number>;
  readonly telegramStore: TelegramStore;
  transaction<T>(fn: (tx: Db) => Promise<T> | T): Promise<T>;
  /** Serializes channel-ledger mutations across processes; total-only callers don't need it. */
  lockUserForChannelMutation(userId: number): Promise<void>;
  seedCategories(): Promise<void>;
  /** Seeded categories plus, when `userId` is given, that profile's own (archived included). */
  listCategories(userId?: number | null): Promise<CategoryRow[]>;
  categoryIdByKey(key: string): Promise<number | null>;
  getCategory(id: number): Promise<CategoryRow | null>;
  createCategory(category: NewCategory): Promise<CategoryRow>;
  /** Only the owner's own rows can be patched; seeded rows and other users' rows return null. */
  updateCategory(userId: number, id: number, patch: CategoryPatch): Promise<CategoryRow | null>;
  /**
   * Freezes the effective nature of a category's existing records before its nature changes,
   * so past cycles keep the numbers they were reported with. Returns how many rows were pinned.
   */
  pinCategoryNature(userId: number, categoryId: number, nature: Nature): Promise<number>;

  createUser(u: NewUser): Promise<number>;
  /** User id linked to this AuthAccount, or null. */
  userIdByAuthAccountId(authAccountId: string): Promise<number | null>;
  /** Creates the user for this AuthAccount, or returns the existing one. Never creates a second row. */
  createUserForAuthAccount(authAccountId: string, u: NewUser): Promise<number>;
  getUser(id: number): Promise<User | null>;
  updateUser(id: number, u: UpdateUser): Promise<number>;
  close(): Promise<void>;

  txnExists(userId: number, id: number): Promise<boolean>;
  /** True when this user already saved this batch (a replayed Confirm). */
  batchExists(userId: number, batchId: string): Promise<boolean>;
  listTxns(userId: number, from: string, to: string): Promise<Txn[]>;
  /** The user's own transactions by id: one read for many rows, scoped to the owner. */
  listTxnsByIds(userId: number, ids: number[]): Promise<Txn[]>;
  /** One page of the ledger, newest first, resuming after `cursor` when one is given. */
  listTxnsPage(
    userId: number,
    from: string,
    to: string,
    page: { limit: number; cursor?: TxnCursor | null; categoryId?: number },
  ): Promise<TxnPage>;
  /** Totals over a window of the ledger, and the same totals per calendar year and month. */
  ledgerTotals(userId: number, from: string, to: string, categoryId?: number): Promise<LedgerTotals>;
  /** One record by id, scoped to the user. */
  getTxn(userId: number, id: number): Promise<Txn | null>;
  listRecentTxns(userId: number, sinceMs: number): Promise<RecentTxnRow[]>;
  insertTxns(userId: number, batchId: string, rows: NewTxn[]): Promise<number[]>;
  updateTxn(userId: number, id: number, patch: TxnPatch): Promise<boolean>;
  softDeleteTxn(userId: number, id: number): Promise<void>;
  restoreTxn(userId: number, id: number): Promise<void>;
  getTxnChannelState(userId: number, id: number): Promise<{
    id: number;
    date: string;
    amount: Piasters;
    type: "income" | "expense";
    spendingChannelId: number | null;
    deletedAt: number | null;
    revision: number;
  } | null>;

  listSpendingChannels(userId: number, includeArchived?: boolean): Promise<SpendingChannel[]>;
  findSpendingChannel(userId: number, id: number): Promise<SpendingChannel | null>;
  createSpendingChannel(userId: number, kindName: string, normalizedKindName: string): Promise<SpendingChannel>;
  renameSpendingChannel(userId: number, id: number, kindName: string, normalizedKindName: string): Promise<boolean>;
  setSpendingChannelArchived(userId: number, id: number, archived: boolean): Promise<boolean>;
  removeSpendingChannel(userId: number, id: number): Promise<boolean>;
  spendingChannelReferences(userId: number, id: number): Promise<number>;

  listChannelTransfers(userId: number, from: string, to: string): Promise<ChannelTransfer[]>;
  getChannelTransfer(userId: number, id: number): Promise<ChannelTransfer | null>;
  findChannelTransferByBatch(userId: number, batchId: string): Promise<ChannelTransfer | null>;
  findChannelTransferByRecurringKey(userId: number, recurringKey: string): Promise<ChannelTransfer | null>;
  insertChannelTransfer(userId: number, transfer: NewChannelTransfer): Promise<number>;
  updateChannelTransfer(userId: number, id: number, patch: ChannelTransferPatch): Promise<boolean>;
  softDeleteChannelTransfer(userId: number, id: number): Promise<void>;
  restoreChannelTransfer(userId: number, id: number): Promise<void>;

  listRecurringChannelSplits(userId: number): Promise<RecurringChannelSplit[]>;
  getRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<RecurringChannelSplit | null>;
  upsertRecurringChannelSplit(userId: number, split: Omit<RecurringChannelSplit, "id">): Promise<RecurringChannelSplit>;
  deleteRecurringChannelSplit(userId: number, sourceChannelId: number): Promise<boolean>;

  /** Frozen allocation rows for one Pay Cycle. Empty before the cycle was ever applied. */
  listChannelAllocations(userId: number, payCycleStart: string): Promise<ChannelAllocationRow[]>;
  /** Every frozen allocation row, for lifetime per-channel totals. */
  listAllChannelAllocations(userId: number): Promise<Array<ChannelAllocationRow & { payCycleStart: string }>>;
  /** Replaces this cycle's rows; past cycles are never written. */
  replaceChannelAllocations(userId: number, payCycleStart: string, rows: ChannelAllocationRow[]): Promise<void>;
  listChannelOpenings(userId: number): Promise<ChannelOpeningEntry[]>;
  insertChannelOpeningEntry(userId: number, entry: NewChannelOpeningEntry): Promise<number>;

  insertEvidence(userId: number, rows: NewEvidence[]): Promise<Evidence[]>;
  deletePendingEvidence(userId: number, ids: number[]): Promise<void>;
  getEvidence(userId: number, ids: number[]): Promise<Evidence[]>;
  listEvidenceForTxns(userId: number, txnIds: number[]): Promise<Evidence[]>;
  /** Total bytes of evidence the user currently holds, for the per-user storage quota. */
  sumEvidenceBytes(userId: number): Promise<number>;
  /** Attaches each evidence photo to every transaction in the batch, then clears its pending row. */
  attachEvidence(userId: number, txnIds: number[], evidenceIds: number[]): Promise<void>;

  /** Atomically increments a window counter and returns the new count. */
  bumpCounter(key: string, expiresAt: number): Promise<number>;
  /** Atomically adds `delta` to a window counter and returns the new count. */
  bumpCounterBy(key: string, delta: number, expiresAt: number): Promise<number>;
  /** The current value of a window counter, or zero. */
  getCounter(key: string): Promise<number>;

  /** Housekeeping: removes rows older than the cutoff. Each returns how many it removed. */
  deleteExpiredCounters(beforeSec: number): Promise<number>;
  deleteExpiredPendingDrafts(beforeSec: number): Promise<number>;
  deleteExpiredTelegramLinkTokens(beforeSec: number): Promise<number>;
  deleteOldTelegramMediaGroups(beforeSec: number): Promise<number>;
  deleteOldTelegramUpdates(beforeSec: number): Promise<number>;

  listFixedItems(userId: number): Promise<FixedItem[]>;
  upsertFixedItem(userId: number, item: FixedItemInput): Promise<number>;
  deleteFixedItem(userId: number, id: number): Promise<boolean>;

  /**
   * The costs that were moved into an installment plan, oldest first. The table is added by hand,
   * so the read asks the catalog first and finds nothing while the table is missing.
   */
  listFixedItemRetirements(userId: number): Promise<FixedItemRetirement[]>;
  /** The retirement of one request: it is what makes a retried move safe. */
  findFixedItemRetirementByRequest(userId: number, requestId: string): Promise<FixedItemRetirement | null>;
  insertFixedItemRetirement(userId: number, row: NewFixedItemRetirement): Promise<number>;

  listInstallmentPlans(userId: number): Promise<InstallmentPlan[]>;
  getInstallmentPlan(userId: number, id: number): Promise<InstallmentPlan | null>;
  insertInstallmentPlan(userId: number, plan: NewInstallmentPlan): Promise<number>;
  /** The plan's own facts. Only the owner's plan can be patched. */
  updateInstallmentPlan(userId: number, id: number, patch: InstallmentPlanPatch): Promise<boolean>;
  /** The plan's rows, or every row of the user's plans. */
  listScheduledInstallments(userId: number, planId?: number): Promise<ScheduledInstallment[]>;
  insertScheduledInstallments(userId: number, planId: number, rows: NewScheduledInstallment[]): Promise<void>;
  /**
   * Writes the plan's schedule in one pass: every row's terms and its place in the dated
   * schedule. The rows keep their ids, so linked payments stay on their row.
   */
  rewriteScheduledInstallments(userId: number, planId: number, rows: ScheduledInstallmentRow[]): Promise<number>;
  /** Deletes the plan's rows that carry no payment. Rows with payments are kept. */
  deleteScheduledInstallments(userId: number, planId: number, ids: number[]): Promise<number>;
  /**
   * Links of the user's plans (optionally one plan), oldest first. Includes links whose expense
   * was soft-deleted: `txnDeletedAt` tells the caller which still count.
   */
  listInstallmentPayments(userId: number, planId?: number): Promise<InstallmentPaymentRow[]>;
  getInstallmentPayment(userId: number, id: number): Promise<InstallmentPaymentRow | null>;
  /** The link of one expense, or null when the expense is not an installment payment. */
  getInstallmentPaymentByTransaction(userId: number, transactionId: number): Promise<InstallmentPaymentRow | null>;
  /**
   * One link with the origin it was written with. Only for the paths that decide what an Undo
   * does: the read needs the column, so it runs after the column has been checked.
   */
  getInstallmentPaymentWithOrigin(userId: number, id: number): Promise<InstallmentPaymentRow | null>;
  insertInstallmentPayment(userId: number, payment: NewInstallmentPayment): Promise<number>;
  /** Changes a link's allocation, so it follows its expense after an edit. */
  updateInstallmentPaymentAmount(userId: number, id: number, amount: Piasters): Promise<boolean>;
  deleteInstallmentPayment(userId: number, id: number): Promise<boolean>;

  /**
   * The user's cancellation periods, oldest first. Each period says when the plan stopped
   * reserving and when it started again, so a plan can be cancelled more than once.
   */
  listInstallmentCancellations(userId: number, planId?: number): Promise<InstallmentCancellation[]>;
  insertInstallmentCancellation(userId: number, row: NewInstallmentCancellation): Promise<number>;
  /** Closes the plan's open period on the day the plan is restored. */
  closeInstallmentCancellation(userId: number, planId: number, endedAt: string): Promise<boolean>;

  /** The user's payoffs, or one plan's payoffs. */
  listInstallmentSettlements(userId: number, planId?: number): Promise<InstallmentSettlement[]>;
  getInstallmentSettlement(userId: number, id: number): Promise<InstallmentSettlement | null>;
  /** The payoff of one expense, or null when the expense is not a payoff. */
  getInstallmentSettlementByTransaction(userId: number, transactionId: number): Promise<InstallmentSettlement | null>;
  insertInstallmentSettlement(userId: number, row: NewInstallmentSettlement): Promise<number>;
  deleteInstallmentSettlement(userId: number, id: number): Promise<boolean>;
  /** The rows a payoff covers. A soft-deleted expense keeps them but they stop counting. */
  listInstallmentSettlementAllocations(userId: number, settlementId?: number): Promise<InstallmentSettlementAllocation[]>;
  insertInstallmentSettlementAllocations(userId: number, rows: NewInstallmentSettlementAllocation[]): Promise<void>;
  deleteInstallmentSettlementAllocations(userId: number, settlementId: number): Promise<number>;

  /** Voids the plan's rows when it is cancelled, and brings them back when it is restored. */
  setScheduledInstallmentsVoided(userId: number, planId: number, voided: boolean): Promise<number>;
  /** Deletes the plan and everything that belongs to it. */
  deleteInstallmentPlan(userId: number, id: number): Promise<boolean>;

  /**
   * The user's flexible personal debts, oldest first. The tables are added by hand, so the read
   * asks the catalog first and finds nothing while the tables are missing.
   */
  listPersonalDebts(userId: number): Promise<PersonalDebt[]>;
  getPersonalDebt(userId: number, id: number): Promise<PersonalDebt | null>;
  insertPersonalDebt(userId: number, debt: NewPersonalDebt): Promise<number>;
  /** The repayments of the user's debts, oldest first. */
  listPersonalDebtRepayments(userId: number, debtId?: number): Promise<PersonalDebtRepaymentRow[]>;
  getPersonalDebtRepayment(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null>;
  /** The repayment of one expense, or null when the expense does not pay a debt. */
  getPersonalDebtRepaymentByTransaction(userId: number, transactionId: number): Promise<PersonalDebtRepaymentRow | null>;
  /** One repayment with the origin it was written with: only the paths that decide an Undo need it. */
  getPersonalDebtRepaymentWithOrigin(userId: number, id: number): Promise<PersonalDebtRepaymentRow | null>;
  insertPersonalDebtRepayment(userId: number, repayment: NewPersonalDebtRepayment): Promise<number>;
  /** Changes a repayment's share, so it follows its expense after an edit. */
  updatePersonalDebtRepaymentAmount(userId: number, id: number, amount: Piasters): Promise<boolean>;
  deletePersonalDebtRepayment(userId: number, id: number): Promise<boolean>;

  /**
   * The agreements of the user's debts, oldest first. The tables are added by hand, so the read
   * asks the catalog first and finds nothing while the tables are missing.
   */
  listPersonalDebtSchedules(userId: number): Promise<PersonalDebtSchedule[]>;
  insertPersonalDebtSchedule(userId: number, schedule: NewPersonalDebtSchedule): Promise<number>;
  /** The dated dues of the user's agreements, oldest agreement first. */
  listPersonalDebtScheduleRows(userId: number, debtId?: number): Promise<PersonalDebtScheduleRow[]>;
  insertPersonalDebtScheduleRows(userId: number, scheduleId: number, rows: NewPersonalDebtScheduleRow[]): Promise<void>;
  /** The lender waives these dates: they stop reserving from the day the waiver happened. */
  waivePersonalDebtScheduleRows(
    userId: number,
    scheduleId: number,
    ids: number[],
    waivedOn: string,
    waivedAtLinkId: number,
  ): Promise<number>;

  /**
   * The receipts of the user's debts, oldest first, soft-deleted ones included: the caller
   * decides whether a deleted receipt still counts. The table is added by hand, so the read asks
   * the catalog first and finds nothing while the table is missing.
   */
  listIncomeDeposits(userId: number, today: string): Promise<Txn[]>;
  markReceiptConverted(userId: number, id: number): Promise<void>;
  listBorrowedMoneyReceipts(userId: number, debtId?: number): Promise<BorrowedMoneyReceipt[]>;
  getBorrowedMoneyReceipt(userId: number, id: number): Promise<BorrowedMoneyReceipt | null>;
  /** The receipt of one request: it is what makes a retried Confirm safe. */
  findBorrowedMoneyReceiptByRequest(userId: number, requestId: string): Promise<BorrowedMoneyReceipt | null>;
  insertBorrowedMoneyReceipt(userId: number, receipt: NewBorrowedMoneyReceipt): Promise<number>;
  updateBorrowedMoneyReceipt(userId: number, id: number, patch: BorrowedMoneyReceiptPatch): Promise<boolean>;
  /** Soft-deletes (`deletedAt` set) or restores (null) one receipt. */
  setBorrowedMoneyReceiptDeleted(userId: number, id: number, deletedAt: number | null): Promise<boolean>;

  /**
   * True when the column is there. The origin column is added by hand, so the paths that write or
   * read it check first and refuse rather than guess.
   */
  columnExists(table: string, column: string): Promise<boolean>;

  listGoals(userId: number): Promise<Goal[]>;
  upsertGoal(userId: number, goal: GoalInput): Promise<number>;
  updateGoalSavings(
    userId: number,
    id: number,
    patch: { saved?: Piasters; savingsChannelId?: number | null; savingsConvertedAt?: number | null },
  ): Promise<boolean>;
  deleteGoal(userId: number, id: number): Promise<boolean>;

  getMerchantMemory(userId: number, merchantNorm: string): Promise<number | null>;
  listMerchantMemoryKeys(userId: number): Promise<Record<string, string>>;
  setMerchantMemory(userId: number, merchantNorm: string, categoryId: number): Promise<void>;

  getFindingStates(userId: number): Promise<FindingStateRow[]>;
  setFindingState(userId: number, s: FindingStateInput): Promise<void>;
  getFeedback(userId: number): Promise<Record<string, number>>;
  incrementFeedback(userId: number, findingType: string): Promise<void>;
  insertTarget(userId: number, t: NewTarget): Promise<number>;
  listTargets(userId: number): Promise<Target[]>;
  deleteTarget(userId: number, id: number): Promise<boolean>;

  // ---------------------------------------------------------------- auth accounts & sessions
  createAuthAccount(a: NewAuthAccount): Promise<AuthAccountRow>;
  getAuthAccountByEmail(email: string): Promise<AuthAccountRow | null>;
  getAuthAccountById(id: string): Promise<AuthAccountRow | null>;
  setAuthAccountEmailVerified(id: string, nowSec: number): Promise<void>;
  updateAuthAccountPassword(id: string, passwordHash: string, nowSec: number): Promise<void>;

  insertAuthSession(row: AuthSessionRow): Promise<void>;
  getAuthSessionById(id: string): Promise<AuthSessionRow | null>;
  getAuthSessionByTokenHash(refreshTokenHash: string): Promise<AuthSessionRow | null>;
  /** Revokes one active session; false when it was already revoked. */
  revokeAuthSessionIfActive(id: string, revokedAt: number): Promise<boolean>;
  revokeAuthSessionFamily(familyId: string, revokedAt: number): Promise<number>;
  /** Revokes every active session of an account, optionally sparing one rotation family. */
  revokeAuthAccountSessions(authAccountId: string, revokedAt: number, exceptFamilyId?: string): Promise<number>;

  insertAuthToken(t: NewAuthToken): Promise<void>;
  findAuthTokenByHash(tokenHash: string): Promise<AuthTokenRow | null>;
  /** Marks a token used if it is still unused; false when consumed already. */
  consumeAuthToken(id: string, usedAt: number): Promise<boolean>;
  /** Marks every unused token of one purpose for an account as superseded (a fresh send replaces it). */
  voidAuthTokens(authAccountId: string, purpose: AuthTokenPurpose, usedAt: number): Promise<number>;
  /** Creation timestamps of tokens issued for an account and purpose after `sinceSec` (send cap). */
  listAuthTokenCreatedAt(authAccountId: string, purpose: AuthTokenPurpose, sinceSec: number): Promise<number[]>;
  /** Housekeeping: removes tokens created before `cutoffSec` (older than the send-cap window). */
  deleteAuthTokensCreatedBefore(cutoffSec: number): Promise<number>;

  countRows(table: TableName): Promise<number>;
}

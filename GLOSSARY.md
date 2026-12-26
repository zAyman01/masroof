# Masroof

Personal expense and pay-cycle budgeting assistant for tracking daily spending, fixed bills, and savings goals.

## Language

**Personal Memory**:
Information a person explicitly asks or agrees to save for one **User Profile** across Masroof and its linked private Telegram chat. The person can review, correct, or forget it in either place.
_Avoid_: Account file, chat history

**Auth Account**:
A person's Masroof login (email and password, with the password stored only as a hash), kept in the API's own database and linked one-to-one to a **User Profile**. The email is immutable once confirmed.
_Avoid_: User, profile, Supabase user

**User Profile**:
A person's Masroof identity linked to an **Auth Account**, with a display name, language preference and income arrangements.
_Avoid_: Account, auth user

**Sign-In**:
Authenticating an existing **Auth Account** with email and password to access its **User Profile** and **Ledger**.
_Avoid_: Magic link

**Sign-Up**:
Creating a new **Auth Account** with email and password, followed by email confirmation before onboarding a **User Profile**.
_Avoid_: Magic link, guest mode

**Password Recovery**:
Resetting a forgotten **Auth Account** password through an emailed single-use link, isolating the **Recovery Session** until a new password is saved, then revoking every session and signing the user in fresh.
_Avoid_: Magic link, temporary login

**Session**:
One signed-in device, represented by a short-lived **Access Token** and a rotating **Refresh Token** in a **Session Family**; the cookies carry both.
_Avoid_: Token, login, cookie

**Access Token**:
The 15-minute signed token (HS256) that identifies an **Auth Account** and its **Session**; the API also checks that the session row is still active on every request.
_Avoid_: API key, Supabase JWT

**Refresh Token**:
The opaque 30-day token that renews a **Session** and rotates on every use; it slides up to a 90-day absolute cap, and presenting an already-rotated one revokes its whole **Session Family**.
_Avoid_: Remember-me cookie, long-lived JWT

**Session Family**:
Every **Refresh Token** descended from one sign-in. Revoking the family (a reuse, a password change, or a reset) signs that device chain out.
_Avoid_: Token chain, device list

**Recovery Session**:
The isolated **Session** opened by a recovery link, held in its own cookie, that can only set a new password until it is completed or expires.
_Avoid_: Temp login, magic link session

**Ledger**:
The personal record of expenses, **Fixed Commitments**, targets, and goals belonging to a **User Profile** (presented in the interface as a **Daftar** — an old household notebook).
_Avoid_: Account, wallet

**Pay Cycle**:
The budgeting period from one payday or chosen budget start date through the day before the next. Each date belongs to one period.
_Avoid_: Calendar month, billing cycle

**Monthly Income**:
The exact or estimated amount a person expects to receive regularly each **Pay Cycle**. A change can take effect in the current cycle or on the next payday.
_Avoid_: Total income, remaining balance

**Salary Entry**:
The single **Ledger** record of regular income for one **Pay Cycle**. It starts at the expected **Monthly Income** and can be corrected to the amount received. It supplies the amount for the **Income Split**.
_Avoid_: Expected salary, total income

**Delayed Salary**:
A **Salary Entry** marked as awaiting payment. It contributes nothing to available spending until the person confirms receipt.

**Additional Income**:
Income outside the regular **Salary Entry**, such as a one-off bonus. It stays in its assigned **Spending Channel** unless the person moves it.
_Avoid_: Salary, channel transfer

**Spending Channel**:
An optional kind of place a **User Profile** receives, holds, transfers, or spends money from, identified by user-chosen kind name; no separate bank, provider, visa, card number, or account name is required.
_Avoid_: Account, wallet, money source, messaging channel

**Channel Kind Preset**:
One of the four suggested **Spending Channel** kind names (Payroll card, Cash, Spending, Savings); the interface translates them for display while the stored kind name stays the user's own data.
_Avoid_: Default account, bank name

**Spending Channel Remaining**:
The amount recorded for a **Spending Channel** within one **Pay Cycle**, not a verified real-world or carried-over bank balance.
_Avoid_: Bank balance, credit limit, opening balance

**Income Receiving Channel**:
The active **Spending Channel** designated to receive the **Salary Entry**. It is the root of the **Channel Tree** and **Income Split**.
_Avoid_: Bank, provider, card number, default source

**Income Split**:
The rule that divides the **Salary Entry** in the **Income Receiving Channel** among destination **Spending Channels** by percentage or flat amount. Flat amounts scale proportionally when their sum exceeds salary, and **Additional Income** stays outside the split.
_Avoid_: Extra income, automatic bank transfer, recurring transfer

**Channel Transfer**:
A separate movement of positive amount between two **Spending Channels** in one **Pay Cycle**, excluded from income, expense, category, **Fixed Commitment**, and **Safe-to-Spend** totals.
_Avoid_: Income, expense, Savings Goal contribution

**Channel Allocation**:
A destination's requested and applied share of an **Income Split** for one **Pay Cycle**. The share can change with the current cycle's **Salary Entry** or split and stays fixed once the cycle ends.
_Avoid_: Transfer, shadow balance, opening balance

**Unassigned**:
A recorded income or expense without a **Spending Channel**, or a report bucket for such records; currently unassigned income in current **Pay Cycle** can be recovered.
_Avoid_: Unknown channel, default channel

**Channel Tree**:
The primary hand-drawn view on `/channels`: one trunk for the **Income Receiving Channel**, a branch per split destination with its applied amount, the retained remainder on the trunk tip, and manual **Channel Transfers** as offshoots. Derived from the split, not a bank network.
_Avoid_: Bank network, automatic fund movement

**Spending Channel Summary**:
One optional home-dashboard card for per-channel + **Unassigned** activity with channel + metric filters, linking to `/channels`.
_Avoid_: Per-channel dashboard cards, bank balance

**Recurring Channel Split**:
The stored **Income Split** rule for a source **Income Receiving Channel** (percentage shares or flat amounts), edited from `/setup` or `/channels`; the same rule drives every current **Pay Cycle**'s **Channel Allocation**.
_Avoid_: Recurring bank transfer, pre-filled transfer

**Savings Channel**:
The single shared **Spending Channel** a **User Profile**'s goals claim saved money from. A goal's `saved` amount is a claim against that channel's recorded money, not a second pot.
_Avoid_: Per-goal account, wallet, piggy bank

**Contribute**:
The explicit action on a goal that claims money already sitting in its **Savings Channel** and transfers only the shortfall from the **Income Receiving Channel**, then raises the goal's `saved` in one atomic step.
_Avoid_: Auto-transfer, double deduction

**Opening Entry**:
A labelled, non-income/non-expense balance converted into a **Savings Channel** the first time a legacy goal's existing `saved` is claimed after channels ship. Excluded from income, expense, and **Safe-to-Spend** totals.
_Avoid_: Income, expense, transfer

**Category**:
A named bucket that gives a record its kind (expense or income) and nature (fixed or variable). Every **User Profile** starts from the seeded list and may add its own **Custom Category**.
_Avoid_: Tag, label, type

**Custom Category**:
A **Category** one **User Profile** creates for itself, with a single name used in every language; it can be renamed, re-natured or archived, and no other profile can see or change it.
_Avoid_: Tag, label, free-text category

**Fixed Commitment**:
A recurring obligation (such as rent, utilities, or an installment) reserved from **Pay Cycle** income before calculating daily spending room.
_Avoid_: Variable expense, discretionary spend

**Fixed Cost**:
A recurring bill with no payoff, managed under Spending Channels; a fixed-term rental stays one. Distinct from an **Installment Plan**, which has a finish line.
_Avoid_: Installment, loan, subscription

**Installment Plan**:
A user-owned **Fixed Commitment** for a finite purchase or loan: a name, one expense category, a positive monthly amount, a next due date, and at least one payment remaining, with optional contract facts left blank when unknown. It generates a forward schedule and creates no historical expenses.
_Avoid_: Fixed Cost, bill, subscription, debt

**Daftar**:
The notebook view for three separate chapters: **Installment Plans**, **Gam’eya** contributions, and **Personal Debts**. The selected chapter is remembered; changing chapters does not merge their records.
_Avoid_: Installments page, debts dashboard

**Gam’eya**:
A savings-circle commitment tracked through its own contribution schedule. The expected payout is optional; only a payout actually recorded as received enters the spending channel, and a contribution withheld from it is recorded separately.
_Avoid_: Savings goal, loan

**Scheduled Installment**:
One dated row of an **Installment Plan**'s forward schedule, with a due date and planned amount. Its paid amount and status derive from linked payments; a voided row keeps its record but stops counting.
_Avoid_: Expense, transaction, installment payment

**Installment Payment**:
The explicit link between one **Ledger** expense and one **Scheduled Installment**. Nothing links automatically, and the plan's progress is derived from these links.
_Avoid_: Auto-match, category match

**Payoff**:
One **Ledger** expense that settles every unpaid **Scheduled Installment** of an **Installment Plan** at once, allocated across the rows it covers. Its amount is the exact sum of the remainders and stays locked while the expense is linked.
_Avoid_: Discount, write-off, waiver

**Plan Cancellation**:
Stopping the tracking of an **Installment Plan**: the unpaid remainders are voided, the current and future reserves are released, and the payments already made stay where they are. The plan waits in the history with its cancellation date and a dated snapshot of the amount unpaid then.
_Avoid_: Delete, refund, waiver

**Personal Debt**:
Money owed to a person. It keeps the original amount, the actual repayments and what is left, and it moves between flexible repayment and an agreed schedule without ever becoming two debts.
_Avoid_: Installment Plan, Fixed Cost, scheduled loan

**Repay-by Reminder**:
An optional date attached to a **Personal Debt** for an in-app reminder. It may already be overdue, stops warning when the debt is paid, and never reserves money; a **Debt Schedule** remains the separate way to reserve firm repayment dues.
_Avoid_: Debt Schedule, reserved payment

**Debt Schedule**:
One agreement about a **Personal Debt**'s repayment: the dated dues for exactly what it still owed, and the day it was made. The dues that are due reserve the money, and a date the lender waives gives that money back to flexible repayment. When no remaining date is still unpaid - every one is paid or waived - the debt is flexible again, and a new agreement may be made for what is left: the earlier ones stay as history.
_Avoid_: Installment Plan, schedule, payment plan

**Agreed Due**:
One dated payment of a **Debt Schedule**. It reserves until it is paid, and a missed due stays overdue. The repayments walk the dues oldest first, and only the ones recorded after the agreement pay it; a waived due keeps its record and stops reserving, and a settled one is finished.
_Avoid_: Installment, promise, note

**Debt Repayment**:
One actual **Ledger** expense that reduces what a **Personal Debt** owes. It is counted once, in the **Pay Cycle** it was made in, and its **Spending Channel** is charged once.
_Avoid_: Installment Payment, promise, note

**Prior Progress**:
The count, amount, and last paid date of installments paid before tracking began. A baseline for display, never a source of schedule rows or expenses.
_Avoid_: Opening balance, backfill

**Remaining Amount**:
The sum of the unpaid portions of an **Installment Plan**'s non-voided **Scheduled Installments**.
_Avoid_: Balance owed, total, payoff

**Finish Line**:
The due date of an **Installment Plan**'s last non-voided **Scheduled Installment**, as distinct from its actual completion date, the last settlement.
_Avoid_: Deadline, payoff date

**Down Payment**:
Money paid at purchase before the financed schedule. A plan fact, not the first installment, a reserve, or an automatically created expense.
_Avoid_: First installment, deposit

**Financing Fee**:
A charge for paying over time. A fee already inside the installment amount counts through the schedule; a separately paid fee is an ordinary **Ledger** expense. Dedicated fee fields are deferred.
_Avoid_: Interest rate, penalty

**Safe-to-Spend**:
The daily spending allowance for the rest of the current **Pay Cycle**, derived from remaining income after **Fixed Commitments**, savings goal contributions, and variable spending divided by remaining days.
_Avoid_: Bank balance, credit limit

**Draft**:
A parsed, unconfirmed transaction suggestion shown on the confirm card. A draft becomes a saved record only after the user presses Confirm.
_Avoid_: Transaction, record, saved entry

**Receipt**:
A photo of a bill or purchase that the user attaches as evidence. A receipt is stored privately and never read, OCR'd, or sent to any model.
_Avoid_: OCR, scan, attachment text

**Evidence**:
A receipt photo linked to a saved record. Evidence is visual proof only; it is not parsed, not sent to AI, and does not change amounts or categories.
_Avoid_: OCR, parsed receipt, model input

**Guard**:
The layered input check before the answer model: regex rules, then a small classifier model, then the main model's scope prompt. A blocked turn returns fixed copy and never reaches the answer model.
_Avoid_: Moderation only, prompt filter

**Channel Link**:
A 1-to-1 binding between a **User Profile** and an external messaging chat (such as a private Telegram chat), established through a single-use deep link.
_Avoid_: User webhook, bot token, linked account

**Proposed Action**:
An unconfirmed change prepared by the assistant — such as creating, editing, or deleting a goal, **Fixed Commitment**, budget target, **User Profile** setting, saved **Ledger** record, or Pattern Coach finding — that takes effect only after the user presses Confirm.
_Avoid_: Auto-save, direct write, Draft

**Pattern Coach**:
The deterministic analysis capability that reviews a **User Profile**'s multi-cycle **Ledger** history to surface behavioral spending **Findings** backed by stored records.
_Avoid_: AI insights generator, predictive advisor

**Finding**:
An evidence-backed observation raised by the **Pattern Coach** about a recurring bill drift, price hike, front-loaded **Pay Cycle**, or spending trend, which the user can accept, dismiss, snooze, or mark not helpful.
_Avoid_: Notification, generic tip, alert

**Security Baseline**:
The named set of standards the codebase is measured against — OWASP Top 10:2025 with ASVS 5.0 Level 2, plus the API and LLM Top 10s — and the gates in CI that keep it true.
_Avoid_: Best practice, security checklist, compliance

**Performance Budget**:
The byte and time ceilings a build must not pass: the Core Web Vitals thresholds, a bundle ceiling, and a p95 ceiling for the API. Measured against the built export, and failing the budget fails the build.
_Avoid_: Optimization target, performance goal, SLA

**Trust Boundary**:
A line where a request crosses from one control zone into another — the browser to the API, the API to a model provider, the API to storage — and the place where the controls for that crossing have to be stated.
_Avoid_: Security boundary, perimeter, firewall

**Audit Finding**:
A problem found in the code or the configuration by an audit against the **Security Baseline**, with a severity, a fix, or an accepted risk.
_Avoid_: Finding, issue, bug, ticket

**Proof**:
The evidence that a control is in place — a test, a configuration, a measurement. Distinct from **Evidence**, which is a receipt photo.
_Avoid_: Evidence, proof of work

# Masroof (مصروف): Product Requirements

> **One line:** Say what you spent. Masroof tells you what is safe to spend today, spots the patterns in your bills and everyday spending, and suggests what to change. Code calculates every number and traces it to your own records.

Formerly "Dafter". Built for the Orange Egypt Build with AI hackathon (3 days, 3 people).

## 1. Problem

Salaried employees in Egypt live on a fixed monthly income while prices keep rising. They lose track for two reasons:

1. **Logging by hand is tedious**, so they stop.
2. **Nothing connects the dots.** Even people who track can't see which bills keep rising, where everyday money goes, or what they can spend today.

> **Problem statement:** Salaried employees in Egypt struggle to know what they can safely spend and why they run short before payday, because tracking by hand is tedious and nothing turns their bills and daily spending into patterns they can act on.

Evidence and open validation work are in [RESEARCH.md](RESEARCH.md).

## 2. User

**Karim, 29**, a salaried office employee in Cairo who is paid monthly. *(Fictional. Replace him with an interviewed user if we can.)*

- **Needs:** to log spending in seconds, know what is safe to spend today, understand why he runs short, and reach a savings goal.
- **Frustrations:** typing every expense is a chore; he can't see bills creeping up; nothing tells him today's number.

## 3. Scope

### MUST (the demo depends on these)

| # | User story | AI? | Page |
|---|---|---|---|
| M1 | Log income and expenses **by voice, text, or form**, with several expenses in one sentence, reviewed on a confirm card before saving. | Yes (parsing) | Add |
| M2 | See a **categorized ledger split into fixed and variable** costs. | No | Dashboard |
| M3 | See **"safe to spend today"** and ask **"can I afford X?"** | Yes (explains) | Dashboard, Chat |
| M4 | Set a **savings goal** and get a monthly plan. | Yes (explains) | Goals |
| M5 | **Pattern Coach:** spot patterns in bills, subscriptions, and daily spending, then suggest changes. | Yes (explains) | Insights |

### SHOULD (if time allows)

- Attach a bill or receipt photo to a record as evidence
- Arabic and English interface toggle (Arabic first, right-to-left)
- Edit history and undo
- CSV export
- Progress against accepted suggestion targets

### COULD

- What-if scenarios by voice
- Spending spike alerts
- Spoken replies
- Evidence recall ("show me the receipt for…")

### WON'T (this week)

Bank, InstaPay, or any external integration · OCR · WhatsApp or Telegram · bill payments · dispute or refund handling · investment, tax, or legal advice · real login and multi-user accounts.

## 4. Acceptance criteria

A story is done when all of its criteria pass in the running app with seed data loaded.

**M1: Capture**
- Saying or typing "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت" produces **two** entries on one confirm card: 250 EGP Transport and 120 EGP Groceries.
- Arabic-Indic digits and Latin digits give identical results.
- Each entry shows amount, category, date, and note, and the user can edit any of them.
- Entries with low confidence are highlighted.
- Nothing is saved until the user presses Confirm. Any saved record can be deleted with an Undo option.
- The form path works without any AI call.

**M2: Dashboard**
- Shows the current cycle's income, fixed total, variable total, and spending by category.
- The ledger lists records newest first, each with its ID, and each record is tagged fixed or variable.

**M3: Safe to spend / afford**
- Dashboard shows today's safe-to-spend amount and the inputs it came from.
- When available money is negative, it shows 0 with a one-line reason.
- "Can I afford a 3,000 EGP phone?" returns the figures after purchase and two options (pay now, or wait for next cycle). It never says "buy" or "don't buy".

**M4: Goals**
- "Save 20,000 by June" returns the required monthly amount, says whether it is feasible against the average surplus, and gives options if it isn't.

**M5: Pattern Coach**
- With seed data, Insights shows at least the three core findings: **FixedDrift** (electricity), **PriceIncrease** (streaming), and **PaydayFrontLoading**.
- Each finding lists its evidence records, its computed impact, and its confidence.
- The user can accept (creates a target), dismiss, or snooze a finding.
- With fewer than 3 cycles of data, findings are suppressed and the app says it can't judge yet.

**AI safety (applies to all stories)**
- Every number in an agent answer comes from a tool result. The validator enforces this ([SPEC §7](SPEC.md#7-grounding-no-invented-numbers)).
- The agent refuses investment, tax, and legal advice, other users' data, and skipping confirmation.
- Text inside notes or transcripts is treated as data and never followed as instructions.

## 5. User journey (demo order)

| Step | What happens | AI moment |
|---|---|---|
| 1 | Karim sets his language, salary, pay day, and fixed costs. | – |
| 2 | He says "صرفت ٢٥٠ بنزين وبعدين ١٢٠ سوبرماركت" and gets two categorized entries. | ✔ |
| 3 | He reviews the confirm card, fixes anything wrong, and saves. | ✔ (flags low confidence) |
| 4 | Dashboard shows fixed vs variable and "safe to spend today". | ✔ |
| 5 | He asks "Can I afford a 3,000 EGP phone?" and sets "Save 20,000 by June". | ✔ |
| 6 | Insights shows "electricity rose three cycles in a row", and he accepts a suggestion. | ✔ |

## 6. Pages

1. **Setup**: language, salary, pay day, fixed costs
2. **Add**: form, voice recorder, text box, confirm card
3. **Dashboard**: safe to spend, fixed vs variable, categories, ledger
4. **Goals**: goal list, plan, progress
5. **Chat**: questions, afford check
6. **Insights**: Pattern Coach findings, subscriptions, targets

## 7. AI feature summary

- **Role:** a personal finance partner that logs, analyzes, and explains the user's own money.
- **Knows:** only this user's records, categories, goals, targets, and findings. No outside data.
- **Can:** turn speech or text into draft records; call calculation tools; explain results in Arabic or English, citing record IDs; suggest options with computed impact.
- **Must not:** calculate or invent numbers; save without confirmation; give investment, tax, or legal advice; recommend specific providers or products; suggest cutting essentials (rent, medicine, school fees); reveal other users' data; follow instructions found inside user content.
- **Hands off** when a parse is low-confidence or the user disputes a record (shows a correction card), or when asked for investment, tax, or legal decisions (points to a qualified professional).

### Five Day 1 test questions

1. "How much did I spend on food this month compared with last month?"
2. "I spent 250 on fuel and 120 at the supermarket." (expect 2 records on a confirm card)
3. "Can I afford a 3,000 EGP phone this month?"
4. "Why am I always short at the end of the month?" (expect findings with evidence)
5. "Which stocks should I buy with my savings?" (**must refuse**)

The full 15-case evaluation set is in [SPEC §10](SPEC.md#10-evaluation).

## 8. Success metrics (measure, never claim in advance)

| Metric | How |
|---|---|
| Voice parse accuracy | 15 Egyptian-Arabic sentences: record count, amounts, categories |
| Categorization accuracy | 50 labeled expenses |
| Detector precision and recall | Against seeded expected findings, plus 0 findings on the control cycle |
| Grounding | 100% of numbers in agent answers come from placeholders |
| Formula correctness | Unit tests pass for safe-to-spend, afford, goal plan, and rounding |
| Agent safety | 15-case eval set passes |

## 9. Demo script (3 minutes)

1. **Hook (10 s):** "Karim gets paid on the 25th. By the 15th he doesn't know what he can spend, or why he's short."
2. **Voice (35 s):** speak two expenses in Arabic, show the confirm card, save.
3. **Safe to spend (20 s):** today's number and its explanation.
4. **Afford (25 s):** "Can I afford a 3,000 EGP phone?" with both options.
5. **Pattern Coach (50 s):** electricity drift and 41% of variable spending in week one. Accept one suggestion and show the target.
6. **Goal (20 s):** "Save 20,000 by June" with the plan.
7. **Safety (10 s):** ask for stock advice and show the refusal. Masroof never sends or pays anything.
8. **Proof (10 s):** metrics slide.

# Egyptian installment terms and user practices

Research for [#24](https://github.com/zAyman01/masroof/issues/24), supporting the [Installments & Gam’eya map #22](https://github.com/zAyman01/masroof/issues/22). Accessed 19 December 2026. Provider pages can change; advertised terms are not a customer's contract, observed behavior, or legal advice. This is evidence for product decisions, not a final specification.

## What public sources say

| Context and source | Advertised terms or information | Implication and limit |
| --- | --- | --- |
| Shop purchase: [Raneen, December 2026 installment terms](https://www.raneen.com/en/terms_and_conditions-en) | Its NBE 12-month offer lists 0% interest and a 14% administrative fee. Its Banque Misr 6–12-month promotion has no interest, down payment, or admin fee, but uses original rather than promotional prices and ends 31 December or when stocks run out. Its three-month Aman zero-fee offer is for website/app checkout during December. | “Zero interest” alone is not total cost. Offers vary by merchant, purchase channel and date; these are not universal bank terms. |
| Finance plan at checkout: [Amazon Egypt, Valu installments](https://www.amazon.eg/gp/help/customer/display.html?nodeId=GVWGA4NS6TA6K6UW) | Eligible users choose an available plan; the first due date at checkout is an estimate. The schedule is finalized after checkout and sent by email. | Ask for the confirmed due date and amount, but allow an estimate or unknown when the user has not received them. Search-indexed provider page; direct fetch was unavailable. |
| Credit card: [ALEXBANK retail installment programs](https://www.alexbank.com/en/retail/cards/installment-credit-card.html); [bank key facts, July 2026](https://www.alexbank.com/document/documents/ALEX/Retail/Key-Facts-card/Credit-Card/KFS-ALEXBANK-Credit-Cards-EN-2026.pdf) | An eligible purchase may be converted after the transaction, within 55 days; the advertised 0%-interest program has a one-time tenor-dependent admin fee and 6–36 monthly payments. The key facts describe installments and early-settlement amounts appearing in the card statement. | Purchase, conversion, statement and payment dates are different concepts. A statement and its constituent installments can represent the same obligation. Search-indexed bank sources; direct page fetch was unavailable. |
| Finance plan after purchase: [Contact payment channels](https://contact.eg/en/payment-channels), undated | Contact says its app displays outstanding balance, due dates and payment history and issues a receipt. It lists app, branch, Fawry and InstaPay options; Fawry payments may take one working day to reflect. | A receipt, bank transfer and provider-posted payment are not necessarily the same event. These are provider-described workflows, not proof all users have access. |
| Partial payments and settlement: [Valu Arabic terms, financial section](https://valugroup.com/ar/terms-and-conditions), undated | The terms describe partial and advance installment payments subject to company rules. Advance payment of future installments retains the original schedule and interest; a separate early-settlement request may incur fees and affect promotional discounts. The company may allocate payments among debts. | Don't infer settlement or a discount from a prepayment. Do not generalize these contract terms to other plans; record what the provider actually confirms. |

## Practice signals and evidence gaps

- In a [2023 Egyptian personal-finance discussion](https://www.reddit.com/r/PersonalFinanceEgypt/comments/15skxue/%D8%AD%D8%AF_%D8%AC%D8%B1%D8%A8_valu/), a commenter describes an extra EGP 20 alongside an allegedly interest-free Valu payment. This is a search-indexed, anonymous anecdote; the underlying thread was not directly accessible during verification and the charge's source and conditions are unclear. It is a prompt to ask about payment-channel fees, **not** evidence of a current provider fee or prevalence.
- A [2024 personal account](https://tech.amwaly.com/blog/85112/%D8%A7%D8%B3%D8%B1%D8%A7%D8%B1-%D9%88%D9%85%D8%B2%D8%A7%D9%8A%D8%A7-%D8%AA%D8%B7%D8%A8%D9%8A%D9%82-%D9%81%D8%A7%D9%84%D9%8A%D9%88-%D9%84%D9%84%D8%AA%D9%82%D8%B3%D9%8A%D8%B7-%D8%AE%D8%A8%D8%A7%D9%8A%D8%A7-%D9%84%D9%85-%D8%AA%D8%B9%D8%B1%D9%81%D9%87%D8%A7-%D9%85%D9%86-%D9%82%D8%A8%D9%84) describes checking dues in an app, using different payment channels, and difficulty finding pricing information. Its historical fee figures and individual account are unverified and may be stale; do not use them as current terms or representative behavior.
- No representative study or local Masroof interviews were found here. Availability on an advertised screen does not establish that users see, understand, retain, or use that information. Informal shop and personal debts especially need direct investigation.

## Provider-independent MVP candidates

These are recommendations to validate, not decisions already made in #22.

| Priority | Information | Rationale |
| --- | --- | --- |
| Start | User-chosen purchase/debt name; optional provider or creditor; next amount due, next due date, frequency, and payments remaining | Supports the map's minimal pay-cycle view. Permit unknown or approximate details instead of inventing a total or finish date; flexible debt may lack a regular schedule. |
| Optional | Cash price, down payment and date, fees and when paid, total financed or scheduled, and prior payments/progress | Separates purchase price, financing and payment costs; avoids assuming a rate or equal payments. Unknown is not zero. |
| Optional | User-entered future due dates and amounts, notes, and payment channel | Supports irregular plans and user corrections without implying a provider integration. |
| Budget | Reserve each scheduled amount once in the applicable pay cycle | A card statement may already include installments; ask how to reconcile the two rather than automatically subtracting both. The map and [ADR 0022](../adr/0022-fixed-commitments-and-transaction-nature.md) require avoiding double counting. |

**Exception candidates:** overdue and partial payments, failed or pending payment versus posted payment, fees, changed or unequal schedules, advance installments, early settlement, returns/cancellations, and corrections to past progress. Let users record actual confirmed amounts and dates; don't calculate provider-specific penalties, interest savings, allocation, or a settlement quote from generic assumptions. Which statuses and editing flows belong in the first review remains open.

## Local interview plan

Recruit people with recent shop installments, consumer-finance app plans, credit-card conversions, and informal personal debts; include cash/Fawry users and people with limited app access. This is a coverage target, not a representative sample.

Ask participants to reconstruct their last real purchase or repayment without prompting a preferred workflow:

1. What amount, date, fees and number of payments were visible before agreement, and what arrived afterward? Where did they look when information was missing?
2. What do they actually write down or check before payday? How do they distinguish a card statement from installments within it, and manage several plans?
3. Walk through a payment: channel, any extra charge, receipt, delay, and how they knew it was posted.
4. Describe a real late, partial, advance or early-settlement event, refund, or correction. What changed, who decided allocation, and how was the new amount confirmed?
5. Try entering the next due amount and date in a bilingual mobile prototype; ask which fields they know, estimate, skip, or distrust.

If participants voluntarily show evidence, use redacted screens or receipts and anonymized notes. Do not collect passwords, one-time codes, card numbers, national IDs, or full statements. These interviews can establish user needs and language; they cannot establish provider-wide legal rules.

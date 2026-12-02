# Masroof

Personal expense and pay-cycle budgeting assistant for tracking daily spending, fixed bills, and savings goals.

## Language

**Auth Account**:
An external sign-in identity (email and password) used to authenticate a person into Masroof.
_Avoid_: User, profile, login

**User Profile**:
A person's Masroof identity holding their display name, language preference, monthly salary, and payday, linked to an **Auth Account**.
_Avoid_: Account, auth user

**Sign-In**:
Authenticating an existing **Auth Account** with email and password to access its **User Profile** and **Ledger**.
_Avoid_: Magic link, sign-up, registration

**Ledger**:
The personal record of expenses, fixed commitments, targets, and goals belonging to a **User Profile**.
_Avoid_: Account, wallet

**Pay Cycle**:
The salary-to-salary budgeting window anchored on a **User Profile**'s payday, used by the dashboard, insights, and targets.
_Avoid_: Calendar month, billing cycle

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

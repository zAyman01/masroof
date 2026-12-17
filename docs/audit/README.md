# Audits

A dated audit of the codebase against a named baseline. Each run records what was checked, what
was found, what was fixed, and what was accepted as a risk.

| Run | Date | Baseline | Report |
|---|---|---|---|
| 2026-12-17 | 2026-12-17 | [OWASP Top 10:2025](../adr/0018-security-baseline.md) | [Security and performance](2026-12-17-security-performance.md) |

## Running a new audit

An audit is only useful if the next one can be compared against it. So:

- The baseline is named in an ADR, not in the report, so that changing it is a decision with a
  record behind it.
- Findings are numbered within the run and keep their numbers when they are discussed later.
- A finding that is fixed is left in the report with its fix, rather than removed. The report is
  the history of what was true, not a list of what is.
- Anything accepted as a risk says why, and names the control that covers it.
- Anything deferred says why it was deferred.

## Vocabulary

The domain glossary has its own words and the audits do not borrow them loosely. A **Finding** is
a Pattern Coach observation. **Evidence** is a receipt photo. A **channel** holds money; the
messaging side is the **Telegram chat**. An audit finding is an **Audit Finding**, and the proof
for a control is **Proof**.

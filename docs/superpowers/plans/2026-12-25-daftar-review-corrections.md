# Daftar Review Corrections Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the remaining Daftar behavior, finance, and mobile UI gaps from the approved review.

**Architecture:** Keep the existing chapter shell and service contracts where possible; derive chapter-specific views from existing DTOs, and add only the migration or API detail needed for correctness. Preserve established accounting and salary protections.

**Tech Stack:** Next.js, React, TypeScript, Vitest, Prisma, PostgreSQL.

**Spec:** Approved Daftar redesign requirements recorded in the session checkpoint.

## Global Constraints
- Keep unrelated auth/session work untouched.
- Do not weaken salary protections or debt schedule accounting.
- Keep reminder-only debt dates out of Safe-to-Spend.
- Preserve English/Arabic and RTL/LTR behavior.

## Review Focus
- Cross-chapter dues must not leak into another chapter's summary.
- Settled debts must not expose repayment actions.
- Paid/partial installment rows must remain part of purchase cost comparison.
- Empty optional money differs from an explicit zero.
- Old databases must safely remove retired card-statement tables.

---

### Task 1: Chapter summaries and navigation
- [x] Filter due selection and chapter summary to the selected chapter.
- [x] Keep dashboard deep links opening the exact Gam’eya/debt record.
- [x] Shorten chapter labels and remove repeated chapter headings on mobile.

### Task 2: Record behavior
- [x] Sort overdue records first, then nearest due date.
- [x] Add collapsed history for completed Gam’eyas and settled debts.
- [x] Keep one expanded record per chapter and show Gam’eya turn status when collapsed.
- [x] Hide repayment actions for settled debts and protect all chapter drafts.

### Task 3: Financial and data corrections
- [x] Include locked paid/partial installment rows in purchase comparison and retain explicit zero.
- [x] Add an idempotent migration dropping retired statement tables.
- [x] Make the action test choose a non-salary transaction and resolve the lint error.

### Task 4: Verification
- [x] Run focused tests, full frontend/backend checks, build, and diff validation.
- [x] Review final changes and report remaining verification limits.

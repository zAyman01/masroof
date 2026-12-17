# 0018. OWASP Top 10:2025 and ASVS 5.0 Level 2 as the Security Baseline

Status: accepted

## Context

Masroof holds the kind of data that makes a breach expensive: a salary, a spending history, a
savings goal, a balance on a card and a photo of a receipt. It also talks to a third-party model
provider on the user's behalf.

"There is a security standard" is not a usable instruction, because there is no single one, and a
checklist that is not named cannot be passed or failed. The baseline has to be specific enough
that a reader can say whether a change satisfies it, and stable enough that two audits can be
compared.

The candidates were:

- **OWASP Top 10:2025** with **ASVS 5.0 Level 2**. ASVS is the application-level standard that
  Top 10 summarises, and Level 2 is what an application with real users needs: it assumes the data
  is sensitive and that the transport and the storage are protected. Top 10:2025 is the current
  edition, and it added the three categories that matter most here: software supply chain failures,
  software or data integrity failures, and mishandling of exceptional conditions.
- **OWASP API Security Top 10**, for the API surface, and **OWASP LLM Top 10:2025**, for the
  assistant, which reads the user's records and can prepare changes to them.
- **NIST SP 800-218 (SSDF)**. A good process standard, and the source of the practices worth
  borrowing - a software bill of materials, secret scanning, signed artifacts - but it describes
  how to build software rather than what a running application must satisfy.
- **EU Cyber Resilience Act**. Relevant only if the product is sold into the European Union. Its
  vulnerability reporting obligations apply from September 2026 and its main obligations from
  December 2027, and nothing in the product's current shape suggests it is the binding constraint.
- **ISO 27001 and SOC 2.** Certification programmes. Their cost is disproportionate to a
  single-tenant pre-launch product, and a certificate would not have found the findings in the
  December 2026 audit: the exposed service key, the unsigned recovery cookie, the unbounded
  ledger read, the stale interface. Those came from reading the code.

## Decision

- The **Security Baseline** is **OWASP Top 10:2025** with **OWASP ASVS 5.0 Level 2**, plus
  **OWASP API Security Top 10** for the API surface and **OWASP LLM Top 10:2025** for the
  assistant.
- The **Performance Budget** is the Core Web Vitals thresholds - LCP at or under 2.5 seconds, INP
  at or under 200 milliseconds, CLS at or under 0.1 - with a byte ceiling for the bundle and a
  p95 ceiling for the API.
- Where a NIST SSDF practice produces a gate that holds the baseline in place - a software bill of
  materials, secret scanning, pinned and reviewed dependencies - it is adopted. It is not adopted
  as a competing standard.
- The baseline is measured by the gates in CI, not by inspection: a secret scan, a dependency
  scan, static analysis, a dependency review, and a performance budget that fails the build.
- An audit that finds a gap against the baseline produces a finding with a severity, a fix, or an
  accepted risk with the control that covers it. It is not a list of good intentions.

## Considered Options

- **NIST SP 800-218 as the primary standard**: rejected. It is a process standard, and the audit
  needed a statement about the running application. Its practices are adopted where they produce a
  gate.
- **The EU Cyber Resilience Act**: deferred. The product is not sold into the European Union today.
  If that changes, the SBOM and the vulnerability-handling process in this baseline are most of the
  way there.
- **ISO 27001 or SOC 2**: rejected for now. The cost does not buy the thing that matters, which is
  finding the actual defects. They become worth revisiting when there are customers who ask.
- **No named baseline, just "best practice"**: rejected. It cannot be passed or failed, so it
  cannot be a gate, and two audits of the same code could not be compared.

## Consequences

- Every audit names this baseline, and every finding is traceable to a category in it.
- The gates in CI are what keep the baseline true between audits. A baseline with nothing
  enforcing it is a document, and documents drift.
- Changing the baseline is a decision with a record behind it, like any other decision here.
- The vocabulary in the audits is separate from the domain vocabulary. The glossary already
  defines **Finding** and **Evidence**, so the audits use **Audit Finding** and **Proof**, and the
  **Telegram chat** rather than a channel.

# Session and income implementation

Scope and acceptance criteria follow [the requirements](sessions-and-channels.md). No deployment, credential changes, production writes or user classification.

Parallel work covers session renewal (B1), query states (B2), Channels UI (B3) and statement diagnosis (B4). The primary owns database changes, pay-cycle history, income API, validation, integration and review. The UI depends on the income API. Allocation testing depends on salary corrections and historical boundaries.

Initial inspection confirmed the one-hour cookie and separate ledger summary and row requests. Check with workspace typecheck, lint, tests, build and independent review. Production cause requires runtime evidence.

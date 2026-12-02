# 0004. OpenRouter Model Chain and Layered Input Guard

Status: accepted

## Context

The AI stack previously depended on direct Gemini/LangChain SDKs and a single Gemini model. We need a provider-neutral path, lower-cost defaults, and a defense-in-depth guard so off-topic or prompt-injection input does not reach the answer model.

## Decision

- Use OpenRouter as the only model provider. Remove direct Gemini/LangChain SDKs and `GEMINI_*` config.
- Answer-model fallback chain: `anthropic/claude-haiku-5.5` → `deepseek/deepseek-v4.1-flash` → `baidu/ernie-5.5-flash-preview:free`.
- Guard-model chain: `baidu/ernie-5.5-flash-preview:free`.
- Guard layers: regex hard-block for injection patterns; small classifier model blocks injection or off-topic with confidence >= 0.7; classifier timeout/error fails open; main model scope prompt remains the last gate.
- Blocked turns return fixed copy, no model call, and no echo of matched text. Agent blocked response: `200 { text, evidenceIds: [], blocked: true, reason }`. Parse blocked response: `200 { drafts: [], blocked: true, reason }`.
- Blocked/failed turns are excluded from agent history so they cannot poison later turns.

## Consequences

- OpenRouter API key is required for `/api/agent` and `/api/parse`; missing key returns 503.
- Guard classifier false negatives are still constrained by the hardened scope prompt.
- Guard classifier failures/timeouts fail open to avoid taking the product offline.
- Model/provider behavior is logged without echoing blocked user text.

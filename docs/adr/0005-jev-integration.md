# ADR-0005: Jev integration

**Status:** Proposed
**Date:** 2026-10-13
**Deciders:** JevMail project owner

## Context

- Jev answers typed questions (`choice`, `score`, `noul`) about a state, with calibrated probabilities. `choice` and `score` answers carry a confidence value; `noul` answers don't. See [jev.md](../jev.md).
- Model aliases (`jev-latest`) move when TypeSafe ships a new version; the response reports the exact version that answered.
- Limits: 64k-token context, 80 requests/s and 100k tokens/s. Price: $0.042 per million input tokens. Errors to handle: 401, 422, 429, 529.
- TypeSafe's guidance: keep deterministic work in code, ask narrow questions together in one request, combine answers in code with explicit weights, route on confidence, pin versions, and calibrate on your own data.
- The MVP called the HTTP API with raw `fetch` and `jev-latest`, with no retries, one request per message, fixed 46/42/12 weights, and the sender's email address in the state.

## Decision

1. Call Jev only from the API, through the official **`@typesafe-ai/sdk`**, using its retry policy (2 retries on 408, 429 and 5xx, honoring `Retry-After`) and a 10-second per-attempt timeout.
2. **Pin the model** (`TYPESAFE_DEFAULT_MODEL=jev-1.13.0`) and return the answering version with every scan.
3. Send **one request per message containing the whole question set**, with at most `JEV_CONCURRENCY` (4) requests in flight per scan and a process-wide cap.
4. Keep a **versioned question set** (`QUESTION_SET_VERSION`): `urgency` and `importance` (4-level scores), `needs_reply` (noul), `email_type` (choice).
5. Compute the **priority in code**: normalized answers combined with explicit weights, plus deterministic signals (VIP, internal vs. external, To vs. CC), mapped to P1–P4 bands. Weights and bands are versioned with the question set and model.
6. **Gate on confidence:** low confidence or an uncertain `needs_reply` marks a result *Review suggested*. Nothing is ever applied automatically.
7. **Minimize the state:** no email addresses, IDs, other recipients or full bodies.
8. Provide a **mock Jev client** for demo mode and tests, and an **eval harness** that must be re-run before changing the model, questions or weights.

## Options Considered

### Option A: SDK, one fan-out request per message, composite scoring in code (chosen)

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Under $0.001 per 25-message scan |
| Scalability | 25 requests per maximum scan, well inside 80 requests/s with caps |
| Team familiarity | Matches the MVP's shape |

**Pros:** each message is judged in isolation; one message's error doesn't affect others; weights can be tuned without changing prompts; the ranking is explainable.
**Cons:** more requests than batching; weights and bands need labeled data to tune.

### Option B: Batch several messages into one request

| Dimension | Assessment |
|-----------|------------|
| Complexity | High: per-index questions such as `urgency_3` |
| Cost | Same tokens, fewer requests |
| Scalability | Fewer requests, but large states approach the 32k state-plus-question budget |
| Team familiarity | Low |

**Pros:** fewer HTTP round trips.
**Cons:** one message's content can influence answers about another; partial failures are harder to isolate; question count grows with batch size.

### Option C: A single `choice` question returning P1–P4

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | Lowest |
| Scalability | Good |
| Team familiarity | Easy to grasp |

**Pros:** simplest possible integration.
**Cons:** opaque; can't adjust the balance between urgency and importance without rewriting the question; mixes reply detection into priority; contradicts TypeSafe's guidance to decompose.

### Option D: A generative LLM classifier

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | Much higher per message |
| Scalability | Slower; heavier rate limits |
| Team familiarity | Common |

**Pros:** flexible; can produce explanations.
**Cons:** probabilities aren't calibrated; free-text output needs parsing; larger prompt-injection surface; it isn't the product's premise.

## Trade-off Analysis

The cost difference between A and B is negligible at Jev's price, and B gives up isolation between messages, which matters for both accuracy and prompt-injection containment. Option C is simpler but turns the ranking into a black box that can only be changed by rewording a prompt. Option A follows TypeSafe's documented patterns and keeps every adjustable part (weights, bands, gates) in versioned code that the eval harness can measure.

## Consequences

- Thresholds are tied to a (model version, question-set version) pair, and changing either means running `npm run eval` first.
- A labeled dataset is needed. Synthetic sets are committed as `eval/datasets/*.synthetic.jsonl`; anything derived from real mail stays local.
- Logs record model versions and token usage, never mail content. The SDK log level stays at `warn` or above, because `debug` logs request bodies.
- Revisit Option B if request volume, rather than tokens, becomes the bottleneck.

## Action Items

1. [ ] Write `packages/triage/src/questions.ts` and `state.ts`, with unit tests for minimization.
2. [ ] Write `scoring.ts` with starting weights from the MVP and tests for bands and gating.
3. [ ] Implement `apps/api/src/jev/client.ts` and `mock.ts`.
4. [ ] Build a first synthetic eval set covering urgency levels, reply requests, newsletters and prompt-injection attempts.

## Amendment (2026-12-10)

Question set v2 adds `review_requested`. Because no live Jev key is available, v2 was evaluated against the mock Jev only, an exception to "re-run the eval before changing questions". A live run follows once a key exists. See the eval exception in [ADR-0006](0006-mcp-server-and-claude-plugin.md).

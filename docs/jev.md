# Jev primer

Research notes on TypeSafe AI's Jev model, gathered on 13 October 2026, and how JevMail uses it. Performance and pricing figures come from TypeSafe unless stated otherwise and have not been independently verified.

## What Jev is

Jev is the first model from TypeSafe AI, released in early access in mid-September 2026. TypeSafe calls it a **System One** model. It doesn't generate text. It evaluates a **state** (a string, a JSON object or an array of text) against typed **questions** and returns one structured answer per question, with probabilities that TypeSafe trains to be calibrated (its method is called Reinforcement Learning for Calibrated Decisions, RLCD). It doesn't write replies, produce code or explain its reasoning.

TypeSafe positions Jev for the decisions software makes many times a second: routing, classification, scoring, extraction, verification and guardrails, where an LLM would be slow and expensive. Input is text only; images, audio and video aren't supported.

## The API

`POST https://api.typesafe.ai/v1/systemone` with `Authorization: Bearer <TYPESAFE_API_KEY>`.

```json
{
  "model": "jev-1.13.0",
  "state": { "email": { "subject": "Contract approval before 3 PM", "preview": "Can you approve…" } },
  "questions": {
    "needs_reply": {
      "type": "noul",
      "instructions": "The latest message directly asks the recipient for a reply, decision or approval."
    }
  }
}
```

The response contains `model` (the exact version that answered), `answers` keyed by your question IDs, and `usage` (`input_tokens`, `output_tokens`). Question keys aren't sent to the model.

### Question types

| Type | Asks | Request fields | Answer fields |
| --- | --- | --- | --- |
| `choice` | Pick one option | `criteria`: option → description (up to 255 options) | `choice`, `probabilities`, `confidence` |
| `score` | Place the state on an ordered scale | `criteria`: array of level descriptions (2–10 levels) | `score` (probability-weighted, can fall between levels), `legend`, `probabilities`, `confidence` |
| `noul` | Is this statement true? | `instructions`, optional `criteria.true` / `criteria.false` | `noul` (0–1); no `confidence` |

### Confidence

- **choice:** `(p_max − 1/n) / (1 − 1/n)`. It is 1 when all probability sits on one option and 0 for an even split.
- **score:** 1 minus the probability-weighted distance from the most likely level, divided by the same distance for a uniform spread (never below 0). Probability on a neighboring level lowers confidence less than probability far away.
- **noul:** no confidence field. Use `|2p − 1|` when a confidence-style value is needed.

TypeSafe's advice: thresholds depend on the domain, should scale with the cost of a wrong action, and should start conservative and be checked against accuracy on your own data.

### Models, limits and pricing

| Item | Value |
| --- | --- |
| Models | `jev-1.13.0` (pinned version); the `jev-latest` and `jev-preview` aliases currently point to it |
| Context | 64k tokens for the state plus all questions; 32k for the state plus the longest question |
| Rate limits | 100k tokens/s and 80 requests/s, adjusted dynamically; `429` when exceeded |
| Errors | `401` invalid key, `422` validation failure, `429` rate limited, `529` overloaded |
| Price | $0.042 per million input tokens; output tokens are free |
| Latency (vendor claim) | about 70–500 ms end to end |

Aliases move when a new version ships, so answers behind `jev-latest` can change without any change on your side. TypeSafe recommends pinning the version your thresholds were tuned on and upgrading on your own schedule. `GET /v1/models` lists the aliases your account can use.

### SDKs

| | TypeScript / JavaScript | Python |
| --- | --- | --- |
| Package | `@typesafe-ai/sdk` (0.6.x) | `typesafe-sdk` |
| Runtime | Node 20+, ESM and CommonJS | Python 3.10+ |
| Call | `new TypeSafeClient().systemOne({ state, questions })` | `TypeSafeClient` / `AsyncTypeSafeClient`, `system_one(...)` |
| Typing | Answer types are inferred from the question definitions | `response.choices`, `response.scores`, `response.nouls` |
| Retries | 2 retries on 408, 429 and 5xx; backoff from 0.5 s up to 5 s with jitter; honors `Retry-After` | Built in |
| Timeout | 10 s per attempt (not a total budget) | Configurable |

The JavaScript SDK refuses to run in a browser unless `dangerouslyAllowBrowser` is set, because that would expose the API key. JevMail only calls it from the API. The SDK reads `TYPESAFE_API_KEY`, `TYPESAFE_BASE_URL`, `TYPESAFE_DEFAULT_MODEL` and `TYPESAFE_LOG_LEVEL` from the environment; at `debug` log level it logs request bodies, which would include mail previews, so JevMail keeps it at `warn` or above.

## TypeSafe's guidance, as applied in JevMail

| Guidance | In JevMail |
| --- | --- |
| Keep deterministic work in code | VIP sender, internal vs. external, To vs. CC and reply detection are computed in code, not asked |
| Ask many narrow questions in one request ("speculative fan-out") | One request per message carries the whole question set |
| Combine answers in code with explicit weights ("composite scoring") | `packages/triage/src/scoring.ts`, with versioned weights |
| Route on confidence ("confidence-gated routing") | *Review suggested* flag; nothing is applied automatically |
| Use a structured state with named fields | `state.email.*`, built in `packages/triage/src/state.ts` |
| Pin the version you tuned against | `TYPESAFE_DEFAULT_MODEL=jev-1.13.0` |

## Open questions

- Data-processing terms and data residency for customer mail previews. TypeSafe is a US company; review its terms before onboarding customer tenants.
- Whether TypeSafe retains request content, and for how long.
- Real latency and calibration on our own email mix, measured with the eval harness.
- How `score` answers react to instructions embedded in an email. The eval set should include prompt-injection cases.

## Sources

- TypeSafe documentation, https://docs.typesafe.ai: Quick start, System One, State, Primitives, Confidence, Models, API reference, JavaScript and Python SDKs, and the fan-out, composite-scoring and confidence-routing patterns.
- Launch coverage from September 2026: VKTR, The Register, Let's Data Science.

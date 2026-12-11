// Jev answerers for the harness: the live TypeSafe SDK with the pinned model, or a
// deterministic keyword mock that only proves the plumbing.

import { type EntryType, type LogLevel, TypeSafeClient } from '@typesafe-ai/sdk';
import { REVIEW_HINT } from '#jev';
import { JEV_QUESTIONS, type JevAnswers, type JevState } from '#triage';

export type JevResult = {
  /** The exact model version that answered. */
  model: string;
  answers: JevAnswers;
  inputTokens: number;
  /** True when TypeSafe reported no token count, so inputTokens is a local estimate. */
  inputTokensEstimated?: boolean;
};

export type JevAnswerer = {
  mode: 'live' | 'mock';
  /** True when inputTokens are estimated rather than reported by TypeSafe. */
  tokensEstimated: boolean;
  answer(state: JevState): Promise<JevResult>;
};

export const DEFAULT_MODEL = 'jev-1.13.0';
export const MOCK_MODEL = 'mock';

// debug and info log request summaries or bodies, which would include mail previews.
const SAFE_LOG_LEVELS: readonly LogLevel[] = ['warn', 'error', 'off'];

export function safeLogLevel(value: string | undefined): LogLevel {
  return SAFE_LOG_LEVELS.find((level) => level === value) ?? 'warn';
}

export function createLiveAnswerer(options: {
  apiKey: string;
  model: string;
  logLevel?: string;
}): JevAnswerer {
  const client = new TypeSafeClient({
    apiKey: options.apiKey,
    defaultModel: options.model,
    logLevel: safeLogLevel(options.logLevel),
  });
  return {
    mode: 'live',
    tokensEstimated: false,
    async answer(state) {
      const response = await client.systemOne({
        // JevState is plain JSON; the interface just lacks an index signature.
        state: state as unknown as NonNullable<EntryType>,
        questions: JEV_QUESTIONS,
      });
      const { urgency, importance, needs_reply, review_requested, email_type } = response.answers;
      const reportedTokens = response.usage.input_tokens;
      return {
        model: response.model,
        inputTokens: reportedTokens ?? estimateTokens(state),
        inputTokensEstimated: reportedTokens == null,
        answers: {
          urgency: { score: urgency.score, confidence: urgency.confidence },
          importance: { score: importance.score, confidence: importance.confidence },
          needs_reply: { noul: needs_reply.noul },
          review_requested: { noul: review_requested.noul },
          email_type: { choice: email_type.choice, confidence: email_type.confidence },
        },
      };
    },
  };
}

type Rule<T> = { pattern: RegExp; value: T };

const URGENCY_RULES: Rule<number>[] = [
  {
    pattern: /within the hour|immediately|asap|right now|alarm|error rate|in \d+ minutes/,
    value: 3,
  },
  { pattern: /today|tonight|end of day|tomorrow|\bdown\b|before \d/, value: 2 },
  {
    pattern: /this week|next week|by (mon|tues|wednes|thurs|fri)day|in \d+ days|reminder|due/,
    value: 1,
  },
];

const IMPORTANCE_RULES: Rule<number>[] = [
  {
    pattern: /contract|legal|nda|board|security|outage|production|budget|customer|alarm|renewal/,
    value: 3,
  },
  { pattern: /invoice|proposal|numbers|release|pilot|approve|account|policy/, value: 2 },
  { pattern: /sale|% off|offer|newsletter|digest|unsubscribe|prize|birthday/, value: 0 },
];

const MARKETING = /sale|% off|offer|newsletter|digest|unsubscribe|register|prize|subscrib/;
const REQUEST = /\?|can you|could you|would you|let me know|please confirm/;
const TASK =
  /please (update|review|sign|submit|complete|put together|take care|leave|send)|reminder/;
const FYI = /fyi|heads-up|sharing|notes|for the record|status|aware/;

function firstMatch<T>(text: string, rules: Rule<T>[]): T | undefined {
  return rules.find((rule) => rule.pattern.test(text))?.value;
}

/** Rough token estimate (about four characters per token) for mock cost reporting. */
export function estimateTokens(state: JevState): number {
  return Math.ceil(JSON.stringify({ state, questions: JEV_QUESTIONS }).length / 4);
}

/** Answers from keywords in the minimized state. Deterministic and deliberately naive. */
export function mockAnswers(state: JevState): JevAnswers {
  const { subject, preview, sender } = state.email;
  const text = `${subject} ${preview}`.toLowerCase();

  const urgency = firstMatch(text, URGENCY_RULES);
  const importance = firstMatch(text, IMPORTANCE_RULES);
  const marketing = MARKETING.test(text);
  const choice = marketing
    ? 'marketing'
    : sender.automated
      ? 'notification'
      : REQUEST.test(text)
        ? 'request'
        : TASK.test(text)
          ? 'task'
          : FYI.test(text)
            ? 'fyi'
            : 'other';
  const noul = choice === 'request' ? 0.85 : text.includes('?') ? 0.55 : 0.1;

  return {
    urgency: {
      score: marketing ? 0 : (urgency ?? 0),
      confidence: urgency === undefined ? 0.6 : 0.85,
    },
    importance: { score: importance ?? 1, confidence: importance === undefined ? 0.45 : 0.85 },
    needs_reply: { noul },
    review_requested: { noul: REVIEW_HINT.test(text) ? 0.9 : 0.05 },
    email_type: { choice, confidence: choice === 'other' ? 0.3 : 0.75 },
  };
}

export function createMockAnswerer(): JevAnswerer {
  return {
    mode: 'mock',
    tokensEstimated: true,
    async answer(state) {
      return { model: MOCK_MODEL, answers: mockAnswers(state), inputTokens: estimateTokens(state) };
    },
  };
}

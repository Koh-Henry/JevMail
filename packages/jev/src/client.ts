// JevClient interface and the TypeSafe implementation (@typesafe-ai/sdk): pinned
// TYPESAFE_DEFAULT_MODEL, SDK retry policy, per-attempt timeout, and a process-wide
// concurrency cap. Records which model version answered.

import { type SystemOneRequest, type SystemOneResult, TypeSafeClient } from '@typesafe-ai/sdk';
import { createLimiter } from '#common';
import { JEV_QUESTIONS, type JevAnswers, type JevState } from '#triage';

export interface JevEvaluation {
  answers: JevAnswers;
  /** The exact model version that answered. */
  model: string;
}

export interface JevClient {
  /** Evaluates one message. Only ever receives buildJevState output. */
  evaluate(state: JevState): Promise<JevEvaluation>;
}

type Questions = typeof JEV_QUESTIONS;

/** The part of TypeSafeClient JevMail uses; tests pass a fake. */
export interface SystemOneClient {
  systemOne(request: SystemOneRequest<Questions>): PromiseLike<SystemOneResult<Questions>>;
}

export const JEV_TIMEOUT_MS = 10_000;
/** Jev requests in flight across the whole process, on top of each scan's JEV_CONCURRENCY. */
export const JEV_PROCESS_CAP = 16;
const processLimit = createLimiter(JEV_PROCESS_CAP);

export interface TypeSafeJevOptions {
  apiKey: string;
  /** The pinned model, e.g. jev-1.13.0. */
  model: string;
  client?: SystemOneClient;
}

export function toJevAnswers(answers: SystemOneResult<Questions>['answers']): JevAnswers {
  return {
    urgency: { score: answers.urgency.score, confidence: answers.urgency.confidence },
    importance: { score: answers.importance.score, confidence: answers.importance.confidence },
    needs_reply: { noul: answers.needs_reply.noul },
    review_requested: { noul: answers.review_requested.noul },
    email_type: { choice: answers.email_type.choice, confidence: answers.email_type.confidence },
  };
}

export function createTypeSafeJev(options: TypeSafeJevOptions): JevClient {
  const client =
    options.client ??
    new TypeSafeClient({
      apiKey: options.apiKey,
      defaultModel: options.model,
      timeout: JEV_TIMEOUT_MS,
      // debug would log request bodies, which contain mail previews.
      logLevel: 'warn',
    });

  return {
    async evaluate(state) {
      const response = await processLimit(async () =>
        client.systemOne({
          // JevState is plain JSON; the cast only bridges interface vs. index-signature typing.
          state: state as unknown as SystemOneRequest<Questions>['state'],
          questions: JEV_QUESTIONS,
        }),
      );
      return { answers: toJevAnswers(response.answers), model: response.model };
    },
  };
}

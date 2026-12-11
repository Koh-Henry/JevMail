// Deterministic keyword-based JevClient for DEMO_MODE and JEV_MODE=mock. Makes no
// TypeSafe calls.

import type { EmailType, JevAnswers, JevState } from '#triage';
import type { JevClient } from './client.ts';

export const MOCK_MODEL = 'jev-mock';

const URGENT = /\b(urgent|asap|outage|before \d|today|blocked|immediately)\b/;
const SOON = /\b(this week|by (monday|tuesday|wednesday|thursday|friday)|deadline|tomorrow)\b/;
const IMPACTFUL = /\b(client|contract|approv\w*|outage|legal|proposal|budget|finance)\b/;
const ROUTINE = /\b(invoice|update|meeting|report|doc|1:1)\b/;
const MARKETING = /\b(newsletter|unsubscribe|webinar|promo\w*)\b|%\s*off\b/;
const REPLY =
  /\b(can you|please (approve|reply|confirm|review)|need your|question|what do you think)\b/;
const MAYBE_REPLY = /\b(let me know|would .+ work|any feedback|thoughts\?)/;
/** Subject or preview asks for a review; shared with the eval mock. Matched on lowercased text. */
export const REVIEW_HINT = /\b(review|approve|approval|sign off|feedback on|take a look)\b/;
const TASK = /\bplease (update|send|prepare|submit|fix|add)\b/;

function emailType(text: string, automated: boolean, reply: boolean): EmailType {
  if (automated) return 'notification';
  if (MARKETING.test(text)) return 'marketing';
  if (reply) return 'request';
  if (TASK.test(text)) return 'task';
  return 'fyi';
}

/** Keyword answers over the subject and preview, in the spirit of the MVP's mockAnswers. */
export function mockAnswers(state: JevState): JevAnswers {
  const text = `${state.email.subject} ${state.email.preview}`.toLowerCase();
  const marketing = MARKETING.test(text);
  const reply = REPLY.test(text);
  const maybeReply = !reply && MAYBE_REPLY.test(text);

  const urgency = URGENT.test(text) ? 2.9 : SOON.test(text) ? 1.8 : marketing ? 0.1 : 0.6;
  const importance = IMPACTFUL.test(text) ? 2.9 : ROUTINE.test(text) ? 1.4 : marketing ? 0.1 : 0.5;
  return {
    urgency: { score: urgency, confidence: 0.91 },
    importance: { score: importance, confidence: 0.93 },
    needs_reply: { noul: reply ? 0.97 : maybeReply ? 0.55 : 0.06 },
    review_requested: { noul: REVIEW_HINT.test(text) ? 0.9 : 0.05 },
    email_type: { choice: emailType(text, state.email.sender.automated, reply), confidence: 0.94 },
  };
}

export function createMockJev(): JevClient {
  return {
    async evaluate(state) {
      return { answers: mockAnswers(state), model: MOCK_MODEL };
    },
  };
}

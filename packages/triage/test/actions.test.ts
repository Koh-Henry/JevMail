import { describe, expect, it } from 'vitest';
import { type Decision, suggestedAction } from '../src/index.ts';

type Input = Pick<Decision, 'reviewProbability' | 'replyState' | 'emailType'>;
const input = (o: Partial<Input>): Input => ({
  reviewProbability: 0,
  replyState: 'none',
  emailType: 'other',
  ...o,
});

describe('suggestedAction', () => {
  it('suggests review for a likely review request', () => {
    expect(
      suggestedAction({ reviewProbability: 0.9, replyState: 'needs_reply', emailType: 'request' }),
    ).toBe('review');
  });

  it('does not suggest review while waiting on others', () => {
    expect(
      suggestedAction({
        reviewProbability: 0.9,
        replyState: 'waiting_on_others',
        emailType: 'request',
      }),
    ).toBe('read');
  });

  it('uses 0.7 as the review threshold', () => {
    expect(suggestedAction(input({ reviewProbability: 0.7 }))).toBe('review');
    expect(suggestedAction(input({ reviewProbability: 0.69, replyState: 'needs_reply' }))).toBe(
      'reply',
    );
  });

  it.each([
    ['task', 'task'],
    ['fyi', 'read'],
    ['request', 'read'],
    ['other', 'read'],
    ['notification', 'none'],
    ['marketing', 'none'],
  ] as const)('maps %s to %s', (emailType, expected) => {
    expect(suggestedAction(input({ emailType }))).toBe(expected);
  });
});

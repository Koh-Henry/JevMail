import { describe, expect, it } from 'vitest';
import {
  buildJevState,
  MAX_PREVIEW_LENGTH,
  MAX_SUBJECT_LENGTH,
  REDACTED_ADDRESS,
} from '../src/index.ts';
import { ctx, message } from './fixtures.ts';

const EMAIL_PATTERN = /[^\s"]+@[^\s"]+/;

describe('buildJevState', () => {
  it('builds the minimized state', () => {
    expect(buildJevState(message(), ctx)).toEqual({
      email: {
        subject: 'Contract approval before 3 PM',
        preview: 'Can you approve the contract today?',
        sender: { name: 'Alex Wilber', relationship: 'external', automated: false },
        recipientRole: 'to',
        senderImportance: 'normal',
        hasAttachments: false,
        receivedAt: '2026-10-13T09:00:00.000Z',
      },
      evaluatedAt: ctx.now,
    });
  });

  it('never contains email addresses, IDs, other recipients or categories', () => {
    const msg = message({
      subject: 'Ping alex@fabrikam.com about it',
      bodyPreview: 'Reply to <billing@fabrikam.com> or cc colleague@contoso.com.',
      categories: ['Secret project'],
    });
    const json = JSON.stringify(buildJevState(msg, ctx));
    expect(json).not.toMatch(EMAIL_PATTERN);
    for (const value of [
      msg.id,
      msg.conversationId,
      msg.from.address,
      ctx.userAddress,
      ...msg.toRecipients,
      ...msg.ccRecipients,
      'Secret project',
    ]) {
      expect(json).not.toContain(value);
    }
    expect(json).toContain(REDACTED_ADDRESS);
  });

  it('drops a display name that is an email address', () => {
    const state = buildJevState(
      message({ from: { name: 'alex@fabrikam.com', address: 'alex@fabrikam.com' } }),
      ctx,
    );
    expect(state.email.sender.name).toBeNull();
  });

  it('drops a display name that contains an email address', () => {
    const state = buildJevState(
      message({ from: { name: 'Alex <alex@fabrikam.com>', address: 'alex@fabrikam.com' } }),
      ctx,
    );
    expect(state.email.sender.name).toBeNull();
  });

  it('truncates the subject and preview', () => {
    const state = buildJevState(
      message({ subject: 's'.repeat(400), bodyPreview: 'p'.repeat(400) }),
      ctx,
    );
    expect(state.email.subject).toHaveLength(MAX_SUBJECT_LENGTH);
    expect(state.email.preview).toHaveLength(MAX_PREVIEW_LENGTH);
  });

  it('does not split a surrogate pair when truncating', () => {
    const state = buildJevState(message({ bodyPreview: `${'p'.repeat(254)}😀tail` }), ctx);
    expect(state.email.preview).toBe('p'.repeat(254));
  });

  it('replaces control characters in the preview with spaces', () => {
    const state = buildJevState(
      message({ bodyPreview: 'line one\r\nline two\tend\u0000\u007f\u009f!' }),
      ctx,
    );
    expect(state.email.preview).toBe('line one  line two end   !');
  });

  it('reports recipient role, relationship and automated senders', () => {
    const state = buildJevState(
      message({
        from: { name: 'Contoso Alerts', address: 'no-reply@contoso.com' },
        toRecipients: ['team@contoso.com'],
        ccRecipients: ['ME@contoso.com'],
        senderImportance: 'high',
        hasAttachments: true,
      }),
      ctx,
    );
    expect(state.email.recipientRole).toBe('cc');
    expect(state.email.sender).toEqual({
      name: 'Contoso Alerts',
      relationship: 'internal',
      automated: true,
    });
    expect(state.email.senderImportance).toBe('high');
    expect(state.email.hasAttachments).toBe(true);
  });
});

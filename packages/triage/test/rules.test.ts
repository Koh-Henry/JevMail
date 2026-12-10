import { describe, expect, it } from 'vitest';
import { decideByRules, RULE_POINTS, RULES_VERSION } from '../src/index.ts';
import { ctx, message } from './fixtures.ts';

const from = (address: string) => ({ name: 'Sender', address });

describe('decideByRules', () => {
  it('exposes the version and points', () => {
    expect(RULES_VERSION).toBe('v1');
    expect(RULE_POINTS.base).toBe(30);
  });

  it('scores an external sender addressed directly at 40 (P3)', () => {
    const d = decideByRules(message(), ctx);
    expect(d).toMatchObject({
      messageId: 'AAMkAGI2-message-id-001',
      receivedAt: '2026-10-13T09:00:00.000Z',
      score: 40,
      priority: 'P3',
      senderRelationship: 'external',
      recipientRole: 'to',
      automated: false,
      replied: false,
    });
  });

  it('scores a VIP with high importance at 95 (P1)', () => {
    const d = decideByRules(
      message({ from: from('ceo@fabrikam.com'), senderImportance: 'high' }),
      ctx,
    );
    expect(d.score).toBe(95);
    expect(d.priority).toBe('P1');
    expect(d.senderRelationship).toBe('vip');
  });

  it('scores a VIP at normal importance at 80 (P2)', () => {
    const d = decideByRules(message({ from: from('ceo@fabrikam.com') }), ctx);
    expect(d.score).toBe(80);
    expect(d.priority).toBe('P2');
  });

  it('scores an internal sender at 55 (P3)', () => {
    const d = decideByRules(message({ from: from('pat@contoso.com') }), ctx);
    expect(d).toMatchObject({ score: 55, priority: 'P3', senderRelationship: 'internal' });
  });

  it('treats the same sender as external on a personal account', () => {
    const d = decideByRules(message({ from: from('pat@contoso.com') }), {
      ...ctx,
      personalAccount: true,
    });
    expect(d).toMatchObject({ score: 40, senderRelationship: 'external' });
  });

  it('scores a CC-only message at 30 (P4)', () => {
    const d = decideByRules(
      message({ toRecipients: ['someone@contoso.com'], ccRecipients: ['me@contoso.com'] }),
      ctx,
    );
    expect(d).toMatchObject({ score: 30, priority: 'P4', recipientRole: 'cc' });
  });

  it('penalizes a message not addressed to the user', () => {
    const d = decideByRules(message({ toRecipients: ['list@contoso.com'], ccRecipients: [] }), ctx);
    expect(d).toMatchObject({ score: 20, priority: 'P4', recipientRole: 'other' });
  });

  it('penalizes automated senders', () => {
    const d = decideByRules(message({ from: from('noreply@fabrikam.com') }), ctx);
    expect(d).toMatchObject({ score: 10, priority: 'P4', automated: true });
  });

  it('subtracts points when the user already replied', () => {
    const d = decideByRules(message({ from: from('pat@contoso.com') }), ctx, [
      { conversationId: 'AAQkAGI2-conversation-id-001', sentAt: '2026-10-13T10:00:00.000Z' },
    ]);
    expect(d).toMatchObject({ score: 40, replied: true });
  });

  it('never goes below 0', () => {
    const d = decideByRules(
      message({
        from: from('noreply@fabrikam.com'),
        senderImportance: 'low',
        toRecipients: ['someone@contoso.com'],
        ccRecipients: ['me@contoso.com'],
      }),
      ctx,
    );
    expect(d.score).toBe(0);
  });

  it('never goes above 100', () => {
    const d = decideByRules(
      message({ from: from('ceo@fabrikam.com'), senderImportance: 'high' }),
      ctx,
    );
    expect(d.score).toBeLessThanOrEqual(100);
  });
});

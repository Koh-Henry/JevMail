import { describe, expect, it } from 'vitest';
import { isAutomatedSender, isVip, recipientRole, senderRelationship } from '../src/index.ts';
import { ctx, message } from './fixtures.ts';

const from = (address: string) => message({ from: { name: 'Someone', address } });

describe('senderRelationship', () => {
  it('matches a VIP by full address, ignoring case', () => {
    expect(senderRelationship(from('CEO@Fabrikam.com'), ctx)).toBe('vip');
    expect(senderRelationship(from('cfo@fabrikam.com'), ctx)).toBe('external');
  });

  it('matches a VIP by "@domain" entry, ignoring case', () => {
    expect(senderRelationship(from('anyone@BigCustomer.com'), ctx)).toBe('vip');
    expect(senderRelationship(from('anyone@sub.bigcustomer.com'), ctx)).toBe('external');
    expect(senderRelationship(from('anyone@notbigcustomer.com'), ctx)).toBe('external');
  });

  it('is internal when the domain equals the user’s', () => {
    expect(senderRelationship(from('colleague@CONTOSO.com'), ctx)).toBe('internal');
  });

  it('prefers VIP over internal', () => {
    expect(
      senderRelationship(from('boss@contoso.com'), { ...ctx, vipSenders: ['boss@contoso.com'] }),
    ).toBe('vip');
  });

  it('treats a missing address as external', () => {
    expect(senderRelationship(from(''), ctx)).toBe('external');
    expect(isVip('', ['@'])).toBe(false);
  });
});

describe('recipientRole', () => {
  it('detects To, CC and neither', () => {
    expect(recipientRole(message(), ctx)).toBe('to');
    expect(
      recipientRole(message({ toRecipients: [], ccRecipients: ['Me@Contoso.com'] }), ctx),
    ).toBe('cc');
    expect(recipientRole(message({ toRecipients: [], ccRecipients: [] }), ctx)).toBe('other');
  });
});

describe('isAutomatedSender', () => {
  it.each([
    'no-reply@contoso.com',
    'noreply@contoso.com',
    'no_reply@contoso.com',
    'donotreply@contoso.com',
    'do-not-reply@contoso.com',
    'notifications@github.com',
    'notification@service.com',
    'MAILER-DAEMON@contoso.com',
    'noreply+digest@contoso.com',
  ])('flags %s', (address) => {
    expect(isAutomatedSender(address)).toBe(true);
  });

  it.each(['alex@contoso.com', 'replyguy@contoso.com', 'notify-me-later@contoso.com'])(
    'does not flag %s',
    (address) => {
      expect(isAutomatedSender(address)).toBe(false);
    },
  );
});

describe('senderRelationship on personal accounts', () => {
  const personal = { userAddress: 'me@outlook.com', vipSenders: [] as string[] };
  const sam = { from: { name: 'Sam', address: 'sam@outlook.com' } };

  it('never reports internal when personalAccount is set', () => {
    expect(senderRelationship(sam, { ...personal, personalAccount: true })).toBe('external');
  });

  it('reports internal without the flag', () => {
    expect(senderRelationship(sam, personal)).toBe('internal');
  });

  it('still reports vip', () => {
    expect(
      senderRelationship(sam, {
        ...personal,
        vipSenders: ['sam@outlook.com'],
        personalAccount: true,
      }),
    ).toBe('vip');
  });
});

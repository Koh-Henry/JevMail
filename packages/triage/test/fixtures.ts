// Shared test fixtures.

import type { JevAnswers, MessageSummary, TriageContext } from '../src/index.ts';

export const ctx: TriageContext = {
  userAddress: 'me@contoso.com',
  vipSenders: ['ceo@fabrikam.com', '@bigcustomer.com'],
  now: '2026-10-13T12:00:00.000Z',
};

export function message(overrides: Partial<MessageSummary> = {}): MessageSummary {
  return {
    id: 'AAMkAGI2-message-id-001',
    conversationId: 'AAQkAGI2-conversation-id-001',
    subject: 'Contract approval before 3 PM',
    bodyPreview: 'Can you approve the contract today?',
    from: { name: 'Alex Wilber', address: 'alex@fabrikam.com' },
    toRecipients: ['me@contoso.com', 'colleague@contoso.com'],
    ccRecipients: ['manager@contoso.com'],
    receivedAt: '2026-10-13T09:00:00.000Z',
    senderImportance: 'normal',
    hasAttachments: false,
    categories: ['Blue category'],
    ...overrides,
  };
}

export function answers(overrides: Partial<JevAnswers> = {}): JevAnswers {
  return {
    urgency: { score: 1.5, confidence: 0.8 },
    importance: { score: 1.5, confidence: 0.8 },
    needs_reply: { noul: 0.1 },
    review_requested: { noul: 0.05 },
    email_type: { choice: 'fyi', confidence: 0.8 },
    ...overrides,
  };
}

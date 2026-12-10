// Deterministic signals computed in code: VIP sender, internal vs. external domain,
// To vs. CC, sender-marked importance, automated-sender hints.

import type { MessageSummary, RecipientRole, SenderRelationship, TriageContext } from './types.ts';

const normalize = (address: string): string => address.trim().toLowerCase();

/** The part after the last "@", lower-cased; empty when there is none. */
export function domainOf(address: string): string {
  const at = address.lastIndexOf('@');
  return at < 0 ? '' : normalize(address.slice(at + 1));
}

function localPartOf(address: string): string {
  const at = address.lastIndexOf('@');
  return normalize(at < 0 ? address : address.slice(0, at));
}

/** Matches full-address entries exactly and "@domain" entries by domain, ignoring case. */
export function isVip(address: string, vipSenders: readonly string[]): boolean {
  const sender = normalize(address);
  if (!sender) return false;
  const domain = domainOf(sender);
  return vipSenders.some((entry) => {
    const vip = normalize(entry);
    if (vip.startsWith('@')) return domain !== '' && vip.slice(1) === domain;
    return vip === sender;
  });
}

export function senderRelationship(
  message: Pick<MessageSummary, 'from'>,
  ctx: Pick<TriageContext, 'userAddress' | 'vipSenders' | 'personalAccount'>,
): SenderRelationship {
  const address = message.from.address;
  if (isVip(address, ctx.vipSenders)) return 'vip';
  if (ctx.personalAccount) return 'external';
  const domain = domainOf(address);
  if (domain !== '' && domain === domainOf(ctx.userAddress)) return 'internal';
  return 'external';
}

export function recipientRole(
  message: Pick<MessageSummary, 'toRecipients' | 'ccRecipients'>,
  ctx: Pick<TriageContext, 'userAddress'>,
): RecipientRole {
  const user = normalize(ctx.userAddress);
  if (!user) return 'other';
  if (message.toRecipients.some((a) => normalize(a) === user)) return 'to';
  if (message.ccRecipients.some((a) => normalize(a) === user)) return 'cc';
  return 'other';
}

// no-reply, noreply, no_reply, donotreply, do-not-reply, notification(s), mailer-daemon,
// postmaster, bounce(s), optionally followed by a separator and a suffix (noreply+news).
const AUTOMATED_LOCAL_PART =
  /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|notifications?|mailer[-_.]?daemon|postmaster|bounces?)(?:[-_.+].*)?$/;

export function isAutomatedSender(address: string): boolean {
  return AUTOMATED_LOCAL_PART.test(localPartOf(address));
}

// Managed "Jev ·" category names and preset colors; merges them into a message's
// categories without touching the user's own.

import type { Priority, ReplyState } from './types.ts';

/** "Jev", U+00B7 MIDDLE DOT, space. */
export const MANAGED_PREFIX = 'Jev · ';

/** The Outlook category color presets JevMail uses. */
export type CategoryColor = 'preset0' | 'preset1' | 'preset5' | 'preset7' | 'preset8' | 'preset12';

export interface ManagedCategory {
  displayName: string;
  color: CategoryColor;
}

export const PRIORITY_CATEGORIES: Readonly<Record<Priority, ManagedCategory>> = {
  P1: { displayName: `${MANAGED_PREFIX}P1 Critical`, color: 'preset0' },
  P2: { displayName: `${MANAGED_PREFIX}P2 High`, color: 'preset1' },
  P3: { displayName: `${MANAGED_PREFIX}P3 Normal`, color: 'preset7' },
  P4: { displayName: `${MANAGED_PREFIX}P4 Low`, color: 'preset12' },
};

export const REPLY_CATEGORIES: Readonly<Record<Exclude<ReplyState, 'none'>, ManagedCategory>> = {
  needs_reply: { displayName: `${MANAGED_PREFIX}Needs Reply`, color: 'preset8' },
  waiting_on_others: { displayName: `${MANAGED_PREFIX}Waiting on Others`, color: 'preset5' },
};

export const MANAGED_CATEGORIES: readonly ManagedCategory[] = [
  ...Object.values(PRIORITY_CATEGORIES),
  ...Object.values(REPLY_CATEGORIES),
];

export function isManagedCategory(name: string): boolean {
  return name.startsWith(MANAGED_PREFIX);
}

/** The user's own categories in their original order, then the current Jev categories. */
export function categoriesFor(
  priority: Priority,
  replyState: ReplyState,
  existing: readonly string[],
): string[] {
  const result = existing.filter((name) => !isManagedCategory(name));
  result.push(PRIORITY_CATEGORIES[priority].displayName);
  if (replyState !== 'none') result.push(REPLY_CATEGORIES[replyState].displayName);
  return [...new Set(result)];
}

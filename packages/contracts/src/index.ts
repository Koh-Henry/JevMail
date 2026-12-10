// Public surface of #contracts: Zod schemas and inferred types for every /api request
// and response. Shared by the add-in and the API, so it must stay platform-neutral
// (no DOM or Node APIs).

export type {
  EmailType,
  Priority,
  RankedBy,
  ReplyState,
  SenderRelationship,
  SuggestedAction,
} from '#triage';
// Shared vocabulary, so the add-in only needs #contracts.
export {
  EMAIL_TYPES,
  PRIORITIES,
  RANKED_BY,
  REPLY_STATES,
  SENDER_RELATIONSHIPS,
  SUGGESTED_ACTIONS,
} from '#triage';
export * from './apply.ts';
export * from './categories.ts';
export * from './config.ts';
export * from './errors.ts';
export * from './mcp.ts';
export * from './scan.ts';
export * from './settings.ts';

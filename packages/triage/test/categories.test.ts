import { describe, expect, it } from 'vitest';
import {
  categoriesFor,
  MANAGED_CATEGORIES,
  MANAGED_PREFIX,
  PRIORITY_CATEGORIES,
  REPLY_CATEGORIES,
} from '../src/index.ts';

describe('managed categories', () => {
  it('uses the middle-dot prefix and Outlook presets', () => {
    expect(MANAGED_PREFIX).toBe('Jev · ');
    expect(MANAGED_CATEGORIES).toEqual([
      { displayName: 'Jev · P1 Critical', color: 'preset0' },
      { displayName: 'Jev · P2 High', color: 'preset1' },
      { displayName: 'Jev · P3 Normal', color: 'preset7' },
      { displayName: 'Jev · P4 Low', color: 'preset12' },
      { displayName: 'Jev · Needs Reply', color: 'preset8' },
      { displayName: 'Jev · Waiting on Others', color: 'preset5' },
    ]);
  });
});

describe('categoriesFor', () => {
  it('keeps user categories in order and replaces old Jev categories', () => {
    const existing = [
      'Red category',
      'Jev · P4 Low',
      'Project X',
      'Jev · Waiting on Others',
      'Jev · Retired label',
    ];
    expect(categoriesFor('P1', 'needs_reply', existing)).toEqual([
      'Red category',
      'Project X',
      'Jev · P1 Critical',
      'Jev · Needs Reply',
    ]);
  });

  it('adds no reply category for none', () => {
    expect(categoriesFor('P3', 'none', ['Jev · Needs Reply'])).toEqual([
      PRIORITY_CATEGORIES.P3.displayName,
    ]);
  });

  it('adds waiting on others', () => {
    expect(categoriesFor('P2', 'waiting_on_others', [])).toEqual([
      PRIORITY_CATEGORIES.P2.displayName,
      REPLY_CATEGORIES.waiting_on_others.displayName,
    ]);
  });

  it('does not duplicate categories', () => {
    expect(categoriesFor('P4', 'none', ['Blue', 'Blue', 'Jev · P4 Low'])).toEqual([
      'Blue',
      'Jev · P4 Low',
    ]);
  });

  it('keeps names that only resemble the prefix', () => {
    expect(categoriesFor('P4', 'none', ['Jev - P1 Critical', 'jev · p1 critical'])).toEqual([
      'Jev - P1 Critical',
      'jev · p1 critical',
      'Jev · P4 Low',
    ]);
  });
});

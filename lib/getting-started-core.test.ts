import { describe, it, expect } from 'vitest';
import { gettingStartedSteps, showGettingStarted } from './getting-started-core';

const empty = { sites: 0, entries: 0, scope3Factors: 0, members: 1, goals: 0 };

describe('getting started', () => {
  it('starts with nothing done for a new organization of one', () => {
    expect(gettingStartedSteps(empty).filter((s) => s.done)).toEqual([]);
  });

  it('ticks each step from the data, not by hand', () => {
    const s = gettingStartedSteps({ sites: 3, entries: 0, scope3Factors: 643, members: 2, goals: 0 });
    expect(s.filter((x) => x.done).map((x) => x.key)).toEqual(['sites', 'factors', 'team']);
  });

  it('a lone member has not invited anyone', () => {
    expect(gettingStartedSteps({ ...empty, members: 1 }).find((s) => s.key === 'team')!.done).toBe(false);
  });

  it('shows to admins and editors until everything is done', () => {
    const open = gettingStartedSteps(empty);
    const done = gettingStartedSteps({ sites: 1, entries: 1, scope3Factors: 1, members: 2, goals: 1 });
    expect(showGettingStarted(open, 'admin')).toBe(true);
    expect(showGettingStarted(open, 'editor')).toBe(true);
    expect(showGettingStarted(open, 'viewer')).toBe(false);
    expect(showGettingStarted(open, 'auditor')).toBe(false);
    expect(showGettingStarted(done, 'admin')).toBe(false);
  });

  it('links each step to the place it is done', () => {
    expect(gettingStartedSteps(empty).map((s) => s.href)).toEqual(['/settings?tab=sites', '/data', '/scope3', '/settings?tab=team', '/goals']);
  });
});

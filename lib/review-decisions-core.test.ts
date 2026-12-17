import { describe, it, expect } from 'vitest';
import type { Finding } from './anomaly-core';
import {
  latestDecisions, splitFindings, countBySeverity, parseDecisionInput,
  streamHome, entriesHref, addMissingHref, parsePrefill, lastDayOfMonth, MAX_FOCUS_IDS,
  recalcHref, siteSettingsHref,
  type DecisionEvent,
} from './review-decisions-core';

function finding(over: Partial<Finding>): Finding {
  return {
    id: 'f', kind: 'value_outlier', severity: 'medium',
    siteId: 'site-1', siteName: 'Plant', businessUnitId: null, businessUnitName: null,
    stream: 'scope2:electricity', streamLabel: 'Electricity (Scope 2)', period: '2026-10',
    headline: 'h', detail: 'd', basis: [], entryIds: [],
    ...over,
  };
}
function ev(findingId: string, action: 'dismiss' | 'reopen', seq: number): DecisionEvent {
  return { findingId, action, reason: action === 'dismiss' ? 'Known' : null, createdBy: 'u', createdAt: '2026-12-01', seq };
}

describe('decisions', () => {
  it('takes the latest event per finding, whatever the order', () => {
    const latest = latestDecisions([ev('a', 'reopen', 3), ev('a', 'dismiss', 2), ev('b', 'dismiss', 1), ev('a', 'dismiss', 1)]);
    expect(latest.get('a')?.action).toBe('reopen');
    expect(latest.get('b')?.action).toBe('dismiss');
  });

  it('hides dismissed findings from the open list and counts only what is open', () => {
    const fs = [finding({ id: 'a', severity: 'high' }), finding({ id: 'b' }), finding({ id: 'c', severity: 'low' })];
    const { open, dismissed } = splitFindings(fs, latestDecisions([ev('a', 'dismiss', 1), ev('c', 'dismiss', 1), ev('c', 'reopen', 2), ev('gone', 'dismiss', 1)]));
    expect(open.map((f) => f.id)).toEqual(['b', 'c']);
    expect(dismissed.map((d) => d.finding.id)).toEqual(['a']);
    expect(countBySeverity(open)).toEqual({ high: 0, medium: 1, low: 1 });
  });

  it('requires a reason to dismiss but not to reopen', () => {
    const base = { findingId: 'x', kind: 'reporting_gap', headline: 'Gap', period: '2026-10' };
    expect(parseDecisionInput({ ...base, action: 'dismiss', reason: ' ok ' }).ok).toBe(false);
    const good = parseDecisionInput({ ...base, action: 'dismiss', reason: '  Meter retired  ' });
    expect(good.ok && good.value.reason).toBe('Meter retired');
    const reopen = parseDecisionInput({ ...base, action: 'reopen' });
    expect(reopen.ok && reopen.value.reason).toBeNull();
  });

  it('refuses unknown kinds, actions, malformed periods and oversized reasons', () => {
    const base = { findingId: 'x', action: 'dismiss', kind: 'reporting_gap', headline: 'Gap', reason: 'Meter retired' };
    expect(parseDecisionInput({ ...base, kind: 'made_up' }).ok).toBe(false);
    expect(parseDecisionInput({ ...base, action: 'delete' }).ok).toBe(false);
    expect(parseDecisionInput({ ...base, period: 'Oct 2026' }).ok).toBe(false);
    expect(parseDecisionInput({ ...base, reason: 'x'.repeat(2001) }).ok).toBe(false);
    expect(parseDecisionInput({ ...base, findingId: '' }).ok).toBe(false);
    expect(parseDecisionInput(null).ok).toBe(false);
    expect(parseDecisionInput({ ...base, period: null }).ok).toBe(true);
  });
});

describe('where a finding leads', () => {
  it('knows which page each stream is entered on', () => {
    expect(streamHome('scope1:natural_gas')).toEqual({ page: 'data', tab: 'emissions' });
    expect(streamHome('water:municipal_consumption')).toEqual({ page: 'data', tab: 'water' });
    expect(streamHome('waste:non_hazardous_landfilled')).toEqual({ page: 'data', tab: 'waste' });
    expect(streamHome('safety:hours_worked')).toEqual({ page: 'social' });
    expect(streamHome(null)).toBeNull();
  });

  it('links to the month and highlights the entries behind a finding', () => {
    const ids = Array.from({ length: 30 }, (_, i) => `e${i}`);
    const href = entriesHref(finding({ entryIds: ids }))!;
    const p = new URL(href, 'http://x').searchParams;
    expect(p.get('site')).toBe('site-1');
    expect(p.get('tab')).toBe('emissions');
    expect(p.get('from')).toBe('2026-10-01');
    expect(p.get('to')).toBe('2026-10-31');
    expect(p.get('focus')!.split(',')).toHaveLength(MAX_FOCUS_IDS);
  });

  it('leaves the range open after a gap or a stop, and sends social streams to their page', () => {
    const gap = new URL(entriesHref(finding({ kind: 'reporting_gap', stream: 'water:groundwater' }))!, 'http://x').searchParams;
    expect(gap.get('tab')).toBe('water');
    expect(gap.get('to')).toBeNull();
    expect(entriesHref(finding({ stream: 'safety:hours_worked' }))).toBe('/social');
    expect(entriesHref(finding({ kind: 'never_reported', stream: null }))).toBe('/data?site=site-1');
  });

  it('offers to add the first missing month, dated its last day but never after today', () => {
    const gap = finding({ kind: 'reporting_gap', period: '2026-07' });
    const p = new URL(addMissingHref(gap, '2026-12-14')!, 'http://x').searchParams;
    expect(p.get('add')).toBe('scope2:electricity');
    expect(p.get('date')).toBe('2026-08-31');
    const stopped = finding({ kind: 'stream_stopped', period: '2026-11' });
    expect(new URL(addMissingHref(stopped, '2026-12-14')!, 'http://x').searchParams.get('date')).toBe('2026-12-14');
    expect(addMissingHref(finding({ kind: 'stream_stopped', period: '2026-12' }), '2026-12-14')).toBeNull();
  });

  it('offers no form for findings that are not about a missing month, or for social streams', () => {
    expect(addMissingHref(finding({ kind: 'value_outlier' }), '2026-12-14')).toBeNull();
    expect(addMissingHref(finding({ kind: 'reporting_gap', stream: 'safety:hours_worked' }), '2026-12-14')).toBeNull();
  });

  it('reads the prefill back, and ignores anything malformed', () => {
    const q = (s: string) => new URLSearchParams(s);
    expect(parsePrefill(q('add=scope1:natural_gas&site=s&date=2026-08-31'))).toEqual({
      tab: 'emissions', siteId: 's', scope: 'scope1', sourceType: 'natural_gas', entryDate: '2026-08-31',
    });
    expect(parsePrefill(q('add=waste:hazardous_treated&site=s&date=2026-08-31'))?.tab).toBe('waste');
    expect(parsePrefill(q('add=safety:hours_worked&site=s&date=2026-08-31'))).toBeNull();
    expect(parsePrefill(q('add=scope1:&site=s&date=2026-08-31'))).toBeNull();
    expect(parsePrefill(q('add=scope1:natural_gas&site=s&date=Aug'))).toBeNull();
    expect(parsePrefill(q('site=s&date=2026-08-31'))).toBeNull();
  });

  it('knows month lengths, leap Februaries included', () => {
    expect(lastDayOfMonth('2028-02')).toBe('2028-02-29');
    expect(lastDayOfMonth('2026-02')).toBe('2026-02-28');
    expect(lastDayOfMonth('2026-12')).toBe('2026-12-31');
  });
});

describe('the grid finding (migration 063)', () => {
  it('links to the site settings and to a recalculation over the entries it names', () => {
    const f = finding({
      kind: 'grid_national_average', period: null, entryIds: ['a', 'b'],
      range: { from: '2025-01-31', to: '2025-11-30' },
    });
    expect(siteSettingsHref(f)).toBe('/settings?tab=sites');
    const href = recalcHref(f)!;
    const u = new URL(href, 'http://x');
    expect(u.pathname).toBe('/data/factors');
    expect(Object.fromEntries(u.searchParams)).toEqual({ recalc: '1', site: 'site-1', from: '2025-01-31', to: '2025-11-30' });
  });

  it('offers neither for any other finding', () => {
    const f = finding({ kind: 'value_outlier', range: { from: '2025-01-01', to: '2025-01-31' } });
    expect(recalcHref(f)).toBeNull();
    expect(siteSettingsHref(f)).toBeNull();
  });
});

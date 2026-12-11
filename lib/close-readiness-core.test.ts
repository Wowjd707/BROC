import { describe, it, expect } from 'vitest';
import { closeReadiness } from './close-readiness-core';

const ready = { emissionEntries: 120, legacyScope2: 0, estimatedEmissions: 0, scope3Entries: 30, businessMetricValues: 4 };

describe('closeReadiness', () => {
  it('has nothing to say about a complete year', () => {
    expect(closeReadiness(ready)).toEqual([]);
  });

  it('names legacy Scope 2 rows, estimates as a share, and missing Scope 3 and metrics', () => {
    const items = closeReadiness({ emissionEntries: 40, legacyScope2: 3, estimatedEmissions: 10, scope3Entries: 0, businessMetricValues: 0 });
    expect(items.map((i) => i.key)).toEqual(['legacy', 'estimated', 'scope3', 'metrics']);
    expect(items[0].message).toMatch(/^3 Scope 2 entries were/);
    expect(items[1].message).toMatch(/10 of 40 entries \(25%\)/);
  });

  it('says so when the year is empty, without a meaningless estimate share', () => {
    const items = closeReadiness({ ...ready, emissionEntries: 0, estimatedEmissions: 0 });
    expect(items.map((i) => i.key)).toEqual(['empty']);
  });

  it('uses the singular for one row', () => {
    expect(closeReadiness({ ...ready, legacyScope2: 1 })[0].message).toMatch(/^1 Scope 2 entry was/);
  });
});

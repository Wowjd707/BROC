import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  yearStatuses, closedYears, reportingYearOf, isInClosedYear, yearLabel,
  headlineFigures, compareFigures, diffSnapshots, SNAPSHOT_FIELDS,
} from './period-close-core';
import type { InventoryInput } from './disclosure-metrics-core';

const ev = (seq: number, year: number, action: string, extra: Record<string, unknown> = {}) => ({
  id: `e${seq}`, seq, year, action, note: null, entry_count: null, figures: null, created_by: 'u', created_at: `2026-0${seq}-01T00:00:00Z`, ...extra,
});

describe('a year\'s status', () => {
  it('is its latest event, in sequence order', () => {
    const s = yearStatuses([ev(3, 2025, 'close'), ev(1, 2025, 'close'), ev(2, 2025, 'reopen', { note: 'Rebill' }), ev(4, 2024, 'close'), ev(5, 2024, 'reopen')]);
    expect(s.get(2025)).toMatchObject({ closed: true, lastClose: { id: 'e3' }, reopenedAfter: null });
    expect(s.get(2024)).toMatchObject({ closed: false, lastClose: { id: 'e4' }, reopenedAfter: { id: 'e5' } });
    expect(closedYears([ev(3, 2025, 'close'), ev(4, 2024, 'close'), ev(5, 2024, 'reopen')])).toEqual([2025]);
  });
});

describe('reporting years', () => {
  it('are named by the year they start in, as the database does', () => {
    expect(reportingYearOf('2025-12-31')).toBe(2025);
    expect(reportingYearOf('2026-03-31', 4)).toBe(2025);
    expect(reportingYearOf('2026-04-01', 4)).toBe(2026);
    expect(yearLabel(2025)).toBe('2025');
    expect(yearLabel(2025, 4)).toBe('2025/26');
    expect(yearLabel(2099, 7)).toBe('2099/00');
  });

  it('say whether a date is in a closed year', () => {
    expect(isInClosedYear('2026-02-01', [2025], 4)).toBe(true);
    expect(isInClosedYear('2026-02-01', [2025], 1)).toBe(false);
    expect(isInClosedYear(null, [2025])).toBe(false);
  });
});

describe('headline figures', () => {
  const inv = {
    scope1Kg: 1000, scope2LocationKg: 500, scope2MarketKg: 450, scope3Kg: 0, scope3ByCategory: [], energyKwh: 9000,
    waterWithdrawalGallons: 10, waterDischargeGallons: 4, waterConsumptionGallons: null, wasteKg: 7,
    intensityDenominator: null, intensityDenominatorUnit: 'sq ft', targets: [],
  } as unknown as InventoryInput;

  it('records unknowns as null, never as zero', () => {
    const f = headlineFigures(inv);
    expect(f.scope1Kg).toBe(1000);
    expect(f.waterConsumptionGallons).toBeNull();
    expect(f.intensityDenominator).toBeNull();
    expect(f.biogenicCo2Kg).toBeNull();
    expect(f._denominatorLabel).toBe('sq ft');
  });

  it('flags what moved since close, and nothing when there was no close', () => {
    const atClose = headlineFigures(inv);
    const now = headlineFigures({ ...inv, scope1Kg: 1100 } as InventoryInput);
    const c = compareFigures(atClose, now);
    expect(c.filter((x) => x.changed).map((x) => x.key)).toEqual(['scope1Kg']);
    expect(c.find((x) => x.key === 'scope1Kg')).toMatchObject({ atClose: 1000, now: 1100 });
    expect(compareFigures(null, now).some((x) => x.changed)).toBe(false);
  });
});

describe('entries since close', () => {
  it('lists changed, added and removed entries with field-level before and after', () => {
    const atClose = {
      emission: [
        { id: 'a', entry_date: '2025-01-31', quantity: '1000.0000', co2e_kg: '400.0000', unit: 'kWh' },
        { id: 'b', entry_date: '2025-02-28', quantity: '10.0000', co2e_kg: '1.0000', unit: 'kWh' },
      ],
      metric: [{ id: 'm', metric_key: 'revenue', site_id: null, value: '1000000.0000' }],
    };
    const now = {
      emission: [
        { id: 'a', entry_date: '2025-01-31', quantity: 1200, co2e_kg: 480, unit: 'kWh' },
        { id: 'c', entry_date: '2025-03-31', quantity: 5, co2e_kg: 2, unit: 'kWh' },
      ],
      metric: [{ id: 'm', metric_key: 'revenue', site_id: null, value: 1000000 }],
    };
    const d = diffSnapshots(atClose, now);
    expect(d.map((x) => `${x.change}:${x.id}`)).toEqual(['changed:a', 'added:c', 'removed:b']);
    expect(d[0].fields.map((f) => f.label)).toEqual(['Quantity', 'CO₂e (kg)']);
  });

  it('records the same fields the database snapshot does', () => {
    // Pinned against migration 051's reporting_year_snapshot(): a field added
    // to one and not the other would show every entry as changed.
    const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '051_corrections_and_year_close.sql'), 'utf8');
    const body = sql.slice(sql.indexOf('FUNCTION reporting_year_snapshot'), sql.indexOf('FUNCTION close_reporting_year'));
    for (const [kind, fields] of Object.entries(SNAPSHOT_FIELDS)) {
      for (const f of fields) expect(body, `${kind}.${f.key}`).toContain(`'${f.key}', ${f.key}`);
    }
  });
});

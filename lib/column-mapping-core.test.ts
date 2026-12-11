import { describe, it, expect } from 'vitest';
import {
  suggestMapping, needsMapping, applyMapping, mappingProblems, parseDate, parseMonth, parseNumber,
  detectDateOrder, hasAmbiguousDates, describeDateColumns, detectPeriodColumns, readHeader, describeMapping, type ColumnMapping,
} from './column-mapping-core';
import { HEADER_ALIASES } from './staged-import-core';

// Headers as lib/csv.ts and lib/workbook-parse.ts hand them over: lowercased,
// whitespace turned into underscores.
const utilityExport = ['facility_name', 'billing_period_start', 'fuel_type', 'consumption_(kwh)', 'invoice_#'];

const base = (o: Partial<ColumnMapping> = {}): ColumnMapping => ({
  columns: {}, constants: {}, periodColumns: [], dateOrder: 'mdy', decimal: '.', suggestedBy: 'person', ...o,
});

describe('suggestMapping', () => {
  it('matches the common export names, and takes the unit from the quantity header', () => {
    const m = suggestMapping(utilityExport, 'emissions');
    expect(m.columns).toEqual({
      site: 'facility_name', entry_date: 'billing_period_start', source_type: 'fuel_type', quantity: 'consumption_(kwh)',
    });
    expect(m.constants).toEqual({ unit: 'kwh' });
    expect(m.suggestedBy).toBe('rules');
  });

  it('prefers the template name over a synonym, and uses each column once', () => {
    const m = suggestMapping(['site', 'location', 'date', 'value', 'uom', 'metric'], 'water');
    expect(m.columns.site).toBe('site');
    expect(m.columns.entry_date).toBe('date');
    expect(m.columns.quantity).toBe('value');
    expect(m.columns.unit).toBe('uom');
    expect(Object.values(m.columns).filter((h) => h === 'location')).toHaveLength(0);
  });

  it('does not guess at a name it does not know', () => {
    const m = suggestMapping(['ngas_therms', 'bldg'], 'emissions');
    expect(m.columns).toEqual({});
  });

  it('recognises the one-column-per-month layout and leaves date and quantity to it', () => {
    const m = suggestMapping(['site', 'fuel', 'date', 'jan_2024', 'feb_2024', 'mar_2024'], 'emissions');
    expect(m.periodColumns).toEqual(['jan_2024', 'feb_2024', 'mar_2024']);
    expect(m.columns.entry_date).toBeUndefined();
    expect(m.columns.quantity).toBeUndefined();
  });
});

describe('needsMapping', () => {
  it('is false for the template, with or without its aliases', () => {
    expect(needsMapping(['site', 'entry_date', 'scope', 'source_type', 'quantity', 'unit'], 'emissions', HEADER_ALIASES)).toBe(false);
    expect(needsMapping(['site_name', 'date', 'source', 'quantity', 'unit'], 'emissions', HEADER_ALIASES)).toBe(false);
    expect(needsMapping(['site', 'date', 'metric', 'quantity'], 'waste', HEADER_ALIASES)).toBe(false);
  });
  it('is true for anything else', () => {
    expect(needsMapping(utilityExport, 'emissions', HEADER_ALIASES)).toBe(true);
  });
});

describe('dates', () => {
  it('reads the forms exports use', () => {
    expect(parseDate('2024-03-04', 'mdy')).toBe('2024-03-04');
    expect(parseDate('2024-03-04T00:00:00Z', 'mdy')).toBe('2024-03-04');
    expect(parseDate('2024/3/4', 'dmy')).toBe('2024-03-04');
    expect(parseDate('03/04/2024', 'mdy')).toBe('2024-03-04');
    expect(parseDate('03/04/2024', 'dmy')).toBe('2024-04-03');
    expect(parseDate('3-4-24', 'mdy')).toBe('2024-03-04');
    expect(parseDate('4 Mar 2024', 'mdy')).toBe('2024-03-04');
    expect(parseDate('March 4, 2024', 'mdy')).toBe('2024-03-04');
    expect(parseDate('45355', 'mdy')).toBe('2024-03-04');   // spreadsheet day number
    expect(parseDate('Mar-24', 'mdy')).toBe('2024-03-01');
  });
  it('refuses what it cannot read for certain', () => {
    expect(parseDate('31/04/2024', 'dmy')).toBeNull();     // no 31 April
    expect(parseDate('13/13/2024', 'mdy')).toBeNull();
    expect(parseDate('last month', 'mdy')).toBeNull();
    expect(parseDate('Marzipan 2024', 'mdy')).toBeNull();
  });
  it('reads months on their own as the first of the month', () => {
    expect(parseMonth('jan_2024')).toBe('2024-01-01');
    expect(parseMonth('January 2024')).toBe('2024-01-01');
    expect(parseMonth('Sept-24')).toBe('2024-09-01');
    expect(parseMonth('2024-07')).toBe('2024-07-01');
    expect(parseMonth('07/2024')).toBe('2024-07-01');
    expect(parseMonth('2024 Dec')).toBe('2024-12-01');
    expect(parseMonth('total')).toBeNull();
    expect(parseMonth('2024')).toBeNull();
    expect(detectPeriodColumns(['site', 'jan_2024', 'feb_2024', 'total'])).toEqual(['jan_2024', 'feb_2024']);
  });
  it('works out the day/month order where the file settles it, and only then', () => {
    expect(detectDateOrder(['01/02/2024', '13/02/2024'])).toBe('dmy');
    expect(detectDateOrder(['01/02/2024', '02/13/2024'])).toBe('mdy');
    expect(detectDateOrder(['01/02/2024', '03/04/2024'])).toBe('unknown');
    expect(detectDateOrder(['13/02/2024', '02/13/2024'])).toBe('unknown');   // contradicts itself
    expect(hasAmbiguousDates(['2024-01-02', '05/05/2024'])).toBe(false);
    expect(hasAmbiguousDates(['03/04/2024'])).toBe(true);
  });
});

describe('parseNumber', () => {
  it('removes thousands separators in either convention', () => {
    expect(parseNumber('1,234.5', '.')).toBe('1234.5');
    expect(parseNumber('12,345,678', '.')).toBe('12345678');
    expect(parseNumber('1.234,5', ',')).toBe('1234.5');
    expect(parseNumber('1 234,5', ',')).toBe('1234.5');
    expect(parseNumber('42', '.')).toBe('42');
  });
  it('does not guess at anything else', () => {
    expect(parseNumber('1,23', '.')).toBeNull();       // not a thousands group
    expect(parseNumber('1234 kWh', '.')).toBeNull();
    expect(parseNumber('$1,200', '.')).toBeNull();
    expect(parseNumber('', '.')).toBeNull();
  });
});

describe('applyMapping', () => {
  it('maps, converts and records every conversion', () => {
    const rows = [{ facility_name: 'Plant A', billing_period_start: '03/04/2024', fuel_type: 'Electricity', 'consumption_(kwh)': '12,500', 'invoice_#': 'INV-1' }];
    const m = suggestMapping(utilityExport, 'emissions');
    const [r] = applyMapping(rows, { ...m, dateOrder: 'dmy' }, 'emissions');
    expect(r.values).toMatchObject({ site: 'Plant A', entry_date: '2024-04-03', source_type: 'Electricity', quantity: '12500', unit: 'kwh' });
    expect(r.fileValues).toMatchObject({ entry_date: '03/04/2024', quantity: '12,500' });
    expect(r.fileValues.unit).toBeUndefined();
    expect(r.conversions.map((c) => c.reason)).toEqual([
      'Date read as day/month/year.', 'Number separators removed.', 'Same for every row, as set when the columns were matched.',
    ]);
    expect(r.sourceLine).toBe(1);
  });

  it('leaves a value it cannot read as the file had it, so the row fails showing it', () => {
    const [r] = applyMapping([{ d: 'soon', q: 'lots' }], base({ columns: { entry_date: 'd', quantity: 'q', source_type: 'q' } }), 'emissions');
    expect(r.values.entry_date).toBe('soon');
    expect(r.values.quantity).toBe('lots');
    expect(r.conversions).toEqual([]);
  });

  it('turns month columns into one row per month, skipping empty months', () => {
    const rows = [
      { site: 'Plant A', fuel: 'Natural gas', jan_2024: '1,000', feb_2024: '', mar_2024: '900' },
      { site: 'Plant B', fuel: 'Natural gas', jan_2024: '50', feb_2024: '60', mar_2024: '' },
    ];
    const m = base({ columns: { site: 'site', source_type: 'fuel' }, constants: { unit: 'therm' }, periodColumns: ['jan_2024', 'feb_2024', 'mar_2024'] });
    const out = applyMapping(rows, m, 'emissions');
    expect(out.map((r) => [r.values.site, r.values.entry_date, r.values.quantity, r.sourceLine])).toEqual([
      ['Plant A', '2024-01-01', '1000', 1],
      ['Plant A', '2024-03-01', '900', 1],
      ['Plant B', '2024-01-01', '50', 2],
      ['Plant B', '2024-02-01', '60', 2],
    ]);
    expect(out[0].values.unit).toBe('therm');
    expect(out[0].conversions[0].reason).toBe('Dated by its column, "jan 2024".');
  });
});

describe('mappingProblems', () => {
  const headers = ['a', 'b', 'c', 'jan_2024'];
  it('asks for every required field', () => {
    expect(mappingProblems(base(), headers, 'emissions')).toEqual([
      'Choose the column that holds Entry Date.', 'Choose the column that holds Quantity.', 'Choose the column that holds Source Type.',
    ]);
  });
  it('accepts a constant for a required field', () => {
    expect(mappingProblems(base({ columns: { entry_date: 'a', quantity: 'b' }, constants: { source_type: 'electricity' } }), headers, 'emissions')).toEqual([]);
  });
  it('refuses columns the file does not have, and fields that do not exist', () => {
    const p = mappingProblems(base({ columns: { entry_date: 'zzz', quantity: 'b', source_type: 'c', bogus: 'a' } }), headers, 'emissions');
    expect(p.join(' ')).toMatch(/no column "zzz"/);
    expect(p.join(' ')).toMatch(/"bogus" is not a field/);
  });
  it('in the wide layout, wants months and no date or quantity column', () => {
    expect(mappingProblems(base({ columns: { source_type: 'c' }, periodColumns: ['jan_2024'] }), headers, 'emissions')).toEqual([]);
    expect(mappingProblems(base({ columns: { source_type: 'c', quantity: 'b' }, periodColumns: ['jan_2024'] }), headers, 'emissions')[0]).toMatch(/leave Entry Date and Quantity/);
    expect(mappingProblems(base({ columns: { source_type: 'c' }, periodColumns: ['a'] }), headers, 'emissions')[0]).toMatch(/not a month/);
  });
});

describe('describeMapping', () => {
  it('reads as the record of how the file was read', () => {
    const lines = describeMapping({ ...suggestMapping(utilityExport, 'emissions'), suggestedBy: 'ai' });
    expect(lines[0]).toBe('Entry Date ← "billing period start"');
    expect(lines).toContain('Unit = "kwh" for every row');
    expect(lines[lines.length - 1]).toMatch(/AI suggestions, confirmed by a person/);
  });
});

describe('readHeader', () => {
  it('splits off a unit in brackets', () => {
    expect(readHeader('consumption_(kwh)')).toEqual({ words: 'consumption', unit: 'kwh' });
    expect(readHeader('usage_[m3]')).toEqual({ words: 'usage', unit: 'm3' });
    expect(readHeader('site_name')).toEqual({ words: 'site name', unit: null });
  });
});

describe('mapped rows through the importer', () => {
  it('turn a utility-portal export into rows the importer accepts', async () => {
    const { stageRow } = await import('./staged-import-core');
    const rows = [
      { facility_name: 'Plant A', billing_period_start: '01/31/2024', fuel_type: 'Electricity', 'consumption_(kwh)': '12,500' },
      { facility_name: 'Plant A', billing_period_start: '02/29/2024', fuel_type: 'Natural Gas', 'consumption_(kwh)': '1,050.5' },
    ];
    const mapping = { ...suggestMapping(utilityExport, 'emissions'), dateOrder: 'mdy' as const };
    const staged = applyMapping(rows, mapping, 'emissions').map((m, i) =>
      stageRow(i + 1, m.values, { family: 'emissions', siteIdByName: new Map([['plant a', 'site-1']]), catalog: [] }));
    for (const r of staged) {
      expect(r.status, r.error ?? '').not.toBe('error');
      expect(r.resolved.site_id).toBe('site-1');
    }
    expect(staged[0].resolved.entry_date).toBe('2024-01-31');
    expect(staged[0].resolved.quantity).toBe('12500');
    expect(staged[0].resolved.source_type).toBe('electricity');
    expect(staged[1].resolved.quantity).toBe('1050.5');
  });
});

describe('describeDateColumns', () => {
  const rows = [
    { start: '01/03/2026', end: '31/03/2026', kwh: '412880' },
    { start: '01/04/2026', end: '30/04/2026', kwh: '398120' },
  ];
  it('suggests the order another date column in the file proves, without applying it', () => {
    const d = describeDateColumns(['start', 'end', 'kwh'], rows);
    expect(d.end.order).toBe('dmy');
    expect(d.start.order).toBe('unknown');
    expect(d.start.suggested).toEqual({ order: 'dmy', column: 'end', example: '31/03/2026' });
    expect(d.kwh).toBeUndefined();
  });
  it('suggests nothing when the columns disagree, or none can tell', () => {
    const d = describeDateColumns(['a', 'b', 'c'], [{ a: '31/03/2026', b: '03/31/2026', c: '01/03/2026' }]);
    expect([d.a.order, d.b.order, d.c.order]).toEqual(['dmy', 'mdy', 'unknown']);
    expect(d.c.suggested).toBeUndefined();
    expect(describeDateColumns(['start'], [{ start: '01/03/2026' }]).start.suggested).toBeUndefined();
  });
});

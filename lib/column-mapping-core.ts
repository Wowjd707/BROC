/**
 * Reading a spreadsheet laid out by someone else: another platform's export,
 * a utility portal's download, a site's own tracker.
 *
 * BROC's importer expects its own template: its column names, dates as
 * YYYY-MM-DD, plain numbers, one row per reading. This module turns a file
 * that is none of those into rows that are, and says what it changed:
 *
 *   - which column holds which field (a fixed list of synonyms first; anything
 *     left over can be suggested by the AI layer, and a person confirms);
 *   - dates in the formats exports use, with the day/month order detected
 *     where the file settles it and asked for where it does not;
 *   - numbers with thousands separators or a decimal comma;
 *   - the "one column per month" layout, turned into one row per month.
 *
 * Every conversion is returned as an adjustment, so the import's trail shows
 * that "03/04/2024" was read as 4 March, not just that it became 2024-03-04.
 *
 * Pure: shared by the import dialog and the staging code, and tested directly.
 */

import { FAMILY_COLUMNS, COLUMN_LABELS, type EntryFamily } from './staged-import-core';

export type DateOrder = 'ymd' | 'mdy' | 'dmy';
export type DecimalMark = '.' | ',';

export interface ColumnMapping {
  /** BROC field → the file's column (its normalized header key). */
  columns: Record<string, string>;
  /** BROC field → one value for every row, for a field the file does not carry. */
  constants: Record<string, string>;
  /**
   * The "wide" layout: columns that each hold one period's figure. Each becomes
   * its own row, dated by its header, with the figure as the quantity.
   */
  periodColumns: string[];
  /** How to read dates like 03/04/2024. Ignored for unambiguous formats. */
  dateOrder: DateOrder;
  decimal: DecimalMark;
  /** Who proposed the column matches, for the record. */
  suggestedBy: 'rules' | 'ai' | 'person';
}

export interface Conversion {
  field: string;
  from: string;
  to: string;
  reason: string;
}

export interface MappedRow {
  /** Canonical fields, converted: what the importer reads. */
  values: Record<string, string>;
  /** Canonical fields as the file had them, before conversion: what review shows as "the file said". */
  fileValues: Record<string, string>;
  /** 1-based data row in the file this came from. */
  sourceLine: number;
  conversions: Conversion[];
}

/** Fields without which no row can be imported. */
export function requiredFields(family: EntryFamily): string[] {
  return ['entry_date', 'quantity', family === 'emissions' ? 'source_type' : 'metric'];
}

/** Every field a file can supply for the family, required first. */
export function mappableFields(family: EntryFamily): string[] {
  const req = requiredFields(family);
  return [...req, ...FAMILY_COLUMNS[family].filter((f) => !req.includes(f))];
}

export const fieldLabel = (f: string) => COLUMN_LABELS[f] ?? f;

/** What each field holds, in a sentence: for the AI suggestion, and as a hint on screen. */
export const FIELD_HINTS: Record<string, string> = {
  site: 'the site, facility or location the figure belongs to',
  entry_date: 'the date or month the figure is for',
  scope: 'the GHG scope, 1 or 2',
  source_type: 'what was consumed or emitted: a fuel, electricity, steam, a refrigerant',
  scope1_category: 'stationary combustion, mobile combustion, process or fugitive',
  refrigerant_code: 'the refrigerant, such as R-410A',
  metric: 'the measure, such as water withdrawn or waste sent to landfill',
  quantity: 'the amount: the figure itself',
  unit: 'the unit the amount is in',
  accounting_method: 'Scope 2 location-based or market-based',
  instrument_type: 'a contractual instrument such as a REC or PPA',
  supplier_factor: "the supplier's own emission factor",
  notes: 'free-text notes',
};

// ─── Headers ────────────────────────────────────────────────────────────────

/** "consumption_(kwh)" → { words: "consumption", unit: "kwh" } */
export function readHeader(key: string): { words: string; unit: string | null } {
  const unitMatch = key.match(/[([]\s*([^)\]]+?)\s*[)\]]/);
  const words = key
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  return { words, unit: unitMatch ? unitMatch[1].replace(/_/g, ' ').trim() : null };
}

/** A header as a person would read it. */
export const displayHeader = (key: string) => key.replace(/_/g, ' ');

/**
 * Header words → field. Exact matches only, on purpose: "gas" alone could be
 * natural gas or a refrigerant, and a wrong guess here moves a whole column.
 * Anything not listed is left for a person (or the AI suggestion) to match.
 */
const SYNONYMS: Record<string, string[]> = {
  site: ['site', 'site name', 'facility', 'facility name', 'location', 'location name', 'plant', 'plant name',
    'building', 'building name', 'property', 'property name', 'branch', 'office', 'operation', 'premises'],
  entry_date: ['entry date', 'date', 'period', 'period start', 'period start date', 'start date', 'month',
    'reporting period', 'reporting month', 'activity date', 'billing date', 'bill date', 'invoice date',
    'transaction date', 'service date', 'reading date', 'consumption date', 'from date', 'date from',
    'billing period start', 'service start', 'service start date'],
  scope: ['scope', 'ghg scope', 'emission scope', 'emissions scope'],
  source_type: ['source type', 'source', 'emission source', 'emissions source', 'fuel', 'fuel type',
    'energy type', 'energy source', 'activity type', 'commodity', 'utility type', 'utility', 'resource',
    'emission type', 'emissions type', 'source category'],
  scope1_category: ['scope 1 category', 'scope1 category', 'scope 1 type'],
  refrigerant_code: ['refrigerant', 'refrigerant code', 'refrigerant type', 'refrigerant gas'],
  metric: ['metric', 'metric name', 'indicator', 'kpi', 'parameter', 'measure name'],
  quantity: ['quantity', 'amount', 'value', 'consumption', 'usage', 'activity amount', 'activity data',
    'activity value', 'volume', 'qty', 'total consumption', 'total usage', 'reading', 'consumed'],
  unit: ['unit', 'units', 'uom', 'unit of measure', 'unit of measurement', 'measurement unit', 'measure unit'],
  notes: ['notes', 'note', 'comment', 'comments', 'description', 'remarks', 'memo'],
  accounting_method: ['accounting method', 'scope 2 method', 'method'],
  instrument_type: ['instrument type', 'instrument', 'contractual instrument'],
  supplier_factor: ['supplier factor', 'supplier emission factor', 'supplier specific factor'],
};

/**
 * Propose a mapping from headers alone. Each field takes at most one column and
 * each column feeds at most one field. A unit written into the quantity's
 * header — "Consumption (kWh)" — becomes the unit for every row when no column
 * carries one.
 */
export function suggestMapping(headers: string[], family: EntryFamily): ColumnMapping {
  const fields = mappableFields(family);
  const columns: Record<string, string> = {};
  const used = new Set<string>();
  const read = headers.map((h) => ({ h, ...readHeader(h) }));

  for (const field of fields) {
    // The template's own name wins, then each synonym in order of preference.
    const exact = read.find((r) => !used.has(r.h) && (r.h === field || r.words === readHeader(field).words));
    const hit = exact ?? (SYNONYMS[field] ?? []).map((s) => read.find((r) => !used.has(r.h) && r.words === s)).find(Boolean);
    if (hit) { columns[field] = hit.h; used.add(hit.h); }
  }

  const constants: Record<string, string> = {};
  if (!columns.unit && columns.quantity) {
    const unit = readHeader(columns.quantity).unit;
    if (unit) constants.unit = unit;
  }

  const periodColumns = detectPeriodColumns(headers.filter((h) => !used.has(h)));
  if (periodColumns.length >= 2) {
    // In the wide layout the date and the figure come from the month columns.
    delete columns.entry_date;
    delete columns.quantity;
  }

  return { columns, constants, periodColumns: periodColumns.length >= 2 ? periodColumns : [], dateOrder: 'mdy', decimal: '.', suggestedBy: 'rules' };
}

/**
 * Whether a file needs matching before it can be staged: true when a required
 * field has no column under its own name. A filled-in template never does.
 */
export function needsMapping(headers: string[], family: EntryFamily, aliases: Record<string, string> = {}): boolean {
  const present = new Set(headers.map((h) => aliases[h] ?? h));
  return requiredFields(family).some((f) => !present.has(f));
}

// ─── Dates ──────────────────────────────────────────────────────────────────

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** Full names and three-letter abbreviations (and "Sept"), nothing that merely starts alike. */
function monthIndex(s: string): number {
  const l = s.toLowerCase().replace(/\.$/, '');
  if (l === 'sept') return 8;
  const i = MONTHS.indexOf(l);
  return i !== -1 ? i : FULL_MONTHS.indexOf(l);
}

const pad = (n: number) => String(n).padStart(2, '0');
const year4 = (y: number) => (y < 100 ? 2000 + y : y);

function isoIfValid(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;   // 31 April
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * A month on its own — "Jan 2024", "January-24", "2024-01", "01/2024" — as the
 * first of that month, which is how BROC dates a monthly figure.
 */
export function parseMonth(v: string): string | null {
  const s = v.trim().replace(/_/g, ' ');
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})[-/. ](\d{1,2})$/))) return isoIfValid(+m[1], +m[2], 1);
  if ((m = s.match(/^(\d{1,2})[-/. ](\d{4})$/))) return isoIfValid(+m[2], +m[1], 1);
  if ((m = s.match(/^([A-Za-z]{3,9})\.?[-/ ,']*(\d{2}|\d{4})$/))) {
    const i = monthIndex(m[1]);
    return i === -1 ? null : isoIfValid(year4(+m[2]), i + 1, 1);
  }
  if ((m = s.match(/^(\d{4})[-/ ]([A-Za-z]{3,9})\.?$/))) {
    const i = monthIndex(m[2]);
    return i === -1 ? null : isoIfValid(+m[1], i + 1, 1);
  }
  return null;
}

/** Columns whose headers are months: the "one column per month" layout. */
export function detectPeriodColumns(headers: string[]): string[] {
  return headers.filter((h) => parseMonth(h) !== null);
}

/**
 * A date in any of the forms exports use. Returns null for anything it cannot
 * read with certainty; the row then fails with the file's own value shown.
 */
export function parseDate(v: string, order: DateOrder): string | null {
  const s = v.trim();
  if (!s) return null;
  let m: RegExpMatchArray | null;
  // ISO, with or without a time.
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) return isoIfValid(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/))) return isoIfValid(+m[1], +m[2], +m[3]);
  // Day and month in an order the file does not state.
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    const [a, b, y] = [+m[1], +m[2], year4(+m[3])];
    return order === 'dmy' ? isoIfValid(y, b, a) : isoIfValid(y, a, b);
  }
  // "31 Jan 2024", "Jan 31, 2024"
  if ((m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ -,]*(\d{4})$/))) {
    const i = monthIndex(m[2]);
    return i === -1 ? null : isoIfValid(+m[3], i + 1, +m[1]);
  }
  if ((m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) {
    const i = monthIndex(m[1]);
    return i === -1 ? null : isoIfValid(+m[3], i + 1, +m[2]);
  }
  // A spreadsheet's day number, when a date cell arrives without its format.
  if ((m = s.match(/^(\d{5})(?:\.0+)?$/)) && +m[1] >= 20000 && +m[1] <= 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + +m[1] * 86_400_000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  return parseMonth(s);
}

/**
 * What the file's own dates say about day/month order: a first part above 12
 * means day first, a second part above 12 means month first. 'unknown' when
 * every date would read either way, or the file contradicts itself, and a
 * person has to say.
 */
export function detectDateOrder(values: string[]): DateOrder | 'unknown' {
  let dayFirst = false, monthFirst = false;
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (!m) continue;
    if (+m[1] > 12) dayFirst = true;
    if (+m[2] > 12) monthFirst = true;
  }
  if (dayFirst === monthFirst) return 'unknown';
  return dayFirst ? 'dmy' : 'mdy';
}

/** True when some date in the file reads differently month-first and day-first. */
export function hasAmbiguousDates(values: string[]): boolean {
  return values.some((v) => {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    return !!m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2];
  });
}

export interface DateColumnInfo {
  order: DateOrder | 'unknown';
  ambiguous: boolean;
  /**
   * For a column that cannot tell on its own: the order another date column in
   * the same file proves, with the value that proves it. A suggestion only;
   * the person still confirms it, because the column itself does not settle it.
   */
  suggested?: { order: DateOrder; column: string; example: string };
}

/**
 * Which columns hold dates, and in which order each is written.
 *
 * An export uses one date convention throughout, so when the entry date column
 * only has dates like 01/03 that read either way, a "31/03" in the period-end
 * column next to it is good evidence. It is offered as a suggestion, never
 * applied silently, and not at all when the file's columns disagree.
 */
export function describeDateColumns(headers: string[], rows: Record<string, string>[]): Record<string, DateColumnInfo> {
  const out: Record<string, DateColumnInfo> = {};
  for (const h of headers) {
    const values = rows.map((r) => r[h] ?? '').filter((v) => v.trim() !== '');
    if (values.length === 0) continue;
    const readable = values.filter((v) => parseDate(v, 'mdy') !== null || parseDate(v, 'dmy') !== null).length;
    // A column of plain numbers can look like spreadsheet day numbers; only a
    // column that is mostly something else date-shaped counts.
    if (readable / values.length >= 0.8 && !values.every((v) => /^\d+(\.\d+)?$/.test(v.trim()))) {
      out[h] = { order: detectDateOrder(values), ambiguous: hasAmbiguousDates(values) };
    }
  }
  const proven = Object.entries(out).filter(([, d]) => d.order !== 'unknown');
  const orders = new Set(proven.map(([, d]) => d.order));
  if (orders.size === 1) {
    const [column] = proven[0];
    const order = proven[0][1].order as DateOrder;
    const example = rows.map((r) => (r[column] ?? '').trim())
      .find((v) => { const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-]/); return !!m && (+m[1] > 12 || +m[2] > 12); }) ?? '';
    for (const d of Object.values(out)) {
      if (d.order === 'unknown' && d.ambiguous) d.suggested = { order, column, example };
    }
  }
  return out;
}

// ─── Numbers ────────────────────────────────────────────────────────────────

/**
 * "1,234.5" (or "1.234,5" with a decimal comma) as "1234.5". Spaces, a trailing
 * unit and currency signs are not numbers and are not guessed at: the value is
 * returned as null and the row fails with what the file said.
 */
export function parseNumber(v: string, decimal: DecimalMark): string | null {
  const s = v.trim().replace(/[   ]/g, '');
  if (!s) return null;
  const thousands = decimal === '.' ? ',' : '.';
  const t = thousands === ',' ? ',' : '\\.';
  const d = decimal === '.' ? '\\.' : ',';
  const grouped = new RegExp(`^-?\\d{1,3}(${t}\\d{3})+(${d}\\d+)?$`);
  const plain = new RegExp(`^-?\\d+(${d}\\d+)?$`);
  let out: string;
  if (grouped.test(s)) out = s.split(thousands).join('');
  else if (plain.test(s)) out = s;
  else return null;
  if (decimal === ',') out = out.replace(',', '.');
  const n = Number(out);
  return Number.isFinite(n) ? String(n) : null;
}

// ─── Applying a mapping ─────────────────────────────────────────────────────

const ORDER_WORDS: Record<DateOrder, string> = { ymd: 'year-month-day', mdy: 'month/day/year', dmy: 'day/month/year' };

/** What a mapping would do, refused before anything is staged. */
export function mappingProblems(m: ColumnMapping, headers: string[], family: EntryFamily): string[] {
  const out: string[] = [];
  const known = new Set(headers);
  const fields = new Set(mappableFields(family));
  for (const [f, h] of Object.entries(m.columns)) {
    if (!fields.has(f)) out.push(`"${f}" is not a field for this kind of data.`);
    if (!known.has(h)) out.push(`The file has no column "${displayHeader(h)}".`);
  }
  for (const f of Object.keys(m.constants)) if (!fields.has(f)) out.push(`"${f}" is not a field for this kind of data.`);
  for (const h of m.periodColumns) {
    if (!known.has(h)) out.push(`The file has no column "${displayHeader(h)}".`);
    else if (!parseMonth(h)) out.push(`"${displayHeader(h)}" is not a month, so its figures cannot be dated.`);
  }
  const wide = m.periodColumns.length > 0;
  for (const f of requiredFields(family)) {
    if (wide && (f === 'entry_date' || f === 'quantity')) continue;
    if (!m.columns[f] && !m.constants[f]?.trim()) out.push(`Choose the column that holds ${fieldLabel(f)}.`);
  }
  if (wide && (m.columns.entry_date || m.columns.quantity)) {
    out.push('With one column per month, the months give the date and the figure: leave Entry Date and Quantity unmatched.');
  }
  return out;
}

export function applyMapping(rows: Record<string, string>[], m: ColumnMapping, family: EntryFamily): MappedRow[] {
  const fields = FAMILY_COLUMNS[family];
  const out: MappedRow[] = [];

  rows.forEach((row, i) => {
    // What the file itself says, and the values set for every row; kept apart
    // so review shows a constant as filled in, not as something the file said.
    const base: Record<string, string> = {};
    const constants: Record<string, string> = {};
    for (const f of fields) {
      if (m.columns[f]) base[f] = (row[m.columns[f]] ?? '').trim();
      else if (m.constants[f]?.trim()) constants[f] = m.constants[f].trim();
    }
    const constantConversions = (): Conversion[] => Object.entries(constants)
      .map(([f, v]) => ({ field: f, from: '', to: v, reason: 'Same for every row, as set when the columns were matched.' }));

    const emit = (fileValues: Record<string, string>, extra: Conversion[]) => {
      const values = { ...fileValues, ...constants };
      const conversions = [...extra];
      if (values.entry_date && !extra.some((c) => c.field === 'entry_date')) {
        const iso = parseDate(values.entry_date, m.dateOrder);
        if (iso && iso !== values.entry_date) {
          const unambiguous = !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(values.entry_date);
          conversions.push({
            field: 'entry_date', from: values.entry_date, to: iso,
            reason: unambiguous ? 'Date converted to YYYY-MM-DD.' : `Date read as ${ORDER_WORDS[m.dateOrder]}.`,
          });
          values.entry_date = iso;
        }
      }
      if (values.quantity && !extra.some((c) => c.field === 'quantity')) {
        const n = parseNumber(values.quantity, m.decimal);
        if (n !== null && n !== values.quantity) {
          conversions.push({ field: 'quantity', from: values.quantity, to: n, reason: 'Number separators removed.' });
          values.quantity = n;
        }
      }
      conversions.push(...constantConversions());
      out.push({ values, fileValues, sourceLine: i + 1, conversions });
    };

    if (m.periodColumns.length === 0) { emit(base, []); return; }

    for (const h of m.periodColumns) {
      const raw = (row[h] ?? '').trim();
      if (raw === '') continue;                 // no figure for that month: no row
      const date = parseMonth(h)!;
      const qty = parseNumber(raw, m.decimal);
      const conv: Conversion[] = [{ field: 'entry_date', from: displayHeader(h), to: date, reason: `Dated by its column, "${displayHeader(h)}".` }];
      if (qty !== null && qty !== raw) conv.push({ field: 'quantity', from: raw, to: qty, reason: 'Number separators removed.' });
      const fileValues = { ...base, entry_date: displayHeader(h), quantity: raw };
      const values = { ...base, ...constants, entry_date: date, quantity: qty ?? raw };
      out.push({ values, fileValues, sourceLine: i + 1, conversions: [...conv, ...constantConversions()] });
    }
  });

  return out;
}

/** The mapping as people read it, for the batch's record and the review page. */
export function describeMapping(m: ColumnMapping): string[] {
  const lines = Object.entries(m.columns).map(([f, h]) => `${fieldLabel(f)} ← "${displayHeader(h)}"`);
  for (const [f, v] of Object.entries(m.constants)) if (!m.columns[f] && v.trim()) lines.push(`${fieldLabel(f)} = "${v.trim()}" for every row`);
  if (m.periodColumns.length) lines.push(`One row per month from ${m.periodColumns.length} month columns ("${displayHeader(m.periodColumns[0])}" to "${displayHeader(m.periodColumns[m.periodColumns.length - 1])}")`);
  lines.push(`Dates read as ${ORDER_WORDS[m.dateOrder]}; decimal mark "${m.decimal}"`);
  lines.push(m.suggestedBy === 'ai' ? 'Columns matched with AI suggestions, confirmed by a person' : m.suggestedBy === 'rules' ? 'Columns matched by name, confirmed by a person' : 'Columns matched by a person');
  return lines;
}

/**
 * A mapping as it arrives from the browser, checked for shape. Whether its
 * columns and fields make sense for the file is mappingProblems' job.
 */
export function readMappingBody(x: unknown): ColumnMapping | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const strings = (v: unknown): Record<string, string> | null => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const entries = Object.entries(v as Record<string, unknown>);
    if (entries.length > 50 || entries.some(([k, s]) => typeof s !== 'string' || k.length > 100 || (s as string).length > 200)) return null;
    return Object.fromEntries(entries) as Record<string, string>;
  };
  const columns = strings(o.columns);
  const constants = strings(o.constants ?? {});
  const periods = Array.isArray(o.periodColumns) && o.periodColumns.length <= 400 && o.periodColumns.every((h) => typeof h === 'string' && h.length <= 100)
    ? (o.periodColumns as string[]) : null;
  if (!columns || !constants || !periods) return null;
  if (!['ymd', 'mdy', 'dmy'].includes(o.dateOrder as string) || !['.', ','].includes(o.decimal as string)) return null;
  const suggestedBy = ['rules', 'ai', 'person'].includes(o.suggestedBy as string) ? (o.suggestedBy as ColumnMapping['suggestedBy']) : 'person';
  return { columns, constants, periodColumns: periods, dateOrder: o.dateOrder as DateOrder, decimal: o.decimal as DecimalMark, suggestedBy };
}

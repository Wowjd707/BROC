/**
 * CBAM certificates: what is held, what is still to buy for a year, and the
 * quarterly holding check. Pure functions, tested in
 * cbam-certificates-core.test.ts.
 *
 * Sources (Regulation (EU) 2023/956 as amended by Regulation (EU) 2025/2083):
 *   Art. 20(1)   certificates are sold from 1 February 2027
 *   Art. 21(1a)  2026 certificates: quarterly average EU ETS auction price of
 *                the quarter of import
 *   Art. 22(1)   surrender by 30 September of the following year, first in
 *                2027 for 2026
 *   Art. 22(2)   from 2027, at each quarter end, hold at least 50% of the
 *                embedded emissions in all goods imported since 1 January,
 *                measured against default values without the mark-up or the
 *                certificates surrendered for the preceding year for the same
 *                goods and origin, after the free allocation adjustment
 *   Art. 22(2a)  met by the end of the quarter after the one in which the
 *                threshold is exceeded
 *   Art. 23(1)   repurchase requests by 31 October; 23(2a) certificates for
 *                2026 only in 2027
 *   Art. 24      unused certificates cancelled on 1 November, without
 *                compensation: those bought in the year before the previous
 *                one, and on 1 November 2027 those bought for 2026
 *
 * BROC records what the registry shows; it buys and surrenders nothing.
 */

import {
  certificatesFor, countsTowardsThreshold, embeddedEmissions, quarterOf, summariseYear, thresholdFor, yearOf,
  type DeclarationRow, type ImportRow,
} from './cbam-core';

export const SALES_START = '2027-02-01';
export const HOLDING_FROM_YEAR = 2027;
export const HOLDING_SHARE = 0.5;

export type TxKind = 'purchase' | 'surrender' | 'repurchase' | 'cancellation';

export interface CertificateTx {
  id: string;
  kind: TxKind;
  transaction_date: string;
  emissions_year: number;
  quantity: number;
  price_eur: number | null;
  registry_reference: string | null;
  notes: string | null;
}

export interface HoldingCheckRow {
  id: string;
  year: number;
  quarter: number;
  required_certificates: number;
  source: string;
  notes: string | null;
}

export const TX_LABEL: Record<TxKind, string> = {
  purchase: 'Bought',
  surrender: 'Surrendered',
  repurchase: 'Repurchased',
  cancellation: 'Cancelled',
};

/** Purchases add to the account; everything else takes away. */
const sign = (k: TxKind) => (k === 'purchase' ? 1 : -1);

/** Certificates on the account for a year's emissions at the end of a date (inclusive). */
export function heldOn(tx: CertificateTx[], emissionsYear: number, date: string): number {
  return tx
    .filter((t) => t.emissions_year === emissionsYear && t.transaction_date <= date)
    .reduce((s, t) => s + sign(t.kind) * Number(t.quantity), 0);
}

const sumKind = (tx: CertificateTx[], year: number, kind: TxKind) =>
  tx.filter((t) => t.emissions_year === year && t.kind === kind).reduce((s, t) => s + Number(t.quantity), 0);

export const quarterEnd = (year: number, q: number) => ['03-31', '06-30', '09-30', '12-31'].map((d) => `${year}-${d}`)[q - 1];

/** Art. 22(1): surrender by 30 September of the following year. */
export const surrenderBy = (year: number) => `${year + 1}-09-30`;
/** Art. 23(1): repurchase requests by 31 October. */
export const repurchaseRequestBy = (year: number) => `${year + 1}-10-31`;
/**
 * Art. 24: when unused certificates for the year are cancelled. For 2026 it is
 * 1 November 2027 (24(2)). From 2027, certificates are cancelled on
 * 1 November two years after they were bought (24(1)); the latest a year's
 * certificates can be bought is the following year, so the earliest cancellation
 * of any of them is 1 November two years after the emissions year.
 */
export const cancelledOn = (year: number) => (year === 2026 ? '2027-11-01' : `${year + 2}-11-01`);

export interface YearPosition {
  year: number;
  /** Certificates the declaration needs (Art. 6(2)(c)), rounded up to whole certificates. */
  needed: number;
  bought: number;
  surrendered: number;
  repurchased: number;
  cancelled: number;
  held: number;
  /** Still to buy before the surrender deadline; never negative. */
  toBuy: number;
  /** Held beyond what is still to surrender: ask for a repurchase, or lose them. */
  excess: number;
  spentEur: number;
  /** Average price paid per certificate, when any were bought. */
  averagePaidEur: number | null;
  /** Estimated cost of what is still to buy, for 2026 only (prices are fixed per quarter). */
  toBuyCostEur: number | null;
  salesOpen: string;
  surrenderBy: string;
  repurchaseRequestBy: string;
  cancelledOn: string;
  /** Imports still without emissions: the figure needed may grow. */
  incompleteImports: number;
  /** No free allocation adjustment recorded yet: the figure needed may fall (Art. 31). */
  freeAllocationPending: boolean;
}

export function yearPosition(imports: ImportRow[], decl: DeclarationRow | null, tx: CertificateTx[], year: number): YearPosition {
  const summary = summariseYear(imports, year);
  const certs = certificatesFor(summary, decl);
  const needed = summary.obligationsApply ? Math.ceil(certs.net - 1e-9) : 0;
  const bought = sumKind(tx, year, 'purchase');
  const surrendered = sumKind(tx, year, 'surrender');
  const repurchased = sumKind(tx, year, 'repurchase');
  const cancelled = sumKind(tx, year, 'cancellation');
  const held = bought - surrendered - repurchased - cancelled;
  const stillToSurrender = Math.max(0, needed - surrendered);
  const toBuy = Math.max(0, stillToSurrender - held);
  const purchases = tx.filter((t) => t.emissions_year === year && t.kind === 'purchase');
  const spentEur = purchases.reduce((s, t) => s + Number(t.quantity) * Number(t.price_eur ?? 0), 0);
  return {
    year,
    needed,
    bought, surrendered, repurchased, cancelled, held,
    toBuy,
    excess: Math.max(0, held - stillToSurrender),
    spentEur,
    averagePaidEur: bought > 0 ? spentEur / bought : null,
    toBuyCostEur: year === 2026 && certs.averagePriceEur != null ? toBuy * certs.averagePriceEur : null,
    salesOpen: `${year}-01-01` > SALES_START ? `${year}-01-01` : SALES_START,
    surrenderBy: surrenderBy(year),
    repurchaseRequestBy: repurchaseRequestBy(year),
    cancelledOn: cancelledOn(year),
    incompleteImports: summary.incomplete,
    freeAllocationPending: summary.obligationsApply && !certs.freeAllocationRecorded,
  };
}

/**
 * When the quarterly obligation first bites in a year: the end of the quarter
 * after the one in which cumulative net mass first exceeds the threshold
 * (Art. 22(2a)). Electricity and hydrogen are outside the threshold
 * (Art. 2a(4)), so for them it starts at the end of the quarter of import.
 * Null when neither has happened.
 */
export function firstCheckedQuarter(imports: ImportRow[], year: number): number | null {
  const rows = imports.filter((i) => yearOf(i) === year);
  const limit = thresholdFor(year).tonnes;
  let crossed: number | null = null;
  let mass = 0;
  for (let q = 1; q <= 4 && crossed == null; q++) {
    mass += rows.filter((i) => quarterOf(i) === q && countsTowardsThreshold(i)).reduce((s, i) => s + Number(i.quantity), 0);
    if (mass > limit) crossed = q;
  }
  const outside = rows.filter((i) => !countsTowardsThreshold(i)).map(quarterOf);
  const candidates = [
    ...(crossed != null ? [crossed + 1] : []),
    ...(outside.length ? [Math.min(...outside)] : []),
  ].filter((q) => q <= 4);
  return candidates.length ? Math.min(...candidates) : null;
}

export type CheckStatus = 'not_required' | 'met' | 'short' | 'upcoming';

export interface QuarterCheck {
  quarter: number;
  end: string;
  /** Embedded emissions of complete imports from 1 January to the quarter end. */
  embeddedToDate: number;
  incompleteToDate: number;
  /** BROC's estimate: 50% of the recorded embedded emissions, before any free allocation adjustment. */
  estimate: number;
  /** The registry's figure, when recorded. */
  registry: HoldingCheckRow | null;
  required: number;
  held: number;
  shortfall: number;
  status: CheckStatus;
}

/** The four quarter-end checks for a year from 2027 (Art. 22(2)). */
export function quarterChecks(
  imports: ImportRow[], tx: CertificateTx[], recorded: HoldingCheckRow[], year: number, today: string,
): QuarterCheck[] {
  if (year < HOLDING_FROM_YEAR) return [];
  const first = firstCheckedQuarter(imports, year);
  const rows = imports.filter((i) => yearOf(i) === year);
  return [1, 2, 3, 4].map((q) => {
    const end = quarterEnd(year, q);
    let embeddedToDate = 0, incompleteToDate = 0;
    for (const i of rows.filter((r) => quarterOf(r) <= q)) {
      const e = embeddedEmissions(i);
      if (e) embeddedToDate += e.total; else incompleteToDate++;
    }
    const estimate = Math.ceil(HOLDING_SHARE * embeddedToDate - 1e-9);
    const registry = recorded.find((r) => r.year === year && r.quarter === q) ?? null;
    const required = registry ? Math.ceil(Number(registry.required_certificates) - 1e-9) : estimate;
    const held = heldOn(tx, year, end);
    const shortfall = Math.max(0, required - held);
    const applies = first != null && q >= first;
    const status: CheckStatus = !applies ? 'not_required' : end > today ? 'upcoming' : shortfall > 0 ? 'short' : 'met';
    return { quarter: q, end, embeddedToDate, incompleteToDate, estimate, registry, required, held, shortfall, status };
  });
}

export interface TxDraft {
  kind: TxKind;
  transaction_date: string;
  emissions_year: number;
  quantity: number;
  price_eur: number | null;
}

/** What the database would refuse, said first and in words (migration 054). */
export function txProblems(t: TxDraft, others: CertificateTx[]): string[] {
  const out: string[] = [];
  if (!Number.isInteger(t.quantity) || t.quantity <= 0) out.push('Certificates are whole units: enter a whole number above zero.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.transaction_date)) out.push('Enter the date the registry shows.');
  else {
    if (t.transaction_date < SALES_START) out.push('Certificates go on sale on 1 February 2027 (Art. 20(1)); nothing can be recorded before then.');
    if (Number(t.transaction_date.slice(0, 4)) < t.emissions_year) out.push(`Certificates for ${t.emissions_year} cannot be bought or used before ${t.emissions_year} starts.`);
  }
  if (t.kind === 'purchase' && (t.price_eur == null || !(t.price_eur >= 0))) out.push('Enter the price paid per certificate.');
  if (t.price_eur != null && !(t.price_eur >= 0)) out.push('A price cannot be negative.');
  if (t.kind !== 'purchase' && /^\d{4}-\d{2}-\d{2}$/.test(t.transaction_date)) {
    const held = heldOn(others, t.emissions_year, t.transaction_date);
    if (t.quantity > held) out.push(`Only ${held} certificate${held === 1 ? '' : 's'} for ${t.emissions_year} are recorded as held on that date.`);
  }
  // A purchase edited down (or dated later) can leave a later surrender
  // covering more than was bought: the running balance must never go below zero.
  if (out.length === 0) {
    const draftTx: CertificateTx = { id: '__draft__', registry_reference: null, notes: null, ...t };
    const all = [...others, draftTx].filter((x) => x.emissions_year === t.emissions_year);
    const dates = [...new Set(all.map((x) => x.transaction_date))].sort();
    const negative = dates.find((d) => heldOn(all, t.emissions_year, d) < 0);
    if (negative) out.push(`That leaves fewer certificates than are surrendered, repurchased or cancelled by ${negative}. Check the later records for ${t.emissions_year}.`);
  }
  if (t.kind === 'repurchase' && t.emissions_year === 2026 && !t.transaction_date.startsWith('2027')) {
    out.push('Certificates bought for 2026 can only be repurchased in 2027 (Art. 23(2a)).');
  }
  return out;
}

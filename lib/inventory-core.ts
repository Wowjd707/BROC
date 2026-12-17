/**
 * Scope 1 and 2 totals from stored entry rows: the arithmetic every report,
 * disclosure and KPI figure rests on.
 *
 * Pure, so it can be tested end to end against hand calculations
 * (tests/worked-example.test.ts, docs/WORKED_EXAMPLE.md). lib/disclosure-
 * metrics.ts fetches the rows and calls this.
 */
import {
  boundaryMap, shareForEntry, summariseDataQuality,
  type ConsolidationApproach, type SiteBoundary,
} from './consolidation-core';
import { KWH_PER_MMBTU } from './conversions';

export interface EmissionRow {
  scope: string;
  co2e_kg: number;
  co2e_kg_location_based: number | null;
  co2e_kg_outside_scopes: number | null;
  outside_scopes_basis: string | null;
  scope2_market_basis: string | null;
  source_type: string;
  quantity_normalized: number;
  unit_normalized: string;
  site_id: string | null;
  data_quality: string | null;
}

export interface EmissionTotals {
  scope1Kg: number;
  scope2LocationKg: number;
  scope2MarketKg: number;
  /** Electricity and purchased energy in kWh, plus fuel in MMBtu converted to kWh. */
  energyKwh: number;
  /** Reported separately from the scopes, never part of a scope total. */
  outsideScopes: { biogenicCo2Kg: number; montrealGasesKg: number };
  /** Scope 2 kWh by the rung of the market-based hierarchy that priced it. */
  scope2MarketBasisKwh: Record<string, number>;
  dataQuality: ReturnType<typeof summariseDataQuality>;
  presence: { scope1: boolean; scope2: boolean; energy: boolean };
}

/**
 * Every Scope 1 and 2 figure is multiplied by its site's consolidation share,
 * so a 50% joint venture contributes half under equity share and nothing
 * under a control approach it falls outside. With the defaults (operational
 * control, 100% owned, controlled) every share is exactly 1.
 */
export function aggregateEmissions(
  rows: EmissionRow[],
  sites: SiteBoundary[],
  approach: ConsolidationApproach,
): EmissionTotals {
  const boundaries = boundaryMap(sites);
  const share = (siteId: string | null) => shareForEntry(siteId, boundaries, approach);

  const scope1Kg = rows
    .filter((e) => e.scope === 'scope1')
    .reduce((s, e) => s + Number(e.co2e_kg) * share(e.site_id), 0);
  const scope2LocationKg = rows
    .filter((e) => e.scope === 'scope2')
    .reduce((s, e) => s + Number(e.co2e_kg_location_based ?? e.co2e_kg) * share(e.site_id), 0);
  const scope2MarketKg = rows
    .filter((e) => e.scope === 'scope2')
    .reduce((s, e) => s + Number(e.co2e_kg) * share(e.site_id), 0);

  // Electricity and other purchased energy are stored in kWh; fuel combusted
  // on site in MMBtu. Both count toward total energy consumption (ESRS E1-5,
  // GRI 302-1).
  const energyKwh = rows.reduce((s, e) => {
    if (e.unit_normalized === 'kWh') return s + Number(e.quantity_normalized) * share(e.site_id);
    if (e.unit_normalized === 'MMBtu') return s + Number(e.quantity_normalized) * KWH_PER_MMBTU * share(e.site_id);
    return s;
  }, 0);

  const outsideScopes = rows.reduce(
    (acc, e) => {
      const kg = Number(e.co2e_kg_outside_scopes ?? 0) * share(e.site_id);
      if (e.outside_scopes_basis === 'biogenic_co2') acc.biogenicCo2Kg += kg;
      else if (e.outside_scopes_basis === 'montreal_protocol_gas') acc.montrealGasesKg += kg;
      return acc;
    },
    { biogenicCo2Kg: 0, montrealGasesKg: 0 },
  );

  const scope2MarketBasisKwh: Record<string, number> = {};
  for (const e of rows) {
    if (e.scope !== 'scope2') continue;
    const k = e.scope2_market_basis ?? 'legacy';
    scope2MarketBasisKwh[k] = (scope2MarketBasisKwh[k] ?? 0) + Number(e.quantity_normalized) * share(e.site_id);
  }

  const dataQuality = summariseDataQuality(
    rows.map((e) => ({ data_quality: e.data_quality, co2e_kg: Number(e.co2e_kg) * share(e.site_id) })),
  );

  return {
    scope1Kg,
    scope2LocationKg,
    scope2MarketKg,
    energyKwh,
    outsideScopes,
    scope2MarketBasisKwh,
    dataQuality,
    presence: {
      scope1: rows.some((e) => e.scope === 'scope1'),
      scope2: rows.some((e) => e.scope === 'scope2'),
      energy: rows.some((e) => e.unit_normalized === 'kWh' || e.unit_normalized === 'MMBtu'),
    },
  };
}

import { describe, it, expect } from 'vitest';
import { aggregateEmissions, type EmissionRow } from './inventory-core';
import { KWH_PER_MMBTU } from './conversions';

const row = (over: Partial<EmissionRow>): EmissionRow => ({
  scope: 'scope1', co2e_kg: 0, co2e_kg_location_based: null, co2e_kg_outside_scopes: 0, outside_scopes_basis: null,
  scope2_market_basis: null, source_type: 'natural_gas', quantity_normalized: 0, unit_normalized: 'MMBtu',
  site_id: 'a', data_quality: 'measured', ...over,
});
const sites = [
  { id: 'a', ownership_percent: 100, is_controlled: true },
  { id: 'jv', ownership_percent: 40, is_controlled: false },
];
const ROWS = [
  row({ co2e_kg: 1000, quantity_normalized: 10 }),
  row({ site_id: 'jv', co2e_kg: 500, quantity_normalized: 5 }),
  row({ scope: 'scope2', source_type: 'electricity', unit_normalized: 'kWh', co2e_kg: 0, co2e_kg_location_based: 300, quantity_normalized: 1000, scope2_market_basis: 'contractual' }),
  row({ source_type: 'refrigerants', unit_normalized: 'kg', co2e_kg: 0, co2e_kg_outside_scopes: 196, outside_scopes_basis: 'montreal_protocol_gas' }),
];

describe('aggregateEmissions', () => {
  it('takes each site by its consolidation share', () => {
    const control = aggregateEmissions(ROWS, sites, 'operational_control');
    expect(control.scope1Kg).toBe(1000);           // the JV is not controlled: excluded
    const equity = aggregateEmissions(ROWS, sites, 'equity_share');
    expect(equity.scope1Kg).toBe(1200);            // 1000 + 40% of 500
  });

  it('keeps location- and market-based Scope 2 apart', () => {
    const t = aggregateEmissions(ROWS, sites, 'operational_control');
    expect(t.scope2LocationKg).toBe(300);
    expect(t.scope2MarketKg).toBe(0);
    expect(t.scope2MarketBasisKwh).toEqual({ contractual: 1000 });
  });

  it('reports Montreal Protocol gases outside the scopes, never in Scope 1', () => {
    const t = aggregateEmissions(ROWS, sites, 'operational_control');
    expect(t.outsideScopes.montrealGasesKg).toBe(196);
    expect(t.scope1Kg).toBe(1000);
  });

  it('counts fuel in MMBtu toward energy alongside electricity in kWh', () => {
    const t = aggregateEmissions(ROWS, sites, 'operational_control');
    expect(t.energyKwh).toBeCloseTo(1000 + 10 * KWH_PER_MMBTU, 6);
  });

  it('reads NUMERIC values that arrive as strings', () => {
    const t = aggregateEmissions([row({ co2e_kg: '12.5' as unknown as number })], sites, 'operational_control');
    expect(t.scope1Kg).toBe(12.5);
  });
});

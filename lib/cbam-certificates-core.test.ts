import { describe, it, expect } from 'vitest';
import type { ImportRow, DeclarationRow } from './cbam-core';
import {
  heldOn, yearPosition, firstCheckedQuarter, quarterChecks, txProblems, cancelledOn, quarterEnd,
  type CertificateTx, type HoldingCheckRow,
} from './cbam-certificates-core';

// Iron and steel: direct emissions only, so 10 t at 2 t/t = 20 tCO2e.
const imp = (o: Partial<ImportRow> = {}): ImportRow => ({
  id: Math.random().toString(36).slice(2), product_id: 'p', supplier_id: null, import_date: '2026-03-10',
  customs_reference: null, cn_code: '73269098', quantity: 10, unit: 'tonne', country_of_origin: 'CN',
  installation_name: 'Plant A', installation_id: null, direct_emissions: 2, indirect_emissions: null,
  emissions_basis: 'default', emissions_source: 'Commission default values', verification_report: null,
  carbon_price_paid_eur: null, carbon_price_evidence: null, notes: null, ...o,
});

const decl = (o: Partial<DeclarationRow> = {}): DeclarationRow => ({
  id: 'd', year: 2026, authorised_declarant_number: 'X', carbon_price_deduction: null, carbon_price_deduction_source: null,
  free_allocation_adjustment: null, free_allocation_source: null, price_q1_eur: null, price_q2_eur: null, price_q3_eur: null,
  price_q4_eur: null, price_source: null, status: 'draft', submitted_on: null, registry_reference: null, notes: null, ...o,
});

let n = 0;
const tx = (o: Partial<CertificateTx>): CertificateTx => ({
  id: `t${n++}`, kind: 'purchase', transaction_date: '2027-03-01', emissions_year: 2026, quantity: 10, price_eur: 80,
  registry_reference: null, notes: null, ...o,
});

// 60 t across the year: the 50-tonne threshold is crossed, so every obligation applies.
const year2026 = [
  imp({ import_date: '2026-02-01', quantity: 20 }),   // 40 tCO2e in Q1
  imp({ import_date: '2026-05-01', quantity: 20 }),   // 40 tCO2e in Q2
  imp({ import_date: '2026-08-01', quantity: 20 }),   // 40 tCO2e in Q3
];

describe('heldOn', () => {
  it('adds purchases and takes away everything else, up to and including the date', () => {
    const t = [
      tx({ quantity: 100, transaction_date: '2027-02-10' }),
      tx({ kind: 'surrender', quantity: 30, transaction_date: '2027-09-01' }),
      tx({ kind: 'repurchase', quantity: 5, transaction_date: '2027-10-15', price_eur: null }),
      tx({ quantity: 50, emissions_year: 2027, transaction_date: '2027-03-01' }),
    ];
    expect(heldOn(t, 2026, '2027-02-09')).toBe(0);
    expect(heldOn(t, 2026, '2027-02-10')).toBe(100);
    expect(heldOn(t, 2026, '2027-09-01')).toBe(70);
    expect(heldOn(t, 2026, '2027-12-31')).toBe(65);
    // Certificates for another year are kept apart.
    expect(heldOn(t, 2027, '2027-12-31')).toBe(50);
  });
});

describe('yearPosition', () => {
  it('works out what is still to buy for 2026, and its cost at each quarter\'s price', () => {
    const d = decl({ price_q1_eur: 70, price_q2_eur: 80, price_q3_eur: 90 });
    const p = yearPosition(year2026, d, [tx({ quantity: 50, price_eur: 75 })], 2026);
    expect(p.needed).toBe(120);
    expect(p.bought).toBe(50);
    expect(p.toBuy).toBe(70);
    expect(p.spentEur).toBe(3750);
    expect(p.averagePaidEur).toBe(75);
    // Weighted average of 70, 80 and 90 over equal emissions is 80.
    expect(p.toBuyCostEur).toBeCloseTo(5600);
    expect(p.salesOpen).toBe('2027-02-01');
    expect(p.surrenderBy).toBe('2027-09-30');
    expect(p.repurchaseRequestBy).toBe('2027-10-31');
    expect(p.cancelledOn).toBe('2027-11-01');
  });

  it('takes the deductions off and rounds up to whole certificates', () => {
    const p = yearPosition(year2026, decl({ free_allocation_adjustment: 100.4, free_allocation_source: 'registry' }), [], 2026);
    expect(p.needed).toBe(20); // 120 - 100.4 = 19.6 → 20
  });

  it('needs nothing below the threshold', () => {
    const p = yearPosition([imp({ quantity: 10 })], null, [], 2026);
    expect(p.needed).toBe(0);
    expect(p.toBuy).toBe(0);
  });

  it('shows certificates held beyond what is left to surrender, to repurchase before they are cancelled', () => {
    const t = [tx({ quantity: 130 }), tx({ kind: 'surrender', quantity: 120, transaction_date: '2027-09-20', price_eur: null })];
    const p = yearPosition(year2026, null, t, 2026);
    expect(p.held).toBe(10);
    expect(p.toBuy).toBe(0);
    expect(p.excess).toBe(10);
  });

  it('does not price what is left to buy after 2026, when prices are weekly', () => {
    const p = yearPosition(year2026.map((i) => ({ ...i, import_date: i.import_date.replace('2026', '2027') })), null, [], 2027);
    expect(p.needed).toBe(120);
    expect(p.toBuyCostEur).toBeNull();
    expect(p.salesOpen).toBe('2027-02-01');
  });

  it('tells you the figure may grow while imports lack emissions', () => {
    const p = yearPosition([...year2026, imp({ direct_emissions: null })], null, [], 2026);
    expect(p.incompleteImports).toBe(1);
  });

  it('tells you the figure may fall while no free allocation adjustment is recorded', () => {
    expect(yearPosition(year2026, null, [], 2026).freeAllocationPending).toBe(true);
    expect(yearPosition([], null, [], 2026).freeAllocationPending).toBe(false);
  });
});

describe('cancelledOn (Art. 24)', () => {
  it('is 1 November 2027 for 2026, and two years on after that', () => {
    expect(cancelledOn(2026)).toBe('2027-11-01');
    expect(cancelledOn(2027)).toBe('2029-11-01');
  });
});

describe('firstCheckedQuarter (Art. 22(2a))', () => {
  const y = (d: string) => d.replace('2026', '2027');
  it('is the quarter after the one in which the threshold is crossed', () => {
    // 20 t in Q1, 40 t by Q2, 60 t by Q3: crossed in Q3, first check at the end of Q4.
    expect(firstCheckedQuarter(year2026.map((i) => ({ ...i, import_date: y(i.import_date) })), 2027)).toBe(4);
    expect(firstCheckedQuarter([imp({ import_date: '2027-01-15', quantity: 60 })], 2027)).toBe(2);
  });
  it('is null when the threshold is crossed only in Q4, or not at all', () => {
    expect(firstCheckedQuarter([imp({ import_date: '2027-11-15', quantity: 60 })], 2027)).toBeNull();
    expect(firstCheckedQuarter([imp({ import_date: '2027-01-15', quantity: 40 })], 2027)).toBeNull();
  });
  it('starts at the quarter of import for electricity, which the threshold does not cover (Art. 2a(4))', () => {
    expect(firstCheckedQuarter([imp({ import_date: '2027-05-15', cn_code: '27160000', unit: 'MWh', quantity: 5, indirect_emissions: 0 })], 2027)).toBe(2);
  });
});

describe('quarterChecks (Art. 22(2))', () => {
  const imports = [
    imp({ import_date: '2027-01-15', quantity: 60 }),   // 120 tCO2e in Q1, threshold crossed in Q1
    imp({ import_date: '2027-04-15', quantity: 40 }),   // +80 in Q2
  ];

  it('does not apply in 2026', () => {
    expect(quarterChecks(year2026, [], [], 2026, '2026-12-31')).toEqual([]);
  });

  it('asks for half the year-to-date emissions from the quarter after the threshold is crossed', () => {
    const t = [tx({ emissions_year: 2027, quantity: 90, transaction_date: '2027-06-01' })];
    const c = quarterChecks(imports, t, [], 2027, '2027-12-31');
    expect(c.map((q) => q.end)).toEqual(['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31']);
    expect(c[0].status).toBe('not_required');
    expect(c[0].estimate).toBe(60);
    expect(c[1].embeddedToDate).toBe(200);
    expect(c[1].required).toBe(100);
    expect(c[1].held).toBe(90);
    expect(c[1].shortfall).toBe(10);
    expect(c[1].status).toBe('short');
  });

  it('marks a quarter that has not ended as upcoming', () => {
    const c = quarterChecks(imports, [], [], 2027, '2027-05-01');
    expect(c[1].status).toBe('upcoming');
  });

  it('uses the registry\'s figure over the estimate when one is recorded', () => {
    const reg: HoldingCheckRow = { id: 'r', year: 2027, quarter: 2, required_certificates: 85.2, source: 'Registry, 30 June', notes: null };
    const t = [tx({ emissions_year: 2027, quantity: 90, transaction_date: '2027-06-01' })];
    const c = quarterChecks(imports, t, [reg], 2027, '2027-12-31');
    expect(c[1].registry?.id).toBe('r');
    expect(c[1].required).toBe(86);
    expect(c[1].status).toBe('met');
  });

  it('counts only complete imports, and says how many are missing', () => {
    const c = quarterChecks([...imports, imp({ import_date: '2027-02-01', direct_emissions: null })], [], [], 2027, '2027-12-31');
    expect(c[0].incompleteToDate).toBe(1);
    expect(c[0].embeddedToDate).toBe(120);
  });

  it('quarterEnd is the last day of each quarter', () => {
    expect(quarterEnd(2028, 1)).toBe('2028-03-31');
  });
});

describe('txProblems', () => {
  const ok = { kind: 'purchase' as const, transaction_date: '2027-03-01', emissions_year: 2026, quantity: 10, price_eur: 75 };
  it('accepts a normal purchase', () => {
    expect(txProblems(ok, [])).toEqual([]);
  });
  it('refuses anything before sales open, fractions, and purchases without a price', () => {
    expect(txProblems({ ...ok, transaction_date: '2027-01-31' }, [])[0]).toMatch(/1 February 2027/);
    expect(txProblems({ ...ok, quantity: 2.5 }, [])[0]).toMatch(/whole/);
    expect(txProblems({ ...ok, price_eur: null }, [])[0]).toMatch(/price/);
  });
  it('refuses buying for a year that has not started', () => {
    expect(txProblems({ ...ok, emissions_year: 2028 }, []).join(' ')).toMatch(/before 2028 starts/);
  });
  it('refuses surrendering more than is held', () => {
    const p = txProblems({ ...ok, kind: 'surrender', price_eur: null, quantity: 20 }, [tx({ quantity: 10, transaction_date: '2027-02-15' })]);
    expect(p[0]).toMatch(/Only 10 certificates/);
  });
  it('refuses editing a purchase down below what is later surrendered', () => {
    const surrendered = tx({ kind: 'surrender', quantity: 80, transaction_date: '2027-09-20', price_eur: null });
    const others = [surrendered];   // the purchase being edited is left out, as the form does
    expect(txProblems({ ...ok, quantity: 100, transaction_date: '2027-02-15' }, others)).toEqual([]);
    expect(txProblems({ ...ok, quantity: 50, transaction_date: '2027-02-15' }, others)[0]).toMatch(/fewer certificates than are surrendered.*2027-09-20/);
    // Moving it after the surrender does the same.
    expect(txProblems({ ...ok, quantity: 100, transaction_date: '2027-09-25' }, others)[0]).toMatch(/2027-09-20/);
  });

    it('refuses repurchasing 2026 certificates after 2027 (Art. 23(2a))', () => {
    const p = txProblems({ ...ok, kind: 'repurchase', price_eur: null, quantity: 5, transaction_date: '2028-02-01' },
      [tx({ quantity: 10, transaction_date: '2027-02-15' })]);
    expect(p.join(' ')).toMatch(/only be repurchased in 2027/);
  });
});

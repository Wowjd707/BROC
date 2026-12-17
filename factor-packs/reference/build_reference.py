#!/usr/bin/env python3
"""
Generate BROC's built-in reference factors from the publishers' own files.

    ./build_reference.py \\
        --hub   ghg-emission-factors-hub-2025.xlsx \\
        --egrid summary_tables_rev2.xlsx

writes two files:

    reference-factors.json                          every value read, and how
                                                    each stored factor follows
    ../../supabase/migrations/064_reference_factors_exact.sql

Nothing here is typed in from a publication except the two global warming
potentials below, which are cited, and the list of which publisher row each
BROC fuel is. Every number in the migration is read from the files or
computed from what was read. A fuel the publisher renamed, or a row that
appears twice, stops the build rather than emitting the wrong number.

Scope 1 (EPA GHG Emission Factors Hub, Table 1, Stationary Combustion):
    kg CO2e/MMBtu = kg CO2 + (g CH4 x 27.0 + g N2O x 273) / 1000
The Hub prints AR5 GWPs (CH4 28, N2O 265) above its tables but does not
convert to CO2e; BROC uses AR6 throughout. CH4 from burning fuel takes the
non-fossil value: the GHG Protocol's GWP table (v2.0, 7 August 2024) gives
the fossil value (29.8, which includes the CO2 the methane oxidises to) for
fugitive and process methane only, because for combustion that CO2 is
already counted in the fuel's CO2 factor.

Scope 2 (eGRID Summary Tables, Table 1, total output CO2e, lb/MWh):
    kg/kWh = lb/MWh x 0.45359237 / 1000, stored to six decimals (the column).
eGRID's published CO2e uses AR5 GWPs (EPA eGRID FAQ); it is used as
published. Recomputing it at AR6 from the CH4 and N2O rates, which are
printed to three decimals, would add more rounding than it removes: the
AR5/AR6 difference on a grid rate is about 0.01%.

Requires openpyxl. Run with python3 -I.
"""
from __future__ import annotations
import argparse, hashlib, json, sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

HERE = Path(__file__).resolve().parent
MIGRATION = HERE.parent.parent / 'supabase' / 'migrations' / '064_reference_factors_exact.sql'

# GHG Protocol, "IPCC Global Warming Potential Values", v2.0, 7 August 2024,
# AR6 column. https://ghgprotocol.org/sites/default/files/2024-08/Global-Warming-Potential-Values%20%28August%202024%29.pdf
GWP_CH4_NON_FOSSIL = Decimal('27.0')
GWP_N2O = Decimal('273')

KG_PER_LB = Decimal('0.45359237')   # exact, by definition

# BROC fuel_type -> the Hub's Table 1 row name, exactly as printed.
HUB_ROWS = {
    'natural_gas': 'Natural Gas',
    'diesel': 'Distillate Fuel Oil No. 2',
    'fuel_oil_no2': 'Distillate Fuel Oil No. 2',
    'fuel_oil_no4': 'Distillate Fuel Oil No. 4',
    'fuel_oil_no6': 'Residual Fuel Oil No. 6',
    'gasoline': 'Motor Gasoline',
    'propane': 'Propane',
    'lpg': 'Liquefied Petroleum Gases (LPG)',
    'kerosene': 'Kerosene',
    'coal_anthracite': 'Anthracite',
    'coal_bituminous': 'Bituminous',
    'coal_subbituminous': 'Sub-bituminous',
    'coal_lignite': 'Lignite',
    # Biomass: CO2 is biogenic, reported outside the scopes; CH4 and N2O count.
    'wood_biomass': 'Wood and Wood Residuals',
    # No source of its own; a stated proxy (038).
    'other_combustion': 'Distillate Fuel Oil No. 2',
}
BIOMASS = {'wood_biomass'}
# Heat contents BROC converts by that are not a seeded fuel's own row: a
# cubic foot of propane is propane gas. Recorded so tests can check
# lib/conversions.ts against the publication.
HEAT_ONLY = {'propane_gas_per_scf': 'Propane Gas'}
PROXY = {'other_combustion'}


def dec(v) -> Decimal:
    if isinstance(v, bool) or v is None:
        raise ValueError(f'not a number: {v!r}')
    # repr of a float, not the float's binary value: 53.06 is 53.06.
    return Decimal(repr(v)) if isinstance(v, float) else Decimal(v)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_hub(path: Path):
    import openpyxl
    ws = openpyxl.load_workbook(path, data_only=True, read_only=True).worksheets[0]
    rows = [[c for c in r] for r in ws.iter_rows(values_only=True)]

    edition = next((str(c) for r in rows for c in r if isinstance(c, str) and c.startswith('Last Modified')), None)
    if not edition:
        sys.exit('Hub: no "Last Modified" line; is this the Emission Factors Hub?')

    def col(r, i):
        return r[i] if i < len(r) else None

    # Table 1 runs from the "Table 1" marker to "Table 2".
    start = next((i for i, r in enumerate(rows) if any(c == 'Table 1' for c in r)), None)
    end = next((i for i, r in enumerate(rows) if i > (start or 0) and any(c == 'Table 2' for c in r)), None)
    if start is None or end is None:
        sys.exit('Hub: could not find Table 1 and Table 2.')

    # Columns from the header row "Fuel Type | Heat Content (HHV) | CO2 Factor | CH4 Factor | N2O Factor".
    hdr = next(i for i in range(start, end) if 'Fuel Type' in rows[i])
    h = rows[hdr]
    c_name = h.index('Fuel Type')
    c_heat = h.index('Heat Content (HHV)')
    c_co2, c_ch4, c_n2o = h.index('CO2 Factor'), h.index('CH4 Factor'), h.index('N2O Factor')
    # The per-MMBtu block is the first of each pair of CO2/CH4/N2O columns.
    unit_row = rows[hdr + 1]
    if 'per mmBtu' not in str(col(unit_row, c_co2)):
        sys.exit(f'Hub: expected kg CO2 per mmBtu in column {c_co2}, found {col(unit_row, c_co2)!r}.')

    found = {}
    heat_unit = None
    for r in rows[hdr + 1:end]:
        if isinstance(col(r, c_heat), str) and 'mmBtu per' in col(r, c_heat):
            heat_unit = col(r, c_heat)
            continue
        name = col(r, c_name)
        if not isinstance(name, str) or not isinstance(col(r, c_co2), (int, float)):
            continue
        key = name.strip()
        if key in found:
            sys.exit(f'Hub: "{key}" appears twice in Table 1.')
        found[key] = {
            'row': name, 'heat_content': col(r, c_heat), 'heat_unit': heat_unit,
            'kg_co2_per_mmbtu': col(r, c_co2), 'g_ch4_per_mmbtu': col(r, c_ch4), 'g_n2o_per_mmbtu': col(r, c_n2o),
        }
    return edition, found


def read_egrid(path: Path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    if 'Table 1' not in wb.sheetnames:
        sys.exit('eGRID: no "Table 1" sheet.')
    rows = [list(r) for r in wb['Table 1'].iter_rows(values_only=True)]
    title = next(c for r in rows for c in r if isinstance(c, str) and 'Subregion Output Emission Rates' in c)
    if '(eGRID2023)' not in title:
        sys.exit(f'eGRID: expected eGRID2023, the sheet says {title!r}.')
    # Header rows: "Total output emission rates" spans CO2, CH4, N2O, CO2e.
    top = next(i for i, r in enumerate(rows) if 'Total output emission rates' in r)
    span = rows[top].index('Total output emission rates')
    gases = rows[top + 2]
    co2e = next(i for i in range(span, len(gases)) if gases[i] == 'CO₂e')
    if rows[top + 1][span] != 'lb/MWh':
        sys.exit('eGRID: total output rates are not in lb/MWh.')
    out = {}
    for r in rows[top + 3:]:
        code = r[1] if len(r) > 1 else None
        if not isinstance(code, str) or not isinstance(r[co2e], (int, float)):
            continue
        code = 'US' if code.strip() in ('U.S.', 'US') else code.strip()
        if code in out:
            sys.exit(f'eGRID: {code} appears twice.')
        out[code] = {'name': r[2], 'co2e_lb_per_mwh': r[co2e]}
    if 'US' not in out or len(out) < 27:
        sys.exit(f'eGRID: expected 27 subregions and the US, found {len(out)} rows.')
    return title, out


def q(x: Decimal, places: str) -> Decimal:
    return x.quantize(Decimal(places), rounding=ROUND_HALF_UP)


def build(hub_path: Path, egrid_path: Path, migration: Path = MIGRATION, json_out: Path = HERE / 'reference-factors.json'):
    edition, hub = read_hub(hub_path)
    title, egrid = read_egrid(egrid_path)

    scope1 = {}
    for fuel, row_name in HUB_ROWS.items():
        if row_name not in hub:
            sys.exit(f'Hub: no Table 1 row "{row_name}" (for {fuel}). Renamed? Update HUB_ROWS after checking.')
        r = hub[row_name]
        co2, ch4, n2o = dec(r['kg_co2_per_mmbtu']), dec(r['g_ch4_per_mmbtu']), dec(r['g_n2o_per_mmbtu'])
        non_co2 = (ch4 * GWP_CH4_NON_FOSSIL + n2o * GWP_N2O) / 1000
        co2e = non_co2 if fuel in BIOMASS else co2 + non_co2
        scope1[fuel] = {
            'hub_row': row_name, 'heat_content': r['heat_content'], 'heat_unit': r['heat_unit'],
            'kg_co2': str(co2), 'g_ch4': str(ch4), 'g_n2o': str(n2o),
            'kg_co2e_per_mmbtu': str(q(co2e, '0.000001')),
            'biogenic_kg_co2_per_mmbtu': str(co2) if fuel in BIOMASS else None,
        }

    heat_only = {}
    for key, row_name in HEAT_ONLY.items():
        if row_name not in hub:
            sys.exit(f'Hub: no Table 1 row "{row_name}".')
        heat_only[key] = {'hub_row': row_name, 'heat_content': hub[row_name]['heat_content'], 'heat_unit': hub[row_name]['heat_unit']}

    scope2 = {}
    for code, r in sorted(egrid.items()):
        lb = dec(r['co2e_lb_per_mwh'])
        scope2[code] = {'name': r['name'], 'co2e_lb_per_mwh': str(lb), 'kg_per_kwh': str(q(lb * KG_PER_LB / 1000, '0.000001'))}

    sources = {
        'hub': {'file': hub_path.name, 'sha256': sha256(hub_path), 'edition': edition, 'table': 'Table 1, Stationary Combustion'},
        'egrid': {'file': egrid_path.name, 'sha256': sha256(egrid_path), 'table': title, 'column': 'Total output emission rates, CO2e, lb/MWh'},
        'gwp': {'CH4_non_fossil': str(GWP_CH4_NON_FOSSIL), 'N2O': str(GWP_N2O),
                'source': 'GHG Protocol, IPCC Global Warming Potential Values, v2.0 (7 August 2024), AR6'},
    }
    json_out.write_text(json.dumps({'sources': sources, 'scope1': scope1, 'heat_only': heat_only, 'scope2': scope2}, indent=2) + '\n')
    migration.write_text(render_sql(sources, scope1, scope2))
    return scope1, scope2


def render_sql(sources, scope1, scope2) -> str:
    def s1_source(fuel):
        if fuel in BIOMASS:
            return "EPA_2025_AR6 (CH4+N2O only; biogenic CO2 reported separately)"
        if fuel in PROXY:
            return "EPA_2025_AR6 proxy: distillate fuel oil No. 2 — replace with the fuel''s own factor"
        return 'EPA_2025_AR6'

    def rows(items):
        # The comma goes before the comment, or the comment swallows it.
        items = list(items)
        return '\n'.join(f"{vals}{',' if i < len(items) - 1 else ''}  -- {note}" for i, (vals, note) in enumerate(items))

    s1_rows = rows(
        (f"  ('{fuel}', {v['kg_co2e_per_mmbtu']}, {v['biogenic_kg_co2_per_mmbtu'] or 'NULL'}, '{s1_source(fuel)}')",
         f"{v['hub_row']}: CO2 {v['kg_co2']} kg, CH4 {v['g_ch4']} g, N2O {v['g_n2o']} g")
        for fuel, v in scope1.items())
    s2_rows = rows(
        (f"  ('{code}', {v['kg_per_kwh']})", f"{v['co2e_lb_per_mwh']} lb/MWh, {v['name'] or 'U.S. total'}")
        for code, v in scope2.items())
    hub, eg, gwp = sources['hub'], sources['egrid'], sources['gwp']
    return f"""-- ============================================================
-- BROC — reference factors generated from the publishers' files
-- Migration 064
-- ============================================================
--
-- GENERATED by factor-packs/reference/build_reference.py. Do not edit by
-- hand: change the script and regenerate. Every value below is read from the
-- files named here, or computed from them; reference-factors.json beside the
-- script records each input.
--
--   {hub['file']}  ({hub['edition']})
--     sha256 {hub['sha256']}
--   {eg['file']}  ({eg['table']})
--     sha256 {eg['sha256']}
--
-- What changes from 038:
--
--  * Scope 1: CH4 from burning fuel now takes the AR6 non-fossil GWP,
--    {gwp['CH4_non_fossil']}, not the fossil 29.8. The GHG Protocol's GWP table
--    (v2.0, August 2024) gives the fossil value only for fugitive and process
--    methane: it includes the CO2 the methane oxidises to, which for a fuel is
--    already in its CO2 factor. N2O {gwp['N2O']}. Factors are no longer
--    rounded to two decimals: natural gas is 53.1143, not 53.12.
--  * Edition: EPA GHG Emission Factors Hub 2025. Table 1 is unchanged from
--    2024 for every fuel BROC seeds.
--  * Scope 2: the eGRID2023 subregion rates converted unrounded (to the
--    column's six decimals) instead of to four: SRVC 596.326 lb/MWh is
--    0.270489 kg/kWh, not 0.2705. eGRID's CO2e uses AR5 GWPs and is used as
--    published (see the script).
--
-- The effect on any total is a few parts in ten thousand. Existing entries
-- keep the factor they were saved with; recalculate them from Data →
-- Emission factors to apply these.
--
-- RE-RUNNABLE: plain UPDATEs to fixed values.
-- ============================================================

UPDATE scope1_emission_factors AS f SET
  co2e_factor = v.co2e,
  biogenic_co2_factor = v.biogenic,
  factor_source = v.source,
  data_year = 2025
FROM (VALUES
{s1_rows}
) AS v(fuel_type, co2e, biogenic, source)
WHERE f.fuel_type = v.fuel_type AND f.unit = 'MMBtu';

DROP TABLE IF EXISTS pg_temp.egrid2023_exact;
CREATE TEMP TABLE egrid2023_exact (subregion text PRIMARY KEY, kg_per_kwh numeric);
INSERT INTO egrid2023_exact VALUES
{s2_rows}
;

UPDATE scope2_emission_factors AS f SET co2e_factor = e.kg_per_kwh
FROM egrid2023_exact e
WHERE f.factor_type = 'electricity'
  AND f.geographic_scope IN ('egrid_subregion', 'national_average')
  AND f.geographic_identifier = e.subregion;

-- The ZIP rows are copies of their subregion's rate (as 038 set them).
UPDATE scope2_emission_factors AS f SET co2e_factor = e.kg_per_kwh
FROM (VALUES
  ('28202', 'SRVC'), ('60601', 'RFCW'), ('78701', 'ERCT'), ('10001', 'NYCW'),
  ('90001', 'CAMX'), ('94102', 'CAMX'), ('98101', 'NWPP'), ('85001', 'AZNM'),
  ('80201', 'RMPA'), ('02101', 'NEWE'), ('30301', 'SRSO'), ('75201', 'ERCT'),
  ('33101', 'FRCC'), ('55401', 'MROW')
) AS z(zip, subregion)
JOIN egrid2023_exact e ON e.subregion = z.subregion
WHERE f.factor_type = 'electricity' AND f.geographic_scope = 'zip_code' AND f.geographic_identifier = z.zip;

DROP TABLE IF EXISTS pg_temp.egrid2023_exact;
"""


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--hub', required=True, type=Path)
    p.add_argument('--egrid', required=True, type=Path)
    a = p.parse_args(argv)
    s1, s2 = build(a.hub, a.egrid)
    print(f'{len(s1)} fuels, {len(s2)} grid rates -> {MIGRATION.name}, reference-factors.json')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""
Tests for build_reference.py against synthetic workbooks laid out like the
EPA Hub and the eGRID summary tables. The numbers are made up, chosen so the
arithmetic is easy to check; they are not factors.

    python3 -I factor-packs/reference/test_build_reference.py
"""
from __future__ import annotations
import json, subprocess, sys, tempfile
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_reference as br  # noqa: E402

FUEL_NAMES = sorted(set(br.HUB_ROWS.values()) | set(br.HEAT_ONLY.values()))


def hub(path: Path, names=FUEL_NAMES, extra=()):
    from openpyxl import Workbook
    wb = Workbook(); ws = wb.active
    ws.append([None, 'Synthetic test file — not real factors'])
    ws.append([None, None, None, None, None, 'Last Modified: January 1, 2099'])
    ws.append([None, 'Table 1', 'Stationary Combustion'])
    ws.append([None, None, 'Fuel Type', 'Heat Content (HHV)', 'CO2 Factor', 'CH4 Factor', 'N2O Factor', 'CO2 Factor', 'CH4 Factor', 'N2O Factor'])
    ws.append([None, None, None, 'mmBtu per gallon', 'kg CO2 per mmBtu', 'g CH4 per mmBtu', 'g N2O per mmBtu', 'kg CO2 per gallon', 'g CH4 per gallon', 'g N2O per gallon'])
    ws.append([None, None, 'A section heading'])
    for i, n in enumerate(list(names) + list(extra)):
        # CO2 50 + i; CH4 10 g; N2O 1 g -> CO2e = CO2 + 0.27 + 0.273
        ws.append([None, None, n, 0.1, 50 + i, 10, 1, 9, 9, 9])
    ws.append([None, 'Table 2', 'Mobile Combustion CO2'])
    ws.append([None, None, 'Natural Gas', 1, 999, 999, 999])  # after Table 2: never read
    wb.save(path)


def egrid(path: Path, year='eGRID2023', codes=None):
    from openpyxl import Workbook
    wb = Workbook(); wb.active.title = 'Contents'
    ws = wb.create_sheet('Table 1')
    ws.append([None, f'1. Subregion Output Emission Rates ({year})'])
    ws.append([None, 'eGRID subregion acronym', 'eGRID subregion name', 'Total output emission rates', None, None, None, None, None, None, 'Non-baseload output emission rates'])
    ws.append([None, None, None, 'lb/MWh', None, None, None, None, None, None, 'lb/MWh'])
    ws.append([None, None, None, 'CO₂', 'CH₄', 'N₂O', 'CO₂e', 'Annual NOₓ', 'Ozone Season NOₓ', 'SO₂', 'CO₂', 'CH₄', 'N₂O', 'CO₂e'])
    for i, c in enumerate(codes or [f'S{chr(65 + i // 26)}{chr(65 + i % 26)}X' for i in range(27)] + ['U.S.']):
        # 1000 lb/MWh is exactly 0.45359237 kg/kWh.
        ws.append([None, c, f'Name {c}', 900, 0.1, 0.01, 1000 + i, 0, 0, 0, 1, 1, 1, 77777])
    wb.save(path)


def run(hub_path, egrid_path, tmp):
    return br.build(hub_path, egrid_path, migration=tmp / 'm.sql', json_out=tmp / 'r.json')


failures = 0


def check(name, cond):
    global failures
    print(('ok   ' if cond else 'FAIL ') + name)
    if not cond:
        failures += 1


def expect_exit(name, fn):
    try:
        fn()
    except SystemExit as e:
        check(name, True)
        return str(e)
    check(name, False)
    return ''


with tempfile.TemporaryDirectory() as d:
    tmp = Path(d)
    hub(tmp / 'hub.xlsx'); egrid(tmp / 'egrid.xlsx')
    s1, s2 = run(tmp / 'hub.xlsx', tmp / 'egrid.xlsx', tmp)

    first = FUEL_NAMES.index('Natural Gas')
    check('CO2e = CO2 + CH4 x 27.0 + N2O x 273, per kg',
          Decimal(s1['natural_gas']['kg_co2e_per_mmbtu']) == Decimal(50 + first) + Decimal('0.543'))
    wood = s1['wood_biomass']
    check('biomass counts only CH4 and N2O; its CO2 is recorded as biogenic',
          Decimal(wood['kg_co2e_per_mmbtu']) == Decimal('0.543') and wood['biogenic_kg_co2_per_mmbtu'] is not None)
    check('reads only Table 1, not what follows Table 2', Decimal(s1['natural_gas']['kg_co2']) != 999)
    check('converts lb/MWh exactly and stores six decimals', s2[sorted(k for k in s2 if k != 'US')[0]]['kg_per_kwh'] == '0.453592')
    check('names the US total US', 'US' in s2 and len(s2) == 28)
    sql = (tmp / 'm.sql').read_text()
    check('the migration says it is generated and names the files by hash', 'GENERATED' in sql and 'sha256' in sql)
    rows = [l for l in sql.splitlines() if l.startswith("  ('") and '--' in l]
    check('no comment swallows a row separator',
          all(l.split('--')[0].rstrip().endswith((',', ')')) for l in rows)
          and sum(l.split('--')[0].rstrip().endswith(')') for l in rows) == 2)  # the last row of each list
    j = json.loads((tmp / 'r.json').read_text())
    check('records every input it read', set(j['scope1']) == set(br.HUB_ROWS) and j['sources']['gwp']['CH4_non_fossil'] == '27.0')

    hub(tmp / 'renamed.xlsx', names=[n for n in FUEL_NAMES if n != 'Kerosene'])
    msg = expect_exit('stops when a fuel is missing or renamed', lambda: run(tmp / 'renamed.xlsx', tmp / 'egrid.xlsx', tmp))
    check('and says which', 'Kerosene' in msg)
    hub(tmp / 'dup.xlsx', extra=['Propane'])
    expect_exit('stops when a row appears twice', lambda: run(tmp / 'dup.xlsx', tmp / 'egrid.xlsx', tmp))
    egrid(tmp / 'old.xlsx', year='eGRID2022')
    expect_exit('stops on a different eGRID year', lambda: run(tmp / 'hub.xlsx', tmp / 'old.xlsx', tmp))
    egrid(tmp / 'short.xlsx', codes=['AAAA', 'U.S.'])
    expect_exit('stops when subregions are missing', lambda: run(tmp / 'hub.xlsx', tmp / 'short.xlsx', tmp))

print(f'\n{failures} failure(s)' if failures else '\nall passed')
sys.exit(1 if failures else 0)

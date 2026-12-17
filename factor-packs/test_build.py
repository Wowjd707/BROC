#!/usr/bin/env python3
"""
Tests for build.py against a synthetic workbook laid out like DEFRA's flat
file. The numbers in it are made up and exist only to check the arithmetic and
the refusals; they are not factors and must never be used as one.

    python3 factor-packs/test_build.py
"""
from __future__ import annotations
import csv, json, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
HEADER = ['ID', 'Scope', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'Column Text', 'UOM', 'GHG/Unit', 'GHG Conversion Factor 2099']
ROWS = [
    # Made-up values. 3.412142 kg/kWh is exactly 1000 kg/MMBtu, so conversions are easy to check.
    [1, 'Scope 1', 'Fuels', 'Gaseous fuels', 'Natural gas', None, None, 'kWh (Gross CV)', 'kg CO2e', 0.1],
    [2, 'Scope 1', 'Fuels', 'Gaseous fuels', 'Natural gas', None, None, 'kWh (Net CV)', 'kg CO2e', 0.2],
    [3, 'Scope 1', 'Fuels', 'Gaseous fuels', 'Natural gas', None, None, 'kWh (Gross CV)', 'kg CO2', 0.09],
    [4, 'Scope 1', 'Fuels', 'Liquid fuels', 'Burning oil', None, None, 'kWh (Gross CV)', 'kg CO2e', 3.412142],
    [5, 'Scope 1', 'Fuels', 'Liquid fuels', 'Burning oil', None, None, 'litres', 'kg CO2e', 2.5],
    [6, 'Scope 2', 'UK electricity', 'Electricity generated', 'Electricity: UK', None, None, 'kWh', 'kg CO2e', 0.15],
]


def workbook(path: Path, rows=ROWS) -> None:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = 'Factors by Category'
    ws.append(['Synthetic test file — not real factors'])
    ws.append([])
    ws.append(HEADER)
    for r in rows:
        ws.append(r)
    wb.save(path)


def mapping(extra_groups=None, key_map=None) -> dict:
    return {
        'source_file': 'flat.xlsx', 'source_url': 'https://example.test', 'retrieved': '2099-01-01',
        'factor_source': 'Synthetic 2099 test set', 'data_year': 2099, 'effective_from': '2099-01-01', 'effective_to': None,
        'groups': [{
            'category': 'scope1', 'sheet': 'Factors by Category', 'header_row': 3,
            'key_column': 'Level 3', 'label_column': 'Level 3', 'value_column': 'GHG Conversion Factor 2099',
            'filters': {'Scope': 'Scope 1', 'Level 1': 'Fuels', 'UOM': 'kWh (Gross CV)', 'GHG/Unit': 'kg CO2e'},
            'key_map': key_map or {'Natural gas': 'natural_gas', 'Burning oil': 'kerosene'},
            'source_unit': 'kwh', 'factor_source': 'Synthetic 2099, fuels (gross CV)', 'note': 'Gross CV',
        }] + (extra_groups or []),
    }


GRID = {
    'category': 'scope2_location', 'sheet': 'Factors by Category', 'header_row': 3, 'per_site': True,
    'key_column': 'Level 3', 'label_column': 'Level 3', 'value_column': 'GHG Conversion Factor 2099',
    'filters': {'Scope': 'Scope 2', 'Level 1': 'UK electricity', 'UOM': 'kWh', 'GHG/Unit': 'kg CO2e'},
    'key_map': {'Electricity: UK': 'uk_grid'}, 'source_unit': 'kwh', 'factor_source': 'Synthetic 2099, UK electricity',
}


def run(m: dict, rows=ROWS, sites: str | None = None):
    d = Path(tempfile.mkdtemp())
    workbook(d / 'flat.xlsx', rows)
    (d / 'mapping.json').write_text(json.dumps(m))
    cmd = [sys.executable, str(HERE / 'build.py'), 'build', str(d / 'mapping.json')] + (['--sites', sites] if sites else [])
    p = subprocess.run(cmd, capture_output=True, text=True)
    out = list(csv.DictReader((d / 'factors.csv').open())) if (d / 'factors.csv').exists() else None
    return p, out


def test_filters_key_map_and_conversion():
    p, out = run(mapping())
    assert p.returncode == 0, p.stdout + p.stderr
    by_key = {r['factor_key']: r for r in out}
    assert set(by_key) == {'natural_gas', 'kerosene'}, by_key.keys()
    # 0.1 kg/kWh ÷ 0.003412142 MMBtu/kWh = 29.3071... kg/MMBtu; 3.412142 → 1000.
    assert by_key['natural_gas']['co2e_factor'] == '29.3071', by_key['natural_gas']
    assert by_key['kerosene']['co2e_factor'] == '1000', by_key['kerosene']
    assert by_key['natural_gas']['label'] == 'Natural gas'
    assert by_key['natural_gas']['unit'] == 'MMBtu'


def test_a_renamed_fuel_stops_the_build():
    p, out = run(mapping(key_map={'Natural gas': 'natural_gas', 'Kerosene': 'kerosene'}))
    assert p.returncode != 0 and "'Kerosene' matched 0 rows" in (p.stdout + p.stderr), p.stdout + p.stderr


def test_a_filter_that_lets_two_rows_through_stops_the_build():
    m = mapping()
    del m['groups'][0]['filters']['GHG/Unit']        # now CO2e and CO2 rows both pass
    p, _ = run(m)
    assert p.returncode != 0 and "matched 2 rows" in (p.stdout + p.stderr), p.stdout + p.stderr


def test_grid_factor_is_written_per_site_and_skipped_without_sites():
    p, out = run(mapping(extra_groups=[GRID]), sites='London HQ, Leeds Plant')
    assert p.returncode == 0, p.stdout + p.stderr
    grid = [r for r in out if r['factor_category'] == 'scope2_location']
    assert [r['factor_key'] for r in grid] == ['London HQ', 'Leeds Plant']
    assert all(r['co2e_factor'] == '0.15' and r['unit'] == 'kWh' for r in grid)
    p, out = run(mapping(extra_groups=[GRID]))
    assert p.returncode == 0 and 'pass --sites' in p.stdout
    assert all(r['factor_category'] == 'scope1' for r in out)


def test_two_groups_writing_the_same_key_stops_the_build():
    dup = dict(mapping()['groups'][0])
    p, _ = run(mapping(extra_groups=[dup]))
    assert p.returncode != 0 and 'two rows for scope1/natural_gas' in (p.stdout + p.stderr), p.stdout + p.stderr


def test_verify_accepts_the_output():
    m = mapping()
    m['data_year'], m['effective_from'] = 2026, '2026-01-01'   # verify.py rightly refuses a future year
    p, _ = run(m)
    d = Path(p.stdout.split('wrote ')[1].split(' ')[0]).parent if 'wrote ' in p.stdout else None
    assert d is not None, p.stdout
    v = subprocess.run([sys.executable, str(HERE / 'verify.py'), str(d / 'factors.csv')], capture_output=True, text=True)
    assert v.returncode == 0, v.stdout + v.stderr


def test_scope3_group_writes_the_scope3_contract_and_verifies():
    from openpyxl import Workbook
    d = Path(tempfile.mkdtemp())
    wb = Workbook(); ws = wb.active; ws.title = 'CO2e'
    ws.append(['2017 NAICS Code', '2017 NAICS Title', 'GHG', 'Unit', 'Supply Chain Emission Factors with Margins'])
    ws.append(['331110', 'Iron and steel mills', 'All GHGs', 'kg CO2e/2024 USD, purchaser price', 1.5])
    ws.append(['524210', 'Insurance agencies', 'All GHGs', 'kg CO2e/2024 USD, purchaser price', 0.03])
    wb.save(d / 'sef.xlsx')
    m = {'source_file': 'sef.xlsx', 'factor_source': 'Synthetic test set', 'data_year': 2024,
         'effective_from': '2024-01-01', 'effective_to': None,
         'groups': [{'category': 'scope3', 'category_number': 1, 'method': 'spend_based', 'activity_unit': 'USD',
                     'region': 'US', 'sheet': 'CO2e', 'header_row': 1, 'key_column': '2017 NAICS Code',
                     'label_column': '2017 NAICS Title', 'value_column': 'Supply Chain Emission Factors with Margins',
                     'note': 'per 2024 USD'}]}
    (d / 'mapping.json').write_text(json.dumps(m))
    p = subprocess.run([sys.executable, str(HERE / 'build.py'), 'build', str(d / 'mapping.json')], capture_output=True, text=True)
    assert p.returncode == 0, p.stdout + p.stderr
    assert not (d / 'factors.csv').exists()
    out = list(csv.DictReader((d / 'scope3-factors.csv').open()))
    assert [(r['activity_key'], r['factor_value'], r['activity_unit'], r['method']) for r in out] == \
        [('331110', '1.5', 'USD', 'spend_based'), ('524210', '0.03', 'USD', 'spend_based')], out
    v = subprocess.run([sys.executable, str(HERE / 'verify.py'), str(d / 'scope3-factors.csv')], capture_output=True, text=True)
    assert v.returncode == 0, v.stdout + v.stderr
    # A per-thousand-dollar value is caught.
    ws['E2'] = 1500; wb.save(d / 'sef.xlsx')
    subprocess.run([sys.executable, str(HERE / 'build.py'), 'build', str(d / 'mapping.json')], capture_output=True, text=True)
    v = subprocess.run([sys.executable, str(HERE / 'verify.py'), str(d / 'scope3-factors.csv')], capture_output=True, text=True)
    assert v.returncode == 1 and 'outside' in v.stdout, v.stdout


if __name__ == '__main__':
    tests = [v for k, v in sorted(globals().items()) if k.startswith('test_')]
    failed = 0
    for t in tests:
        try:
            t()
            print(f"ok    {t.__name__}")
        except AssertionError as e:
            failed += 1
            print(f"FAIL  {t.__name__}: {e}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    sys.exit(1 if failed else 0)

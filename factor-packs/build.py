#!/usr/bin/env python3
"""
Turn an official emission-factor publication into a BROC factor pack.

    # 1. see what is actually in the file
    ./build.py inspect ~/Downloads/ghg-conversion-factors-2026.xlsx

    # 2. write a mapping describing the columns you found
    # 3. emit the CSV
    ./build.py build defra-2026/mapping.json

    # 4. always
    ./verify.py defra-2026/factors.csv

Why a mapping file rather than a parser per source: publishers rearrange their
spreadsheets every year. A hard-coded parser silently reads the wrong column the
first time a sheet moves, and a wrong emission factor that parses cleanly is the
worst failure this project has. A mapping is re-checked by a human each year,
lives in the pack next to the data, and is diffable against last year's.

Long ("flat") publications, where every factor is one row described by
several columns (DEFRA's flat file: Scope, Level 1-4, UOM, GHG/Unit), are read
with per-group `filters` and an explicit `key_map` from the publisher's names to
BROC's keys. Every key_map entry must match exactly one row: a fuel the
publisher renamed, or a filter that lets two rows through, stops the build
rather than emitting the wrong number.

Grid factors are keyed by site in BROC, so a group with "per_site": true is
written once per site named on the command line:

    ./build.py build defra-2026/mapping.json --sites "London HQ,Leeds Plant"

Requires openpyxl for .xlsx:  pip install openpyxl
"""
from __future__ import annotations
import argparse, csv, json, sys
from pathlib import Path

CATEGORY_UNIT = {
    'scope1': 'MMBtu',
    'scope2_location': 'kWh', 'scope2_residual': 'kWh', 'scope2_heat': 'kWh',
    'refrigerant': 'kg',
}
PER_KWH = ('scope2_location', 'scope2_residual', 'scope2_heat')

# The Scope 3 library import contract (lib/factor-import-core.ts,
# FACTOR_IMPORT_COLUMNS), which differs from the Scope 1/2 one above.
SCOPE3_COLUMNS = [
    'category_number', 'method', 'activity_key', 'label', 'factor_value',
    'activity_unit', 'region', 'factor_source', 'data_year',
    'effective_from', 'effective_to', 'notes',
]

COLUMNS = ['factor_category', 'factor_key', 'label', 'co2e_factor', 'unit',
           'factor_source', 'data_year', 'effective_from', 'effective_to', 'notes']

# Pure unit arithmetic — definitions, not emission data. A factor expressed per
# GJ or per therm is the same factor; only the denominator changes.
TO_MMBTU = {
    'mmbtu': 1.0,
    'kwh': 0.003412142,        # 1 kWh = 3412.142 Btu
    'mwh': 3.412142,
    'gj': 0.9478171,
    'mj': 0.0009478171,
    'therm': 0.1,
    'mmbtu_hhv': 1.0,
}
MASS_TO_KG = {'kg': 1.0, 'g': 0.001, 'tonne': 1000.0, 't': 1000.0, 'lb': 0.45359237, 'short_ton': 907.18474}


def load_sheet(path: Path, sheet: str | None):
    try:
        from openpyxl import load_workbook
    except ImportError:
        sys.exit("openpyxl is not installed. pip install openpyxl")
    wb = load_workbook(path, data_only=True, read_only=True)
    if sheet is None:
        return wb, None
    if sheet not in wb.sheetnames:
        sys.exit(f"no sheet named '{sheet}'. Available: {', '.join(wb.sheetnames)}")
    return wb, wb[sheet]


def cmd_inspect(args) -> int:
    path = Path(args.path).expanduser()
    wb, _ = load_sheet(path, None)
    print(f"{path.name}\n{len(wb.sheetnames)} sheet(s)\n")
    for name in wb.sheetnames:
        ws = wb[name]
        print(f"── {name} ──")
        for r, row in enumerate(ws.iter_rows(max_row=args.rows, values_only=True), start=1):
            cells = ['' if c is None else str(c)[:26] for c in row[:args.cols]]
            if any(cells):
                print(f"  r{r}: " + ' | '.join(cells))
        print()
    print("Write a mapping.json describing the sheet, the header row, and which\n"
          "columns hold the key, the label and the factor. See README.md.")
    return 0


def convert(value: float, category: str, source_unit: str, energy_content: float | None) -> float:
    """Convert a published factor to the category's denominator."""
    su = (source_unit or '').strip().lower().replace(' ', '_')

    if category == 'refrigerant':
        # A GWP is dimensionless (kg CO2e per kg). Only a mass basis needs work.
        return value / MASS_TO_KG[su] if su in MASS_TO_KG and su != 'kg' else value

    if category in PER_KWH:
        if su in ('kwh', ''):
            return value
        if su == 'mwh':
            return value / 1000.0
        if su in MASS_TO_KG and su != 'kg':
            # e.g. published as lb CO2e/kWh
            return value * MASS_TO_KG[su]
        raise ValueError(f"cannot convert a per-kWh factor from '{source_unit}' to kWh")

    # scope1: target MMBtu
    if su in TO_MMBTU:
        # published per <su>; kg CO2e per MMBtu = value / (MMBtu per <su>)
        return value / TO_MMBTU[su]
    if energy_content:
        # Published per physical unit (litre, kg, m3). The energy content comes
        # from the publication's own table and must be stated in the mapping —
        # it is source data, not something this script may assume.
        return value / energy_content
    raise ValueError(
        f"'{source_unit}' is a physical unit, so the conversion needs the fuel's energy "
        f"content. Add \"energy_content_mmbtu_per_unit\" to this row group, taken from "
        f"the publication's own energy-content table."
    )


def cmd_build(args) -> int:
    mpath = Path(args.mapping).expanduser()
    m = json.loads(mpath.read_text(encoding='utf-8'))
    base = mpath.parent

    src_file = (base / m['source_file']).expanduser() if not Path(m['source_file']).is_absolute() \
        else Path(m['source_file']).expanduser()
    if not src_file.exists():
        sys.exit(f"source file not found: {src_file}\nDownload it from {m.get('source_url', '(no url in mapping)')}")

    factor_source = m['factor_source']
    data_year = int(m['data_year'])
    eff_from = m['effective_from']
    eff_to = m.get('effective_to') or ''

    out_rows: list[dict] = []
    s3_rows: list[dict] = []
    skipped = 0

    for group in m['groups']:
        category = group['category']
        scope3 = category == 'scope3'
        if not scope3 and category not in CATEGORY_UNIT:
            sys.exit(f"unknown category '{category}'")
        if scope3:
            missing = [k for k in ('category_number', 'method', 'activity_unit') if not group.get(k)]
            if missing:
                sys.exit(f"a scope3 group needs {', '.join(missing)}: the Scope 3 library is keyed by "
                         f"category and method, and the factor's denominator must be stated, not assumed")
        _, ws = load_sheet(src_file, group['sheet'])
        header_row = int(group.get('header_row', 1))
        # A key may be one column, or several joined (long layouts where a
        # factor is identified by e.g. haul + class + with/without RF).
        key_cols = group['key_column'] if isinstance(group['key_column'], list) else [group['key_column']]
        val_col = group['value_column']
        label_col = group.get('label_column')
        source_unit = group.get('source_unit', CATEGORY_UNIT.get(category, ''))
        energy_content = group.get('energy_content_mmbtu_per_unit')
        note = group.get('note') or ''
        group_source = group.get('factor_source') or factor_source

        rows = list(ws.iter_rows(min_row=header_row, values_only=True))
        if not rows:
            sys.exit(f"sheet '{group['sheet']}' has no rows at or after row {header_row}")
        header = ['' if c is None else str(c).strip() for c in rows[0]]

        def idx(name: str) -> int:
            if name in header:
                return header.index(name)
            sys.exit(f"sheet '{group['sheet']}' has no column '{name}'. Found: {', '.join(h for h in header if h)}")

        kis, vi = [idx(c) for c in key_cols], idx(val_col)
        li = idx(label_col) if label_col else None
        # Long layouts: only rows matching every filter belong to this group.
        filters = [(idx(col), str(want).strip()) for col, want in (group.get('filters') or {}).items()]
        key_map: dict[str, str] | None = group.get('key_map')
        matched: dict[str, int] = {k: 0 for k in (key_map or {})}
        per_site = bool(group.get('per_site'))
        if per_site and not args.sites:
            print(f"skipped group '{group.get('factor_source') or category}': it is written once per site; "
                  f"pass --sites \"Site A,Site B\" with your site names as BROC has them")
            continue
        sites = [s.strip() for s in (args.sites or '').split(',') if s.strip()]

        for raw in rows[1:]:
            if any(('' if (c >= len(raw) or raw[c] is None) else str(raw[c]).strip()) != want for c, want in filters):
                continue
            parts = [str(raw[k]).strip() for k in kis if k < len(raw) and raw[k] is not None and str(raw[k]).strip()]
            key = ' · '.join(parts) if parts else None
            if key and group.get('key_suffix'):
                # Tells apart two groups that share names but not units
                # (a taxi per passenger-km and per vehicle-km).
                key = f"{key}{group['key_suffix']}"
            val = raw[vi] if vi < len(raw) else None
            if key is None or val is None or str(key).strip() == '':
                skipped += 1
                continue
            if key_map is not None:
                source_key = str(key).strip()
                if source_key not in key_map:
                    continue
                matched[source_key] += 1
                key = key_map[source_key]
            try:
                num = float(val)
            except (TypeError, ValueError):
                skipped += 1
                continue
            label = str(raw[li]).strip() if li is not None and li < len(raw) and raw[li] is not None else ''
            if not label and len(key_cols) > 1:
                label = str(key)
            if scope3:
                # Copied exactly: a Scope 3 factor keeps the publisher's own
                # denominator (activity_unit), so there is nothing to convert.
                s3_rows.append({
                    'category_number': int(group['category_number']),
                    'method': group['method'],
                    'activity_key': str(key).strip(),
                    'label': label,
                    # Exactly as published: 15 significant digits holds any
                    # spreadsheet value without float noise or rounding.
                    'factor_value': f"{num:.15g}",
                    'activity_unit': group['activity_unit'],
                    'region': group.get('region', ''),
                    'factor_source': group_source,
                    'data_year': data_year,
                    'effective_from': eff_from,
                    'effective_to': eff_to,
                    'notes': note,
                })
                continue
            try:
                converted = convert(num, category, source_unit, energy_content)
            except (ValueError, KeyError) as e:
                sys.exit(f"sheet '{group['sheet']}', key '{key}': {e}")

            for factor_key in (sites if per_site else [str(key).strip()]):
                out_rows.append({
                    'factor_category': category,
                    'factor_key': factor_key,
                    'label': label,
                    'co2e_factor': f"{converted:.6g}",
                    'unit': CATEGORY_UNIT[category],
                    'factor_source': group_source,
                    'data_year': data_year,
                    'effective_from': eff_from,
                    'effective_to': eff_to,
                    'notes': note,
                })

        # Every mapped name must be found exactly once. Zero means the publisher
        # renamed it (or a filter is wrong); two means the filters let through
        # rows that differ in something the mapping does not pin down.
        for source_key, n in matched.items():
            if n != 1:
                sys.exit(f"group '{group_source}': key_map entry '{source_key}' matched {n} rows, not 1. "
                         f"{'Check the name with inspect' if n == 0 else 'Add a filter that tells them apart'}.")

    seen: dict[tuple[str, str], int] = {}
    for i, r in enumerate(out_rows):
        k = (r['factor_category'], r['factor_key'])
        if k in seen:
            sys.exit(f"two rows for {k[0]}/{k[1]}: groups overlap. Each key may come from one row of the source.")
        seen[k] = i

    s3_seen: set[tuple] = set()
    for r in s3_rows:
        k = (r['category_number'], r['method'], r['activity_key'], r['region'])
        if k in s3_seen:
            sys.exit(f"two Scope 3 rows for category {k[0]} / {k[1]} / {k[2]}: the key column is not unique "
                     f"in the rows this mapping selects. Add a filter.")
        s3_seen.add(k)

    written = []
    for name, rows_out, cols in (('factors.csv', out_rows, COLUMNS), ('scope3-factors.csv', s3_rows, SCOPE3_COLUMNS)):
        if not rows_out:
            continue
        out = base / name
        with out.open('w', newline='', encoding='utf-8') as fh:
            w = csv.DictWriter(fh, fieldnames=cols, lineterminator='\n')
            w.writeheader()
            w.writerows(rows_out)
        written.append(out)
        print(f"wrote {out} — {len(rows_out)} rows")
    if not written:
        sys.exit("no rows written: check the sheet, header_row and filters with inspect")
    print(f"({skipped} non-numeric or blank rows skipped)")
    print("\nNow: " + " && ".join(f"./verify.py {o}" for o in written))
    print("Then spot-check ten rows by hand against the source document, across\n"
          "different tables. Ten catches both transcription and unit errors; one does not.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)

    i = sub.add_parser('inspect', help='print the sheets, headers and first rows of a workbook')
    i.add_argument('path')
    i.add_argument('--rows', type=int, default=8)
    i.add_argument('--cols', type=int, default=10)
    i.set_defaults(func=cmd_inspect)

    b = sub.add_parser('build', help='emit factors.csv from a mapping.json')
    b.add_argument('mapping')
    b.add_argument('--sites', help='comma-separated site names, for groups marked "per_site"')
    b.set_defaults(func=cmd_build)

    args = ap.parse_args()
    return args.func(args)


if __name__ == '__main__':
    sys.exit(main())

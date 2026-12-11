# Supply Chain GHG Emission Factors for U.S. Commodities v1.4.0

**Publisher** Cornerstone Sustainability Data Initiative (home of the USEEIO
model, formerly maintained by the US EPA)
**Licence** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)
— Copyright (C) 2025 Cornerstone Sustainability Data Initiative
**Record** https://zenodo.org/records/17202747 · DOI [10.5281/zenodo.17202747](https://doi.org/10.5281/zenodo.17202747)
(v1.4.0, published 14 October 2025)
**Retrieved** 2026-12-11

## Required attribution

> Supply Chain Greenhouse Gas Emission Factors for U.S. Commodities, v1.4.0.
> Cornerstone Sustainability Data Initiative, 2025. DOI 10.5281/zenodo.17202747.
> Licensed under CC BY 4.0.

**Changes made:** the `CO2e` sheet's "Supply Chain Emission Factors with
Margins" column is restated in BROC's Scope 3 import format
(`scope3-factors.csv`), once for Category 1 and once for Category 2. No value
is changed. This notice also appears in the repository `NOTICE`.

## Source file

| File | md5 (matches the Zenodo record) | SHA-256 |
|---|---|---|
| `SupplyChainGHGEmissionFactorsv1.4.0.xlsx` | `6dc23409c31157647e92b69809b5c8ee` | `e47f19ba7330d4adfb77bd4663a2964af1c7b77197a74ea17a76434c9434f6b2` |

Not committed (`.gitignore`). Download it from the record into this folder to
rebuild: `./build.py build useeio-sef-1.4.0/mapping.json`.

## What is in scope3-factors.csv

2,032 rows: the 1,016 industries (2017 NAICS, 6-digit) for **Category 1**
(purchased goods and services) and again for **Category 2** (capital goods),
method `spend_based`, region `US`, `activity_unit` USD.

- **Unit:** kg CO2e per **2024** US dollar at **purchaser price**, AR6 GWP-100,
  as stated in the workbook's `Unit` column and on the Zenodo record.
- **With margins:** the purchaser-price factor, which adds the transport,
  wholesale and retail margins to the producer-price factor. Use it for spend
  taken from invoices, which is what companies pay. Every row was checked:
  without-margins + margins = with-margins.
- **Range:** 0.026 (lowest) to 7.417 (Solid Waste Landfill) kg CO2e/USD. All
  1,016 factors are non-zero.

### The price-year rule

The factors are per **2024 dollar**. Spend from another year should be
converted to 2024 dollars before it is entered (with a price index, such as
the producer or consumer price index for the goods in question). BROC does
not do this conversion: it refuses to apply a per-USD factor to spend in
another currency, but it cannot tell which year's dollars an amount is in.
Each factor's note says so, and the note shows under the factor when it is
chosen in the Scope 3 form.

Spend outside the US, or in another currency, is outside what these factors
describe: they model US production.

## How it was checked

- The workbook's md5 matches the one Zenodo publishes for the file.
- `verify.py --strict` passes.
- Every one of the 2,032 rows was compared with the workbook in a separate
  read (code, title and value): 0 differences.
- `tests/sef-pack.test.ts` loads the file through BROC's Scope 3 importer and
  inserts all 2,032 rows into a fresh install as an editor.

## Loading it

Scope 3 → Import factors → choose `scope3-factors.csv`. The library is per
organization. Loading it a second time is refused (each row would duplicate
one already there); a later edition loads alongside it with a later
`effective_from`.

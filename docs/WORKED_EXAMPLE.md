# Worked example: a year's Scope 1 and 2, by hand and through BROC

A small, made-up company's year of fuel, electricity and refrigerant data,
calculated by hand from the published sources, then put through BROC the way
a user would enter it. The two agree to the gram.

The example is also an automated test, `tests/worked-example.test.ts`, which
runs on every build. Each line is saved through the same server code the data
entry screen uses (`createEmissionEntry` in `lib/entries.ts`). That code looks
up the factors in a database built from every migration, converts the units
and calculates CO₂e. The stored rows are then totalled by the function every
report uses (`aggregateEmissions` in `lib/inventory-core.ts`). Only the
network layer between the server and the database is swapped out, for a
stand-in (`tests/postgrest-fake.ts`). To run it:

```bash
npx vitest run tests/worked-example.test.ts
```

## The company

**Piedmont Valve Co.** (fictional), reporting calendar year 2025 under
operational control.

| Site | Where | Grid | Owned | Controlled |
|---|---|---|---|---|
| Charlotte plant | Charlotte, NC, ZIP 28202 | SRVC, found from its ZIP | 100% | Yes |
| Knoxville warehouse | Knoxville, TN, ZIP 37902 | SRTV, named on the site | 60% | Yes |

Charlotte's ZIP is in BROC's ZIP table. Knoxville's is not, so the site names
its eGRID subregion (Settings → Sites). Before migration 063, there was no way
to do that, and Knoxville would have been priced at the US national average.

## The published numbers

Everything below comes from these sources. Nothing else is assumed.

| Input | Value | Source |
|---|---|---|
| Natural gas | 53.06 kg CO₂, 1.0 g CH₄, 0.10 g N₂O per MMBtu | EPA GHG Emission Factors Hub 2025 (15 Jan 2025), Table 1 |
| Distillate fuel oil No. 2 (diesel) | 73.96 kg CO₂, 3.0 g CH₄, 0.60 g N₂O per MMBtu; 0.138 MMBtu per gallon | same |
| CH₄ from burning fuel | GWP 27.0 (AR6, non-fossil) | GHG Protocol, *IPCC Global Warming Potential Values* v2.0 (7 Aug 2024) |
| N₂O | GWP 273 (AR6) | same |
| HFC-32, HFC-125 | GWP 771, 3,740 (AR6) | same |
| HCFC-22 (R-22) | GWP 1,960 (AR6) | same, Annex 1 |
| R-410A | 50% HFC-32, 50% HFC-125 by mass | ASHRAE Standard 34 |
| SRVC grid | 596.326 lb CO₂e/MWh, total output | eGRID2023 Summary Tables, rev. 2, Table 1 |
| SRTV grid | 903.306 lb CO₂e/MWh, total output | same |
| Therm | 100,000 Btu = 0.1 MMBtu | definition |
| Pound | 0.45359237 kg | definition (exact) |

On methane: the AR6 table gives two values. The **fossil** value (29.8)
includes the CO₂ that methane breaks down into. The GHG Protocol uses it only
for fugitive and process methane. For methane from **burning** a fuel, that
CO₂ is already in the fuel's CO₂ factor, so the **non-fossil** value (27.0)
applies.

On eGRID: eGRID's published CO₂e uses AR5 warming values (EPA's eGRID FAQ).
BROC uses it as published. Recomputing it at AR6 would change a grid rate by
about 0.01%, and the CH₄ and N₂O rates it would be rebuilt from are printed
to only three decimals.

## Step 1: the factors

| Factor | Arithmetic | Result |
|---|---|---|
| Natural gas | 53.06 + (1.0 × 27.0 + 0.10 × 273) / 1000 | **53.1143** kg CO₂e/MMBtu |
| Diesel | 73.96 + (3.0 × 27.0 + 0.60 × 273) / 1000 | **74.2048** kg CO₂e/MMBtu |
| R-410A | 0.5 × 771 + 0.5 × 3,740 | **2,255.5** |
| SRVC | 596.326 × 0.45359237 / 1000 = 0.27048892… | **0.270489** kg/kWh |
| SRTV | 903.306 × 0.45359237 / 1000 = 0.40973271… | **0.409733** kg/kWh |

BROC stores grid factors to six decimal places. The rounding is under one
part per million, well below the precision of the published lb/MWh figure.

## Step 2: each line

CO₂e is stored per entry to 0.1 g.

**Charlotte plant**

| Date | Activity | Converted | × factor | kg CO₂e |
|---|---|---|---|---|
| 2025-03-31 | Natural gas 18,000 therms | 1,800 MMBtu | 53.1143 | 95,605.7400 |
| 2025-06-30 | Natural gas 9,500 therms | 950 MMBtu | 53.1143 | 50,458.5850 |
| 2025-09-30 | Natural gas 4,200 therms | 420 MMBtu | 53.1143 | 22,308.0060 |
| 2025-12-31 | Natural gas 14,300 therms | 1,430 MMBtu | 53.1143 | 75,953.4490 |
| 2025-03-31 | Electricity 1,050,000 kWh | | 0.270489 | 284,013.4500 |
| 2025-06-30 | Electricity 1,180,000 kWh | | 0.270489 | 319,177.0200 |
| 2025-09-30 | Electricity 1,320,000 kWh | | 0.270489 | 357,045.4800 |
| 2025-12-31 | Electricity 1,090,000 kWh | | 0.270489 | 294,833.0100 |
| 2025-07-15 | R-410A top-up, 12 lb | 5.44310844 kg | 2,255.5 | 12,276.9311 |
| 2025-08-20 | R-22 top-up, 5 lb | 2.26796185 kg | 1,960 | 4,445.2052, outside the scopes |

R-22 is a Montreal Protocol gas. The GHG Protocol has those reported
separately, not in Scope 1, and BROC stores the figure in its own column.

**Knoxville warehouse**

| Date | Activity | Converted | × factor | kg CO₂e |
|---|---|---|---|---|
| 2025-06-30 | Diesel (forklifts) 1,700 gal | 234.6 MMBtu | 74.2048 | 17,408.4461 |
| 2025-12-31 | Diesel (forklifts) 1,500 gal | 207.0 MMBtu | 74.2048 | 15,360.3936 |
| 2025-06-30 | Electricity 310,000 kWh | | 0.409733 | 127,017.2300 location-based; 0 market-based |
| 2025-12-31 | Electricity 310,000 kWh | | 0.409733 | 127,017.2300 location-based; 0 market-based |

Knoxville buys renewable energy certificates (RECs) covering its electricity.
Its market-based figure is therefore zero, under the contract. Its
location-based figure is still the grid's, as the GHG Protocol's Scope 2
Guidance requires.

## Step 3: the totals

**Operational control.** Both sites are controlled, so both count in full.

| | kg CO₂e | t CO₂e |
|---|---|---|
| Scope 1 | 244,325.7800 + 32,768.8397 + 12,276.9311 = **289,371.5508** | 289.37 |
| Scope 2, location-based | 1,255,068.9600 + 254,034.4600 = **1,509,103.4200** | 1,509.10 |
| Scope 2, market-based | 1,255,068.9600 + 0 = **1,255,068.9600** | 1,255.07 |
| Outside the scopes (R-22) | **4,445.2052** | 4.45 |

**Equity share.** Knoxville is counted at 60%.

| | kg CO₂e |
|---|---|
| Scope 1 | 244,325.7800 + 12,276.9311 + 0.6 × 32,768.8397 = **276,264.0149** |
| Scope 2, location-based | 1,255,068.9600 + 0.6 × 254,034.4600 = **1,407,489.6360** |
| Scope 2, market-based | **1,255,068.9600** (Knoxville's is zero) |

BROC's totals match all of these to within a gram (the test allows 0.001 kg).
It also checks the factor stored on every entry against Step 1, and checks
which grid each electricity line was priced on: Charlotte by ZIP 28202,
Knoxville by its named subregion SRTV.

## What building this example found

Working the example by hand turned up five things BROC was getting wrong. All
were fixed in December 2026:

| Found | Effect on this example | Fix |
|---|---|---|
| Most US sites were priced at the US national average: the ZIP table holds 14 ZIPs | Knoxville's electricity 216,814 kg instead of 254,034 kg: **15% low** | Sites name their eGRID subregion; data review flags any site still on the average (063) |
| Combustion methane used the fossil GWP (29.8), and fuel factors were rounded to two decimals | Fuel lines 29 kg high (0.01%) | Factors generated by script from the EPA Hub 2025 spreadsheet (064) |
| Grid factors rounded to four decimals; two, AKGD and SRMW, rounded wrongly | Charlotte 51 kg high | Generated from the eGRID spreadsheet, six decimals (064) |
| Refrigerant blends rounded (R-410A 2,256) | R-410A line 3 kg high | Computed from their components (063) |
| Unit conversions used rounded constants (a pound as 0.45359 kg) | Refrigerant charge 5 ppm low | Exact definitions |

The first one was large. The others are small, but each is the kind of
difference a reviewer finds by rebuilding a single line. A corrected factor
can now also be applied to entries already saved: Data → Emission factors →
*Recalculate entries at current factors*. It previews what would move, then
saves each change as a correction with a reason.

## How the reference factors are produced

The Scope 1 fuel factors and the eGRID rates are not typed in. They are
generated by `factor-packs/reference/build_reference.py` from EPA's own
spreadsheets. That script writes the migration (064) and a record of every
value it read (`factor-packs/reference/reference-factors.json`), along with
each file's SHA-256 hash. `tests/reference-factors-064.test.ts` checks that
the database holds exactly those values. It also checks that the heat contents
BROC converts gallons, tons and cubic feet with match the same publication.

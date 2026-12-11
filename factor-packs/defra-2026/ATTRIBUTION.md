# DESNZ (formerly DEFRA/BEIS) UK Government GHG Conversion Factors 2026

**Publisher** UK Department for Energy Security and Net Zero
**Licence** [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/)
— permits copying, distribution and adaptation, including commercially, with
attribution.
**Publication page** https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026
(first published 11 June 2026; flat file revised 31 July 2026)
**Retrieved** 2026-12-10
**Data year** 2026

## Required attribution

> Contains public sector information licensed under the Open Government
> Licence v3.0. UK Government GHG Conversion Factors for Company Reporting,
> 2026, Department for Energy Security and Net Zero.

**Modified:** the fuel factors are published per kWh (gross CV) and are
restated here per MMBtu (÷ 0.003412142), because BROC's Scope 1 denominator is
MMBtu. No other change. This notice also appears in the repository `NOTICE`.

## Source files

| File | Role | SHA-256 |
|---|---|---|
| `ghg-conversion-factors-2026-flat-format-revised.xlsx` (flat file, v1.2) | built from | `a9a455ab396dae226d510c7be6233748416d490c41a5d20f3dc7a0c45feecd5e` |
| `ghg-conversion-factors-2026-full-set.xlsx` (full set) | cross-checked against | `b5c4f2f86cdc74707337b2fb013b44ded189a1b528f5e29ea99856ba65ae0205` |

Neither is committed (`.gitignore`). Download them from the publication page
into this folder to rebuild. The flat file was republished in July 2026 because
some values had been shown as 0 instead of blank; use the revised one.

## What is in factors.csv

Eight Scope 1 fuels, gross CV basis (the EPA factors BROC ships are on the same
basis; DESNZ notes most energy billing is gross CV):

| DESNZ fuel | BROC key | Why |
|---|---|---|
| Natural gas | `natural_gas` | DESNZ: "any organisation that reports emissions from natural gas use should use the 'natural gas' factor" (not the 100% mineral blend). |
| LPG | `lpg` | Same fuel. |
| Propane | `propane` | Same fuel. |
| Burning oil | `kerosene` | Burning oil is the UK name for kerosene heating fuel. |
| Gas oil | `fuel_oil_no2` | Gas oil is a middle distillate, the same class as US No. 2 fuel oil. |
| Fuel oil | `fuel_oil_no6` | Residual fuel oil, the same class as US No. 6. |
| Diesel (average biofuel blend) | `diesel` | DESNZ: organisations "purchasing forecourt fuel should use 'diesel (average biofuel blend)'". |
| Petrol (average biofuel blend) | `gasoline` | Same reasoning as diesel. |

Every row was compared with the same fuel in the full-set workbook's Fuels
sheet: 8 of 8 match after the kWh → MMBtu conversion. `tests/defra-pack.test.ts`
also checks each row loads through the importer against a fresh install and
sits within 15% of the EPA factor for the same fuel.

## Left out on purpose

- **Coal.** DESNZ classifies coal by use (industrial, domestic, electricity
  generation); BROC's keys are by rank (anthracite, bituminous, sub-bituminous,
  lignite). There is no defensible one-to-one mapping.
- **Wood and other biomass.** DESNZ publishes these per kWh without saying
  gross or net in the unit, and BROC's `wood_biomass` carries a separate
  biogenic CO2 figure that a custom factor cannot.
- **No. 4 fuel oil** and **other combustion.** No DESNZ equivalent.
- **The biofuel share of blended diesel and petrol.** DESNZ asks that the
  "outside of scopes" CO2 from the bio portion be reported separately. That
  figure is on the full set's *Outside of scopes* sheet and is not in this pack.

## Scope 3: scope3-factors.csv

643 rows for BROC's Scope 3 library (Scope 3 → Import factors), copied
exactly from the flat file (15 significant digits, no conversion):

| BROC category | What | Unit | Method | Rows |
|---|---|---|---|---|
| 6 Business travel | Flights by haul and class, with and without RF | passenger-km | distance_based | 28 |
| 6 | Rail, bus, coach, taxi, ferry | passenger-km | distance_based | 13 |
| 6 | Cars and other vehicles, per vehicle | km | distance_based | 80 |
| 6 | Hotel stays by country | nights | average_data | 39 |
| 7 Employee commuting | Rail, bus, coach, taxi; cars per vehicle | passenger-km, km | distance_based | 90 |
| 4 Upstream and 9 Downstream transport | Vans, HGVs (by laden), rail, cargo ship, tanker, air freight | tonne-km | distance_based | 127 each |
| 5 Waste | By material and disposal route | tonnes | waste_type_specific | 139 |

- **Keys** join DESNZ's Level 2–4 and column text, e.g. `Flights · Long-haul,
  to/from UK · Economy class · With RF`; per-vehicle rows end
  `(per vehicle-km)` so a taxi per passenger-km and per vehicle-km stay
  distinct. Search for them by any word in the Scope 3 form.
- **Blank cells are skipped, never read as zero.** DESNZ leaves a cell blank
  where it publishes no factor (some hotel countries, vehicle types, waste
  routes): 285 such cells.
- **Radiative forcing:** each flight comes with and without RF. Choose one
  basis and state it in your basis of preparation.
- **Not included:** well-to-tank factors, which DESNZ publishes separately
  (the WTT tables), and material-use factors. Add them yourself if your
  boundary needs them.
- **Checked:** all 643 rows were compared with a separate read of the flat
  file (0 differences), and a 12-row sample across every table (air, land,
  hotel, freight, waste) was compared with the full-set workbook (all equal).
  `tests/defra-pack.test.ts` loads the file through the Scope 3 importer and
  checks every unit is one BROC's calculator can match an activity to.

## Grid electricity and heat

BROC keys these by site, so they are not in the committed file. Build them for
your UK sites, using the site names exactly as BROC has them:

```bash
./build.py build defra-2026/mapping.json --sites "London HQ,Leeds Plant"
./verify.py defra-2026/factors.csv
```

That adds, per site, *UK electricity → Electricity generated* (location-based,
kg CO2e/kWh, excluding T&D losses) as `scope2_location`, and *Heat and steam →
District heat and steam* as `scope2_heat`. Prefer your heat supplier's own
factor where you have one.

## Before you load it

**Scope 1 custom factors apply to the whole organization, not per site.**
Loading this pack replaces the EPA factor for these eight fuels at every site,
including any outside the UK. If you report US and UK sites in one
organization, decide which set you report on before loading.

The rows run from 2026-01-01 with no end date. When the 2027 factors are
published, build that pack and import it with a 2027 start date; the later
window takes over from then, and 2026 activity keeps the 2026 factor.

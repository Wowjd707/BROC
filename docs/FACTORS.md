# Emission factors — what can ship, and how

BROC ships almost no emission factors, and that is a licensing decision rather
than an unfinished feature. This document says which public sources can be
bundled with Apache-2.0 software, which cannot, and how to load the rest.

**Verified 2026-09-13.** Licence terms change. Re-check before adding a source,
and record the date you checked.

---

## What can be bundled

| Source | Licence | Bundle? | Condition |
| --- | --- | --- | --- |
| **EPA GHG Emission Factors Hub** | US Government work, public domain | ✅ Yes | Cite version and publication year |
| **eGRID** (US EPA) | US Government work, public domain | ✅ Yes | Cite the eGRID year — subregion factors move annually |
| **DEFRA / UK BEIS conversion factors** | [Open Government Licence v3.0](https://www.gov.uk/government/collections/government-conversion-factors-for-company-reporting) | ✅ Yes | Attribution required; state if modified |
| **Supply Chain GHG Emission Factors v1.4.0** (Cornerstone, USEEIO) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | ✅ Yes | Attribution and a note of changes; commercial use allowed (unlike GREET's CC BY-**NC**) |
| **IPCC AR6 GWP values** | Cite-and-use | ✅ Yes | Already seeded |
| **GREET** (Argonne) | **CC BY-NC 4.0**, modified | ❌ **No** | See below |
| **IEA** emission factors | Commercial licence | ❌ No | Not redistributable |
| **ecoinvent** | Commercial licence | ❌ No | Each organization loads its own |

### The GREET trap

This is the one worth reading twice, because it looks bundleable and is not.

GREET is US-government-funded and free to download, which makes it feel like
public domain. It is not. Argonne distributes it under **Creative Commons
Attribution-NonCommercial 4.0**, with additional terms: redistribution is
permitted for **non-commercial** use only, commercial use requires written
approval from Argonne, and source modification is prohibited
([terms](https://greet.anl.gov/copyright)).

Apache-2.0 grants every recipient the right to use the work commercially.
Shipping GREET-derived factors inside an Apache-2.0 repository would mean
granting a right we do not hold, and every downstream company using BROC
commercially — which is most of them — would be in breach without knowing it.

**So GREET factors do not go in this repository.** A user who has accepted
Argonne's terms can load them into their own deployment through the importer,
which is exactly where that decision belongs.

The general rule: **a NonCommercial licence is incompatible with this project.**
Free to download is not the same as free to redistribute. Check the licence,
not the price.

### DEFRA can be bundled

Unlike IEA, DEFRA is not blocked on licensing. OGL v3.0 explicitly permits copying,
publishing, distributing and adapting the data, including commercially, with
attribution. DEFRA is the single largest bundleable win available — roughly
four thousand factors covering fuels, transport, materials, water and waste.

Attribution goes in `NOTICE` and in the pack's own README:

> Contains public sector information licensed under the Open Government
> Licence v3.0. UK Government GHG Conversion Factors for Company Reporting,
> \<year\>, Department for Energy Security and Net Zero.

**Shipped in `factor-packs/`** (each pack's `ATTRIBUTION.md` says what maps
where, what was left out and why, and how the numbers were checked):

- `defra-2026/factors.csv`: the 2026 UK Scope 1 fuels (eight, mapped to BROC's
  fuel keys), plus a mapping that adds UK grid electricity and district heat
  for the sites you name. Scope 1 custom factors apply organization-wide, so
  read its "Before you load it" section first if you also report non-UK sites.
- `defra-2026/scope3-factors.csv`: 643 UK Scope 3 factors (business travel,
  hotel stays, commuting, freight and waste), copied exactly.
- `useeio-sef-1.4.0/scope3-factors.csv`: US spend-based supply-chain factors
  (Cornerstone/USEEIO v1.4.0, CC BY 4.0) for Categories 1 and 2. They are per
  2024 US dollar; see its `ATTRIBUTION.md` for the price-year rule.

---

## What the reference tables hold

Migration 003 seeds a small set of reference factors so a fresh install can
calculate anything at all. In October 2026 they were checked line by line
against their cited sources and most did not match; **migration 038 corrects
them**, with the source and the arithmetic in its comments:

| Table | Source after 038 | What was wrong before |
| --- | --- | --- |
| `scope1_emission_factors` | **Since 064:** EPA GHG Emission Factors Hub 2025, Table 1: CO₂ + CH₄ × 27.0 + N₂O × 273 (IPCC AR6; non-fossil CH₄ for combustion, per the GHG Protocol GWP table), unrounded, generated from EPA's spreadsheet | Before 038: CO₂-only and CO₂e rows mixed under one column; LPG 6% high; "other combustion" unsourced; wood charged its biogenic CO₂ in Scope 1. 038 to 064: combustion CH₄ at the fossil GWP (29.8), rounded to two decimals |
| `scope2_emission_factors`, electricity | **Since 064:** eGRID2023 summary tables, Table 1, rev. 2, total output CO₂e lb/MWh × 0.45359237 / 1000, six decimals, generated from EPA's spreadsheet. eGRID's CO₂e uses AR5 GWPs and is used as published (about 0.01% from AR6) | Before 038: subregion rates off by −64% to +36%. 038 to 064: four decimals, with AKGD and SRMW mis-rounded |
| `scope2_emission_factors`, residual_mix | AIB European Residual Mixes 2023 (direct CO₂) | No value matched; Norway carried its generation mix |
| — | US national residual mix **removed** | No source: Green-e publishes residual mixes by eGRID subregion only |
| `refrigerant_factors` | IPCC AR6; blends mass-weighted from AR6 component values (ASHRAE 34 compositions) | Blends carried AR4 values under an AR6 label |

The Scope 1 fuel factors and the eGRID rates are now **generated**, not typed
in: `factor-packs/reference/build_reference.py` reads EPA's own spreadsheets
and writes migration 064 and `reference-factors.json`. Its
`ATTRIBUTION.md` records the files' hashes and how they were checked.
Generating them found two grid rates 038 had rounded wrongly.
`docs/WORKED_EXAMPLE.md` takes a small inventory from these publications to
BROC's totals, by hand, and the same inventory through BROC agrees to the
gram. The AIB residual mixes and the refrigerant GWPs are still the 038
values (blends recomputed from their components by 063), checked by hand
against their publications.

**Licence check outstanding: AIB.** The residual mixes have shipped since 003,
but the AIB's terms for redistributing its residual-mix figures are not yet
recorded in the table at the top of this document. Confirm them, or delete the
`residual_mix` rows and load them per site as custom factors, before
distributing a build commercially.

### Existing entries are not recalculated on their own

Every entry stores the factor it was calculated with, and no migration
rewrites them: silently changing last year's numbers breaks the audit trail.
To apply a corrected factor, a site's newly set grid, or a new custom factor,
use **Data → Emission factors → Recalculate entries at current factors**
(`POST /api/entries/emission/recalculate`, `lib/recalc-core.ts`):

- **Preview** prices every Scope 1 and 2 entry in the range again, through
  the same path that created it, and shows what would move: per scope,
  before and after, and entry by entry. It writes nothing.
- **Apply** writes each moved entry as a correction carrying the reason you
  give. The entry keeps its id and evidence, `corrected_at`, `corrected_by`
  and `correction_reason` are set, and the audit log holds the row before and
  after. A closed reporting year refuses the change in the database, as it
  refuses any edit, and the preview lists those entries as not written.

One run covers up to three years and 1,000 entries. (Before December 2026
the advice here was "re-save the entry", which did not work: a correction
that changes no input is refused as changing nothing.)

The rows still carrying a pre-038 factor, for reference:

```sql
SELECT id, entry_date, source_type, emission_factor_used, emission_factor_source
FROM emission_entries
WHERE deleted_at IS NULL AND created_at < (
  SELECT applied_at FROM schema_migrations WHERE version = '038_reference_factor_corrections'
);
```

### Which grid a US site is priced on

Location-based Scope 2 for a US site uses, in order:

1. **The eGRID subregion the site names** (Settings → Sites, or the
   *eGRID Subregion* column of the site import). The database accepts only a
   subregion the factor table holds (migration 063).
2. **Its ZIP code in the factor table.** The table holds only the 14 ZIPs 003
   seeded, so this rarely matches.
3. **The US national average**, recorded on the entry as
   `(US national average)`.

Subregion rates run from about half the national average (CAMX, NYUP) to
about double (HIOA, PRMS), so a site on the national average can be wrong by
20% or more. Data review raises *Priced at the US average grid* for every
site with such entries in the year under review, with links to set the grid
and to recalculate. EPA's [Power Profiler](https://www.epa.gov/egrid/power-profiler)
finds the subregion for a ZIP; where a ZIP spans two subregions, it asks for
the utility.

Rows saved before 039 have `scope2_market_basis = 'legacy'`. A legacy
market-based row without a supplier factor used a hard-coded 0.455 kg/kWh "US
residual mix" that has no source (`emission_factor_source =
'M-RETS_Greene_2023'`); recalculate those first. Reports state the legacy share in
the basis of preparation.

### Biomass and custom factors

The biogenic CO₂ of burning wood (EPA: 93.80 kg/MMBtu) is reported outside the
scopes and always comes from the reference table, because it is a property of
the fuel. A custom `scope1` factor for `wood_biomass` must therefore carry CH₄
and N₂O only; one that includes the biogenic CO₂ counts it in Scope 1 too.

### Scope 2: the market-based hierarchy

Every Scope 2 row stores both figures. The market-based one comes from, in
order: the contractual factor entered with the row (supplier, PPA, or 0 for
certificates retired on your behalf); a **Scope 2 residual mix (site)** custom
factor; the residual mix for the site's country in the reference table; and,
where none exists, the grid average — recorded on the row and disclosed in the
report, as the GHG Protocol Scope 2 Guidance requires. US sites have no
residual mix by default: load the Green-e residual mix for each site's eGRID
subregion as a `scope2_residual` custom factor.

A site outside the US needs a **Scope 2 grid (site)** custom factor for its
location-based figure; there is no built-in fallback, and an entry is refused
with a message saying what to add. Purchased heat and steam need a **Scope 2
heat/steam (site)** factor from the supplier.

---

## Factor packs

Bundled factors ship as **CSV packs**, not as seed migrations. Three reasons,
in order of importance:

1. **Licensing stays visible.** A pack carries its own attribution file next to
   its data. A migration buries the provenance in SQL nobody reads.
2. **Factor years are data, not schema.** DEFRA 2027 should be a new CSV, not a
   new migration. Users upgrading BROC should not get new factors as a side
   effect of a code upgrade — that would silently change last year's numbers.
3. **The importer already exists and validates.** `lib/custom-factor-import-core.ts`
   checks units, resolves keys, enforces effective-date windows, and rejects
   overlapping windows for the same key. Anything loaded through it is
   validated; anything loaded by `INSERT` is not.

```
factor-packs/
  epa-hub-2024/
    ATTRIBUTION.md        source, licence, URL, date retrieved
    factors.csv
  egrid-2023/
    ATTRIBUTION.md
    factors.csv
  defra-2026/
    ATTRIBUTION.md        OGL v3.0 notice
    factors.csv
```

Each `factors.csv` uses the existing import contract, so no new code is needed:

```
factor_category,factor_key,label,co2e_factor,unit,factor_source,data_year,effective_from,effective_to,notes
```

`factor_category` is one of `scope1`, `scope2_location`, `scope2_residual`,
`scope2_heat`, `refrigerant`. The unit is derived from the category and never
read from the file — MMBtu for Scope 1, kWh for the three Scope 2 categories
(kWh thermal for heat), kg for refrigerants — so a pack cannot smuggle in a
mismatched denominator.

**`factor_source` must identify the document, not the organisation.** "DEFRA"
is not a source. "DEFRA 2026 GHG Conversion Factors, Table 1 (fuels)" is,
because an auditor can go and find it.

---

## How to build a pack

Do not transcribe factor values by hand, and do not have a language model do it.
Thousands of numbers read out of a spreadsheet is exactly where a silent wrong
number enters a system whose entire value is defensible numbers. Write a script
that reads the official file and emits the CSV, and keep the script in the pack
directory so anyone can re-run it against next year's release and diff it.

1. Download the official file from the publisher. Record the URL and the date.
2. Write a conversion script — `build.py` or similar — that reads it and emits
   `factors.csv`. Commit the script.
3. Convert units to the category denominator in the script, showing the
   arithmetic. DEFRA publishes per litre, per kg and per kWh; Scope 1 here is
   per MMBtu.
4. Spot-check ten rows by hand against the source document. Not one, and not
   all of them — ten across different tables catches both transcription and
   unit-conversion errors.
5. Set `effective_from` to the start of the year the factors apply to, and
   `effective_to` to `null`. The importer rejects overlapping windows for the
   same key, so loading two years in the wrong order fails loudly.
6. Write `ATTRIBUTION.md` before loading anything.

## Loading a pack

Through the UI at `/data/factors` → import, or by feeding the CSV to the same
import path. The importer reports per-row errors rather than failing the whole
file, so a pack with three bad rows loads the rest and names the three.

After loading, check `/data/factors` shows the expected `factor_source` and
`data_year` on a sample of rows. A factor without visible provenance is a
factor an auditor will discount.

---

## What organisations supply themselves

- **Scope 3 factors.** The demo set is invented and labelled
  `DEMO DATA — not for reporting`. Load a licensed library before reporting
  anything real. This is the single most common way a first inventory goes
  wrong.
- **ecoinvent, IEA, GREET, and any other licensed set.**
- **Supplier-specific factors**, which are better than any published average
  and are what CBAM and Scope 3 Category 1 actually want.
- **Grid factors outside the US and UK**, and residual mixes outside the AIB area.
- **US residual mixes**: Green-e's, per eGRID subregion, loaded per site.
- **Heat and steam factors** from the network supplier.
- **CBAM default values.** None ship (see `lib/cbam-data.ts`): they are set per
  period and, for electricity, per country. The calculator asks for the value
  and its citation.

---

## Keeping packs current

Publishers revise these sets annually. Rebuilding a pack is almost entirely data
work — scripting, unit conversion and checking — rather than application code:
re-run `factor-packs/build.py` against the new publisher file, review the diff,
and load it with a later `effective_from` so historical entries keep the
factors they were calculated with.

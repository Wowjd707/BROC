# Architecture

This document explains how the platform is put together and why, so that a
competent internal team — and the AI assistant they work with — can read it and
own the codebase.

## Guiding principles

1. **Self-hostable, low lock-in.** The whole stack (Next.js + Postgres via
   Supabase) can run on infrastructure the deploying organization controls. Anything
   cloud-specific must be swappable and documented.
2. **Auditability first.** Every reported number traces to its source input,
   emission factor, and calculation. Data lineage is a schema-level concern, not
   a feature — see [`DATA_MODEL.md`](DATA_MODEL.md).
3. **Config over hardcoding.** Emission factors, framework rules, and units are
   data/config-driven where reasonable so deploying organizations can update them without code
   changes.
4. **Readable and ownable.** Clear module boundaries, strong typing, no clever
   magic.

## High-level shape

```
Browser (React 19 Client Components)
      │  supabase-js (anon key, RLS-enforced)
      ▼
Next.js 16 App Router  ──────────────────────────────┐
  • Server Components fetch data (server Supabase)    │
  • Route Handlers (/api/*) for privileged writes     │
  • Middleware refreshes the auth session             │
      │                        │                       │
      │ anon key + user JWT     │ service-role key      │
      ▼                        ▼                       │
Supabase Postgres  ◄── Row Level Security ──┐          │
  • tenant tables scoped by organization_id  │          │
  • reference tables (emission factors)      │          │
  • Edge Functions (Deno) for email  ◄───────┼──────────┘
                                             │
Resend (transactional email) ◄───────────────┘
```

## Rendering model

Pages are **Server Components** that run on the server, authenticate the user,
and fetch the data they need. Interactive UI lives in a sibling
`*Client.tsx` **Client Component** that receives the fetched data as props.

```
app/(dashboard)/goals/
  page.tsx          ← Server Component: auth + data fetch
  GoalsClient.tsx   ← Client Component: forms, charts, interactivity
  loading.tsx       ← Suspense fallback
```

Do not turn a whole page into a Client Component. Keep the server/client split —
it keeps secrets on the server, minimizes the JS shipped to the browser, and
makes data-fetching auditable.

## Supabase clients — three roles

All three live under `lib/supabase/`. Choosing the right one is a security
decision.

| Client | File | Key | Runs as | Use for |
| --- | --- | --- | --- | --- |
| Browser | `client.ts` | anon | the signed-in user (RLS enforced) | Client Component reads/writes |
| Server | `server.ts` → `createServerClient()` | anon + user cookie | the signed-in user (RLS enforced) | Server Component data fetch, `/api` reads |
| Service | `server.ts` → `createServiceClient()` | **service role** | superuser (RLS **bypassed**) | privileged server-only writes, public-survey access |

`server.ts` is marked `server-only`, so importing it into a Client Component is a
build error. **The service-role key must never reach the browser.** Because the
service client bypasses RLS, any route that uses it must do its own
authorization (see `/api/signup`, which verifies the caller before writing).

## Authentication & multi-tenancy

- Supabase Auth handles sign-up/sign-in. `proxy.ts` (the Next.js 16 rename of
  the `middleware` file convention) refreshes the session
  on every request and redirects unauthenticated users to `/login` (public
  routes: `/login`, `/signup`, `/survey/*`, `/invite/*`, `/auth/callback`,
  `/api/signup`, `/api/survey/*`). The two survey prefixes are what make the
  supplier survey work for someone holding a token rather than a session.
- Every application row belongs to an `organization`. **Row Level Security**
  scopes reads/writes to the caller's org via the `auth_org_id()` SQL helper,
  which resolves the current user's active organization — and resolves to
  nothing for a deactivated user (migration 037), which is what makes
  deactivation remove access rather than relabel it. Role checks
  (`admin`/`editor`/`viewer`) use `auth_user_role()`.
- This is the core tenant-isolation mechanism. New tenant tables **must** ship
  with RLS policies in the same migration (see
  [`DATA_MODEL.md`](DATA_MODEL.md) and `supabase/migrations/002_rls_policies.sql`).

## The calculation layer

All numeric business logic is pure functions in `lib/`, kept out of components
so it is unit-testable and auditable:

- `conversions.ts` — normalize raw activity data to base units (electricity →
  kWh, combustion → MMBtu, waste → kg, water → gallons). Nothing is stored
  without both the raw and normalized values.
- `calculations.ts` — the CO₂e engine (`calculateEmissionCO2e`), project savings
  estimators, and SBTi 1.5 °C target pathways.
- `emission-factors.ts` — server-side factor lookups against the reference
  tables (Scope 1 by fuel, Scope 2 by ZIP → eGRID → national for US sites or by
  country elsewhere, residual mix by country, refrigerant GWP). No built-in
  fallback numbers: a missing factor returns null and the entry is refused.
- `water-core.ts` — water withdrawal, discharge and consumption.
- `cbam-data.ts` — the CBAM goods catalogue (no default values) and the CBAM
  calculator.

These are covered by Vitest (`lib/*.test.ts`); run `npm test`.

### Where calculation happens (single authoritative path)

Emission, EHS and Scope 3 entries are created **on the server**. The browser
collects raw activity data and POSTs it to `/api/entries/emission`, `/ehs` or
`/scope3`; the route calls `lib/entries.ts`, which performs the emission-factor
lookup and CO₂e calculation server-side and writes the row.
The app therefore never sends a factor or CO₂e figure — only raw activity data.
The drawer still shows a client-side *preview* for UX, but the stored value
always comes from the server calculation. A correction and a deletion (below)
go through the same path. The database holds the line too (migration 052): a
signed-in user's session cannot insert or update an entry row at all, so
`lib/entries.ts` writes with the service role after checking the user's role,
organization and every reference with their own session. SECURITY.md explains
why that is the one deliberate use of the service role here.

### Bulk import

`/api/entries/import` accepts CSV text; `lib/import.ts` resolves site names to
ids and runs each row through the same `createEmissionEntry` path as manual
entry, so factor lookup, CO₂e calculation, RLS, and audit logging apply
identically. Import is best-effort per row: invalid rows are reported with their
line number and skipped, so a mostly-good file still lands with a precise error
list. CSV parsing (`lib/csv.ts`) and row mapping/validation (`lib/import-core.ts`)
are pure and unit-tested; a downloadable template comes from
`emissionImportTemplate()`.

### Custom emission factors

Org-scoped overrides of the built-in reference factors are entered one at a time
on **Environmental Data Entry → Emission Factors** (`/data/factors`), or loaded in bulk from
CSV (`lib/custom-factor-import.ts`,
pure mapping in `custom-factor-import-core.ts`). The importer derives the unit
from the factor category rather than trusting the file, and refuses any
`factor_key` that does not resolve to a known fuel, refrigerant or site — the two
ways a bulk load can otherwise produce a factor that is silently wrong or
silently never applied. See [`DATA_MODEL.md`](DATA_MODEL.md) for the effective-
dating rules and the uniqueness guarantee behind them.

### Scope 3 factor libraries

The platform deliberately ships **no** Scope 3 factor data. Those sets (EPA
Supply Chain / USEEIO, DEFRA, EPA WARM, ecoinvent) are large, revised annually,
and licensed on differing terms — bundling them would create both a licensing
problem and a staleness problem the deploying organization cannot fix without a code change.

Instead the deploying organization loads the library they are licensed for through
**Scope 3 → Factor library → Import factor library** (`/api/factors/scope3/import`).
Import is **all-or-nothing**: every row is validated first and nothing is written
unless all rows pass, because a half-loaded library silently produces entries
calculated against an incomplete reference. A cited `factor_source` and
`data_year` are mandatory on every row.

To load a set: export it to CSV with the columns in the downloadable template
(`category_number, method, activity_key, label, factor_value, activity_unit,
region, factor_source, data_year, effective_from, effective_to, notes`), set
`factor_source` to the published name and version of the set, and import.
Superseding a year's factors is done by importing the new vintage with a later
`effective_from` — historical entries keep the factor they were calculated with.

### Report assembly

`lib/report-builder.ts` assembles a submission-ready report from the disclosure
data and renders it as a **single self-contained HTML file** — no external
stylesheets, fonts, scripts, or images. That is a deliberate no-lock-in choice:
the file opens in any browser, prints to PDF natively, and can be archived as a
standalone artifact with no dependency on this application still existing. A
Word/PDF binary would mean a heavyweight dependency and a format the deploying organization
cannot diff or grep. (A test asserts the output contains no external references.)

A report for a framework whose requirements are linked to material topics
(CSRD, ESRS E1) also carries a **scope statement**: the assessment that scoped
it, the conclusion per topic, and every disclosure requirement omitted on
materiality grounds, named in full. ESRS 2 IRO-2 requires the undertaking to
state what it concluded is not material, and an omission the reader cannot see
is indistinguishable from a gap — so excluded requirements are listed, never
silently dropped. Report content is assembled from the underlying data rather
than from the on-screen list, so a UI filter can never change what a report
contains. Frameworks with no topic links (TCFD, IFRS S2, GRI, the California
statutes) get no scope statement and say explicitly that nothing was omitted.

Every report includes a generated **basis of preparation** appendix: reporting
boundary and standards applied, every distinct emission-factor source that fed
the figures, the Scope 3 data-quality mix, and a traceability statement. A
report whose numbers cannot be traced to their factors is not assurable, so this
is always generated rather than optional.

Narratives are user-authored, so all interpolated content is HTML-escaped.

### Audit trail

A generic `record_audit()` trigger writes every insert/update/delete on
`emission_entries`, `ehs_entries`, `goals`, and `projects` into `audit_log`,
capturing the acting user (`auth.uid()`), timestamp, and before/after row image.
Because it is a database trigger, it records changes regardless of code path —
even a direct SQL edit by an authenticated role. The log is append-only from the
application (read-only RLS policy, no update/delete), and exportable as CSV from
the Reports page for assurance review.

### Correcting an entry, and closing a reporting year

**Corrections.** Every emission, Scope 3, water, waste, social and governance
entry has a Correct action (`components/entries/CorrectEntryDialog.tsx`). It
changes only the activity data — date, site, quantity, unit, the contractual
factor, data quality and estimation basis, notes (and a Scope 3 entry's
description) — and requires a reason. `PATCH /api/entries/{emission|ehs|scope3}/[id]`
runs `lib/entries.ts`: the same `priceEmission` / `priceEhs` / `priceScope3` that
creation uses, so CO₂e is recalculated (emissions re-resolve the factors for the
date and site; Scope 3 keeps the factor stored on the entry). The row keeps its
id, so its evidence stays attached, and records `corrected_at`, `corrected_by`
and `correction_reason`; `audit_log` holds the row before and after. The dialog
sends only the fields the user changed and shows the entry's history read from
the audit log. What an entry *is* (scope, source, Scope 3 category) is not
correctable: delete it and enter the right one.

**Closing a year.** An admin closes a reporting year from Reports
(`YearCloseCard`). `close_reporting_year()` (migration 051) takes an exclusive
advisory lock on the organization-year, snapshots every entry and business metric
value in it into `reporting_period_events.entries`, and records the close. From
then on triggers on the four tables refuse any insert, update or delete dated in
the year; each takes the shared side of the same lock, so a write racing the
close either lands in the snapshot or is refused. `lib/period-close.ts` then
computes the headline figures with `getInventoryForYear` (the reports' own path)
and records them once with `record_close_figures()`; the year is already locked,
so they match the snapshot. Reopening (`reopen_reporting_year()`) needs a
written reason. `/reports/close/[year]` compares the last close with today:
figures, entries added, removed or changed (`diffSnapshots` in
`lib/period-close-core.ts`) and the year's history. The entry screens show a lock
on entries in a closed year; the database refuses the change regardless.

### Data-quality review

`/data/review` looks for the errors that do not announce themselves. A wrong
number looks wrong; a site that quietly stopped reporting in March just makes
the total look lower, and a "reduction" that is really a reporting gap is a
misstatement nobody catches until assurance.

`lib/anomaly-core.ts` is pure and tested; `lib/anomaly.ts` fetches a 24-month
window (so year-on-year has something to compare against) and runs the analysis
**server-side**, shipping only the findings and the entries they name. The
findings are never stored; what a reviewer decides about one is
(`data_review_decisions`, migration 058, append-only).

Each finding leads somewhere. It lists the entries behind it as they were
entered, links to them on the data entry page with the site, month and rows
highlighted (where they can be corrected), and for a gap or a stopped stream
opens the entry form for the first missing month with the site, source and
date filled in (`lib/review-decisions-core.ts`). An editor can dismiss a
finding with a reason instead; it leaves the list and the counts, stays
listed under *Dismissed findings* with who decided and when, and can be
reopened.

Findings are review prompts, never verdicts. Each carries the numbers behind it
in `basis`, because the reviewer knows whether a 300% jump was a new production
line or a units error and the platform does not. Three choices matter:

- **Median and MAD, not mean and standard deviation.** One bad entry inflates a
  standard deviation enough to push its own z-score under the threshold — the
  masking problem, where the outlier hides behind the bar it raised.
- **`deviationFrom` handles MAD = 0.** MAD is zero whenever half the values are
  identical, which is common (a site metering the same figure monthly, a group
  of like-for-like warehouses). A plain robust z returns nothing there, so the
  extreme member of such a set would be silently passed over. It falls back to
  distance from the common value.
- **Too little history means silence, not a guess.** Below the minimum the
  answer is "not enough history" — the same principle as metrics reporting
  "missing" rather than 0. Likewise a cadence is inferred per stream, so a
  quarterly reporter is not flagged as late in month two.

What could *not* be checked is reported too: cross-site intensity needs a floor
area, and sites lacking one are listed as uncompared rather than passing
silently.

**With the AI layer switched on**, Data Review gains two things, both built so
that no model decides whether data is right:

- **Explain and draft follow-up** on each finding (`/api/ai/review-finding`).
  The request carries only the finding's id; the server rebuilds the finding
  from the caller's data and passes its headline, detail and basis to the
  `explain_review_finding` task. The model writes a plain explanation, things to
  check and a note to the site, and is told it does not know the cause. The
  grounding check runs on all of it. Nothing is saved.
- **Document checks** (`/api/ai/evidence-check`, `lib/evidence-check*.ts`). For
  entries in the review month with a PDF or image attached, the
  `read_evidence_document` task reads the file and reports quantity, unit,
  billing period and account, quoting the text behind each value. **It is not
  told what was entered**, so it has nothing to agree with. `compareEvidence`
  then compares in plain arithmetic: within 1% after unit conversion is a match,
  a factor of 1,000 is a likely unit slip, a billing period with no overlap with
  the entry's month is flagged. Every check is kept in `evidence_checks`,
  append-only, with the entry as it was, the model's reading and the comparison.

### Evidence attachments

Source documents attach to a record through `components/evidence/EvidencePanel.tsx`,
backed by a private Supabase Storage bucket that migration 019 creates — bucket,
limits and policies are all SQL, so a fresh deployment is reproducible from the
migrations alone with nothing to configure by hand.

Files go **browser → Storage directly**, under storage RLS, rather than through
a route handler. Proxying 25 MB scans through the application would burn memory
for nothing and breaks outright on hosts that cap request bodies well below
that. `/api/evidence` records the metadata afterwards and is where the check the
database cannot express is made: that the attachment points at a record which
actually exists in the caller's organization. If that call fails, the client
removes the object it just uploaded rather than leaving an unreferenced orphan.

Reads use a 60-second signed URL. Path building and file-name sanitization are
pure and unit-tested in `lib/evidence-core.ts` — the file name is
attacker-influenced input that becomes part of an object key, so it is treated
as such. See [`DATA_MODEL.md`](DATA_MODEL.md) for the immutability and audit
guarantees.

## Products and regulation data

CBAM, EUDR, PPWR and EPR differ less than they look: each needs a list of
products (with customs codes, where the regulation is scoped by them), the supplier's answers about each one, how long
those answers stay good, and proof. `/products` is that shared foundation.

- **Scope** is data: the organization's cited code prefixes per regulation
  (`compliance_scope_rules`), each in a named code system — HS (6 digits), the
  EU's CN, or the US HTS. A product is in scope when its code in that system
  starts with one; because the first six digits are shared by all three, a
  prefix of six digits or fewer matches whichever code the product has
  (`matchingRules` in `lib/compliance-core.ts`). The product drawer shows which
  rule matched, with its citation. Nothing is inferred and nothing ships from
  memory.
- **Fields** are code: `lib/compliance-catalog.ts` defines each regulation's
  fields with type, unit and validity. The product drawer, the template, the
  importer and the question builder all read the same catalogue.
- **Values** arrive four ways — supplier survey, import, by hand, (later) a
  read document — and every one is a new row in `product_compliance_values`
  with its source and validity. Status per field is computed, never stored:
  missing, current, expiring within 30 days, expired.
- **Collecting from suppliers:** "Ask supplier" on the Products page creates an
  invitation on an active survey, links it to the chosen products
  (`supplier_survey_invitation_products`) and emails it through the normal
  sender. On submission, answers to questions mapped to a field
  (`supplier_survey_questions.maps_to`, or `BUILT_IN_QUESTION_MAP` for the CBAM
  and EUDR sets) are written onto every linked product. The raw answers stay in
  the survey response either way.

What each regulation then produces from this (CBAM threshold tracking and the
annual declaration, the EUDR filing pack, packaging tonnage by country, the
PFAS inventory) builds on these tables; each has a section below.

## Regulations inside Products and Parts

Product regulations are worked **part first**. Open a part and its panel has an
Overview tab plus one tab per regulation that covers it; each tab holds that
regulation's work for the part (EUDR shipments, plots and risk; CBAM imports;
PPWR packaging and placements) above the supplier data it needs. A part is in
EUDR or CBAM when a cited scope rule matches its code, and in PPWR when it has
packaging recorded, whatever its code ("Track packaging" on the Overview
starts that). Every part also has a **PFAS** tab, last, because PFAS rules
reach any article. A shipment, assessment or import opened from
a tab replaces the panel's content with a link back to the part, so the user
never leaves the part to do the work.

Work that spans parts lives on a dashboard per regulation, reached from the
figure cards at the top of Products and Parts and from each tab:
`/products/eudr` (statements to file, all plots and assessments) and
`/products/cbam` (the threshold, imports across parts, the annual
declaration), `/products/ppwr` (tonnes and reports by country, registrations,
all packaging) and `/products/pfas` (declarations, the rules each part
touches, the substance inventory). `/eudr` redirects to `/products/eudr`. The
dashboards and the parts list read the same records through
`app/(dashboard)/products/load.ts`. A regulation without a dashboard gets a
card that filters the list. None of this is a sidebar entry.

## EUDR due diligence

`/products/eudr` builds on the product foundation for Regulation (EU) 2023/1115.
Three records:

- **Plots** (`eudr_plots`) — pasted as GeoJSON or "latitude, longitude" lines,
  or imported from suppliers' `eudr.geolocation` answers. `lib/eudr-core.ts`
  validates every geometry against what TRACES accepts (RFC 7946, WGS 84,
  longitude first; points and polygons only; closed rings, no holes, no
  self-crossing) and computes the area, so a point over 4 ha is flagged as
  needing a polygon (Art. 2(28)).
- **Risk assessments** (`eudr_risk_assessments`) — per country and commodity,
  optionally per supplier: the country's classification with its cited basis,
  a finding against each Art. 10(2) criterion, a conclusion, and mitigation
  (Art. 11) where the risk is not negligible.
- **Shipments** (`eudr_shipments`) — the facts a due diligence statement
  carries (Annex II). `shipmentIssues` lists what blocks filing; it is
  computed on read and never stored. When nothing blocks, the drawer downloads
  the GeoJSON (`buildGeoJson`) and the statement fields (`statementFields`).
  Filing happens in TRACES; recording the reference number it returns sets the
  shipment to `filed`, and a trigger then freezes what was declared.

BROC does not submit to TRACES and does not decide that a risk is negligible.
Both stay with the operator, deliberately.

## CBAM imports and declaration

`/products/cbam` covers the definitive regime (Regulation (EU) 2023/956 as
amended by Regulation (EU) 2025/2083). Each import (`cbam_imports`) is recorded
from a part's CBAM tab, starting from the part's codes and the supplier's
latest `cbam.*` answers, which the user confirms with a source.
`lib/cbam-core.ts` then works out, per calendar year:

- the net mass counting towards the 50-tonne threshold (Art. 2a, Annex VII;
  electricity and hydrogen are outside it and always carry obligations);
- each import's embedded emissions, direct only for iron and steel,
  aluminium and hydrogen (Annex II), and unknown rather than zero when a
  needed figure is missing;
- the declaration lines per CN code (Art. 6(2)(a)–(b)), the certificates after
  the deductions the declarant records (c), the verification reports (d), and
  a cost estimate priced per quarter for 2026 (Implementing Regulation (EU)
  2025/2548). The declaration is due 30 September of the following year.

BROC supplies no emission value and computes neither deduction; the
declaration is submitted in the CBAM registry, and recording its reference
locks the year's imports. The older `/suppliers/cbam` page stays as a what-if
estimator.

## PPWR packaging and EPR

`/products/ppwr` covers Regulation (EU) 2025/40 and, with the same tables,
US state packaging EPR. From a part's PPWR tab the user records its packaging
(`packaging_components`: material, function, weight, units per piece, reusable,
food contact, recycled content, and evidence for the substance limits) and how
many units were made available where (`packaging_placements`, per country or
US state and year). `lib/ppwr-core.ts` then works out, per jurisdiction and
year:

- tonnes by the seven Annex IX Part B materials and by function (sales,
  grouped, transport), reusable against single-use, and the parts placed with
  no packaging recorded;
- for EU Member States, the 10-tonne small-producer flag and the 1 June due
  date for the previous year (Art. 44);
- what blocks the report: an EU country with no registration (Art. 44(2)), a
  part with no packaging; and per component, food-contact packaging with no
  PFAS evidence (Art. 5(5)) as a block, and missing heavy-metal evidence
  (Art. 5(4)), declaration of conformity (Art. 39) or recycled content for
  plastic (Art. 7) as warnings.

The report pack is a CSV per country and year. BROC states EU rules only for
EU Member States; a scheme's own rules elsewhere are the user's. Submission
happens on each register; recording it (admin) locks that country-year's
placements. Tonnes are computed from the **current** component specs, so a
spec change alters periods not yet reported.

## PFAS declarations

`/products/pfas` holds one declaration per part (`pfas_declarations`):
contains intentionally added PFAS, none, or unknown, and for anything but
unknown the basis, evidence and date. A part that contains PFAS lists its
substances (`pfas_substances`) with CAS number, function, component and
amount. Which rules a part touches is computed by `regimesFor` in
`lib/pfas-core.ts` from the declaration's markets and the part's country of
origin: Minnesota (Minn. Stat. § 116.943), Maine (38 M.R.S. § 1614) and US
federal TSCA 8(a)(7) reporting for imported articles. Each regime is code,
with its sources and the date it was last verified, because these laws change
often; each carries its regulatory tracker code (024, 049), so the tracker's
source watch flags a change to the law behind it. EU food-contact packaging limits are handled with packaging (PPWR
Art. 5(5)).

Unknown is never shown as PFAS-free, and a declaration older than 24 months is
flagged for renewal. The dashboard downloads a substance inventory CSV. These
are flags for the user to check, not a legal determination.

## Supplier surveys (public, unauthenticated flow)

Suppliers are external and have no account. The flow:

1. An internal user creates a survey (question set chosen from
   `lib/regulations/`) and invites a supplier. An invitation row gets a random
   `token`.
2. The app emails a tokenized link via Resend (`app/api/survey-email` →
   `lib/survey-email.ts`), after checking the caller is an admin or editor of
   the organization that owns the survey. If the survey has automatic
   reminders, a daily job (`/api/cron/survey-reminders`, scheduled by
   `vercel.json` or any scheduler, authenticated with `CRON_SECRET`) emails
   suppliers who have not submitted, using the same sender and the rule in
   `lib/survey-reminder-core.ts`.
3. The supplier opens `/survey/[token]` — a public page that reads the
   invitation **with the service client** (bypassing RLS, since the supplier is
   unauthenticated) and renders the question set.
4. Answers are saved/submitted through `/api/survey/save` and
   `/api/survey/submit`, again via the service client, keyed by the token.

Because unauthenticated access goes exclusively through the service role, there
are **no** permissive "anyone can read invitations" RLS policies — those were
removed in migration 006. The token is the capability.

## The optional AI layer

Fully optional and off by default. `AI_PROVIDER` unset means `getAiProvider()`
returns null, every affordance disappears, and nothing else changes — no core
feature has a code path through it.

Every request a person makes takes one from the organization's daily allowance
before the provider is called (`lib/ai/usage.ts`, `claim_ai_call()` in
migration 062): `AI_DAILY_LIMIT`, 500 by default, counted per UTC day where no
session can reset it. Past it, the route answers 429 and says why.

**Provider-agnostic by a deliberately small interface** (`lib/ai/types.ts`):
system prompt, messages, token ceiling, optional PDF or image attachments, text
back. Adapters exist for Anthropic
Messages and OpenAI Chat Completions, the latter also covering Ollama, vLLM,
LM Studio, Azure and OpenRouter — so an organization who will not send sustainability
data to a third party points `AI_BASE_URL` at their own hardware and uses the
identical path. Raw `fetch`, no SDKs: each API is one JSON POST, and two vendor
SDKs would be supply-chain surface for no capability.

Two omissions in that interface are load-bearing:

- **No sampling parameters.** `temperature`/`top_p`/`top_k` are rejected with a
  400 by current Claude models while every OpenAI-shaped API accepts them. An
  interface carrying `temperature` would work against one provider and hard-fail
  against the other — precisely the divergence this layer exists to prevent.
- **No free-text prompt endpoint.** Callers name a task from a fixed catalogue
  (`lib/ai/tasks.ts`) and pass typed input; system prompts are constants. An
  endpoint forwarding arbitrary prompts on the deployment's key is a different
  product with a different risk profile.

**The model is never asked to recall a number.** The platform computes the
figures, passes them in, and asks for prose about them. And because a prompt is
not a guarantee, `lib/ai/grounding.ts` independently checks every draft: figures
in the output that do not appear in the supplied data are surfaced for review.
That check is honest about its limits — it cannot distinguish an invented figure
from a correctly derived one, so it says "verify", never "wrong".

Output is always a draft in an editor the user must review and save through the
normal path. The model cannot write to a reported figure.

The task catalogue today: `draft_disclosure_narrative`,
`summarise_regulatory_change`, `explain_review_finding` and
`read_evidence_document` (see Data-quality review above for the last two).
Reading a document needs a model that accepts PDFs and images; Anthropic's and
OpenAI's current models do, and a local runtime that does not returns its own
error, shown to the user as-is.

## Two kinds of output

The distinction matters when reading the code, because the two are produced by
different paths:

| | **Data exports** | **Framework reports** |
| --- | --- | --- |
| Where | Reports page (`ReportsClient.tsx`) | Disclosures → `lib/report-builder.ts` |
| Format | CSV | Single self-contained HTML |
| Generated | Client-side from RLS-scoped queries | Server-side from disclosure data |
| Covers | GHG inventory, Scope 3 inventory, EHS performance, supplier responses, audit trail | TCFD, IFRS S2, ESRS E1, GRI 305, CSRD (full ESRS set), CA SB 253, CA SB 261 |

Both apply the same reporting scope as the screen that launched them — a CSV
that quietly contained every site would be worse than no export.

See [Report assembly](#report-assembly) above for how the HTML reports are built
and why they are self-contained, and [The optional AI layer](#the-optional-ai-layer)
for the AI interface constraints.

## Conventions that keep it ownable

- **Migrations are the source of truth for the schema.** Every change is a new
  numbered file in `supabase/migrations/`; never edit an applied migration.
  Regenerate `lib/supabase/types.ts` after each change.
- **Postgres is `snake_case`; TypeScript is `camelCase`.**
- **Strict typing**, no `any` escapes without justification.
- **Documentation is part of the code** — update these docs and per-module notes
  as modules are added or changed.
- **Every screen works at phone width (390 px).** The shared pieces already do:
  dialogs keep a margin and scroll, drawers use the visible screen height and
  wrap their footer buttons, and tab lists scroll sideways. On a page:
  - pad the page `p-4 sm:p-6 lg:p-8`, and let a header row wrap or stack;
  - stack a form of three or more columns below `sm`
    (`grid-cols-1 sm:grid-cols-3`) and move its `col-span-*` to `sm:col-span-*`,
    or a spanning cell creates a phantom column on a phone;
  - in a list table, keep the one or two columns people scan by, give the rest
    `hidden md:table-cell`, and repeat them as one `md:hidden` line under the
    name; any table wider than that sits in an `overflow-x-auto` box.

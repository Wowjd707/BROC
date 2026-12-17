# BROC

**ESG software your team owns instead of rents.** Carbon accounting, supplier
surveys, targets and framework disclosures in one system you run yourself —
so the budget goes to reduction projects, not platform subscriptions.

Free and open source (Apache-2.0). No licence fee, no per-seat pricing, no
vendor holding your data.

**Up and running in about 20 minutes:** create a free Supabase project, paste
[`supabase/install.sql`](supabase/install.sql) into its SQL editor, then deploy
the app with the button below and give it your Supabase keys.
[`docs/INSTALL.md`](docs/INSTALL.md) walks through each step.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FWowjd707%2FBROC&env=NEXT_PUBLIC_SUPABASE_URL,NEXT_PUBLIC_SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY&envDescription=Your%20Supabase%20project%27s%20URL%2C%20anon%20key%20and%20service_role%20key%3A%20Project%20settings%2C%20API.&envLink=https%3A%2F%2Fgithub.com%2FWowjd707%2FBROC%2Fblob%2Fmain%2Fdocs%2FINSTALL.md%23step-3--configure-and-run-the-application)

![The BROC dashboard: upcoming regulatory deadlines, then Scope 1 + 2, Scope 1 by source category, Scope 2 location- and market-based, and Scope 3](docs/screenshots/dashboard.png)

## Who it's for

Sustainability teams that:

- report **Scope 1, 2 and 3** and have outgrown spreadsheets, but don't want
  an enterprise platform contract to get out of them;
- face **CSRD / ESRS, IFRS S2, TCFD, GRI, CBAM, EUDR, PPWR, PFAS or California SB 253/261**
  and need one set of data to answer all of them;
- need every reported number to **trace back to its source, factor and
  calculation**, because an assurance provider is going to ask;
- have someone who can run a web app — an analyst, an IT partner, or an AI
  coding assistant working from the instructions in this repository.

It is **not** a managed service. Nobody runs it for you, and there is no
vendor support line. If that is what you need, a commercial platform is the
better fit.

## A starting point, not a finished product

Think of BROC as a house with the framing, plumbing and wiring in, and the
walls left open. The parts every sustainability team needs and nobody should
rebuild — the data model, the calculation engine, the audit trail, the
disclosure mapping — are done and tested. The layout is yours: your sites,
your fuels and waste streams, your factor sets, your internal systems, your
reporting rhythm. Move the rooms around to fit how your organization actually
works.

What that means in practice:

- **The numbers are the part held to the highest standard.** The shipped
  reference factors (EPA, eGRID, AIB, IPCC AR6) were checked line by line
  against their publications, and the calculation engine was independently
  reviewed against the GHG Protocol, ESRS, GRI and SBTi rules. Where a
  methodology choice is still open, it is written down rather than hidden
  ([`docs/DECISIONS.md`](docs/DECISIONS.md), Known limitations).
- **No figure is invented to fill a gap.** No CBAM default value or carbon
  price ships with it, and no Scope 3 factor is loaded until you load one; a
  missing factor stops an entry with a message saying what to add, rather than
  a plausible guess. Two public Scope 3 libraries come ready to load if you
  want them (the UK government's and the US EPA's, below), each generated from
  the publisher's own file and checked against it row by row.
- **Your factor sets, your licences.** You load the factor libraries you are
  licensed to use; [`docs/FACTORS.md`](docs/FACTORS.md) says which public ones
  can be bundled and how.

## What it replaces

| Today you might use | BROC gives you |
| --- | --- |
| A carbon accounting platform | Scope 1, 2 and 3 with cited emission factors and full lineage on every figure |
| A supplier survey tool | Tokenized supplier surveys — CBAM, EUDR, PFAS, carbon, or your own questions — with no supplier login |
| Target and project spreadsheets | Goals with SBTi pathways, and a reduction-project pipeline with savings estimates |
| Disclosures assembled by hand | Framework reports built from the same data, with every omission named |
| Evidence scattered across shared drives | Supporting documents attached to every reported figure, plus an append-only audit trail |

## A closer look

**One set of data, every framework.** TCFD, IFRS S2, ESRS, GRI, CSRD and the
California climate laws read from the same inventory. Metrics answer
themselves; narrative is written once.

![Disclosures: framework tabs with coverage, and each requirement's status](docs/screenshots/disclosures.png)

**Every figure carries its evidence.** Activity data is entered once,
calculated with a cited factor, and can have the invoice or meter reading that
backs it attached — so an assurance provider can follow any number back to
its source.

![Environmental data entry: emissions by site and scope, with a supporting-document control on each row](docs/screenshots/data-entry.png)

**Targets measured against the projects that will hit them.** Set absolute,
intensity or SBTi 1.5 °C goals, then see how much of the required reduction
is already achieved and how much your project pipeline covers.

![Goals: current emissions, pipeline reduction, and each target's path showing achieved versus pipeline](docs/screenshots/goals.png)

**CBAM from customs entry to certificates.** Record imports against the part
they are for, and BROC tracks the 50-tonne threshold, embedded emissions, the
annual declaration and the certificates to buy and surrender, citing the
article behind each rule. What is not known yet is shown as missing, never as
zero.

![CBAM: net mass against the threshold, embedded emissions, certificates before the free allocation adjustment, and the year's imports with one missing its emissions](docs/screenshots/cbam.png)

**Regulations with their sources and their age.** Each regime carries its
next milestone, cited sources and the date a person last checked it. Changes
at the sources are queued for review, never applied on their own.

![Regulatory tracker: regimes tracked, binding today, milestones within 90 days and entries to re-verify, then what lands next](docs/screenshots/regulations.png)

<table>
<tr>
<td width="38%" valign="top">
<img src="docs/screenshots/supplier-survey.jpg" alt="A supplier answering a CBAM survey in the browser, without an account">
</td>
<td valign="top">

**Suppliers answer in a browser, with no account.** Send a link; they fill in
a CBAM, EUDR, PFAS or carbon survey and the answers land on their supplier
record, scored for data quality. CBAM declarations feed the built-in
calculator, and supplier figures feed Scope 3 Category 1.

</td>
</tr>
</table>

## What it takes to run

- **A PostgreSQL 15+ database wherever your IT team prefers**, for example
  Supabase, Azure Database for PostgreSQL, AWS RDS or a server you already run,
  and somewhere to run a Node.js 20 app or a container. Sign-in and the data
  API come from Supabase's open-source services, used as a managed service or
  run alongside your own database. [`docs/DEPLOY.md`](docs/DEPLOY.md) lays out
  the routes; none of them is required.
- **Someone comfortable following a technical guide.**
  [`docs/INSTALL.md`](docs/INSTALL.md) walks one example route (Supabase Cloud)
  from an empty database to first login, with a script that checks the result.
  The other routes use the same scripts. Demo data loads
  with one script, and there is a [practice workspace](docs/SANDBOX.md) for
  trying things safely.
- **Optional AI**, bring your own: Claude, OpenAI, or a self-hosted model. Off
  by default, and nothing depends on it.
- **Built to be changed with an AI coding assistant.**
  [`CLAUDE.md`](CLAUDE.md) and [`.claude/skills/`](.claude/skills/) teach an
  assistant the rules — never invent an emission factor, never fold Scope 3
  into the Scope 1+2 total — so your team can adapt it without breaking the
  numbers.

## How it is built to be changed

There is no admin UI for waste streams, metric vocabularies or business
metrics, and that is deliberate: **the codebase is the configuration.** Editing
a TypeScript array is how you add a waste stream, and the change is reviewable,
versioned and visible to your assurance provider. `docs/CUSTOMISING.md` maps
which changes are data and which are code. Fork it and adjust it to your needs;
see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Documentation map

| Document | What it answers |
| --- | --- |
| [`docs/INSTALL.md`](docs/INSTALL.md) | Clean install from an empty database, step by step, and what has been verified. |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Deploying for real — managed Supabase, a single VM, or an existing Postgres. |
| [`docs/CUSTOMISING.md`](docs/CUSTOMISING.md) | Adjusting it to your organization: what is data and what is code, with a worked example. |
| [`docs/YEAR_END.md`](docs/YEAR_END.md) | Finishing a year's figures and closing the reporting year, step by step, with a checklist. |
| [`CLAUDE.md`](CLAUDE.md) | The rulebook for an AI assistant (or a person) changing the code. |
| [`.claude/skills/`](.claude/skills/) | Step-by-step skills that teach an AI assistant how to make common changes safely. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | The **design decisions** that must not be silently reversed, migration status, and environment notes. |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the system fits together and why. |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Schema, tenancy, lineage, migration history. |
| [`docs/FACTORS.md`](docs/FACTORS.md) | Which public emission factor sets you can load, and how to build a factor pack. |
| [`docs/REGULATORY_CONTENT.md`](docs/REGULATORY_CONTENT.md) | Rules for adding and maintaining regulatory tracker content. |
| [`docs/SSO.md`](docs/SSO.md) · [`docs/SANDBOX.md`](docs/SANDBOX.md) | Single sign-on, and the practice workspace. |
| [`docs/EMAIL_TEMPLATES.md`](docs/EMAIL_TEMPLATES.md) | Branded sign-up confirmation, invitation and password-reset emails for Supabase Auth, and the order to set them up in. |
| [`docs/TESTING.md`](docs/TESTING.md) | Manual smoke-test pass, ordered by risk. Run sections 1–3 before trusting a number. |
| [`SECURITY.md`](SECURITY.md) | Threat model, tenancy isolation, hardening, and what BROC does **not** defend against. |

## What works today

**Carbon accounting**

- **Scope 1 & 2** — activity-data entry (fuels, electricity, refrigerants), unit
  normalization, and CO₂e calculation with full lineage (raw input, factor, and
  factor source stored on every entry). Calculation happens **server-side**,
  in one write path (see SECURITY.md for its limits). Both Scope 2 figures on
  every entry per the GHG Protocol Scope 2 Guidance (contract, then residual
  mix, then a disclosed grid average), GHG Protocol Scope 1 source categories
  (stationary, mobile, process, fugitive), and biogenic CO₂ and HCFCs reported
  outside the scopes.
- **Scope 3** — all 15 categories, with an org-scoped factor library that
  **starts empty**: load your own licensed factors via CSV, or either of the two
  public packs in [`factor-packs/`](factor-packs/) — the UK DESNZ 2026 set for
  business travel, hotels, commuting, freight and waste (643 factors) and the US
  EPA Supply Chain factors v1.4 for spend-based purchased and capital goods
  (1,016 industries). Supplier declarations feed Category 1.
- **Emission factors** — cited global reference tables (EPA Hub 2024, eGRID2023,
  AIB 2023 residual mixes, IPCC AR6), checked against their publications, plus
  org-scoped, effective-dated custom overrides, entered singly or bulk-loaded
  from CSV. Each US site names its eGRID subregion, and data review flags any
  site still priced at the national average. When a factor or a site's grid
  changes, recalculate stored entries at current factors: preview what moves,
  then apply it as corrections with a reason.
- **Bringing your history in** — bulk import from BROC's template, or from
  another tool's export as it is: match its columns to BROC's fields (by name,
  or with an AI suggestion if the AI layer is on), with dates, number formats
  and one-column-per-month layouts converted. Every row is reviewed before it
  is written, and every conversion is recorded.
- **Water & waste (EHS)** — entry, normalization, water withdrawal, discharge
  and consumption, diversion rate, recycling streams.
- **Social & governance** — safety (hours worked, recordable and lost-time
  injuries, lost days, near misses), workforce (headcount, hires, separations),
  training hours, and organization-level governance metrics. Rates such as
  TRIR and turnover are derived when shown, never stored.

**Program management**

- **Dashboard & KPIs** — emissions totals, intensities, year-over-year change,
  and a getting-started checklist for a new organization, worked out from what
  it has actually set up.
- **Goals** — absolute, intensity, net-zero, and SBTi 1.5 °C pathways (4.2 % of
  base-year emissions a year, linear; GHG only), across GHG, water and waste.
- **Projects** — reduction initiatives with per-category savings estimators,
  pro-rated by in-service date.
- **Org structure** — business-unit hierarchy, many-to-many site groups, and
  URL-driven scope filtering that applies across every module.
- **Site profile** — water source, wastewater discharge, utilities, headcount,
  operating hours, plus a per-site equipment register with refrigerant charge.

**Disclosure & assurance**

- **Frameworks** — TCFD, IFRS S2, ESRS E1, GRI 305, CSRD (full ESRS standard
  set), CA SB 253 and SB 261, with metric auto-answering and an assembled
  self-contained HTML report.
- **Double materiality** — per ESRS 1 §3, with a matrix, stakeholder divergence,
  and topic → disclosure-requirement gating, so a CSRD report demands only the
  topics assessed as material and names every omission.
- **Data review** (`/data/review`) — silent sites, reporting gaps, MoM/YoY
  variance, robust outliers, cross-site intensity, duplicates. Findings are
  review prompts carrying their numbers, never verdicts. Each one shows its
  entries, links to them for correction, opens the form for a missing month,
  or can be dismissed with a reason that is kept, so it is not triaged again
  next month.
- **Site data requests** (`/data/requests`) — each site gets a data contact
  (in Settings, the site import, or on the page); once a month, send them a
  link to a short form asking for what the site reports (electricity, fuels,
  water, waste, hours worked, injuries, headcount), no account needed. They can
  attach the bill to each figure. Late ones are reminded automatically; review
  what comes back beside last month's figures, and accept it into entries, with
  the bills as their evidence, in one click.
- **Audit trail** — trigger-based append-only log, CSV export, basis-of-preparation
  appendix on every report, and supporting-document attachments (private
  storage, signed reads) on every record that carries a reported figure.
- **Corrections and year close** — correct any entry in place with a reason
  (recalculated, documents kept, history shown); close a reporting year so the
  database refuses any change to it, keeping the entries and figures at close;
  reopen with a reason and see exactly what changed since.

**Supply chain**

- **Suppliers** — registry, tokenized public surveys (CBAM, EUDR, PFAS, general
  carbon, plus bespoke question sets), supplier data-quality scoring, and a
  **CBAM calculator** for embedded emissions from supplier-verified data or a
  cited EU default value (none ship: they are set per period and, for
  electricity, per country).

- **Products and Parts** — the part list every product regulation hangs off,
  imported from an ERP or broker export, with HS, CN and HTS codes. Your own
  cited scope rules on those codes say
  which of CBAM and EUDR apply; supplier answers, imports and manual
  entries fill each regulation's fields, with source, history and expiry.

- **EUDR due diligence** — plots of land with their geolocation (pasted, or
  taken from supplier answers), risk assessments against the Article 10(2)
  criteria, and a record per shipment that shows what its statement still
  lacks. When nothing is missing it produces the TRACES-ready GeoJSON file and
  statement; once the TRACES reference is recorded, the shipment is locked.

- **CBAM imports and annual declaration** — each import of a CBAM good with its
  embedded emissions and their source, the 50-tonne threshold for the year,
  the declaration pack per CN code with the certificates to surrender, and the
  certificates bought, held and surrendered, with the deadlines and, from 2027,
  the quarter-end 50% holding check.

- **PPWR packaging and EPR** — each part's packaging by material and function,
  with the evidence for the substance limits, and the units placed per country
  (or US state). Produces packaging tonnes by material per country and year,
  tracks registrations, flags what blocks a report, and downloads the report
  pack; a submitted country-year is locked.

- **PFAS declarations** — on every part, whether it contains intentionally
  added PFAS, on what evidence, and which substances; the Minnesota, Maine and
  US TSCA rules it touches given where it is sold, each with its sources and
  the date it was verified; and a substance inventory. Unknown is never shown
  as PFAS-free.

  EUDR, CBAM, PPWR and PFAS are all worked from inside each part, with a dashboard per regulation
  for the work that spans parts.

**Optional AI layer**

- Off by default and provider-agnostic — Claude, OpenAI, or any OpenAI-shaped
  endpoint including self-hosted. Fixed task catalogue, no free-text prompt
  endpoint, and drafts are checked for figures absent from the supplied data.
  No core feature has a code path through it.
- Uses: disclosure narrative drafts, regulatory-source change summaries, plain
  explanations and follow-up notes for Data Review findings, and **document
  checks** — the model reads the bill attached to an entry (without being told
  what was entered) and the platform compares the two, keeping a record of every
  check for assurance.

**Outputs** — CSV exports (GHG inventory, Scope 3, EHS, supplier responses,
audit trail) and self-contained HTML framework reports.

## Stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript** (strict)
- **Tailwind v4** · shadcn-style UI on Radix primitives · `recharts`
- **Supabase** (Postgres + Auth + Row Level Security + Storage) — self-hostable
- **Resend** for transactional email

## Getting started

This section covers running BROC locally for development. **To deploy it for
real — managed, on one VM, or against a Postgres you already run — see
[`docs/DEPLOY.md`](docs/DEPLOY.md).**

### Prerequisites

- Node.js 20.9 or newer
- A Supabase project (hosted or self-hosted). The Supabase CLI is optional: the
  schema goes in with one paste (step 3), and the CLI is only needed to
  regenerate types after you change the schema.

### 1. Install

```bash
npm install
```

### 2. Configure environment

Copy the example and fill in your Supabase project values:

```bash
cp .env.example .env.local
```

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key (browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-role key — **server only**, never exposed to the client |
| `NEXT_PUBLIC_APP_URL` | Base URL used in invitation links (optional; falls back to the request's own address) |
| `ALLOW_PUBLIC_SIGNUP` | `false` by default: the first sign-up creates the organization, then `/signup` closes and colleagues join by invitation |
| `RESEND_API_KEY` | Optional. Sends supplier-survey invitations, site data requests and their reminders through [Resend](https://resend.com). Without it, copy each link and send it yourself |
| `RESEND_FROM_EMAIL` | The address those emails come from, on a domain verified in Resend, e.g. `no-reply@yourdomain.com` |
| `APP_URL` | Optional. The address suppliers and site contacts open their links at, if different from `NEXT_PUBLIC_APP_URL` |
| `CRON_SECRET` | Optional. Turns on automatic reminders for supplier surveys and site data requests: the daily job at `/api/cron/survey-reminders` only runs when called with this secret |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | Optional. Turn on the AI assistance (off by default); see `.env.example` |
| `AI_DAILY_LIMIT` | Optional. Most AI requests one organization may make per day; 500 by default, `0` for no cap |

### 3. Apply the database schema

On a new, empty Supabase project, the quickest way is one paste: open the SQL
editor, paste the whole of `supabase/install.sql`, and run it. It holds every
migration (**001–062**) in order, runs as one transaction, refuses to run on a
database that already has BROC, and records what it applied so later upgrades
know where you are.

To upgrade an existing database, or if you prefer the command line, run the
numbered migrations in `supabase/migrations/` in order instead. Either with the
Supabase CLI:

```bash
supabase db push          # applies migrations
```

…or with the bundled runner, which needs only `psql` and works against any
PostgreSQL 15+ — Supabase Cloud, a self-hosted stack, RDS, or Azure:

```bash
DATABASE_URL='postgresql://...' ./deploy/migrate.sh --dry-run   # preview
DATABASE_URL='postgresql://...' ./deploy/migrate.sh             # apply + verify
```

The runner records what it applied in a `schema_migrations` table and runs each
migration in its own transaction alongside its ledger row, so a failure leaves
the database untouched and you can simply re-run. It finishes by executing
`supabase/verify_install.sql`, which asserts the schema is actually shaped the
way the application expects.

Migrations 008 onward are written to be safely re-runnable; 001–007 are
apply-once (006 renames and drops columns). See
[`docs/DATA_MODEL.md`](docs/DATA_MODEL.md).

### Demo data (optional)

Two seeds are provided:

| File | Use |
| --- | --- |
| `supabase/seed_demo.sql` | **Recommended.** Loads demo data into the organization that already exists — the one you created by signing up. Sign up first, then run it. |
| `supabase/seed.sql` | Builds a standalone demo org with its own fixed UUIDs; requires you to create matching auth users yourself. |

`seed_demo.sql` populates Scope 1/2 activity from January 2024 to last month
(a base year, a full measured year and the year to date, so the dashboard shows
a live year-over-year comparison and real goal progress), water and waste, a
science-based target with a project pipeline, suppliers with CBAM declarations and survey
responses, Scope 3 entries across several categories, and a few disclosure
narratives. It is safe to re-run, and carries a commented purge block to strip
it back out.

Scope 1/2 figures use the **real** seeded reference factors (EPA Hub 2024 at
AR6 GWPs, eGRID2023), so those calculations are genuine and traceable. The
Scope 3 factors are invented and labelled `DEMO DATA — not for reporting` —
load a licensed library before reporting anything real.

After any schema change, regenerate the TypeScript types so `lib/supabase/types.ts`
stays in sync, with the wrapper rather than the raw CLI (see *Regenerating the
database types* below):

```bash
npm run types -- --project-id <your-project-ref>
```

### 4. Run

```bash
npm run dev      # dev server on http://localhost:3000
```

> **Note — two bundlers.** `npm run dev` runs `next dev --webpack`, while
> `next build` uses Turbopack. This is deliberate but has caused divergence
> before (one CSS outage). If something renders in dev but not in a production
> build, check this first. See [`docs/DECISIONS.md`](docs/DECISIONS.md) §
> Environment notes.
>
> Dev chunk URLs are stable and unhashed, so a browser can serve a **stale
> bundle** after you change code — the symptom is a React hydration mismatch in
> the console. Hard-reload (`Ctrl+Shift+R`) or keep DevTools open with "Disable
> cache" checked.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Run the unit test suite (Vitest) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run types -- --project-id <ref>` | Regenerate `lib/supabase/types.ts` safely — see below |
| `npm run build:install-sql` | Rebuild `supabase/install.sql` from the migrations. Run it after adding or changing one; `npm test` fails until you do |

### Regenerating the database types

Use `npm run types`, not `supabase gen types` directly. The raw command has two
silent failure modes here: on Windows PowerShell redirection writes UTF-16, so
the file looks fine and every lookup of a new table returns nothing; and the
generator does not emit the hand-maintained convenience row types at the end of
the file, so a plain regeneration deletes about thirty-eight of them and breaks
the build in unrelated places. The wrapper normalises the encoding, restores
the aliases, and refuses to write if the output looks truncated.

## Testing

Pure business logic in `lib/` (unit conversions, the CO₂e calculation engine,
CBAM math, anomaly detection, goal progress, import validation, reporting-year
helpers) is covered by Vitest — **more than 1,700 tests**, including database tests that
apply every migration to an in-process Postgres with row-level security
enforced, re-apply them, and run `verify_install.sql`. Tests live next to the
code as `*.test.ts`, database tests in `tests/`. Run them with `npm test`; every
push runs them, the type check, the linter and a production build on GitHub
Actions (`.github/workflows/ci.yml`).

The pattern to follow: logic that needs I/O gets split into a pure `*-core.ts`
holding the decisions and a thin caller that fetches. The core is what gets
tested. Keep calculation logic in `lib/`, never in components.

## Repository layout

```
app/                     Next.js App Router
  (auth)/                login, signup, password reset, invitations
  (dashboard)/           the signed-in application:
                         dashboard, data (+ factors, import, review,
                         requests), scope3, social, metrics, kpis, goals,
                         projects, suppliers, products (+ cbam, eudr, ppwr,
                         pfas), materiality, disclosures, regulations,
                         reports, settings (factors/ and eudr/ redirect)
  survey/[token]/        public tokenized supplier survey
  site-request/[token]/  public monthly figures form for a site's contact
  api/                   route handlers: entries, imports, evidence, factors,
                         ai, suppliers, survey, site requests, reporting
                         periods, cron, and the rest
components/
  ui/                    shadcn-style primitives on Radix
  layout/                sidebar, scope picker
  forms/                 shared entry forms
  charts/                recharts wrappers
  evidence/              evidence attachment panel
.claude/skills/          skills that teach an AI assistant how to change this
                         codebase safely — ships with the repo, yours to edit
factor-packs/            tooling to build emission factor packs from a
                         publisher's own file, and two packs built with it
                         (UK DESNZ 2026, US EPA SEF v1.4), each checked
                         against its source
regulatory-packs/        tooling to turn a regulatory tracker export into a
                         loadable migration
scripts/                 maintenance scripts (safe type regeneration)
lib/                     business logic + Supabase clients
  calculations.ts        CO₂e engine, project savings, SBTi pathways
  conversions.ts         unit normalization
  emission-factors.ts    factor lookups (server)
  entries.ts             the single authoritative server-side write path
  anomaly.ts             data-review analysis (pure core in anomaly-core.ts)
  report-builder.ts      self-contained HTML framework reports
  goal-metrics.ts        goal progress, shared by Goals page and dashboard
  cbam-data.ts           CBAM goods catalogue and calculator
  branding.ts            single source of truth for product naming
  regulations/           supplier survey question sets (CBAM, EUDR, PFAS)
  ai/                    optional provider-agnostic AI layer
  supabase/              client/server/service clients + generated types
  *-core.ts              pure, I/O-free logic with paired *-core.test.ts
supabase/
  migrations/            001–062, numbered SQL (source of truth for schema)
  install.sql            all migrations as one file, for an empty database (generated)
  seed.sql               standalone demo org
  seed_demo.sql          demo data for your existing org (recommended)
deploy/                  Dockerfile, compose, migration runner, preflight
                         checks, Supabase self-host bootstrap
docs/                    install, deployment, customising, design decisions,
                         architecture, data model, testing
```

## Conventions

- **Server Components fetch data; interactive UI lives in sibling
  `*Client.tsx` Client Components.**
- **Every schema change is a new numbered migration** in
  `supabase/migrations/`. Never edit an applied migration.
- **RLS is mandatory** on every tenant table (`organization_id` scoping).
- **Auditability first** — every reported number traces to its source input,
  emission factor, and calculation. Never fabricate factors or regulatory
  rules; cite `factor_source` and `data_year`.

See [`CLAUDE.md`](CLAUDE.md) for the full rulebook.

## Licence

Apache License 2.0 — see [`LICENSE`](LICENSE) and [`NOTICE`](NOTICE). Use it
commercially, modify it, deploy it internally, fork it, rebrand it. The patent
grant is express, which is what most corporate legal reviews are actually
looking for.

Two things the licence does **not** cover, because they are not ours to give:

- **Emission factors.** BROC ships no proprietary factor sets. Public
  libraries (DEFRA, EPA, IEA and others) carry their own terms, and those
  travel with the data. Load what you are licensed to use.
- **Regulatory summaries.** The tracker cites primary sources for every entry
  and records how recently each was verified. It is a reference, not legal
  advice, and not a substitute for reading the instrument.

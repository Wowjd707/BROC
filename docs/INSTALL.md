# Installing from a clean database

This is the whole install. Follow it top to bottom and you end with a working
database and a report that tells you so. It assumes no prior knowledge of the
project and needs nothing beyond this document.

Budget about 20 minutes with the one-paste install (Step 1, A).

---

## What you need first

| Requirement | Notes |
| --- | --- |
| A Supabase project | Cloud or self-hosted. Self-hosted is fully supported — nothing here depends on Supabase's managed platform. |
| PostgreSQL 15 or later | Supabase's default. Verified against 16. |
| Node.js 20+ and npm | For the application itself. |
| Access to the SQL editor | Or `psql` against the database. Both work; the SQL editor is the assumed path. |

You do **not** need the Supabase CLI. The schema is plain SQL you apply
yourself — see *Why there is no migration tool* at the end.

---

## Step 1 — Create the database

Pick one of three ways. All three end in the same database.

### A. One paste (recommended for a new, empty project)

Open the SQL editor, paste the whole of **`supabase/install.sql`**, and run it.

It contains every migration below, in order, and runs as a single
transaction: if anything fails, nothing is kept, and you can fix the cause and
run it again. It refuses to run on a database that already has BROC in it, so
pasting it twice cannot do damage. It also records each migration in
`public.schema_migrations`, so later upgrades know where you are.

The file is about 500 KB. If the SQL editor will not take it in one go, use B.

### B. The runner, with `psql`

```bash
DATABASE_URL='postgresql://...' ./deploy/migrate.sh --dry-run   # what would run
DATABASE_URL='postgresql://...' ./deploy/migrate.sh             # apply, then verify
```

It applies each migration not yet recorded in `public.schema_migrations`, each
in its own transaction, then runs Step 2 for you. `docs/DEPLOY.md` has the
details.

### C. One file at a time

For each file in `supabase/migrations/`, in **numeric order**, paste the whole
file into the SQL editor and run it. Do not skip any, and do not reorder.

```
001_initial_schema.sql                 013_reference_table_rls.sql
002_rls_policies.sql                   014_csrd_california_frameworks.sql
003_seed_reference_data.sql            015_business_units_and_groups.sql
004_survey_responses_per_question.sql  016_materiality.sql
005_cbam_calculator.sql                017_requirement_topics.sql
006_survey_schema_reconciliation.sql   018_custom_factor_window_uniqueness.sql
007_goals_projects_reconciliation.sql  019_evidence_attachments.sql
008_audit_log.sql                      020_site_profile_and_equipment.sql
009_custom_emission_factors.sql        021_goal_metrics_and_project_savings.sql
010_scope3.sql                         022_custom_survey_questions.sql
011_disclosure_frameworks.sql          023_social_governance_metrics.sql
012_scope1_categories.sql              024_regulatory_tracker.sql
                                       025_regulatory_watch.sql
                                       026_regulatory_capabilities.sql
                                       027_business_metrics.sql
                                       028_consolidation_boundary.sql
                                       029_entry_data_quality.sql
                                       030_auditor_role.sql
                                       031_sso.sql
                                       032_sandbox.sql
                                       033_regulatory_frameworks.sql
                                       035_staged_imports.sql
                                       036_custom_regulation_name.sql
                                       037_release_hardening.sql
                                       038_reference_factor_corrections.sql
                                       039_scope2_hierarchy_and_outside_scopes.sql
                                       040_pipeline_default_and_sbti_targets.sql
                                       041_survey_reminders_and_launch_date.sql
                                       042_evidence_checks.sql
                                       043_products_and_compliance_data.sql
                                       044_hs_and_hts_codes.sql
                                       045_eudr_due_diligence.sql
                                       046_cbam_imports_and_declarations.sql
                                       047_ppwr_packaging_and_epr.sql
                                       048_pfas_declarations.sql
                                       049_state_pfas_tracker_items.sql
                                       050_submitted_returns_admin_only.sql
                                       051_corrections_and_year_close.sql
                                       052_co2e_written_by_server_only.sql
                                       053_policy_fixes_from_review.sql
                                       054_cbam_certificates.sql
                                       055_eudr_tracker_refresh.sql
                                       056_import_column_mapping.sql
                                       057_tracker_refresh_2026_12.sql
                                       058_data_review_decisions.sql
                                       059_site_data_requests.sql
                                       060_site_request_reminders.sql
                                       061_cross_org_references.sql
                                       062_ai_usage.sql
```

There is no 034; the numbering gap is intentional.

### The one thing that matters here

**001–007 run exactly once.** They are not re-runnable. 006 renames and drops
columns, so a second run fails or does damage. If one of them errors halfway,
do not re-run it — go to *If something fails* below.

These rules apply to C. A and B take care of them for you: A only ever runs
on an empty database, and B never runs a recorded migration twice.

**008–062 are re-runnable.** They use `IF NOT EXISTS`, `DROP … IF EXISTS` and
`ON CONFLICT`, so re-running one is safe and is the correct fix for a script
that half-applied. Re-running any of them on a fully installed database changes
no reference content: the regulatory tracker seed in 024 only fills an empty
tracker, so it never puts older text back over what 033, 055 and 057 moved on
(until December 2026 it refused with an `ERROR` once 033 was applied; it no
longer does). This has been verified, not just intended — see *What has
actually been verified* below, and `tests/rerun-migrations.test.ts`.

A `NOTICE: … does not exist, skipping` is normal and expected on a first run.
It is not an error. Only `ERROR` matters.

---

## Step 2 — Verify the install

Run `supabase/verify_install.sql` in the SQL editor.

It is read-only and safe to run at any time. You get one row per check, failures
first. **Every one (49 today) must read PASS before you go any further.** Each failure
names the migration to re-apply.

The checks worth understanding:

- **RLS enabled with no policy.** The most dangerous state this database can be
  in, and the reason this script exists. A table with row-level security on and
  no policy returns *zero rows with no error and nothing in the logs*. The
  application renders empty pages and there is no way to diagnose it from the
  front end. Supabase's own security advisor will offer to enable RLS on a table
  for you — accepting that prompt without adding a policy is how you get here.
- **Every tenant table has RLS enabled.** The inverse failure, and worse: a
  table carrying `organization_id` without RLS leaks one organization's data to
  another. If this fails, stop and re-apply `002` before doing anything else.
- **Reference data seeded.** Emission factors, the fifteen Scope 3 categories,
  the disclosure framework catalog, and the sustainability metric catalog. A
  zero here means the app will load but no calculation can resolve a factor.

---

## Step 3 — Configure and run the application

**On Vercel, without installing anything locally:** the **Deploy with Vercel**
button in the README copies the repository into your GitHub account and asks
for the three Supabase values below. After the first deploy, add the optional
settings under Project settings → Environment Variables and redeploy.

**On your own machine or server:**

```bash
cp .env.example .env.local         # then fill in the values below
npm install
npm run dev                        # http://localhost:3000
```

From your Supabase project settings:

| Variable | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project settings → API → Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Project settings → API → anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Project settings → API → service_role key. Required: entries are saved with it (SECURITY.md) |

The service-role key is server-side only. It bypasses RLS entirely, so it must
never reach the browser — it has no `NEXT_PUBLIC_` prefix for that reason, and
adding one would expose every tenant's data to every visitor.

`.env.example` documents the optional settings (sign-up policy, branding, SSO,
the AI layer). All of them are optional; the app runs without any of them.

**Sign-up closes after the first account.** The first person to sign up
creates the organization and becomes its admin; from then on `/signup` is
closed and colleagues join by invitation from Settings → Team. Set
`ALLOW_PUBLIC_SIGNUP=true` only for a deployment meant to host several
unrelated organizations — see `SECURITY.md` for what that exposes.

---

## Step 4 — Create the first organization and user

1. Go to `/signup` and create an account. The first signup creates the
   organization and makes that user its admin, and closes sign-up behind it.
   Invite everyone else from Settings → Team.
2. Add at least one site under Settings. Nothing can be entered without a site.
3. Enter one Scope 1 or Scope 2 record under Environmental Data Entry.
4. Open Reports and generate the inventory report.

If a number appears in that report and traces back to your entry, the install is
good. That is the acceptance test.

---

## Upgrading an existing install

New versions of BROC add migrations; they are never folded into old ones.
Apply only the ones newer than your last.

**Where you are.** If you installed with A or B, run:

```sql
SELECT version FROM public.schema_migrations ORDER BY version DESC LIMIT 1;
```

If you installed with C, the newest migration file you ran is where you are,
and `verify_install.sql` names the migration to re-apply for any check that
fails.

**Applying the newer ones.** Either run `deploy/migrate.sh` (B), which skips
everything already recorded, or paste each newer file into the SQL editor in
order. A file pasted by hand is not recorded; if you later switch to the
runner it applies that file again, which is harmless, because every migration
from 008 on is re-runnable. Never paste `install.sql` into an existing install:
it refuses, by design.

Then run `verify_install.sql` again.

---

## If something fails

**An `ERROR` in 008 or later.** Read it, fix the cause, re-run the whole file. These
are re-runnable by design; a partially applied script is expected to be able to
finish on a second run.

**An `ERROR` in 001–007.** These are single-shot, so a half-applied one leaves
the database in a state no script expects. On a database with no data worth
keeping, the fastest and safest fix is to reset the project and start from 001.
On a database with real data, stop and get help rather than improvising — this
is the one situation in the install where guessing is expensive.

**018 refuses to apply.** This is legitimate, not a bug. It adds a uniqueness
guarantee to custom emission factors, so it will refuse if the database already
holds two factors claiming overlapping effective windows — which is genuinely
ambiguous data that must be resolved by a human, not by a script picking one.
Its error message contains the diagnostic query that finds the offending rows.

**Empty pages, no errors, everything looks installed.** Almost always RLS on
with no policy. Run `verify_install.sql`; check 2 finds it.

---

## What has actually been verified, and what has not

Stated precisely, because an install guide that overstates its testing is worse
than one that admits a gap.

**Verified on a standalone PostgreSQL server (December 2026).** On a virgin
**PostgreSQL 16.15** with `supabase/pg_harness.sql` loaded first:

- `install.sql` (all of 001–062; there is no 034) applies in one transaction,
  and applying the migration files one by one gives the same result;
- 008–062 then re-apply twice over, with no error;
- after the re-runs, the schema and every seeded reference row are identical
  to a fresh install's (compared with `pg_dump`, ids and timestamps aside);
- all 54 checks in `verify_install.sql` pass.

Earlier runs, kept for the record: 001–037 on PostgreSQL 17.5, and 001–040 on
16.15 through `deploy/migrate.sh`, including 039's backfill and 040's one-time
pipeline move.

Behaviour, as opposed to structure, is tested in the in-process Postgres below:
041's launch-date trigger (`tests/survey-reminders.test.ts`), 042 (`tests/evidence-checks.test.ts`), 043–044 (`tests/products-compliance.test.ts`) 045 (`tests/eudr.test.ts`) 046 (`tests/cbam.test.ts`), 047 (`tests/ppwr.test.ts`) 048–049 (`tests/pfas.test.ts`) 050 (`tests/cbam.test.ts`, `tests/ppwr.test.ts`) 051 (`tests/period-close.test.ts`) 052 (`tests/co2e-server-only.test.ts`), 053 (`tests/policy-fixes-053.test.ts`), 054 (`tests/cbam-certificates.test.ts`), 055 (`tests/eudr-tracker-055.test.ts`) 056 (`tests/import-column-mapping-056.test.ts`) 057 (`tests/tracker-refresh-057.test.ts`), 058 (`tests/review-decisions-058.test.ts`) 059–060 (`tests/site-requests-059.test.ts`), 061 (`tests/cross-org-refs-061.test.ts`) and 062 (`tests/ai-usage-062.test.ts`). `tests/verify-install.test.ts` runs
`verify_install.sql` against the clean install and requires every check to pass.

`supabase/pg_harness.sql` stands in for the Supabase platform objects the
migrations touch — `auth.uid()`, `auth.users`, `storage.buckets`,
`storage.objects`, and the `anon` / `authenticated` / `service_role` roles — so
you can reproduce that verification on any machine without a Supabase account.

`tests/install-sql.test.ts` builds a second database from `install.sql` alone
and requires it to match the one the migrations build file by file: every
table, column, constraint, index, policy, function, trigger and seeded
reference row, with every `verify_install.sql` check passing. It also fails if
`install.sql` is older than the migrations.

`npm test` also applies 001–062 to an empty in-process Postgres (PGlite) on
every run and exercises the RLS policies against it: tenancy, practice mode,
deactivation, the audit trail and evidence record types (`tests/*.test.ts`).

**Not verified offline.** Because auth and storage are stand-ins in both of
those, the DDL, ordering, re-runnability, seed data and RLS logic are proven,
but **Supabase-specific runtime behaviour is not** — in particular storage
bucket policies, real JWTs, the invite email flow and SSO. Run section 7 of
`docs/TESTING.md` on your own Supabase project to cover those.

---

## Why there is no migration tool

There is no tool between you and your schema: every migration is a plain SQL
file you can read, paste and run yourself. `deploy/migrate.sh` and
`install.sql` keep a ledger (`public.schema_migrations`) so an upgrade knows
what is already applied, but nothing depends on it: delete the table and the
application runs exactly the same.

That is deliberate. You own this database. A migration framework would put its
own state and conventions between you and the schema, and when it disagreed
with reality you would be debugging the tool instead of the database. Every
migration from 008 on is written so that running it again is safe, which is
the property a framework's bookkeeping would have been protecting, obtained
here without the framework.

The cost is that you need to know where you are. The ledger, this document and
`verify_install.sql` are how you know.

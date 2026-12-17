# Security Policy

## Reporting a vulnerability

**Do not open a public issue.** Report it privately through the repository's
**Security → Report a vulnerability** form (GitHub private vulnerability
reporting).

Include what you found, how to reproduce it, and what an attacker gets. A proof
of concept helps but is not required — a clear description of the flaw is
enough.

Please give a reasonable window before public disclosure. If a flaw is serious
and a fix is not yet available, an advisory with a workaround will be published
so deployers can protect themselves in the meantime.

If you run your own fork, you are its maintainer: apply fixes from upstream, and
treat reports about your deployment under your own organization's process.

Anything touching the following should be treated as high severity:

- **Cross-organization data access.** One organization reading or writing
  another's rows, by any route.
- **Service-role key exposure.** Any path that puts it in a browser bundle, a
  client component, a log, or an error response.
- **Survey token scope.** A supplier survey token reaching anything beyond its
  own survey.
- **Evidence storage.** Unsigned or over-scoped reads of attachments.

## Supported versions

BROC has no release train yet. The `main` branch is what is supported. If you
are running a fork or an older commit, pull before reporting.

## Threat model

What BROC assumes, so you know where it is load-bearing and where it is not.

### Tenancy isolation is enforced in the database

Every tenant table carries `organization_id` and has row-level security on.
`SELECT` policies gate on `organization_id = auth_org_id()` and nothing else;
write policies additionally allowlist roles. The database will not return
another organization's rows regardless of what the application asks for.

What a row points *at* is held to the same rule: a project, product, site,
survey invitation or compliance record can only reference another row of its
own organization (restrictive policies since migrations 045 and 061), so ids
from another workspace — including the practice workspace a user also belongs
to — are refused rather than stored.

This is deliberate and it is the property to protect. Application-layer
filtering is a defence in depth, not the boundary. **A pull request that adds a
tenant table without RLS is a security bug, not a style issue.**

Two specific rules that have caused real problems:

- Never put a role check in a `SELECT` policy. It breaks legitimate access in
  ways that take a day to diagnose, and it tempts the next person to work
  around RLS rather than fix the policy.
- Never reach for the service-role client to "just make this query work". That
  client bypasses RLS entirely. If a query needs it, the policy is wrong. The
  deliberate exceptions are few and each says why: the survey and site request
  link endpoints (no session to check), and the entry writes in
  `lib/entries.ts` (below).

### The service-role key is the crown jewel

It bypasses row-level security completely. It must appear only in server-side
code, never in a `NEXT_PUBLIC_*` variable, a client component, or anything the
browser can reach.

`deploy/preflight.sh` fails a deployment where a `NEXT_PUBLIC_` variable holds
something named `SERVICE`, `SECRET`, or `PRIVATE`. That check is cheap and the
failure it prevents is total, so leave it in.

### Only the calculation writes a CO₂e figure

People control the inputs: activity data, and the emission factors behind it
(custom factors, the Scope 3 factor library, an entry's contractual factor).
They do not control the arithmetic or its result. `lib/entries.ts` is the only
path that writes an emission, EHS or Scope 3 entry: it resolves the factors,
calculates, and records the factor and its source, on creation, on every
correction and on deletion.

The database enforces it (migration 052). A signed-in user's session — the
`authenticated` role every API request runs as — cannot insert or update a row
in `emission_entries`, `ehs_entries` or `scope3_entries`; a trigger refuses it,
whatever client sends it. So an editor calling the Supabase API with their own
token cannot write a `co2e_kg`, a factor or any other field.

That is why `lib/entries.ts` writes with the service role, and it is the
narrowest use we could make of it. No RLS policy can say "only this calculation
may write this column": a policy sees who is asking, not which code computed
the values. Everything RLS would have checked is checked in code first, with
the user's own session: their role (`resolveAuthContext`), the organization they
are working in, and every site, supplier and factor they reference must be
visible to them; each write then names that organization explicitly. The audit
log still names the person, from the `created_by`, `corrected_by` and
`deleted_by` the server records on the row. If you add a writer to these
tables, put it in `lib/entries.ts` and keep those checks.

### Public links are tokenized and narrow

Two things are reachable without an account, each by a 256-bit token in its
link: a supplier survey at `/survey/[token]`, and a site's monthly data request
at `/site-request/[token]`. A token grants access to that one survey or request
and nothing else. Treat any widening of that scope as a serious finding.

Their endpoints are the only unauthenticated writes in the application, and
they use the service role (no RLS policy can admit someone holding a token
rather than a session). Their input control is therefore entirely in code:

- Survey answers are accepted only for question ids that belong to that
  survey, only as bounded-length text, and a submission must answer every
  required question that is visible (`lib/survey-answers-core.ts`).
- A site request accepts only the lines it asked for, as numbers in the units
  that line allows, once; it writes only that request's submission, never an
  entry. Entries are created when an editor accepts it, through the same server
  path and checks as typing them in (`lib/site-request-core.ts`,
  `lib/site-requests.ts`).
- A document attached to a site request goes straight from the browser into a
  folder fixed by the server for that request, through a one-time upload slot,
  within the evidence bucket's size and type limits. The submission may only
  name files in that folder, and each must exist there.

### Sign-up closes after the first organization

`/signup` creates an organization and makes its creator the admin. By default
it does that exactly once — for the first account on the deployment — and then
refuses; everyone else joins by invitation from Settings → Team.

`ALLOW_PUBLIC_SIGNUP=true` reopens it for deployments that intentionally host
several unrelated organizations. Understand what that grants before setting
it. Tenant *data* stays isolated by RLS, but two things are deployment-wide:

- **Shared reference content.** Disclosure requirements and the regulatory
  tracker are the same rows for every organization. An admin of *any*
  organization can import requirements and approve regulatory-watch proposals,
  so on an open deployment a stranger's admin edits what your users read.
- **Your AI key and outbound requests.** Disclosure drafting and the
  regulatory watch run on the deployment's configured provider and network.

### Invitations never touch an existing account

An address that already has a profile is refused before Supabase is asked to
send anything, and if creating the profile fails, the clean-up deletes only an
account that request itself created. Before December 2026 the clean-up could
delete someone's pending account from another organization's invitation, on a
deployment that hosts several.

### Deactivating a user removes their access

Settings → Team → Deactivate sets `users.is_active = false`. Since migration
037 the RLS helpers resolve an inactive profile to no organization, so a
deactivated user can still authenticate with Supabase but reads and writes
nothing. Only an administrator can change `is_active`, and never on their own
row.

A deactivated user can still read their own `users` row, role included, so the
server checks `is_active` itself wherever it acts on a role without asking the
database: `resolveOrgContext`, the AI routes, the regulatory review routes, and
the application shell, which shows a deactivated user a notice instead of an
empty application. (Before 037 the flag was not read anywhere — deactivation was cosmetic.
If you run an older build, also block the user in Supabase Auth.)

### Evidence attachments are private

Attachments live in private storage and are served through signed, expiring
reads. There is no public bucket.

### The AI layer cannot reach data on its own

The optional AI layer is off by default, provider-agnostic, and has a fixed
task catalogue with no free-text prompt endpoint. It is handed data by the
server; it does not fetch its own. No core feature has a code path through it,
and the regulatory watch may only *propose* changes — it cannot set confidence
ratings, verification dates, or sources, and every proposal requires human
review before it lands.

One task takes its content from the browser rather than the server:
suggesting which column of an imported file holds which field. It sends the
file's column names and up to three values from each unmatched column, only
when a person clicks *Suggest with AI*, and the answer is reduced to field →
column pairs naming real fields and the columns sent, so the route cannot be
used to relay arbitrary text to the model and read the reply.

Every AI request a person makes takes one from their organization's daily
allowance first (migration 062, `AI_DAILY_LIMIT`, 500 a day by default, `0` to
turn it off), counted in the database where no session can reset it. Your
provider key is your bill; the allowance bounds what a runaway script or a
compromised account can spend in a day.

If you turn it on, you are sending the data in those tasks to whichever
provider you configured. That is your decision to make and your DPA to hold.

### Response headers

`next.config.ts` sets `X-Frame-Options: DENY`, a `frame-ancestors 'none'`
policy, `X-Content-Type-Options: nosniff`, a `Referrer-Policy` that never sends
a survey URL (and its token) to another site, `Strict-Transport-Security`
(two years; no `preload`, so a deployment can still back out of HTTPS-only),
and drops `X-Powered-By`. There is no script-src Content-Security-Policy; add one at your reverse proxy if you
need it.

### Uploaded workbooks are checked before they are opened

An .xlsx is a zip. The upload size cap counts compressed bytes, and a small
file can inflate to gigabytes. `lib/zip-guard.ts` reads the zip's directory
without inflating anything and refuses a workbook that declares more than
150 MB uncompressed or 5,000 entries, uses ZIP64, or is not a zip at all.
Every workbook import goes through `parseWorkbook`, which runs it first.

### Deletes that RLS cannot express

A soft delete is an UPDATE, and Postgres checks the updated row against the
SELECT policy too, which hides deleted rows, so it is refused. Where a signed-in
user needs one, it goes through a narrow `SECURITY DEFINER` function that checks
role and organization itself: `delete_business_metric_value()` (053) is one.
Entry deletes go through `lib/entries.ts` instead (052).

### What BROC does not defend against

Stated so nobody assumes otherwise:

- **A compromised Supabase project or host.** BROC's controls sit above the
  database. Someone with the database or the host has everything.
- **A malicious or careless administrator.** An `admin` can change the
  consolidation boundary, emission factors, and org structure. The audit log
  records it; nothing prevents it.
- **Denial of service.** No rate limiting beyond what your host and Supabase
  provide. Put a reverse proxy in front of an internet-facing deployment.
- **Correctness of what you enter.** The data-review tools surface anomalies as
  review prompts, never verdicts. BROC cannot tell you a meter was misread.

## Hardening a self-hosted deployment

Beyond `docs/DEPLOY.md`:

- **Terminate TLS in front of it.** Caddy or nginx. Never expose the Supabase
  API gateway (port 8000) to an untrusted network.
- **Protect the secrets file.** `/opt/broc-supabase/.env` holds keys that
  encrypt stored data. Mode 600, backed up somewhere real, and losing
  `VAULT_ENC_KEY` or `SECRET_KEY_BASE` means losing the data they protected.
- **Lock down Studio.** It is a full database client. Restrict it by network,
  not only by its dashboard password.
- **Back up, and test a restore.** An untested backup is not a backup. Restore
  into a scratch database quarterly.
- **Use the `auditor` role for assurance providers.** Migration 030 added it
  precisely so you do not hand an external auditor an `admin` account.
- **Rotate the service-role key** if it has ever been in a shell history, a
  chat message, a screenshot, or a CI log.

## Dependencies

BROC pins its dependencies in `package-lock.json`. There is no automated
scanning configured yet; running `npm audit --omit=dev` before a deployment is
worth the thirty seconds. If you find a vulnerable transitive dependency that
actually reaches exploitable code here, that is a valid report under this
policy.

Current state (December 2026): Next.js is on 16.5.0, and `package.json`
overrides two of `exceljs`'s dependencies to patched releases: `uuid`, and
`unzipper` (a high-severity "zip slip" advisory, GHSA-2756-j7rr-9464, about
writing extracted files outside their folder). BROC never extracts to disk:
workbooks are read in memory with `xlsx.load`, which uses JSZip. The override
is there so the advisory does not have to be argued every time someone audits.

`npm audit --omit=dev` still reports one moderate chain, five entries for one
advisory: `exceljs` → `archiver` → `archiver-utils` → `glob`
(GHSA-c6wh-w8c3-cv3g, an `ignore` pattern bypassed when the search root
contains braces). `archiver` uses `glob` only to add files from a directory to
a zip; BROC writes workbooks from memory and never searches the file system,
so the code is not reached. `npm audit fix --force` would replace `exceljs`
with a breaking release, and no `exceljs` release depends on a patched
`archiver` yet, so leave it until one does.

# Closing a reporting year

A step-by-step guide to finishing a year's figures in BROC and locking them.
Written for the person who owns the numbers. An AI assistant can follow it too:
every step names the screen it happens on.

A **reporting year** starts on the month set in Settings (the reporting year
start) and is named by the calendar year it starts in: a calendar year shows
as "2026", and a July–June year that starts in July 2026 shows as "2026/27".
Only an **admin** can close or reopen a year.

Closing a year is not hard to undo, but it is meant to be final: once closed,
the database refuses any change to the year's entries, and a reopen leaves a
reason in the year's history. So do steps 1–4 first.

---

## 1. Finish the data

**Wait for the last bills.** December's utility and fuel invoices often arrive
in January or February. If you closed on estimates, either replace them with
actuals now or accept them knowingly: the report states what share of Scope 1
and 2 rests on estimates, and every estimate keeps its method.

**Chase the sites.** Data → Site requests (`/data/requests`) sends each site's
contact a link for December's figures and shows who has not answered. Remind
the late ones there, then accept what comes back into entries.

**Run Data Review** (`/data/review`) for the year. It finds silent sites,
months with no data, month-on-month and year-on-year swings, outliers,
cross-site intensity differences and likely duplicates. Each finding is a
question, not a verdict. For each one, either fix the entry (*Open the
entries* takes you to them; *Add* opens the form for a missing month) or
dismiss it with the reason the figure is right. Dismissals keep who decided,
when and why, which is what an assurance reviewer will ask for. If the AI
layer is on, it can explain a finding and draft a follow-up note.

**Fill the rest of the year:**

- Scope 3 (`/scope3`): every category you report, with this year's supplier
  declarations where Category 1 uses them. If the factor library is empty,
  `factor-packs/` has ready-to-import files: US spend-based factors for
  Categories 1 and 2 (per 2024 dollar; convert spend from other years first)
  and UK Government travel, hotel, freight and waste factors.
- Water and waste (`/data`, Water and Waste tabs).
- Social and governance (`/social`): safety, workforce, training, governance.
- Business metrics (`/metrics`): the year's revenue, headcount, floor area and
  any other denominator your intensity KPIs and goals use. A missing
  denominator leaves its intensity blank.

**Attach the evidence.** A figure an assurer will sample needs its source
document on the entry. Document checks, if enabled, compare the attached bill
with what was entered and keep a record of the check.

## 2. Check what the figures depend on

Closing locks **entries** and **business metric values**. It does not lock
what sits behind them, and a later change there can still move a closed
year's figures (see `docs/DECISIONS.md`, known limitations). Settle these
before you close:

- **Sites and the boundary** (Settings): ownership share, whether each site is
  controlled, floor area, and the consolidation approach. A change to any of
  these rescales the year.
- **Emission factors** (`/data/factors`): custom factors effective-dated for
  the year, and any reference factor revision you mean to adopt (a new eGRID
  or residual-mix release, for example). A correction made later re-prices with
  the factor tables as they stand then, so decide on factor updates first.
- **Entries saved before migration 039** carry `scope2_market_basis =
  'legacy'`. Correct them so they are recalculated under the current Scope 2
  method; `docs/FACTORS.md` says which to do first.

## 3. Product and trade regulations

These have their own deadlines and are not part of the close, but the end of
the calendar year is when their records are usually completed. Each has a
dashboard under Products and Parts:

- **CBAM** (`/products/cbam`): every import of the year recorded with its
  embedded emissions and their source; the quarterly certificate prices and
  the free allocation adjustment on the Declaration tab (enter 0 if none
  applies: until it is recorded, the certificates shown are before it); and on
  the Certificates tab, what is still to buy. For 2026
  imports, certificates go on sale on 1 February 2027 and are surrendered by
  30 September 2027.
- **PPWR** (`/products/ppwr`): the units placed per country for each quarter.
- **EUDR and PFAS**: check the open items on each dashboard.

The regulatory tracker (`/regulations`) holds the dates for each regime, with
their sources and when they were last verified.

## 4. Review the outputs

On **Reports** (`/reports`), choose the year and download the GHG inventory
and the Scope 3 and EHS exports. On **Disclosures** (`/disclosures`), build
the framework report you publish and read its basis of preparation: it states
the boundary, the factor sources, the share on estimates and every omission. Compare the year with the last one
on **KPIs** (`/kpis`); a large change should have an explanation you can give.

If the figures are externally assured, close **after** the assurer has agreed
them, and say so in the close note.

## 5. Close the year

On **Reports**, the year's card shows whether it is open. As an admin, choose
**Close 2026…** (or **Close 2026/27…**). The dialog first checks what the
data can answer from this guide (Scope 2 rows still on the legacy basis, the
share of estimates, a year with no Scope 3 entries or no business metrics)
and lists anything it finds, with links. These are warnings, not blocks. Add
an optional note (for example "Figures as assured by the
external verifier, 12 March"), and confirm.

What happens:

- Every emission, Scope 3, water, waste, social and governance entry dated in
  the year, and the year's business metric values, are locked by the database.
  No one can add, correct or delete them, whatever screen or API they use.
- The entries and the headline figures as they stand are kept with the close,
  so any later change can be compared against them.
- The close, with who did it and when, joins the year's history. That history
  cannot be edited.
- The reporting year start in Settings cannot change while a year is closed.

## 6. After the close

**To correct a closed year,** an admin reopens it from the same card and gives
the reason (for example "Restating Scope 2 after the utility rebilled March").
Correct the entries: each correction needs its own reason, is recalculated,
and keeps the earlier row in the audit trail. Then close the year again.

**What changed since close** (`/reports/close/2026`) lists every entry added,
changed or removed since the year was closed, and compares the headline
figures. If a figure moved with no entry changing, a site or the boundary
changed; the page says so.

**Keep the record.** Download the audit trail from Reports and file it with
the year. It covers all years, and holds every change with who made it and
the values before and after.

---

## Checklist

- [ ] Last bills in; estimates replaced or accepted
- [ ] Data Review run, every finding fixed or explained
- [ ] Scope 3, water, waste, social and governance complete
- [ ] Business metrics entered for the year
- [ ] Evidence attached to the figures an assurer will sample
- [ ] Sites, boundary and factors settled
- [ ] No `legacy` Scope 2 rows left
- [ ] CBAM, PPWR, EUDR and PFAS records complete for the year
- [ ] Reports downloaded and read; year-on-year changes explained
- [ ] Assurance agreed, if any
- [ ] Year closed, with a note
- [ ] Audit trail downloaded and filed

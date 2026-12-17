-- ============================================================
-- BROC — references stay inside the organization, on every table
-- Migration 061
-- ============================================================
-- A row's own organization_id is checked by every write policy. What it
-- points AT was checked only on the tables written since 045 (EUDR, CBAM,
-- packaging, PFAS, site requests): there, a restrictive policy refuses a
-- product, supplier or site id belonging to another organization. The older
-- tables had no such check, so an editor could save, say, a project against
-- another organization's site id. Reading it back shows nothing (RLS hides the
-- other organization's row), so nothing leaked; but the row is wrong, and the
-- ids are not secret to someone who belongs to two workspaces: the practice
-- workspace and the live one (migration 032).
--
-- Found by listing every foreign key from one organization-scoped table to
-- another and checking which write policies mention the column (December 2026
-- review). This adds the same restrictive check to the rest, for INSERT and
-- for UPDATE. A NULL reference is allowed wherever the column allows it.
--
-- Not covered here, deliberately: the three entry tables, which only the
-- server writes (migration 052) and which check the site and supplier in
-- lib/entries.ts before writing.
--
-- RE-RUNNABLE.
-- ============================================================

DO $$
DECLARE
  ref RECORD;
  cond TEXT;
BEGIN
  FOR ref IN
    SELECT * FROM (VALUES
      ('business_metric_values',     'site_id',          'sites'),
      ('business_units',             'parent_id',        'business_units'),
      ('cbam_calculations',          'supplier_id',      'suppliers'),
      ('eudr_plots',                 'supplier_id',      'suppliers'),
      ('eudr_plots',                 'source_value_id',  'product_compliance_values'),
      ('eudr_risk_assessments',      'supplier_id',      'suppliers'),
      ('eudr_shipments',             'supplier_id',      'suppliers'),
      ('evidence_checks',            'attachment_id',    'evidence_attachments'),
      ('import_batch_rows',          'batch_id',         'import_batches'),
      ('import_row_adjustments',     'row_id',           'import_batch_rows'),
      ('products',                   'business_unit_id', 'business_units'),
      ('products',                   'owner_user_id',    'users'),
      ('products',                   'site_id',          'sites'),
      ('products',                   'supplier_id',      'suppliers'),
      ('projects',                   'goal_id',          'goals'),
      ('projects',                   'site_id',          'sites'),
      ('sites',                      'business_unit_id', 'business_units'),
      ('supplier_survey_invitations','supplier_id',      'suppliers')
    ) AS t(tbl, col, target)
  LOOP
    -- Skip quietly on a database that does not have the table or column (a
    -- fork that removed a module), rather than fail the whole migration.
    CONTINUE WHEN NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ref.tbl AND column_name = ref.col);

    cond := format(
      '%1$I IS NULL OR %1$I IN (SELECT r.id FROM %2$I r WHERE r.organization_id = auth_org_id())',
      ref.col, ref.target);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', ref.tbl || '_' || ref.col || '_own_org_insert', ref.tbl);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (%s)',
                   ref.tbl || '_' || ref.col || '_own_org_insert', ref.tbl, cond);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', ref.tbl || '_' || ref.col || '_own_org_update', ref.tbl);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE USING (true) WITH CHECK (%s)',
                   ref.tbl || '_' || ref.col || '_own_org_update', ref.tbl, cond);
  END LOOP;
END $$;

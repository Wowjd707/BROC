-- ============================================================
-- BROC — two policy fixes from the 4 December 2026 review
-- Migration 053
-- ============================================================
-- Found by querying the live schema (pg_policies) for every write policy and
-- checking it against what the application writes.
--
-- 1. cbam_supplier_factors: a cross-organization write.
--    005's UPDATE policy reads USING (organization_id = auth_org_id())
--    WITH CHECK (auth_user_role() IN ('admin','editor')). USING limits the rows
--    an editor may touch to their own; WITH CHECK, which judges the row as it
--    will be, never looked at the organization. An editor could therefore set
--    organization_id on their own factor to another organization's id and
--    place a supplier factor in that organization's CBAM calculations (for
--    instance from the practice workspace into the live one). Nor did anything
--    stop a factor naming another organization's supplier.
--
-- 2. business_metric_values: a figure that could never be removed.
--    027's UPDATE policy has USING (... AND deleted_at IS NULL) and no WITH
--    CHECK, so Postgres checks the updated row against USING too: a soft
--    delete sets deleted_at and fails its own policy. With no delete either, a
--    wrong revenue or headcount figure — an intensity denominator — stayed in
--    every intensity figure for good. The same defect on the entry tables was
--    closed by 052 by moving their writes to the server.
--
--    A WITH CHECK alone does not cure it: Postgres also checks an updated row
--    against the SELECT policy, and that one hides deleted rows (as it should;
--    every reader relies on it). So deleting goes through
--    delete_business_metric_value(), which checks the caller's organization and
--    role itself. Making deleted rows visible to SELECT instead would leave
--    every query one forgotten filter away from counting them.
--
-- 3. import_batches: committing a staged import twice.
--    commitBatch() read the batch's status, then wrote every row. Two commits
--    at once (a double click, a retry after a slow response) both read 'draft'
--    and both wrote every row, so every imported entry was entered twice.
--    commit_started_at lets a commit claim the batch in one conditional update
--    first; the loser is refused. A claim older than ten minutes can be taken
--    over, so a commit that died part-way can be finished (rows it already
--    wrote are marked committed and are not written again).
--
-- RE-RUNNABLE.
-- ============================================================

ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS commit_started_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "admin and editor can update cbam supplier factors" ON cbam_supplier_factors;
CREATE POLICY "admin and editor can update cbam supplier factors"
  ON cbam_supplier_factors FOR UPDATE
  USING (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'))
  WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'));

-- A factor names a supplier of its own organization, or none.
DROP POLICY IF EXISTS "cbam_supplier_factors_supplier_own_org" ON cbam_supplier_factors;
CREATE POLICY "cbam_supplier_factors_supplier_own_org" ON cbam_supplier_factors AS RESTRICTIVE
  FOR INSERT
  WITH CHECK (supplier_id IS NULL OR supplier_id IN (SELECT id FROM suppliers WHERE organization_id = auth_org_id()));
DROP POLICY IF EXISTS "cbam_supplier_factors_supplier_own_org_update" ON cbam_supplier_factors;
CREATE POLICY "cbam_supplier_factors_supplier_own_org_update" ON cbam_supplier_factors AS RESTRICTIVE
  FOR UPDATE
  USING (TRUE)
  WITH CHECK (supplier_id IS NULL OR supplier_id IN (SELECT id FROM suppliers WHERE organization_id = auth_org_id()));

-- The row as it will be: still this organization's, by an admin or editor. The
-- row as it is (USING, unchanged) must not already be deleted, so a deleted
-- figure is not brought back this way.
DROP POLICY IF EXISTS "business_metric_values_update_editor" ON business_metric_values;
CREATE POLICY "business_metric_values_update_editor" ON business_metric_values
  FOR UPDATE
  USING (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor') AND deleted_at IS NULL)
  WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'));

-- Soft-delete one business metric value. SECURITY DEFINER so the row can be
-- marked deleted despite the SELECT policy hiding deleted rows; it therefore
-- checks for itself everything RLS would: the caller's organization and role.
-- The year lock (051) and the audit trigger still fire, and auth.uid() is the
-- caller, so the audit log names them.
CREATE OR REPLACE FUNCTION delete_business_metric_value(p_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n INTEGER;
BEGIN
  IF auth_user_role() IS DISTINCT FROM 'admin' AND auth_user_role() IS DISTINCT FROM 'editor' THEN
    RAISE EXCEPTION 'Only an admin or editor can delete a business metric value.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE business_metric_values SET deleted_at = now()
   WHERE id = p_id AND organization_id = auth_org_id() AND deleted_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN
    RAISE EXCEPTION 'That figure does not exist, or has already been deleted.' USING ERRCODE = 'no_data_found';
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION delete_business_metric_value(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delete_business_metric_value(UUID) TO authenticated;

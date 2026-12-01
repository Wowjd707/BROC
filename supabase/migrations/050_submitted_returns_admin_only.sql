-- ============================================================
-- BROC — a submitted CBAM declaration or EPR report is changed by an admin only
-- Migration 050
-- ============================================================
-- 046 and 047 made submitting a CBAM declaration or an EPR packaging report an
-- admin action, with a RESTRICTIVE update policy of
--
--   USING (TRUE) WITH CHECK (status = 'draft' OR auth_user_role() = 'admin')
--
-- WITH CHECK only judges the row as it will be after the update. A submitted
-- row set back to 'draft' passes it, so an editor could reopen a declaration an
-- admin had submitted, which also unlocks the imports or packaging quantities
-- behind it (the lock triggers follow the status). Found in the review of
-- 24 November 2026 and confirmed against the real migrations in PGlite
-- (tests/cbam.test.ts, tests/ppwr.test.ts).
--
-- The fix puts the same condition in USING, which judges the row as it is now:
-- an editor may update a draft and leave it a draft; anything that touches a
-- submitted row, including reopening it, is an admin's.
--
-- RE-RUNNABLE.
-- ============================================================

DROP POLICY IF EXISTS "cbam_declarations_status_admin" ON cbam_declarations;
CREATE POLICY "cbam_declarations_status_admin" ON cbam_declarations AS RESTRICTIVE
  FOR UPDATE
  USING (status = 'draft' OR auth_user_role() = 'admin')
  WITH CHECK (status = 'draft' OR auth_user_role() = 'admin');

DROP POLICY IF EXISTS "epr_reports_status_admin" ON epr_reports;
CREATE POLICY "epr_reports_status_admin" ON epr_reports AS RESTRICTIVE
  FOR UPDATE
  USING (status = 'draft' OR auth_user_role() = 'admin')
  WITH CHECK (status = 'draft' OR auth_user_role() = 'admin');

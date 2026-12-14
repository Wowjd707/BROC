-- ============================================================
-- BROC — decisions on data review findings
-- Migration 058
-- ============================================================
-- The data review (/data/review) recomputes its findings from the activity
-- data every time it is opened. Finding ids are stable across runs
-- (lib/anomaly-core.ts), but until now nothing could be recorded against
-- one, so a gap a reviewer had already explained ("meter retired in March",
-- "new production line") came back for triage every month.
--
-- A decision is an event, never an edit: dismissing a finding appends a row
-- with the reviewer's reason; reopening appends another. The latest event for
-- a finding is its state, and the history is the record an assurance
-- provider asks for: who judged a flagged figure to be right, when, and why.
-- So there is no UPDATE or DELETE for anyone, the same as the year-close
-- events in migration 051.
--
-- The finding's kind, headline and period are copied in as they read when
-- the decision was made. The finding itself is not stored anywhere else, and
-- the data behind it can change afterwards.
--
-- RE-RUNNABLE.
-- ============================================================

CREATE TABLE IF NOT EXISTS data_review_decisions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seq               BIGINT GENERATED ALWAYS AS IDENTITY,
  organization_id   UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE DEFAULT auth_org_id(),
  finding_id        TEXT NOT NULL CHECK (length(finding_id) BETWEEN 1 AND 400),
  action            VARCHAR(10) NOT NULL CHECK (action IN ('dismiss', 'reopen')),
  reason            TEXT CHECK (reason IS NULL OR length(reason) <= 2000),
  finding_kind      TEXT NOT NULL CHECK (length(finding_kind) BETWEEN 1 AND 40),
  finding_headline  TEXT NOT NULL CHECK (length(finding_headline) BETWEEN 1 AND 500),
  finding_period    TEXT CHECK (finding_period IS NULL OR finding_period ~ '^[0-9]{4}-[0-9]{2}$'),
  -- Set by the trigger below, whatever the insert says.
  created_by        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  -- A dismissal without a reason is a finding made to disappear. Five
  -- characters, the same floor as an entry correction (migration 051).
  CONSTRAINT data_review_decisions_dismiss_reason
    CHECK (action <> 'dismiss' OR length(btrim(coalesce(reason, ''))) >= 5)
);

CREATE INDEX IF NOT EXISTS idx_data_review_decisions_finding
  ON data_review_decisions (organization_id, finding_id, seq DESC);

-- Who and when come from the session, not the request, and a decision has to
-- follow the finding's current state: dismiss an open finding, reopen a
-- dismissed one. The lock keeps a double click from writing two dismissals.
CREATE OR REPLACE FUNCTION data_review_decisions_before_insert()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE latest TEXT;
BEGIN
  NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
  NEW.created_at := clock_timestamp();

  PERFORM pg_advisory_xact_lock(hashtext('broc-review-decision:' || NEW.organization_id::text || ':' || NEW.finding_id));
  SELECT d.action INTO latest
    FROM data_review_decisions d
   WHERE d.organization_id = NEW.organization_id AND d.finding_id = NEW.finding_id
   ORDER BY d.seq DESC LIMIT 1;

  IF NEW.action = 'dismiss' AND latest = 'dismiss' THEN
    RAISE EXCEPTION 'This finding is already dismissed.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.action = 'reopen' AND latest IS DISTINCT FROM 'dismiss' THEN
    RAISE EXCEPTION 'Only a dismissed finding can be reopened.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_data_review_decisions_before_insert ON data_review_decisions;
CREATE TRIGGER trg_data_review_decisions_before_insert
  BEFORE INSERT ON data_review_decisions
  FOR EACH ROW EXECUTE FUNCTION data_review_decisions_before_insert();

DROP TRIGGER IF EXISTS trg_audit_data_review_decisions ON data_review_decisions;
CREATE TRIGGER trg_audit_data_review_decisions
  AFTER INSERT OR UPDATE OR DELETE ON data_review_decisions
  FOR EACH ROW EXECUTE FUNCTION record_audit();

ALTER TABLE data_review_decisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "data_review_decisions_select_own_org" ON data_review_decisions;
CREATE POLICY "data_review_decisions_select_own_org" ON data_review_decisions
  FOR SELECT USING (organization_id = auth_org_id());

DROP POLICY IF EXISTS "data_review_decisions_insert_editor" ON data_review_decisions;
CREATE POLICY "data_review_decisions_insert_editor" ON data_review_decisions
  FOR INSERT WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'));

-- Append-only: no UPDATE or DELETE policy, and no privilege to try.
GRANT SELECT, INSERT ON data_review_decisions TO authenticated;
REVOKE UPDATE, DELETE ON data_review_decisions FROM anon, authenticated;

COMMENT ON TABLE data_review_decisions IS
  'Dismissals and reopenings of data review findings, append-only. The latest row for a finding is its state; the rows before it are the history.';

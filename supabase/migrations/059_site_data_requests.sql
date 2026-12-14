-- ============================================================
-- BROC — monthly data requests to site contacts
-- Migration 059
-- ============================================================
-- BROC already chases suppliers (supplier_survey_invitations). The monthly
-- chase that happens far more often is internal: "send me last month's
-- utility numbers" to each plant, which until now lived in email and a
-- spreadsheet because a site had no contact and there was nothing to send.
--
-- 1. A site gets a data contact: the person who has the bills.
-- 2. A request asks that contact for one month's figures at one site, line by
--    line (electricity in kWh, municipal water in m³ ...). It carries a link
--    token, like a supplier survey invitation: the contact needs no account.
-- 3. What the contact submits is held on the request, not written as entries.
--    An editor reviews it beside earlier months and accepts it; accepting
--    creates the entries through the same server path as typing them in
--    (lib/entries.ts), under the editor's own session. Someone holding a link
--    can never write into the inventory directly.
--
-- RE-RUNNABLE.
-- ============================================================

-- ─── 1. A data contact per site ─────────────────────────────────────────────

ALTER TABLE sites ADD COLUMN IF NOT EXISTS data_contact_name TEXT;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS data_contact_email TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sites_data_contact_name_length') THEN
    ALTER TABLE sites ADD CONSTRAINT sites_data_contact_name_length
      CHECK (data_contact_name IS NULL OR length(data_contact_name) <= 200);
  END IF;
  -- A loose shape check, the same one the app applies. It keeps an obvious
  -- typo ("jane.doe@", a name in the email box) out of a monthly send.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sites_data_contact_email_shape') THEN
    ALTER TABLE sites ADD CONSTRAINT sites_data_contact_email_shape
      CHECK (data_contact_email IS NULL OR (length(data_contact_email) <= 320
             AND data_contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
  END IF;
END $$;

COMMENT ON COLUMN sites.data_contact_email IS
  'Who is asked for this site''s monthly activity data (migration 059). Copied onto each request when it is made.';

-- ─── 2. Requests ────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS site_data_requests (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE DEFAULT auth_org_id(),
  site_id          UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  -- The month asked for.
  period           TEXT NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- Copied from the site when the request is made: a later change of contact
  -- does not rewrite who was asked.
  contact_name     TEXT CHECK (contact_name IS NULL OR length(contact_name) <= 200),
  contact_email    TEXT NOT NULL CHECK (length(contact_email) <= 320 AND contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- What is asked for: [{ key, label, unit }]. key is the stream, as the data
  -- review names it (scope2:electricity, water:municipal_consumption ...).
  lines            JSONB NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 40),
  due_date         DATE,
  token            VARCHAR(128) NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(32), 'hex'),
  status           VARCHAR(12) NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'sent', 'submitted', 'accepted', 'cancelled')),
  sent_at          TIMESTAMPTZ,
  reminder_count   INTEGER NOT NULL DEFAULT 0 CHECK (reminder_count >= 0),
  last_reminded_at TIMESTAMPTZ,
  -- What the contact sent: { values: [{ key, quantity, unit, none, note }], note }.
  submission       JSONB CHECK (submission IS NULL OR jsonb_typeof(submission) = 'object'),
  submitted_at     TIMESTAMPTZ,
  -- What accepting did, line by line: { <key>: { entryId } | { skipped } }.
  acceptance       JSONB CHECK (acceptance IS NULL OR jsonb_typeof(acceptance) = 'object'),
  accepted_at      TIMESTAMPTZ,
  accepted_by      UUID,
  created_by       UUID DEFAULT auth.uid(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT site_data_requests_submitted_has_values
    CHECK (status NOT IN ('submitted', 'accepted') OR (submission IS NOT NULL AND submitted_at IS NOT NULL))
);

-- One live request per site and month. A cancelled one can be replaced.
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_data_requests_live
  ON site_data_requests (organization_id, site_id, period) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS idx_site_data_requests_period
  ON site_data_requests (organization_id, period);

-- The rules a policy cannot express:
--   * What the contact sent is theirs. Only the link (the service role, with
--     no session) writes the submission; an editor's session cannot rewrite it.
--   * Accepting happens in two steps, so two reviewers cannot both turn one
--     submission into entries: the first claims the request (submitted ->
--     accepted, stamped with who and when from the session), creates the
--     entries, then records what it did in `acceptance`. Until that record is
--     written, the claim can be rolled back to submitted, and nothing else.
--   * An accepted request with its record, and a cancelled one, are finished.
CREATE OR REPLACE FUNCTION site_data_requests_before_update()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'This request was cancelled. Make a new one instead.' USING ERRCODE = 'check_violation';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    NEW.submission := OLD.submission;
    NEW.submitted_at := OLD.submitted_at;
  END IF;

  IF OLD.status = 'accepted' THEN
    IF OLD.acceptance IS NOT NULL THEN
      RAISE EXCEPTION 'This request has been accepted and can no longer change.' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'accepted' AND NEW.acceptance IS NOT NULL THEN
      NEW.accepted_at := OLD.accepted_at;
      NEW.accepted_by := OLD.accepted_by;
    ELSIF NEW.status = 'submitted' AND NEW.acceptance IS NULL THEN
      NEW.accepted_at := NULL;
      NEW.accepted_by := NULL;
    ELSE
      RAISE EXCEPTION 'An acceptance in progress can only be recorded or rolled back.' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status = 'accepted' THEN
    IF OLD.status <> 'submitted' THEN
      RAISE EXCEPTION 'Only a submitted request can be accepted.' USING ERRCODE = 'check_violation';
    END IF;
    NEW.accepted_at := now();
    NEW.accepted_by := COALESCE(auth.uid(), NEW.accepted_by);
  ELSIF NEW.status = 'submitted' AND OLD.status <> 'submitted' AND auth.uid() IS NOT NULL THEN
    RAISE EXCEPTION 'Only the site contact submits a request.' USING ERRCODE = 'check_violation';
  END IF;

  NEW.organization_id := OLD.organization_id;
  NEW.site_id := OLD.site_id;
  NEW.period := OLD.period;
  NEW.token := OLD.token;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_site_data_requests_before_update ON site_data_requests;
CREATE TRIGGER trg_site_data_requests_before_update
  BEFORE UPDATE ON site_data_requests
  FOR EACH ROW EXECUTE FUNCTION site_data_requests_before_update();

DROP TRIGGER IF EXISTS trg_audit_site_data_requests ON site_data_requests;
CREATE TRIGGER trg_audit_site_data_requests
  AFTER INSERT OR UPDATE OR DELETE ON site_data_requests
  FOR EACH ROW EXECUTE FUNCTION record_audit();

ALTER TABLE site_data_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_data_requests_select_own_org" ON site_data_requests;
CREATE POLICY "site_data_requests_select_own_org" ON site_data_requests
  FOR SELECT USING (organization_id = auth_org_id());

-- The site has to be the organization's own: a request names a site id, and
-- an id from another workspace must not get in.
DROP POLICY IF EXISTS "site_data_requests_insert_editor" ON site_data_requests;
CREATE POLICY "site_data_requests_insert_editor" ON site_data_requests
  FOR INSERT WITH CHECK (
    organization_id = auth_org_id()
    AND auth_user_role() IN ('admin', 'editor')
    AND EXISTS (SELECT 1 FROM sites s WHERE s.id = site_id AND s.organization_id = auth_org_id())
  );

DROP POLICY IF EXISTS "site_data_requests_update_editor" ON site_data_requests;
CREATE POLICY "site_data_requests_update_editor" ON site_data_requests
  FOR UPDATE
  USING (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'))
  WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN ('admin', 'editor'));

-- No DELETE: a request is cancelled, so the history of who was asked stays.
GRANT SELECT, INSERT, UPDATE ON site_data_requests TO authenticated;
REVOKE DELETE ON site_data_requests FROM anon, authenticated;

COMMENT ON TABLE site_data_requests IS
  'Monthly requests to a site''s data contact (migration 059). The contact submits through a link; an editor accepts the submission into entries.';

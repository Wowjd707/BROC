-- ============================================================
-- BROC — correcting an entry, and closing a reporting year
-- Migration 051
-- ============================================================
-- Two halves of one control.
--
-- 1. CORRECTIONS. An entry can now be corrected in place rather than deleted
--    and keyed again. Keeping the row keeps its id, so its evidence stays
--    attached (evidence is keyed by record id, which is deliberately
--    immutable). The correction goes through the same server path that
--    created the entry (lib/entries.ts), so CO2e is recalculated, never typed.
--    Each correction names its reason; audit_log already records the old and
--    new row and who made the change, so the reason travels with that record.
--
-- 2. CLOSING A YEAR. An admin closes a reporting year. From then on the
--    database refuses any insert, change or deletion of that year's emission,
--    EHS and Scope 3 entries and of its business metric values (the intensity
--    denominators), until an admin reopens it with a written reason. Closing
--    records what the year held at that moment: every entry, and the headline
--    figures, so "what changed since we closed" has an answer.
--
--    The history is append-only (reporting_period_events): each close and
--    each reopen is a row, and a year's status is its latest event. Nothing
--    updates or deletes an event, except that the headline figures of a close
--    are recorded once, just after it (see record_close_figures).
--
--    Close, reopen and recording figures go through functions that check the
--    caller is an admin of the organization. There is no INSERT policy, so
--    a snapshot cannot be written by hand through the API.
--
-- A year is the organization's reporting year: it starts in
-- organizations.reporting_year_start and is named by the calendar year it
-- starts in, as lib/utils.ts reportingYearRange does. Changing the start month
-- would move the edges of a closed year, so it is refused while any year is
-- closed.
--
-- RE-RUNNABLE.
-- ============================================================

-- ─── 1. Correction fields ────────────────────────────────────────────────────

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['emission_entries', 'ehs_entries', 'scope3_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS corrected_at TIMESTAMPTZ', t);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS corrected_by UUID', t);
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS correction_reason TEXT', t);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_correction_has_reason') THEN
      -- A correction without its reason is the thing an auditor asks about.
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (corrected_at IS NULL OR length(btrim(coalesce(correction_reason, %L))) >= 5)',
        t, t || '_correction_has_reason', '');
    END IF;
  END LOOP;
END $$;

-- ─── 2. Reporting period events ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS reporting_period_events (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Orders events within a year; the latest decides the year's status.
  seq              BIGINT GENERATED ALWAYS AS IDENTITY,
  organization_id  UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  year             INTEGER NOT NULL CHECK (year BETWEEN 1990 AND 2200),
  action           VARCHAR(10) NOT NULL CHECK (action IN ('close', 'reopen')),
  -- Optional on a close; on a reopen, the reason, which is required.
  note             TEXT,
  -- A close only: every entry in the year as it stood (see close_reporting_year).
  entries          JSONB,
  entry_count      INTEGER,
  -- A close only: the headline figures, recorded once by record_close_figures.
  figures          JSONB,
  created_by       UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT reporting_period_events_reopen_reason
    CHECK (action <> 'reopen' OR length(btrim(coalesce(note, ''))) >= 10),
  CONSTRAINT reporting_period_events_close_snapshot
    CHECK ((action = 'close') = (entries IS NOT NULL)),
  CONSTRAINT reporting_period_events_figures_on_close
    CHECK (figures IS NULL OR action = 'close')
);

CREATE INDEX IF NOT EXISTS idx_reporting_period_events_year
  ON reporting_period_events (organization_id, year, seq DESC);

ALTER TABLE reporting_period_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reporting_period_events_select_own_org" ON reporting_period_events;
CREATE POLICY "reporting_period_events_select_own_org" ON reporting_period_events
  FOR SELECT USING (organization_id = auth_org_id());
-- No INSERT, UPDATE or DELETE policy: writes go through the functions below.
REVOKE INSERT, UPDATE, DELETE ON reporting_period_events FROM anon, authenticated;

-- ─── 3. The lock ─────────────────────────────────────────────────────────────

-- Internal: whether the organization's reporting year is closed. Not callable
-- through the API (EXECUTE revoked below); only the triggers and functions in
-- this file use it.
CREATE OR REPLACE FUNCTION reporting_year_is_closed(p_org UUID, p_year INTEGER)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((
    SELECT e.action = 'close' FROM reporting_period_events e
     WHERE e.organization_id = p_org AND e.year = p_year
     ORDER BY e.seq DESC LIMIT 1), FALSE);
$$;

-- Internal: the reporting year a date falls in, for the organization.
CREATE OR REPLACE FUNCTION reporting_year_of(p_org UUID, p_date DATE)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN EXTRACT(MONTH FROM p_date)::int >= COALESCE(o.reporting_year_start, 1)
              THEN EXTRACT(YEAR FROM p_date)::int
              ELSE EXTRACT(YEAR FROM p_date)::int - 1 END
    FROM organizations o WHERE o.id = p_org;
$$;

-- Internal: refuse the change if the year is closed. Takes a shared advisory
-- lock on the organization-year, which close_reporting_year takes exclusively:
-- an entry being written while the year is closed either commits before the
-- close takes its snapshot (and is in it) or waits and is then refused.
CREATE OR REPLACE FUNCTION assert_reporting_year_open(p_org UUID, p_year INTEGER)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_org IS NULL OR p_year IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtext('broc-reporting-year:' || p_org::text || ':' || p_year::text));
  IF reporting_year_is_closed(p_org, p_year) THEN
    RAISE EXCEPTION 'The % reporting year is closed, so its figures cannot change. An admin can reopen it from Reports.', p_year
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION entries_lock_closed_year()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r RECORD;
BEGIN
  -- Deleting the organization removes its entries; nothing is left to protect.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.organization_id) THEN
    RETURN OLD;
  END IF;
  -- Both the row as it was and as it will be: moving an entry out of a closed
  -- year changes that year as surely as editing it.
  FOR r IN
    SELECT x.org, x.d
      FROM (SELECT OLD.organization_id, OLD.entry_date WHERE TG_OP <> 'INSERT'
            UNION ALL
            SELECT NEW.organization_id, NEW.entry_date WHERE TG_OP <> 'DELETE') AS x(org, d)
  LOOP
    PERFORM assert_reporting_year_open(r.org, reporting_year_of(r.org, r.d));
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE OR REPLACE FUNCTION metric_values_lock_closed_year()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r RECORD;
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = OLD.organization_id) THEN
    RETURN OLD;
  END IF;
  FOR r IN
    SELECT x.org, x.y
      FROM (SELECT OLD.organization_id, OLD.reporting_year WHERE TG_OP <> 'INSERT'
            UNION ALL
            SELECT NEW.organization_id, NEW.reporting_year WHERE TG_OP <> 'DELETE') AS x(org, y)
  LOOP
    PERFORM assert_reporting_year_open(r.org, r.y);
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['emission_entries', 'ehs_entries', 'scope3_entries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_lock_closed_year ON %1$s', t);
    EXECUTE format('CREATE TRIGGER trg_%1$s_lock_closed_year BEFORE INSERT OR UPDATE OR DELETE ON %1$s
                    FOR EACH ROW EXECUTE FUNCTION entries_lock_closed_year()', t);
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_business_metric_values_lock_closed_year ON business_metric_values;
CREATE TRIGGER trg_business_metric_values_lock_closed_year
  BEFORE INSERT OR UPDATE OR DELETE ON business_metric_values
  FOR EACH ROW EXECUTE FUNCTION metric_values_lock_closed_year();

-- Moving the start month would move the edges of a closed year.
CREATE OR REPLACE FUNCTION organizations_year_start_locked()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.reporting_year_start IS DISTINCT FROM OLD.reporting_year_start
     AND EXISTS (SELECT 1 FROM (SELECT DISTINCT year FROM reporting_period_events WHERE organization_id = OLD.id) y
                  WHERE reporting_year_is_closed(OLD.id, y.year)) THEN
    RAISE EXCEPTION 'The reporting year start cannot change while a reporting year is closed: it would move the edges of that year. Reopen the closed years first.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_organizations_year_start_locked ON organizations;
CREATE TRIGGER trg_organizations_year_start_locked
  BEFORE UPDATE OF reporting_year_start ON organizations
  FOR EACH ROW EXECUTE FUNCTION organizations_year_start_locked();

-- ─── 4. Close, reopen, record figures ────────────────────────────────────────

-- The snapshot of a year's entries: the fields a change would show in. Kept
-- in step with SNAPSHOT_FIELDS in lib/period-close-core.ts.
CREATE OR REPLACE FUNCTION reporting_year_snapshot(p_org UUID, p_year INTEGER)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d_from DATE; d_to DATE;
BEGIN
  -- It returns entry data, so it does not rely on the revoked EXECUTE alone:
  -- a signed-in caller gets their own organization's snapshot or nothing.
  IF auth.uid() IS NOT NULL AND p_org IS DISTINCT FROM auth_org_id() THEN
    RAISE EXCEPTION 'Not your organization.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT make_date(p_year, COALESCE(reporting_year_start, 1), 1) INTO d_from FROM organizations WHERE id = p_org;
  d_to := (d_from + INTERVAL '1 year')::date;
  RETURN jsonb_build_object(
    'emission', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'entry_date', entry_date, 'site_id', site_id, 'scope', scope, 'source_type', source_type,
        'quantity', quantity, 'unit', unit, 'co2e_kg', co2e_kg, 'co2e_kg_location_based', co2e_kg_location_based,
        'data_quality', data_quality) ORDER BY id), '[]'::jsonb)
      FROM emission_entries
     WHERE organization_id = p_org AND deleted_at IS NULL AND entry_date >= d_from AND entry_date < d_to),
    'ehs', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'entry_date', entry_date, 'site_id', site_id, 'metric_type', metric_type, 'source_type', source_type,
        'quantity', quantity, 'unit', unit, 'data_quality', data_quality) ORDER BY id), '[]'::jsonb)
      FROM ehs_entries
     WHERE organization_id = p_org AND deleted_at IS NULL AND entry_date >= d_from AND entry_date < d_to),
    'scope3', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'entry_date', entry_date, 'site_id', site_id, 'category_number', category_number,
        'activity_value', activity_value, 'activity_unit', activity_unit, 'co2e_kg', co2e_kg,
        'data_quality', data_quality) ORDER BY id), '[]'::jsonb)
      FROM scope3_entries
     WHERE organization_id = p_org AND deleted_at IS NULL AND entry_date >= d_from AND entry_date < d_to),
    'metric', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'metric_key', metric_key, 'site_id', site_id, 'value', value) ORDER BY id), '[]'::jsonb)
      FROM business_metric_values
     WHERE organization_id = p_org AND deleted_at IS NULL AND reporting_year = p_year)
  );
END $$;

CREATE OR REPLACE FUNCTION close_reporting_year(p_year INTEGER, p_note TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  org UUID := auth_org_id();
  snap JSONB;
  ev UUID;
BEGIN
  IF org IS NULL THEN RAISE EXCEPTION 'Not signed in.' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF auth_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only an admin can close a reporting year.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_year IS NULL OR p_year < 1990 OR p_year > 2200 THEN RAISE EXCEPTION 'Not a reporting year.'; END IF;
  -- Exclusive: waits for entries being written into this year to commit.
  PERFORM pg_advisory_xact_lock(hashtext('broc-reporting-year:' || org::text || ':' || p_year::text));
  IF reporting_year_is_closed(org, p_year) THEN
    RAISE EXCEPTION 'The % reporting year is already closed.', p_year USING ERRCODE = 'check_violation';
  END IF;
  snap := reporting_year_snapshot(org, p_year);
  INSERT INTO reporting_period_events (organization_id, year, action, note, entries, entry_count, created_by)
  VALUES (org, p_year, 'close', NULLIF(btrim(coalesce(p_note, '')), ''), snap,
          jsonb_array_length(snap->'emission') + jsonb_array_length(snap->'ehs')
            + jsonb_array_length(snap->'scope3') + jsonb_array_length(snap->'metric'),
          auth.uid())
  RETURNING id INTO ev;
  RETURN ev;
END $$;

CREATE OR REPLACE FUNCTION reopen_reporting_year(p_year INTEGER, p_reason TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  org UUID := auth_org_id();
  ev UUID;
BEGIN
  IF org IS NULL THEN RAISE EXCEPTION 'Not signed in.' USING ERRCODE = 'insufficient_privilege'; END IF;
  IF auth_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only an admin can reopen a reporting year.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 10 THEN
    RAISE EXCEPTION 'Say why the year is being reopened; the reason stays on record.' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('broc-reporting-year:' || org::text || ':' || p_year::text));
  IF NOT reporting_year_is_closed(org, p_year) THEN
    RAISE EXCEPTION 'The % reporting year is not closed.', p_year USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO reporting_period_events (organization_id, year, action, note, created_by)
  VALUES (org, p_year, 'reopen', btrim(p_reason), auth.uid())
  RETURNING id INTO ev;
  RETURN ev;
END $$;

-- The headline figures are computed by the application (the same code the
-- reports use, lib/disclosure-metrics.ts) once the year is locked, then
-- recorded here. Once only: a close's figures are never rewritten.
CREATE OR REPLACE FUNCTION record_close_figures(p_event UUID, p_figures JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n INTEGER;
BEGIN
  IF auth_user_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only an admin can record a close.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_figures IS NULL OR jsonb_typeof(p_figures) <> 'object' THEN RAISE EXCEPTION 'No figures.'; END IF;
  UPDATE reporting_period_events
     SET figures = p_figures
   WHERE id = p_event AND organization_id = auth_org_id() AND action = 'close' AND figures IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE EXCEPTION 'That close already has its figures, or is not yours.' USING ERRCODE = 'check_violation'; END IF;
END $$;

REVOKE EXECUTE ON FUNCTION reporting_year_is_closed(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION reporting_year_of(UUID, DATE) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION assert_reporting_year_open(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION reporting_year_snapshot(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION close_reporting_year(INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION reopen_reporting_year(INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION record_close_figures(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION close_reporting_year(INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION reopen_reporting_year(INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION record_close_figures(UUID, JSONB) TO authenticated;

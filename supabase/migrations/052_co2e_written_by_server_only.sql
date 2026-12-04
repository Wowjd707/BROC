-- ============================================================
-- BROC — only the calculation writes a CO2e figure
-- Migration 052
-- ============================================================
-- What a person controls is the inputs: activity data, and the emission
-- factors behind it (custom factors, the Scope 3 factor library, an entry's
-- contractual factor). What they do not control is the arithmetic or its
-- result. Every emission, EHS and Scope 3 entry is priced by lib/entries.ts on
-- the server, on creation and on every correction.
--
-- Until now the database did not hold that line. RLS let an editor's session
-- INSERT and UPDATE entry rows, so a determined editor could write any co2e_kg
-- through the API. The audit log would have recorded it, but nothing stopped
-- it.
--
-- (The same policies also refused the one direct write the app made: the
-- browser's soft delete. The UPDATE policies of 002 say USING (... AND
-- deleted_at IS NULL) with no WITH CHECK, so Postgres checks the deleted row
-- against them and rejects it. Delete on the data entry screen has never
-- worked; it moves to the server here with everything else.)
--
-- From this migration:
--   * A signed-in user (the `authenticated` role the API runs requests as)
--     cannot insert or update an entry at all. Creating, correcting and
--     deleting are all done by the server (lib/entries.ts), which checks the
--     user's role, organization and every reference with their own session,
--     then writes with the service role.
--   * SQL functions running as their owner are unaffected.
--
-- The audit log still names the person. A service-role write has no
-- auth.uid(), so for these three tables record_audit() falls back to the
-- person the server recorded on the row: created_by on an insert,
-- corrected_by on a correction, deleted_by on a deletion. Only the server can
-- write those now, so the attribution can be trusted.
--
-- RE-RUNNABLE.
-- ============================================================

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['emission_entries', 'ehs_entries', 'scope3_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS deleted_by UUID', t);
  END LOOP;
END $$;

-- SECURITY INVOKER on purpose: current_user must be the caller's role. A
-- SECURITY DEFINER function writing entries runs as its owner and passes.
CREATE OR REPLACE FUNCTION entries_calculated_by_server()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Entries are created by the server, which calculates them. Add entries through the app or its /api/entries routes.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RAISE EXCEPTION 'Entries are corrected and deleted by the server, which recalculates them. Use Correct or Delete in the app, or the /api/entries routes.'
    USING ERRCODE = 'insufficient_privilege';
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['emission_entries', 'ehs_entries', 'scope3_entries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_calculated_by_server ON %1$s', t);
    EXECUTE format('CREATE TRIGGER trg_%1$s_calculated_by_server BEFORE INSERT OR UPDATE ON %1$s
                    FOR EACH ROW EXECUTE FUNCTION entries_calculated_by_server()', t);
  END LOOP;
END $$;

-- record_audit() as in 037, with the attribution fallback for entries.
CREATE OR REPLACE FUNCTION record_audit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_org   UUID;
  v_body  JSONB;
  v_actor UUID := auth.uid();
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_org  := OLD.organization_id;
    v_body := to_jsonb(OLD);
  ELSIF TG_OP = 'INSERT' THEN
    v_org  := NEW.organization_id;
    v_body := to_jsonb(NEW);
  ELSE -- UPDATE
    v_org  := NEW.organization_id;
    v_body := jsonb_build_object('old', to_jsonb(OLD), 'new', to_jsonb(NEW));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = v_org) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- Entries are written by the server with the service role (migration 052),
  -- which has no auth.uid(); the server records the person on the row.
  IF v_actor IS NULL AND TG_TABLE_NAME IN ('emission_entries', 'ehs_entries', 'scope3_entries') THEN
    IF TG_OP = 'INSERT' THEN
      v_actor := (to_jsonb(NEW)->>'created_by')::uuid;
    ELSIF TG_OP = 'UPDATE'
          AND (to_jsonb(OLD)->>'deleted_at') IS NULL AND (to_jsonb(NEW)->>'deleted_at') IS NOT NULL THEN
      v_actor := (to_jsonb(NEW)->>'deleted_by')::uuid;
    ELSIF TG_OP = 'UPDATE'
          AND (to_jsonb(NEW)->>'corrected_at') IS DISTINCT FROM (to_jsonb(OLD)->>'corrected_at') THEN
      v_actor := (to_jsonb(NEW)->>'corrected_by')::uuid;
    END IF;
  END IF;

  INSERT INTO audit_log (organization_id, user_id, table_name, record_id, action, changes)
  VALUES (v_org, v_actor, TG_TABLE_NAME, COALESCE(NEW.id, OLD.id), LOWER(TG_OP), v_body);

  RETURN COALESCE(NEW, OLD);
END;
$$;

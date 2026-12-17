-- ============================================================
-- BROC — a daily cap on AI requests per organization
-- Migration 062
-- ============================================================
-- Each deployment calls its AI provider with its own key, so every request
-- is the operator's cost. Nothing bounded that: a script looping on an AI
-- route, or a compromised account, could run up a bill overnight. This keeps
-- one counter per organization per day (UTC), and claim_ai_call() takes one
-- request from the day's allowance, atomically, before the server calls the
-- provider. The allowance is AI_DAILY_LIMIT (lib/ai/usage.ts): 500 a day by
-- default, far above any person's working day, and 0 to turn the cap off.
--
-- The counter is written only through the function, which takes the
-- organization from the session; nobody can reset or raise it from the
-- browser. Members can read their organization's own counts.
--
-- RE-RUNNABLE.
-- ============================================================

CREATE TABLE IF NOT EXISTS ai_usage (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  day             DATE NOT NULL,
  calls           INTEGER NOT NULL DEFAULT 0 CHECK (calls >= 0),
  PRIMARY KEY (organization_id, day)
);

ALTER TABLE ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_usage_select_own_org" ON ai_usage;
CREATE POLICY "ai_usage_select_own_org" ON ai_usage
  FOR SELECT USING (organization_id = auth_org_id());

GRANT SELECT ON ai_usage TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON ai_usage FROM anon, authenticated;

-- True if the request may go ahead (and is counted), false if the day's
-- allowance is spent or the caller has no active organization.
CREATE OR REPLACE FUNCTION claim_ai_call(daily_limit INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  org UUID := auth_org_id();
  today DATE := (now() AT TIME ZONE 'utc')::date;
  claimed INTEGER;
BEGIN
  IF org IS NULL OR daily_limit IS NULL OR daily_limit < 1 THEN
    RETURN FALSE;
  END IF;
  INSERT INTO ai_usage AS u (organization_id, day, calls)
  VALUES (org, today, 1)
  ON CONFLICT (organization_id, day)
    DO UPDATE SET calls = u.calls + 1 WHERE u.calls < daily_limit
  RETURNING calls INTO claimed;
  RETURN claimed IS NOT NULL;
END $$;

REVOKE ALL ON FUNCTION claim_ai_call(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION claim_ai_call(INTEGER) TO authenticated;

COMMENT ON TABLE ai_usage IS
  'AI requests per organization per UTC day, counted by claim_ai_call() before each provider call (migration 062).';

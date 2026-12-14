-- ============================================================
-- BROC — automatic reminders for site data requests
-- Migration 060
-- ============================================================
-- A request can chase its site contact on its own: every N days after it was
-- sent (or last reminded), up to a set number of times, until the figures
-- come back. The same two numbers, and the same rule, as a supplier survey's
-- reminders (migration 041, lib/survey-reminder-core.ts); the same daily job
-- sends both (app/api/cron/survey-reminders).
--
-- Set per request, when it is sent, so changing the schedule for next month
-- does not quietly start chasing people who were asked under another one.
--
-- RE-RUNNABLE.
-- ============================================================

ALTER TABLE site_data_requests ADD COLUMN IF NOT EXISTS reminder_interval_days INTEGER;
ALTER TABLE site_data_requests ADD COLUMN IF NOT EXISTS reminder_max INTEGER NOT NULL DEFAULT 3;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_data_requests_reminder_interval') THEN
    ALTER TABLE site_data_requests ADD CONSTRAINT site_data_requests_reminder_interval
      CHECK (reminder_interval_days IS NULL OR reminder_interval_days BETWEEN 1 AND 90);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'site_data_requests_reminder_max') THEN
    ALTER TABLE site_data_requests ADD CONSTRAINT site_data_requests_reminder_max
      CHECK (reminder_max BETWEEN 1 AND 20);
  END IF;
END $$;

-- The daily job looks for requests still waiting with a schedule set.
CREATE INDEX IF NOT EXISTS idx_site_data_requests_reminders
  ON site_data_requests (status) WHERE reminder_interval_days IS NOT NULL;

COMMENT ON COLUMN site_data_requests.reminder_interval_days IS
  'Days between automatic reminders; NULL means off (migration 060). Same rule as supplier surveys: lib/survey-reminder-core.ts.';

-- ============================================================
-- BROC — how an imported file's columns were read
-- Migration 056
-- ============================================================
-- A file laid out by another tool (a platform export, a utility portal
-- download) is matched to BROC's fields before it is staged: which column is
-- the site, how its dates are written, whether it has one column per month.
-- The matching decides every figure in the batch, so it is kept with the batch
-- as part of the record, next to the adjustments each row already carries.
--
-- NULL for a batch staged from BROC's own template, which needs no matching.
-- The value is the mapping as confirmed, plus a plain-language description
-- (lib/column-mapping-core.ts, describeMapping).
--
-- RE-RUNNABLE.
-- ============================================================

ALTER TABLE import_batches ADD COLUMN IF NOT EXISTS column_mapping JSONB;

COMMENT ON COLUMN import_batches.column_mapping IS
  'How a file not in BROC''s template was read: column matches, values set for every row, month columns, date order, decimal mark, who proposed it. NULL for a template file.';

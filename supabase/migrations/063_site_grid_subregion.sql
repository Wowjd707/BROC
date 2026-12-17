-- ============================================================
-- BROC — each site's own electricity grid, and exact refrigerant blends
-- Migration 063
-- ============================================================
--
-- 1. sites.egrid_subregion
--
-- Location-based Scope 2 for a US site was priced ZIP → US national average.
-- The ZIP table holds 14 ZIP codes, so nearly every real site fell through to
-- the national average (0.3497 kg/kWh): a Knoxville plant on SRTV (0.4097)
-- came out 15% low, a Seattle one on NWPP (0.2882) 21% high. Each entry
-- recorded "US national average" as its basis, but nothing asked anyone to
-- fix it.
--
-- A site now names its eGRID subregion, and that choice wins over the ZIP
-- table (lib/emission-factors.ts). The value must be a subregion the
-- reference table holds: a misspelt one would otherwise price nothing, or
-- quietly fall back to the average this column exists to avoid.
--
-- 2. Refrigerant blends computed from their components, unrounded
--
-- 038 stored each blend's GWP rounded to a whole number (R-410A 2256 where
-- 0.5 × 771 + 0.5 × 3740 = 2255.5) and HFO-1234yf as 0.50 for 0.501, because
-- the column held two decimals. Small, but a reviewer rebuilding a figure
-- from the GHG Protocol table gets a different number from the one stored.
-- The column now holds four decimals, and the blends are computed here from
-- the pure-gas rows already in the table, so no blend value is typed in.
-- R-422D is left as 038 set it: one of its components, R-600a, is not in the
-- table.
--
-- Existing entries keep the factor they were priced with. Recalculate them
-- from the Emission factors page to apply these.
--
-- RE-RUNNABLE.
-- ============================================================

ALTER TABLE sites ADD COLUMN IF NOT EXISTS egrid_subregion VARCHAR(10);

COMMENT ON COLUMN sites.egrid_subregion IS
  'eGRID subregion for location-based Scope 2 (e.g. SRVC). Takes precedence over the ZIP lookup. Must exist in scope2_emission_factors.';

CREATE OR REPLACE FUNCTION sites_check_egrid_subregion()
RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.egrid_subregion IS NOT NULL THEN
    NEW.egrid_subregion := upper(btrim(NEW.egrid_subregion));
    IF NEW.egrid_subregion = '' THEN
      NEW.egrid_subregion := NULL;
    ELSIF NOT EXISTS (
      SELECT 1 FROM scope2_emission_factors
      WHERE factor_type = 'electricity'
        AND geographic_scope = 'egrid_subregion'
        AND geographic_identifier = NEW.egrid_subregion
    ) THEN
      RAISE EXCEPTION 'Unknown eGRID subregion "%". Choose one of the subregions in the emission factor table.', NEW.egrid_subregion
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sites_egrid_subregion ON sites;
CREATE TRIGGER trg_sites_egrid_subregion
  BEFORE INSERT OR UPDATE OF egrid_subregion ON sites
  FOR EACH ROW EXECUTE FUNCTION sites_check_egrid_subregion();

-- ── Refrigerants ──────────────────────────────────────────────────────────
ALTER TABLE refrigerant_factors ALTER COLUMN gwp_100_year TYPE NUMERIC(12,4);

-- HFO-1234yf: 0.501 (GHG Protocol GWP table, Aug 2024, AR6), which 038 could
-- only store as 0.50.
UPDATE refrigerant_factors SET gwp_100_year = 0.501
WHERE refrigerant_code = 'R-1234yf' AND gwp_100_year <> 0.501;

-- Mass-weighted from the pure gases' AR6 values (ASHRAE 34 compositions, as
-- 038 used). Every component is read from this table.
DROP TABLE IF EXISTS pg_temp.blend_components;
CREATE TEMP TABLE blend_components (blend text, component text, mass_fraction numeric);
INSERT INTO blend_components VALUES
  ('R-410A', 'R-32',  0.50), ('R-410A', 'R-125',  0.50),
  ('R-404A', 'R-125', 0.44), ('R-404A', 'R-143a', 0.52), ('R-404A', 'R-134a', 0.04),
  ('R-407C', 'R-32',  0.23), ('R-407C', 'R-125',  0.25), ('R-407C', 'R-134a', 0.52),
  ('R-407A', 'R-32',  0.20), ('R-407A', 'R-125',  0.40), ('R-407A', 'R-134a', 0.40),
  ('R-507A', 'R-125', 0.50), ('R-507A', 'R-143a', 0.50),
  ('R-513A', 'R-1234yf', 0.56), ('R-513A', 'R-134a', 0.44);

UPDATE refrigerant_factors AS f SET gwp_100_year = b.gwp
FROM (
  SELECT bc.blend, sum(bc.mass_fraction * r.gwp_100_year) AS gwp,
         count(*) AS found,
         (SELECT count(*) FROM blend_components x WHERE x.blend = bc.blend) AS expected
  FROM blend_components bc
  JOIN refrigerant_factors r ON r.refrigerant_code = bc.component
  GROUP BY bc.blend
) b
WHERE f.refrigerant_code = b.blend
  AND b.found = b.expected            -- every component present, or leave it alone
  AND f.gwp_100_year <> round(b.gwp, 4);

DROP TABLE IF EXISTS pg_temp.blend_components;

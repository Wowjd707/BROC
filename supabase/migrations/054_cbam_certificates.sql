-- ============================================================
-- BROC — CBAM certificates: purchases, holdings and the quarterly check
-- Migration 054
-- ============================================================
-- Regulation (EU) 2023/956 as amended by Regulation (EU) 2025/2083:
--
--   * Art. 20(1): Member States sell CBAM certificates on a common central
--     platform from 1 February 2027.
--   * Art. 21(1a): certificates for 2026 embedded emissions are priced at the
--     quarterly average EU ETS auction closing price of the quarter in which
--     the goods were imported.
--   * Art. 22(1): by 30 September each year, first in 2027 for 2026, the
--     declarant surrenders the certificates for the preceding year.
--   * Art. 22(2): from 2027, at the end of each quarter, the declarant's
--     account holds certificates for at least 50% of the embedded emissions in
--     all goods imported since the start of the calendar year, measured
--     against default values without the mark-up, or the certificates
--     surrendered for the preceding year for the same goods and origin, with
--     the free allocation adjustment taken into account.
--   * Art. 22(2a): that obligation is met by the end of the quarter after the
--     one in which the 50-tonne threshold is exceeded.
--   * Art. 23(1): a repurchase request is made by 31 October. Art. 23(2a):
--     certificates bought for 2026 may only be repurchased in 2027.
--   * Art. 24: on 1 November the Commission cancels, without compensation,
--     certificates bought in the year before the previous one; on 1 November
--     2027, those bought for 2026.
--
--   cbam_certificate_transactions — the declarant's own record of what it
--                                   bought, surrendered, had repurchased or
--                                   lost to cancellation, as the registry
--                                   shows it. BROC does not buy anything.
--   cbam_holding_checks           — the registry's figure for a quarter's 50%
--                                   requirement, when the declarant has it.
--                                   Without one, BROC estimates from the
--                                   recorded imports and says so: the
--                                   registry's basis (above) is not the
--                                   declared emissions.
--
-- RE-RUNNABLE.
-- ============================================================

CREATE TABLE IF NOT EXISTS cbam_certificate_transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE DEFAULT auth_org_id(),
  kind                TEXT NOT NULL CHECK (kind IN ('purchase', 'surrender', 'repurchase', 'cancellation')),
  transaction_date    DATE NOT NULL,
  -- The calendar year of imports whose emissions these certificates cover.
  -- Certificates bought in 2027 for 2026 are kept apart from those bought for
  -- 2027 (Art. 22(1), 23(2a), 24(2)).
  emissions_year      INT NOT NULL CHECK (emissions_year >= 2026),
  -- Certificates are whole units: one per tonne of CO2e.
  quantity            INT NOT NULL CHECK (quantity > 0),
  -- EUR per certificate: what was paid on a purchase, or refunded on a
  -- repurchase. Required on a purchase so the year's cost adds up.
  price_eur           NUMERIC(10, 2) CHECK (price_eur IS NULL OR price_eur >= 0),
  registry_reference  TEXT,
  notes               TEXT,
  created_by          UUID DEFAULT auth.uid(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cbam_cert_tx_purchase_priced CHECK (kind <> 'purchase' OR price_eur IS NOT NULL),
  -- Nothing is on sale before 1 February 2027 (Art. 20(1)), and nothing can be
  -- surrendered, repurchased or cancelled before it was bought.
  CONSTRAINT cbam_cert_tx_not_before_sales CHECK (transaction_date >= DATE '2027-02-01'),
  -- Certificates for a year cannot be bought before that year starts.
  CONSTRAINT cbam_cert_tx_year_started CHECK (extract(year FROM transaction_date)::INT >= emissions_year)
);

CREATE INDEX IF NOT EXISTS idx_cbam_cert_tx_org_year ON cbam_certificate_transactions(organization_id, emissions_year, transaction_date);

CREATE TABLE IF NOT EXISTS cbam_holding_checks (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE DEFAULT auth_org_id(),
  -- The quarterly obligation starts in 2027 (Art. 22(2)).
  year                   INT NOT NULL CHECK (year >= 2027),
  quarter                INT NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  -- Certificates the registry says must be on the account at the quarter end.
  required_certificates  NUMERIC(18, 3) NOT NULL CHECK (required_certificates >= 0),
  source                 TEXT NOT NULL CHECK (btrim(source) <> ''),
  notes                  TEXT,
  created_by             UUID DEFAULT auth.uid(),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, year, quarter)
);

-- ─── Triggers ────────────────────────────────────────────────────────────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['cbam_certificate_transactions', 'cbam_holding_checks'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%1$s_updated_at ON %1$s', t);
    EXECUTE format('CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON %1$s FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit_%1$s ON %1$s', t);
    EXECUTE format('CREATE TRIGGER trg_audit_%1$s AFTER INSERT OR UPDATE OR DELETE ON %1$s FOR EACH ROW EXECUTE FUNCTION record_audit()', t);
  END LOOP;
END $$;

-- ─── RLS ─────────────────────────────────────────────────────────────────────
-- Same shape as the other CBAM tables (046): everyone in the organization
-- reads, admins and editors write, only an admin deletes.
ALTER TABLE cbam_certificate_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cbam_holding_checks ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['cbam_certificate_transactions', 'cbam_holding_checks'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%1$s_select_own_org" ON %1$s', t);
    EXECUTE format('CREATE POLICY "%1$s_select_own_org" ON %1$s FOR SELECT USING (organization_id = auth_org_id())', t);
    EXECUTE format('DROP POLICY IF EXISTS "%1$s_insert_editor" ON %1$s', t);
    EXECUTE format('CREATE POLICY "%1$s_insert_editor" ON %1$s FOR INSERT WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN (''admin'', ''editor''))', t);
    EXECUTE format('DROP POLICY IF EXISTS "%1$s_update_editor" ON %1$s', t);
    EXECUTE format('CREATE POLICY "%1$s_update_editor" ON %1$s FOR UPDATE USING (organization_id = auth_org_id() AND auth_user_role() IN (''admin'', ''editor'')) WITH CHECK (organization_id = auth_org_id() AND auth_user_role() IN (''admin'', ''editor''))', t);
    EXECUTE format('DROP POLICY IF EXISTS "%1$s_delete_admin" ON %1$s', t);
    EXECUTE format('CREATE POLICY "%1$s_delete_admin" ON %1$s FOR DELETE USING (organization_id = auth_org_id() AND auth_user_role() = ''admin'')', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON cbam_certificate_transactions, cbam_holding_checks TO authenticated;

-- ─── Capability map ──────────────────────────────────────────────────────────
UPDATE regulatory_capabilities
SET description = 'Each import of a CBAM good with its embedded emissions and their source, the 50-tonne threshold for the year, the annual declaration pack, and the certificates bought, held and surrendered, with the quarterly 50% holding check from 2027. The declaration is submitted, and certificates bought, in the CBAM registry.'
WHERE item_code = 'CBAM' AND capability_key = 'cbam_calculator' AND route = '/products/cbam';

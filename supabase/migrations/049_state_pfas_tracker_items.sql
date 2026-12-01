-- ============================================================
-- BROC — Minnesota and Maine PFAS laws in the regulatory tracker
-- Migration 049
-- ============================================================
-- The PFAS tab on each part (048) flags parts that Minnesota's and Maine's
-- PFAS-in-products laws touch, with the rules kept in lib/pfas-core.ts. This
-- adds the same two laws to the regulatory tracker, so their sources are on
-- the source watch and a change to either is picked up there, and links both
-- to the PFAS declarations feature in the capability map.
--
-- Researched against the statute texts and the state agencies' own pages on
-- 24 November 2026 (see docs/REGULATORY_CONTENT.md: nothing from memory).
-- The codes match `REGIMES` in lib/pfas-core.ts; keep them the same.
--
-- RE-RUNNABLE. ON CONFLICT DO NOTHING on purpose: once loaded, a tracker
-- entry is data that people update through the review queue, and a re-run of
-- this file must not put back the wording it started with.
-- ============================================================

INSERT INTO regulatory_items
  (code, name, category, jurisdiction, topics, stage, status_summary, key_points,
   next_milestone, next_milestone_date, next_milestone_note,
   confidence, confidence_note, sources, last_verified, display_order)
VALUES
  ('US-MN-PFAS',
   'Minnesota PFAS in products - Amara''s Law (Minn. Stat. § 116.943)',
   'chemicals', 'United States - Minnesota', ARRAY['chemicals', 'products']::TEXT[], 'applying',
   'Reporting is live: manufacturers of products sold in Minnesota with intentionally added PFAS owed initial reports by 15 September 2026 (14 December 2026 with an extension), then a report each 1 February. Eleven consumer categories have been prohibited since 2025, and from 1 January 2032 any product with intentionally added PFAS is prohibited unless the MPCA has determined by rule that the use is currently unavoidable.',
   '["Who reports: a manufacturer of a product sold, offered for sale or distributed in Minnesota that contains intentionally added PFAS. Pesticides and soil amendments report to the MDA; everything else to the MPCA. Products manufactured before 1 July 2023 are excluded (subd. 2, as amended in 2026).",
     "When: initial reports were due 15 September 2026; manufacturers who requested and received an extension report by 14 December 2026. Subsequent reports are due 1 February each year, and a report is updated on a significant change.",
     "What: a description of the product with a UPC, SKU or other code; the purpose of each PFAS, including in components; the amount of each PFAS by CAS number; and the manufacturer''s contact details. Detail and fees are in Minn. R. ch. 7026, adopted 8 December 2025.",
     "Prohibited since 1 January 2025 with intentionally added PFAS: carpets or rugs, cleaning products, cookware, cosmetics, dental floss, fabric treatments, juvenile products, menstruation products, textile furnishings, ski wax and upholstered furniture.",
     "From 1 January 2032: any product with intentionally added PFAS, unless the MPCA has determined by rule that the use is a currently unavoidable use. Medical devices, drugs and other FDA-regulated products are exempt from the prohibitions but are still reported.",
     "Outside the section entirely: used products, and products where federal law governs PFAS in a way that preempts the state."]'::jsonb,
   'Initial reports due for manufacturers granted an extension', '2026-12-14',
   'Then reports each 1 February. The currently unavoidable use rule is still being written: the MPCA published draft rule concepts on 26 February 2026; no proposed rule date is announced.',
   'confirmed',
   'CONFIRMED against the 2026 Minnesota Statutes text and the MPCA''s reporting and prohibition pages, read 24 November 2026. The statute still says reports are due on or before 1 January 2026; the MPCA set the later dates under its power to extend (subd. 3). The reporting system and fee amounts were not on the pages read and are left out.',
   '[{"label": "Minn. Stat. § 116.943 (2026)", "url": "https://www.revisor.mn.gov/statutes/cite/116.943", "dated": "2026-11-24"},
     {"label": "MPCA - PFAS use prohibitions and reporting", "url": "https://www.pca.state.mn.us/air-water-land-climate/pfas-use-prohibitions-and-reporting", "dated": "2026-11-24"},
     {"label": "MPCA - PFAS in products: reporting and fees", "url": "https://www.pca.state.mn.us/get-engaged/pfas-in-products-reporting-and-fees", "dated": "2026-11-24"},
     {"label": "MPCA - Currently unavoidable use rule concepts (26 February 2026)", "url": "https://www.pca.state.mn.us/sites/default/files/c-pfas-rule3-05.pdf", "dated": "2026-02-26"}]'::jsonb,
   '2026-11-24', 233),

  ('US-ME-PFAS',
   'Maine products containing PFAS (38 M.R.S. § 1614)',
   'chemicals', 'United States - Maine', ARRAY['chemicals', 'products']::TEXT[], 'applying',
   'Maine prohibits PFAS in products category by category (2023, 2026 and 2029) and, from 1 January 2032, in any product with intentionally added PFAS unless the use is designated currently unavoidable by rule; HVAC and refrigeration equipment follow in 2040. Notification now applies only to products covered by a currently unavoidable use designation.',
   '["Prohibited with intentionally added PFAS since 1 January 2023: carpets or rugs and fabric treatments. Since 1 January 2026: cleaning products, cookware, cosmetics, dental floss, juvenile products, menstruation products, textile articles (with exceptions), ski wax and upholstered furniture.",
     "From 1 January 2029: artificial turf, and outdoor apparel for severe wet conditions unless it carries the disclosure \"Made with PFAS chemicals\".",
     "From 1 January 2032: any other product with intentionally added PFAS, unless the use is a currently unavoidable use designated by rule. HVAC and refrigeration equipment, refrigerants, foams and aerosol propellants are excluded until 1 January 2040.",
     "Notification: only manufacturers of products covered by a currently unavoidable use designation submit a PFAS Notification Form, with a fee, to keep selling them. Manufacturers with 100 or fewer employees are exempt. The general notification once scheduled for 1 January 2025 was eliminated.",
     "Currently unavoidable use: the PFAS must be essential to the product and alternatives not reasonably available; a designation exempts the product for at least five years. Proposals for the 2029, 2032 and 2040 prohibitions are made no earlier than 60 months and no later than 18 months before the prohibition starts.",
     "Exempt (subsection 4) include: products where federal law preempts the state, packaging, used products, FDA-regulated medical products, motor vehicles and equipment under a federal safety standard, watercraft, semiconductors and the equipment to make them, and nonconsumer electronics and laboratory equipment."]'::jsonb,
   'Window opens for currently unavoidable use proposals for the 2032 prohibition', '2027-01-01',
   'Worked out from DEP''s rule of no earlier than 60 months before the prohibition; the window closes 18 months before, on 1 July 2030. Proposals for the 2029 prohibitions close 1 July 2027. DEP said it intended to start a CUU rulemaking in late spring 2026, with another anticipated in 2027.',
   'confirmed',
   'CONFIRMED against 38 M.R.S. § 1614 (as last amended by P.L. 2025, c. 67) and Maine DEP''s PFAS in Products page, read 24 November 2026. Not confirmed: whether DEP''s 2026 currently unavoidable use rulemaking has been proposed or adopted. The proposal-window dates are calculated, not published.',
   '[{"label": "38 M.R.S. § 1614", "url": "https://legislature.maine.gov/statutes/38/title38sec1614.html", "dated": "2026-11-24"},
     {"label": "Maine DEP - PFAS in Products", "url": "https://www.maine.gov/dep/spills/topics/pfas/PFAS-products/", "dated": "2026-11-24"}]'::jsonb,
   '2026-11-24', 236)
ON CONFLICT (code) DO NOTHING;

-- The PFAS declarations feature serves both laws, as it serves TSCA and the
-- EU restriction (048).
INSERT INTO regulatory_capabilities
  (item_code, capability_key, label, description, route, probe, probe_arg, necessity, display_order)
SELECT r.code, 'pfas_declarations', 'PFAS declarations per part',
       'Whether each part contains intentionally added PFAS, the substances with CAS numbers, the evidence, and the markets it is sold into; the PFAS dashboard shows which parts each regime touches.',
       '/products/pfas', 'pfas_declarations', NULL, 'required', 5
FROM regulatory_items r
WHERE r.code IN ('US-MN-PFAS', 'US-ME-PFAS')
ON CONFLICT (item_code, capability_key) DO UPDATE SET
  label = EXCLUDED.label, description = EXCLUDED.description, route = EXCLUDED.route,
  probe = EXCLUDED.probe, probe_arg = EXCLUDED.probe_arg, necessity = EXCLUDED.necessity,
  display_order = EXCLUDED.display_order;

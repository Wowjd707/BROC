-- ============================================================
-- BROC — EUDR tracker entry brought up to date
-- Migration 055
-- ============================================================
-- The EUDR entry seeded by migration 024 was verified on 4 September 2026,
-- when Delegated Regulation (EU) 2026/2102 (the Annex I product-scope act)
-- was still in Parliament and Council scrutiny. It has since been published
-- (OJ, 17 September 2026) and applies from 18 September 2026, with its
-- additions from 30 December 2027. This rewrites the entry from those texts.
--
-- Researched on 8 December 2026 against EUR-Lex (the consolidated text of
-- Regulation (EU) 2023/1115 of 18 September 2026 and its amending acts) and
-- the Commission's EUDR page; see docs/REGULATORY_CONTENT.md: nothing from
-- memory. The code lists themselves are in
-- supabase/content/scope-packs/eu-cbam-eudr-2026-11.sql, checked against the
-- same consolidated text; EUR-Lex shows no later amendment.
--
-- Only an entry nobody has touched is rewritten: last_verified is still the
-- seed's 2026-09-04. An entry someone has reviewed or edited through the
-- review queue carries a later date, and is left exactly as it is.
--
-- RE-RUNNABLE: the second run finds last_verified = 2026-12-08 and changes
-- nothing; the feed entry is ON CONFLICT DO NOTHING.
-- ============================================================

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = 'Applies from 30 December 2026 to large and medium operators, and to micro and small operators already covered by the EU Timber Regulation; other micro and small operators follow on 30 June 2027. Annex I was rewritten by Delegated Regulation (EU) 2026/2102: its removals have applied since 18 September 2026, its additions apply from 30 December 2027.',
  key_points = '["Application: 30 December 2026 for large and medium operators and for micro and small operators already covered by the EU Timber Regulation; 30 June 2027 for other micro and small operators (Art. 38, as amended by Regulations (EU) 2024/3234 and 2025/2650).",
    "Commodities: cattle, cocoa, coffee, oil palm, rubber, soya and wood, and the products made from them listed in Annex I. Printed matter (ex 49) was removed by Regulation (EU) 2025/2650.",
    "Delegated Regulation (EU) 2026/2102, published 17 September 2026 and applying from 18 September 2026, removed cattle hides, skins and leather (ex 4101, ex 4104, ex 4107) and the vulcanised rubber entries ex 4010 and ex 4016; narrowed 4012 to tyre treads (4012 90 30) and soya beans to those not for sowing (1201 90 00); and replaced ex 9401 with six listed subheadings.",
    "The same act adds products from 30 December 2027, among them coffee extracts, essences and concentrates (2101 11 00), frozen cattle tongues and further products made using oil palm.",
    "Country benchmarking: Implementing Regulation (EU) 2025/1093 (adopted 22 May 2025) classes countries as low, standard or high risk; low-risk sourcing gets simplified due diligence. The Commission page shows no 2026 revision of the list."]'::jsonb,
  next_milestone = 'Application for large and medium operators',
  next_milestone_date = DATE '2026-12-30',
  next_milestone_note = 'Then 30 June 2027 for other micro and small operators, and 30 December 2027 for the products Delegated Regulation (EU) 2026/2102 adds.',
  confidence = 'confirmed',
  confidence_note = 'CONFIRMED against EUR-Lex (consolidated text of 18.9.2026, which lists Regulations (EU) 2024/3234 and 2025/2650 and Delegated Regulation (EU) 2026/2102 as the amending acts) and the Commission EUDR page, read 8 December 2026. NOT VERIFIED: which countries the benchmarking list places in each risk class.',
  sources = '[{"label": "Regulation (EU) 2023/1115, consolidated text of 18.9.2026 (EUR-Lex)", "url": "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:02023R1115-20260918", "dated": "2026-12-08"},
    {"label": "Regulation (EU) 2023/1115, all versions and amending acts (EUR-Lex)", "url": "https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32023R1115", "dated": "2026-12-08"},
    {"label": "Commission EUDR page", "url": "https://environment.ec.europa.eu/topics/forests/deforestation/regulation-deforestation-free-products_en", "dated": "2026-12-08"},
    {"label": "Implementing Regulation (EU) 2025/1093 (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/reg_impl/2025/1093/oj/eng", "dated": "2025-05-22"}]'::jsonb,
  last_verified = DATE '2026-12-08',
  updated_at = NOW()
WHERE code = 'EUDR' AND last_verified = DATE '2026-09-04';

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url)
SELECT 'EUDR', DATE '2026-09-17',
  'Annex I amended by Delegated Regulation (EU) 2026/2102',
  'Leather and some vulcanised rubber articles leave the scope from 18 September 2026; tyres and soya beans are narrowed; additions such as soluble coffee apply from 30 December 2027.',
  'https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:32023R1115'
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'EUDR')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

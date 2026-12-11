-- ============================================================
-- BROC — regulatory tracker refresh, December 2026
-- Migration 057
-- ============================================================
-- Twenty tracker entries were last verified on 4 September 2026 and the
-- tracker had begun flagging them for re-verification. Each was re-checked
-- on 11 December 2026 against current primary sources (court opinions,
-- the Federal Register, EUR-Lex, the Council register, the standard-setters'
-- own pages), or against the closest reliable source where the primary
-- could not be fetched, which each confidence_note says. See
-- docs/REGULATORY_CONTENT.md: nothing here is from memory.
--
-- What changed most: the Ninth Circuit enjoined California SB 261 and SB 253
-- Scope 3 (9 Nov.); the revised ESRS were published (21 Sept.); ECHA's SEAC
-- adopted its final PFAS opinion (19 Nov.); a provisional deal extends CBAM
-- to 417 downstream products from 2028 (1 Dec.); the EU Taxonomy screening
-- criteria were rewritten (26 Nov.); the GHGRP 2025 deadline moved to
-- 10 March 2027. Entries with no change in substance are re-dated so the
-- tracker stops flagging them, with the re-check recorded in the note.
--
-- Only an entry nobody has touched is rewritten: last_verified is still the
-- seed's 2026-09-04. An entry someone has reviewed or edited carries a later
-- date and is left exactly as it is.
--
-- RE-RUNNABLE: the second run finds last_verified = 2026-12-11 and changes
-- nothing; feed entries are ON CONFLICT DO NOTHING.
-- ============================================================

UPDATE regulatory_items SET
  stage = 'drafting',
  status_summary = $t$The four GHG Protocol corporate workstreams and ISO 14064-1 are being merged into one co-branded standard. One integrated public consultation is planned for Q2 2027 and publication for Q4 2028.$t$,
  key_points = $j$["Announced 29 July 2026, building on the GHGP/ISO partnership of 9 September 2025. The consolidated standard covers the Corporate Standard (2004), Scope 2 Guidance (2015), Scope 3 Standard (2011), the Actions and Market Instruments workstream and ISO 14064-1.", "The separate Corporate Standard and Scope 3 consultation drafts were dropped in favour of the single integrated consultation.", "Approval needs both GHGP Steering Committee ratification and ISO/TC 207/SC 7 approval, a slower path than GHGP alone.", "The 2004 Corporate Standard, 2015 Scope 2 Guidance and 2011 Scope 3 Standard remain the documents to report against meanwhile. GHGP has not said this in so many words; it follows from there being no withdrawal notice."]$j$::jsonb,
  next_milestone = $t$Integrated public consultation on the consolidated draft$t$,
  next_milestone_date = DATE '2027-04-01',
  next_milestone_note = $t$Estimated Q2 2027; publication estimated Q4 2028. GHGP says the timeline may change, and it already slipped once in 2026.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from GHGP's announcement and FAQ, re-read 11 December 2026: consultation Q2 2027, publication Q4 2028, no later change announced.$t$,
  sources = $j$[{"label": "GHGP: Key Standard Development Updates (29 July 2026)", "url": "https://ghgprotocol.org/blog/ghg-protocol-announces-key-standard-development-updates", "dated": "2026-12-11"}, {"label": "GHGP: Key Standard Development Updates, FAQ (July 2026)", "url": "https://ghgprotocol.org/blog/ghg-protocol-announces-key-standard-development-updates-faq-resource", "dated": "2026-12-11"}, {"label": "GHGP Consolidated Standard Development Plan (29 July 2026)", "url": "https://ghgprotocol.org/sites/default/files/2026-07/Consolidated-StandardDevelopmentPlan(SDP)-2026.07.29.pdf", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'GHGP-CORP' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'consultation_closed',
  status_summary = $t$The consultation closed on 31 January 2026 with about 1,100 responses, and support for hourly matching and deliverability was mixed. A revised text is now due in the consolidated GHGP–ISO consultation in Q2 2027.$t$,
  key_points = $j$["The consultation ran from 20 October 2025 to 31 January 2026, with about 1,100 responses from 56 countries.", "Its headline proposal was hourly matching and deliverability requirements for market-based reporting, with flexibilities and phased implementation.", "Feedback was contested: objections cited audit burden, conflict with regional frameworks and missing hourly data, and deliverability drew substantial concern.", "A technical working group met for three days in November 2026 to work through the responses. How deliverability regions are drawn and how long legacy contracts are treated were still open (trade press, not a GHGP publication).", "No decision has been published. Do not plan on hourly matching being adopted as consulted."]$j$::jsonb,
  next_milestone = $t$Revised Scope 2 text in the consolidated consultation$t$,
  next_milestone_date = DATE '2027-04-01',
  next_milestone_note = $t$Estimated Q2 2027. There is no standalone Scope 2 publication.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the consultation dates, response count and character of the feedback (GHGP feedback summary) and for the Q2 2027 consolidated consultation (GHGP FAQ, re-read 11 December 2026). The November 2026 working-group detail is from Trellis, not GHGP.$t$,
  sources = $j$[{"label": "GHGP Scope 2 public consultation: summary of feedback (29 July 2026)", "url": "https://ghgprotocol.org/sites/default/files/2026-07/S2-PublicConsultationSummaryofFeedback-2026.07.29.pdf", "dated": "2026-09-04"}, {"label": "GHGP: Key Standard Development Updates, FAQ (July 2026)", "url": "https://ghgprotocol.org/blog/ghg-protocol-announces-key-standard-development-updates-faq-resource", "dated": "2026-12-11"}, {"label": "Trellis: The debate on GHG Protocol's electricity accounting revisions (12 Nov. 2026)", "url": "https://trellis.net/article/the-debate-on-ghg-protocols-electricity-accounting-revisions-is-far-from-over/", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'GHGP-S2' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'drafting',
  status_summary = $t$Phase 1 proposals of March 2026 would tighten Scope 3 boundary and data-quality rules considerably. The consultation draft comes with the consolidated standard in Q2 2027.$t$,
  key_points = $j$["A prescriptive 95% inclusion threshold would replace subjective materiality: at most 5% of Scope 3 could be excluded, and companies would have to quantify everything required to justify an exclusion.", "Emissions would be split by data type (primary or secondary), with verification status disclosed and supplier-data allocation limited to homogeneous suppliers.", "Category 15 would narrow to investments, with insurance and underwriting moving to a new Category 16. All investments would be required and investee Scope 3 would come into the boundary.", "GHGP says all of this may change before any consultation draft."]$j$::jsonb,
  next_milestone = $t$Consultation draft, via the consolidated standard$t$,
  next_milestone_date = DATE '2027-04-01',
  next_milestone_note = $t$Estimated Q2 2027. No separate Scope 3 date announced.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED as GHGP's published Phase 1 proposals; the Q2 2027 consolidated consultation re-checked in GHGP's FAQ on 11 December 2026. Confidence that the proposals survive unchanged is LOW: GHGP calls them provisional, and the ISO merger adds a further revision.$t$,
  sources = $j$[{"label": "GHGP Scope 3 Phase 1 progress update (31 March 2026)", "url": "https://ghgprotocol.org/sites/default/files/2026-03/S3-Phase1ProgressUpdate-20260331.pdf", "dated": "2026-09-04"}, {"label": "GHGP: Key Standard Development Updates, FAQ (July 2026)", "url": "https://ghgprotocol.org/blog/ghg-protocol-announces-key-standard-development-updates-faq-resource", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'GHGP-S3' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'finalised',
  status_summary = $t$Final and published, effective 1 January 2027: the one GHG Protocol item with a near-term effective date, and easy to miss among the consolidation news.$t$,
  key_points = $j$["Standard v1.0 was published on 30 January 2026; v1.1, issued in June 2026 with minor non-substantive edits, is the version to use. Companion guidance v1.0 was published in June 2026.", "It requires accounting for land use change (including deforestation), livestock, fertiliser, rice cultivation, biogenic product emissions and land carbon leakage.", "Reporting CO2 removals is optional, subject to integrity safeguards.", "It applies to companies that own or control land or buy agricultural products, and builds on the Corporate and Scope 3 Standards rather than replacing them."]$j$::jsonb,
  next_milestone = $t$Effective date$t$,
  next_milestone_date = DATE '2027-01-01',
  next_milestone_note = $t$GHGP does not say whether this means reporting periods beginning or ending on that date. A Forest Carbon Accounting Request for Information is announced on the standard page, which gave no closing date when re-checked.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from GHGP's standard page, re-read 11 December 2026: v1.1 current, effective 1 January 2027, no later news. NOT VERIFIED: the transition rule for reporting periods, which GHGP does not state.$t$,
  sources = $j$[{"label": "GHGP Land Sector and Removals Standard", "url": "https://ghgprotocol.org/land-sector-and-removals-standard", "dated": "2026-12-11"}, {"label": "GHGP: Land Sector and Removals Standard, what you need to know", "url": "https://ghgprotocol.org/blog/land-sector-and-removals-standard-what-you-need-know", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'GHGP-LSR' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'drafting',
  status_summary = $t$ISO 14064-1 is being folded into the joint GHG Protocol–ISO corporate standard. ISO 14068:2026, published in September 2026, replaced ISO 14068-1:2023 with a new title and number only.$t$,
  key_points = $j$["ISO 14068:2026, Climate change management — Carbon neutrality (edition 1, 2026-09), is published and replaces ISO 14068-1:2023. ISO states the edition only changes the title and number; the content is the same.", "ISO 14064-1 is one of the standards being consolidated into the joint GHG Protocol–ISO corporate standard: consultation planned for Q2 2027, publication for Q4 2028.", "ISO/TR 14069:2013 was withdrawn on 25 November 2025, replaced by ISO/TS 14064-4:2025.", "A joint GHGP/ISO product carbon footprint standard is also within the partnership; no product-level timeline has been released."]$j$::jsonb,
  next_milestone = $t$Consolidated GHG Protocol–ISO consultation$t$,
  next_milestone_date = DATE '2027-04-01',
  next_milestone_note = $t$Estimated Q2 2027. ISO 14064-1 has no date of its own.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from ISO's catalogue pages for ISO 14068:2026 (read 11 December 2026) and GHGP's FAQ on the joint timeline.$t$,
  sources = $j$[{"label": "ISO 14068:2026 (ISO catalogue)", "url": "https://www.iso.org/standard/14068", "dated": "2026-12-11"}, {"label": "ISO 14068 edition note (ISO catalogue, 94470)", "url": "https://www.iso.org/standard/94470.html", "dated": "2026-12-11"}, {"label": "GHGP: Key Standard Development Updates, FAQ (July 2026)", "url": "https://ghgprotocol.org/blog/ghg-protocol-announces-key-standard-development-updates-faq-resource", "dated": "2026-12-11"}, {"label": "ISO/TC 207/SC 7 projects under revision", "url": "https://committee.iso.org/sites/tc207sc7/home/projects/ongoing/under-revision.html", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'ISO-14064' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'finalised',
  status_summary = $t$Published on 11 June 2026; validation under V2.0 opens in February 2027. Companies renewing targets in 2026 or 2027 are told to keep using V1.3.1.$t$,
  key_points = $j$["Scope 1 and Scope 2 targets are now separate rather than combined, each covering 100% of its emissions.", "Scope 3 moves from fixed 67%/90% coverage to a significance test: every category that is 5% or more of categories 1–14 must be covered.", "New target types: asset transition targets (Scope 1), low-carbon electricity alignment targets (Scope 2), and supplier and customer alignment pathways (Scope 3).", "A Category A / Category B company split replaces the separate SME route. Removals become mandatory for Category A companies from 2035.", "SBTi published validation procedures and preparation resources for V2.0 on 1 October 2026."]$j$::jsonb,
  next_milestone = $t$Validation under V2.0 opens$t$,
  next_milestone_date = DATE '2027-02-01',
  next_milestone_note = $t$SBTi says February 2027 without a day. V2.0 becomes mandatory after the transition window; SBTi's sources disagree on when V1.3.1 closes ("end of 2027" against "31 January 2028"), so check the validation portal terms.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from SBTi's standard pages and its 1 October 2026 blog, re-read 11 December 2026. The V1.3.1 closing date is MEDIUM because SBTi's own sources disagree.$t$,
  sources = $j$[{"label": "SBTi Corporate Net-Zero Standard V2.0", "url": "https://sciencebasedtargets.org/corporate-net-zero-standard-v2", "dated": "2026-12-11"}, {"label": "SBTi: Countdown to validation (1 Oct. 2026)", "url": "https://sciencebasedtargets.org/blog/countdown-to-validation-new-resources-to-prepare-for-the-corporate-net-zero-standard-v2-0", "dated": "2026-12-11"}, {"label": "SBTi: The Corporate Net-Zero Standard V2.0 is here (11 June 2026)", "url": "https://sciencebasedtargets.org/blog/the-corporate-net-zero-standard-v2-0-is-here-what-comes-next", "dated": "2026-09-04"}, {"label": "Corporate Net-Zero Standard V2.0 (PDF)", "url": "https://files.sciencebasedtargets.org/production/files/Corporate-Net-Zero-Standard-version-2.pdf", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'SBTI-CNZS2' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$Both standards remain in force as issued. Targeted amendments to IFRS S2 take effect for periods beginning on or after 1 January 2027, and a nature-related disclosures Exposure Draft is out for comment until 19 February 2027.$t$,
  key_points = $j$["The December 2025 amendments give four reliefs: Category 15 limited to financed emissions; classification systems other than GICS permitted; clarified partial-entity jurisdictional relief; and relief from using the latest IPCC GWP values.", "Early application of the amendments is permitted. Consequential amendments were made to three SASB Standards.", "More than 40 jurisdictions have adopted or are introducing ISSB Standards (ISSB, March 2026), including Australia, Brazil, Canada, China, Japan, South Korea, Singapore, the UK and the EU.", "On 22 October 2026 the ISSB published an Exposure Draft of IFRS Sustainability Disclosure Practice Statement 1, Nature-related Disclosures, drawing on the TNFD framework. It would supplement IFRS S1 and S2, not amend them. Comments close on 19 February 2027."]$j$::jsonb,
  next_milestone = $t$IFRS S2 amendments effective$t$,
  next_milestone_date = DATE '2027-01-01',
  next_milestone_note = $t$Then 19 February 2027: comment deadline for the nature-related disclosures Exposure Draft.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from the IFRS Foundation's amendment release and the Exposure Draft page, read 11 December 2026. The adoption count is the ISSB's own, dated March 2026.$t$,
  sources = $j$[{"label": "ISSB issues targeted amendments to IFRS S2 (Dec. 2025)", "url": "https://www.ifrs.org/news-and-events/news/2025/12/issb-issues-targeted-amendments-ifrs-s2/", "dated": "2026-09-04"}, {"label": "Amendments to IFRS S2 (PDF)", "url": "https://www.ifrs.org/content/dam/ifrs/publications/amendments/english/2025/issb-2025-1-amendments-ifrs-s2.pdf", "dated": "2026-09-04"}, {"label": "ISSB Exposure Draft: Nature-related Disclosures, comment page", "url": "https://www.ifrs.org/projects/work-plan/biodiversity-ecosystems-and-ecosystem-services/ed-cl-nature-related-disclosures/", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'IFRS-S1S2' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$Both halves are now law. Omnibus I (Directive (EU) 2026/470) has been in force since 18 March 2026, and the revised ESRS, Delegated Regulation (EU) 2026/1563, were published on 21 September 2026 and apply to financial years from 1 January 2027.$t$,
  key_points = $j$["Scope is now over 1,000 employees AND over EUR 450m net turnover. Third-country parents: EUR 450m EU turnover with an EU subsidiary or branch above EUR 200m.", "First reporting is for financial years beginning on or after 1 January 2027 (reports published 2028). Non-EU ultimate parents from FY2028.", "Member States MAY exempt former wave 1 companies now out of scope from FY2025 and FY2026 reporting: a national option, so the answer differs by country.", "Delegated Regulation (EU) 2026/1563 replaces Annexes I and II of Delegated Regulation (EU) 2023/2772. It entered into force on 10 November 2026 and applies to financial years beginning on or after 1 January 2027; for a financial year starting in 2026 a company may keep the 2023 ESRS and use certain of the new reliefs.", "A voluntary standard for undertakings outside the CSRD, Delegated Regulation (EU) 2026/1560, was published the same day. Assurance stays limited, and sector-specific ESRS are no longer mandatory delegated acts."]$j$::jsonb,
  next_milestone = $t$CSRD transposition deadline$t$,
  next_milestone_date = DATE '2027-03-19',
  next_milestone_note = $t$First reports under the revised ESRS cover financial year 2027.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for Directive (EU) 2026/470 (Official Journal) and for the publication and entry into force of Delegated Regulation (EU) 2026/1563 (OJ L 2026/1563 of 21.9.2026; EEA register: in force 10.11.2026). HIGH for the 1 January 2027 application and the 2026 transitional choice, which are from professional summaries of the OJ text, not read directly.$t$,
  sources = $j$[{"label": "Delegated Regulation (EU) 2026/1563, revised ESRS (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/reg_del/2026/1563/oj", "dated": "2026-12-11"}, {"label": "Delegated Regulation (EU) 2026/1560, voluntary standard (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/reg_del/2026/1560/oj", "dated": "2026-12-11"}, {"label": "EEA-Lex: 32026R1563, dates", "url": "https://www.efta.int/eea-lex/32026r1563", "dated": "2026-12-11"}, {"label": "Directive (EU) 2026/470 (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/dir/2026/470/oj/eng", "dated": "2026-09-04"}, {"label": "IAS Plus: Revised ESRSs published in the Official Journal (21 Sept. 2026)", "url": "https://www.iasplus.com/en/news/2026/09/revised-esrs-oj", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'CSRD-ESRS' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'applying',
  status_summary = $t$The definitive regime has applied since 1 January 2026. Certificate sales open on 1 February 2027, and the first declaration and surrender for 2026 imports are due by 30 September 2027. A provisional deal of 1 December 2026 would add 417 downstream steel and aluminium products from 1 January 2028.$t$,
  key_points = $j$["Sectors: cement, iron and steel, aluminium, fertilisers, electricity, hydrogen.", "A single mass-based threshold of 50 tonnes per importer per year. Above it, importers must be authorised CBAM declarants; hydrogen and electricity importers must be authorised whatever the volume.", "Certificates are bought on the common central platform from February 2027 (Art. 20). Certificates for 2026 are priced at the quarterly average of EU ETS auction prices; from 2027 the price is a weekly average.", "Certificates to surrender are reduced by the free allocation adjustment (Art. 31, calculated under an implementing regulation adopted under Art. 31(2)) and by any carbon price paid in the country of origin (Art. 9).", "From 2027 there is a quarterly holding requirement of 50% of embedded emissions since the start of the year, checked at each quarter end.", "Downstream extension: Council and Parliament reached a provisional agreement on 1 December 2026 to add 417 steel- and aluminium-intensive downstream products from 1 January 2028 (the Commission had proposed about 180). Coreper endorsed it on 9 December 2026; both institutions must still adopt it formally, and the list of products is not yet published."]$j$::jsonb,
  next_milestone = $t$CBAM certificate sales open$t$,
  next_milestone_date = DATE '2027-02-01',
  next_milestone_note = $t$Declaration and surrender for 2026 imports due 30 September 2027. The downstream extension would apply from 1 January 2028 once formally adopted.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the sales start and pricing (Commission certificate-price page, Art. 20), the threshold (Commission definitive-regime page) and Art. 31, read 11 December 2026. HIGH for the downstream deal: provisional, reported by the Finnish Government's release of 9 December 2026 and trade press; the agreed text is not yet published.$t$,
  sources = $j$[{"label": "Commission: CBAM definitive regime", "url": "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-definitive-regime_en", "dated": "2026-12-11"}, {"label": "Commission: Price of CBAM certificates", "url": "https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/price-cbam-certificates_en", "dated": "2026-12-11"}, {"label": "Regulation (EU) 2025/2083 (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/reg/2025/2083/oj/eng", "dated": "2026-09-04"}, {"label": "Finnish Government: Council and Parliament agree to extend CBAM to downstream goods (9 Dec. 2026)", "url": "https://valtioneuvosto.fi/en/-/1410877/council-and-parliament-agree-to-extend-the-carbon-border-adjustment-mechanism-to-downstream-goods", "dated": "2026-12-11"}, {"label": "EUROMETAL: EU reaches deal on CBAM extension to downstream goods (Dec. 2026)", "url": "https://eurometal.net/eu-reaches-long-awaited-deal-on-cbam-extension-to-downstream-goods/", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'CBAM' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$Omnibus I substantially narrowed the CSDDD: scope is now 5,000+ employees and EUR 1.5bn turnover, application moves to 26 July 2029, and the harmonised civil liability regime and climate transition plan obligation are deleted.$t$,
  key_points = $j$["Scope: EU companies with over 5,000 employees AND over EUR 1.5bn net worldwide turnover; non-EU companies with EUR 1.5bn generated in the EU. The original thresholds were 1,000 employees and EUR 450m.", "Transposition by 26 July 2028; application unified at 26 July 2029. The staggered waves are gone.", "The EU harmonised civil liability regime is deleted, and so is the obligation to adopt and put into effect a climate transition plan.", "Due diligence may prioritise direct business partners. Penalties are capped at 3% of net worldwide turnover."]$j$::jsonb,
  next_milestone = $t$Commission general due diligence guidelines$t$,
  next_milestone_date = DATE '2027-07-26',
  next_milestone_note = $t$Transposition deadline 26 July 2028; application 26 July 2029.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from the Official Journal directive and the Council release; re-checked 11 December 2026 with no further amendment found. The 3% penalty cap is HIGH: stated in the Council release and secondary analysis, but the article text was not read directly.$t$,
  sources = $j$[{"label": "Directive (EU) 2026/470 (EUR-Lex)", "url": "https://eur-lex.europa.eu/eli/dir/2026/470/oj/eng", "dated": "2026-12-11"}, {"label": "Council: sign-off of the simplification package (24 Feb. 2026)", "url": "https://www.consilium.europa.eu/en/press/press-releases/2026/02/24/council-signs-off-simplification-of-sustainability-reporting-and-due-diligence-requirements-to-boost-eu-competitiveness/", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'CSDDD' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'applying',
  status_summary = $t$Regulation (EU) 2025/40 has applied since 12 August 2026, putting PFAS limits for food-contact packaging and heavy-metal limits into effect with no transition period. Much of the secondary legislation is still to come.$t$,
  key_points = $j$["Live now: PFAS limits in food-contact packaging of 25 ppb for any individual PFAS and 250 ppb for the sum (targeted analysis, excluding polymeric), plus 50 ppm total PFAS including polymeric.", "Also live: a 100 mg/kg limit on the sum of lead, cadmium, mercury and hexavalent chromium.", "No transition period: packaging made before 12 August 2026 but first placed on the market after it must comply.", "Harmonised labelling is NOT yet live: it applies from the later of 12 August 2028 or 24 months after the relevant implementing acts.", "The first delegated act, exempting pallet wrapping and straps from the 100% reuse target, was adopted on 25 February 2026. The Commission's implementation page lists further acts with due dates from 12 February 2026; industry bodies report the producer-register and labelling acts as late."]$j$::jsonb,
  next_milestone = $t$Main design obligations: recycled content, design for recycling, single-use bans$t$,
  next_milestone_date = DATE '2030-01-01',
  next_milestone_note = $t$Then 2035 (recycled-at-scale criteria), 2038 (minimum grade B) and 2040 (higher recycled content). Waste reduction targets: 5% per capita by 2030, 10% by 2035, 15% by 2040 against 2018.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the application date (Commission packaging page) and the pallet-wrapping delegated act (Commission news, 25 February 2026). HIGH for the PFAS thresholds, which come from specialist sources, not the OJ text. The lateness of other implementing acts is reported by industry bodies (EUROPEN), not the Commission.$t$,
  sources = $j$[{"label": "Commission: Packaging waste", "url": "https://environment.ec.europa.eu/topics/waste-and-recycling/packaging-waste_en", "dated": "2026-12-11"}, {"label": "Commission: PPWR implementation", "url": "https://green-forum.ec.europa.eu/packaging-and-packaging-waste-regulation-implementation_da", "dated": "2026-12-11"}, {"label": "Commission: Pallet wrapping and straps exempt from 100% reuse requirement (25 Feb. 2026)", "url": "https://environment.ec.europa.eu/news/pallet-wrapping-straps-exempt-100-reuse-requirement-2026-02-25_en", "dated": "2026-12-11"}, {"label": "Food Packaging Forum: PPWR PFAS limits apply from August 12", "url": "https://foodpackagingforum.org/news/ppwr-pfas-limits-apply-from-august-12", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'PPWR' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_negotiation',
  status_summary = $t$ECHA's scientific evaluation is finished: RAC (March 2026) and SEAC (final opinion, 19 November 2026) both support an EU-wide PFAS restriction, SEAC as a ban with use-specific derogations. Nothing is binding until the Commission drafts an amendment to REACH Annex XVII and Member States vote on it.$t$,
  key_points = $j$["Nothing is binding yet. This remains a restriction proposal from Denmark, Germany, the Netherlands, Norway and Sweden. Do not treat any PFAS ban date as fixed.", "RAC's final opinion (2 March 2026) favoured the strictest option on risk grounds: a full ban with an 18-month transition.", "SEAC adopted its final opinion by consensus on 19 November 2026: a ban with derogations for specific uses where costs to society outweigh the benefits, with transition periods. It backed reducing emissions from the uses that stay allowed, but found too little information to weigh the costs and benefits of some of the specific measures RAC recommended.", "Next, the Commission drafts the restriction for the REACH Committee, followed by Parliament and Council scrutiny. Final scope, limits, transition periods and derogations are decided then.", "The near-term PFAS exposure in the EU comes from the PPWR food-contact packaging limits, live since 12 August 2026, not from this restriction."]$j$::jsonb,
  next_milestone = $t$Commission draft restriction for the REACH Committee$t$,
  next_milestone_date = NULL,
  next_milestone_note = $t$No date announced.$t$,
  confidence = 'high',
  confidence_note = $t$HIGH: SEAC's adoption on 19 November 2026 is reported consistently by several independent sources; ECHA's own release could not be fetched. LOW for any timeline after the opinions, which is unannounced.$t$,
  sources = $j$[{"label": "ECHA: RAC adopts its opinion on the PFAS restriction proposal", "url": "https://www.echa.europa.eu/-/echa-s-risk-assessment-committee-adopts-its-opinion-on-pfas-restriction-proposal", "dated": "2026-12-11"}, {"label": "Greenberg Traurig: EU-wide PFAS restrictions move forward under REACH (Nov. 2026)", "url": "https://www.gtlaw.com/ar/insights/2026/11/eu-wide-pfas-restrictions-move-forward-under-reach-potential-implications-for-manufacturers-and-downstream-users", "dated": "2026-12-11"}, {"label": "Agence Europe: ECHA endorses final opinion favouring targeted PFAS restrictions (19 Nov. 2026)", "url": "https://agenceurope.eu/en/bulletin/article/13985/5/echa-endorses-final-opinion-favouring-targeted-pfas-restrictions", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'EU-PFAS' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'applying',
  status_summary = $t$The reporting simplification, Delegated Regulation (EU) 2026/73, has applied since 1 January 2026. On 26 November 2026 the Commission adopted two acts rewriting the technical screening criteria and DNSH rules; they are in scrutiny and would apply from 1 January 2028.$t$,
  key_points = $j$["Delegated Regulation (EU) 2026/73 was published in the OJ on 8 January 2026, in force 28 January 2026 and applying from 1 January 2026.", "Activities together below 10% of turnover (and likewise CapEx and OpEx) need not be assessed for alignment.", "Reporting templates were cut sharply, by roughly 64% of datapoints for non-financial undertakings and 89% for financial undertakings.", "Scope follows the CSRD, so the Omnibus narrowing carries across to Article 8 Taxonomy reporting.", "Revised criteria: C(2026) 8398 amends the Climate Delegated Act (EU) 2021/2139 and C(2026) 8397 the Environmental Delegated Act (EU) 2023/2486, reworking substantial-contribution criteria and the generic DNSH appendices. Article 2 of C(2026) 8397: applies from 1 January 2028."]$j$::jsonb,
  next_milestone = $t$Revised technical screening criteria apply$t$,
  next_milestone_date = DATE '2028-01-01',
  next_milestone_note = $t$Once the Parliament and Council scrutiny period ends without objection and the acts are published in the OJ. Recital 28 of C(2026) 8397 still says 1 January 2027; Article 2 is the operative rule.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for Delegated Regulation (EU) 2026/73 and the 10% threshold. CONFIRMED that C(2026) 8397 was adopted on 26 November 2026 with Article 2 applying it from 1 January 2028 (text read in the Council register). HIGH for C(2026) 8398, reported to carry the same date. MEDIUM for the datapoint percentages.$t$,
  sources = $j$[{"label": "C(2026) 8397, Environmental Delegated Act amendments (Council register)", "url": "https://data.consilium.europa.eu/doc/document/ST-16755-2026-INIT/en/pdf", "dated": "2026-12-11"}, {"label": "Linklaters: Commission adopts revised EU Taxonomy criteria (Nov. 2026)", "url": "https://sustainablefutures.linklaters.com/post/102ob7v/eu-commission-adopts-revised-eu-taxonomy-criteria", "dated": "2026-12-11"}, {"label": "Linklaters: Taxonomy simplification published in the OJ", "url": "https://sustainablefutures.linklaters.com/post/102m1i3/eu-delegated-act-on-simplifying-taxonomy-reporting-published-in-the-official-jou", "dated": "2026-09-04"}, {"label": "HSF Kramer: Taxonomy delegated act enters into force", "url": "https://www.hsfkramer.com/notes/esg/2026-posts/omnibus-update-eu-taxonomy-delegated-act-enters-into-force", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'EU-TAXONOMY' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$Scope 1 and 2 reporting is live: CARB's regulation took effect on 12 October 2026 and the first reports were due on 10 November 2026. On 9 November 2026 the Ninth Circuit enjoined the Scope 3 requirement, due from 2027, but left Scope 1 and 2 in place.$t$,
  key_points = $j$["Threshold: US-formed entities with over USD 1bn total annual revenue doing business in California. Applicability is per entity, without affiliate aggregation, and intercompany revenue is excluded.", "CARB's Initial Regulation (17 CCR §§ 96070–96077) was approved by the Office of Administrative Law and took effect on 12 October 2026, fixing 10 November 2026 as the first deadline.", "Chamber of Commerce v. Sanchez (9th Cir., 9 November 2026), an appeal from the denial of a preliminary injunction: Scope 1 and 2 reporting was not enjoined; Scope 3 was enjoined as likely compelled speech; whether Scope 3 can be severed from the rest of the statute went back to the district court.", "First-year relief: entities could report emissions information they already held, or file a statement of non-reporting if they were not collecting it, and CARB is exercising enforcement discretion. No assurance for the 2026 report; limited assurance over Scope 1 and 2 begins with 2027 reports.", "The 2027 deadline and later rules come from CARB's next rulemaking; no date announced."]$j$::jsonb,
  next_milestone = $t$District court ruling on Scope 3 severability$t$,
  next_milestone_date = NULL,
  next_milestone_note = $t$No date. The 2027 reporting deadline is for CARB's next rulemaking; none announced.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED: the regulation's effective date (CARB bulletin) and the Ninth Circuit disposition (the opinion and consistent law-firm and law-school analyses), read 11 December 2026. The 2027 assurance start is from CARB's rulemaking as reported in August 2026.$t$,
  sources = $j$[{"label": "CARB bulletin: OAL approves the Initial Regulation, effective 12 Oct. 2026", "url": "https://content.govdelivery.com/accounts/CARB/bulletins/42ee5c1", "dated": "2026-12-11"}, {"label": "Chamber of Commerce v. Sanchez, No. 25-5327 (9th Cir. 9 Nov. 2026), opinion", "url": "https://law.justia.com/cases/federal/appellate-courts/ca9/25-5327/25-5327-2026-11-09.html", "dated": "2026-12-11"}, {"label": "Harvard Law School Forum: Ninth Circuit enjoins SB 261 and SB 253 Scope 3 (25 Nov. 2026)", "url": "https://corpgov.law.harvard.edu/2026/11/25/ninth-circuit-reverses-lower-court-enjoining-enforcement-of-sb-261-and-sb-253-scope-3-emissions-disclosure-requirements/", "dated": "2026-12-11"}, {"label": "CARB 2026 SB 253 reporting guidance (PDF)", "url": "https://ww2.arb.ca.gov/sites/default/files/2026-09/2026_SB253_Reporting_Guidance.pdf", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'CA-SB253' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'enjoined',
  status_summary = $t$Enjoined in full. On 9 November 2026 the Ninth Circuit held that SB 261 likely violates the First Amendment and ordered a preliminary injunction against it, so no climate risk reports are due.$t$,
  key_points = $j$["Threshold: entities with over USD 500m total annual revenue doing business in California. A biennial report aligned to the 2017 TCFD recommendations.", "Chamber of Commerce v. Sanchez (9 November 2026) reversed the district court's denial of a preliminary injunction as to SB 261 in its entirety. It had been paused since November 2025 by an injunction pending appeal.", "The same opinion left SB 253 Scope 1 and 2 reporting in place and enjoined only SB 253 Scope 3. Do not conflate the two laws.", "More than 120 reports were filed voluntarily. The law is enjoined, not repealed; the case continues in the district court, and further review (rehearing or the Supreme Court) is possible."]$j$::jsonb,
  next_milestone = $t$Further proceedings in Chamber of Commerce v. Sanchez$t$,
  next_milestone_date = NULL,
  next_milestone_note = $t$No date announced.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from the Ninth Circuit opinion and consistent analyses, read 11 December 2026. Whether the State seeks further review was not known when checked.$t$,
  sources = $j$[{"label": "Chamber of Commerce v. Sanchez, No. 25-5327 (9th Cir. 9 Nov. 2026), opinion", "url": "https://law.justia.com/cases/federal/appellate-courts/ca9/25-5327/25-5327-2026-11-09.html", "dated": "2026-12-11"}, {"label": "Harvard Law School Forum: Ninth Circuit enjoins SB 261 and SB 253 Scope 3 (25 Nov. 2026)", "url": "https://corpgov.law.harvard.edu/2026/11/25/ninth-circuit-reverses-lower-court-enjoining-enforcement-of-sb-261-and-sb-253-scope-3-emissions-disclosure-requirements/", "dated": "2026-12-11"}, {"label": "CARB SB 261 enforcement advisory (1 Dec. 2025)", "url": "https://ww2.arb.ca.gov/sites/default/files/2025-12/Dec%201%20SB%20261%20Enforcement%20Advisory.pdf", "dated": "2026-09-04"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'CA-SB261' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'stayed',
  status_summary = $t$Effectively dead: stayed since April 2024, undefended since March 2025 and proposed for full rescission in May 2026, with nothing replacing it. No final rescission had been adopted when re-checked.$t$,
  key_points = $j$["The March 2024 final rules were stayed by the SEC itself on 4 April 2024 and have never taken effect. No company has ever had to comply.", "The rules were NOT judicially vacated. The Eighth Circuit held the petitions in abeyance after the Commission ended its defence; \"struck down by the Eighth Circuit\" is a common and wrong framing.", "The rescission proposal (Release Nos. 33-11421 / 34-105572), voted on 29 May 2026, was published in the Federal Register on 3 June 2026; comments closed on 3 August 2026.", "Nothing replaced it. For US-listed companies the binding pressure now comes from California, the EU CSRD and existing SEC materiality principles."]$j$::jsonb,
  next_milestone = $t$Final rescission action$t$,
  next_milestone_date = NULL,
  next_milestone_note = $t$No date announced, and no final vote found on 11 December 2026.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the proposal, stay and abeyance (Federal Register text and the SEC's release). No final action found when re-checked on 11 December 2026.$t$,
  sources = $j$[{"label": "Federal Register: Rescission of Climate-Related Disclosure Rules (3 June 2026)", "url": "https://www.federalregister.gov/documents/2026/06/03/2026-11091/rescission-of-climate-related-disclosure-rules", "dated": "2026-12-11"}, {"label": "SEC press release 2026-49 (29 May 2026)", "url": "https://www.sec.gov/newsroom/press-releases/2026-49-sec-proposes-rescission-climate-related-disclosure-rules", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'SEC-CLIMATE' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$In force, but reporting has not started. The submission period opens on 31 January 2027, or 60 days after EPA's revised rule takes effect if that is earlier, and the revision had not been finalised when re-checked.$t$,
  key_points = $j$["The submission period begins on 31 January 2027 or 60 days after the effective date of EPA's forthcoming revision, whichever is earlier (final rule of 13 April 2026). It then runs six months, with six more for small businesses reporting only as article importers.", "EPA's own program page still shows the superseded 13 October 2026 deadline. Use the Federal Register rule, not the program page.", "Scope as written is very broad: anyone who manufactured or imported PFAS or PFAS-containing articles since 1 January 2011 must report, covering at least 1,462 listed PFAS.", "A November 2025 proposal would exempt PFAS in mixtures at 0.1% or less, imported articles, byproducts, impurities, non-isolated intermediates and R&D substances, taking many downstream importers out of scope. Not final."]$j$::jsonb,
  next_milestone = $t$Submission period opens (backstop date)$t$,
  next_milestone_date = DATE '2027-01-31',
  next_milestone_note = $t$Earlier only if EPA's revised rule takes effect more than 60 days before then. The revision may also change who has to report.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the timing rule (Federal Register final rule of 13 April 2026). No final revision found when re-checked on 11 December 2026; EPA's program page still showed the old date.$t$,
  sources = $j$[{"label": "Federal Register: Modification to the start of the submission period (13 April 2026)", "url": "https://www.federalregister.gov/documents/2026/04/13/2026-07062/modification-to-the-start-of-the-submission-period-for-perfluoroalkyl-and-polyfluoroalkyl-substances", "dated": "2026-12-11"}, {"label": "EPA: TSCA Section 8(a)(7) reporting and recordkeeping", "url": "https://www.epa.gov/assessing-and-managing-chemicals-under-tsca/tsca-section-8a7-reporting-and-recordkeeping", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'EPA-PFAS-TSCA' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$The April 2024 standards remain legally in force for all six PFAS. EPA has proposed to rescind four of them and to let systems extend PFOA/PFOS compliance from 2029 to 2031; neither proposal is final.$t$,
  key_points = $j$["Enforceable now: PFOA and PFOS at 4.0 ppt each; PFHxS, PFNA and HFPO-DA (GenX) at 10 ppt each; and a Hazard Index of 1 for mixtures. Compliance deadline 2029, initial monitoring due 2027.", "A proposed rescission (May 2026) would remove the standards for PFHxS, PFNA, GenX and the Hazard Index, leaving only PFOA and PFOS.", "A separate proposal would let systems request two more years, moving PFOA/PFOS compliance from 2029 to 2031.", "The D.C. Circuit heard argument in American Water Works Association v. EPA, the challenge to the 2024 rule, on 18 September 2026; no decision yet.", "Practical read: plan against all six and the 2029 date for now; the four non-PFOA/PFOS limits are at real risk and timing may slip."]$j$::jsonb,
  next_milestone = $t$Final action on either proposal$t$,
  next_milestone_date = NULL,
  next_milestone_note = $t$EPA said it intends final action in 2026; none had issued when re-checked on 11 December 2026. Comments closed 20 July 2026.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED from EPA's Safe Drinking Water Act pages and the Federal Register. The oral argument date is from Harvard's EELP tracker. No final action found on 11 December 2026.$t$,
  sources = $j$[{"label": "EPA: PFAS National Primary Drinking Water Regulation", "url": "https://www.epa.gov/sdwa/and-polyfluoroalkyl-substances-pfas", "dated": "2026-12-11"}, {"label": "Federal Register: Rescission for four PFAS substances (20 May 2026)", "url": "https://www.federalregister.gov/documents/2026/05/20/2026-10085/rescission-of-regulatory-determinations-and-removal-of-related-provisions-for-four-pfas-substances", "dated": "2026-12-11"}, {"label": "Harvard EELP: PFAS in drinking water tracker", "url": "https://eelp.law.harvard.edu/tracker/pfas-in-drinking-water/", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'EPA-PFAS-NPDWR' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'in_force',
  status_summary = $t$Still in force, but 2025 reports are now due on 10 March 2027 after a second extension. A final rule partially repealing the program went to White House review on 4 December 2026.$t$,
  key_points = $j$["An interim final rule published on 14 October 2026 moved the RY2025 deadline from 30 October 2026 to 10 March 2027 and changed nothing else. Reporters must still file.", "RY2026 reports remain due on 31 March 2027 unless EPA moves that deadline too.", "EPA sent a final rule partially repealing the GHGRP to OMB for review on 4 December 2026; its content is not public until it is published. The September 2025 proposal would have kept only subpart W (petroleum and natural gas systems, minus gas distribution), suspended until reporting year 2034.", "States are expanding their own GHG reporting to fill the federal gap, so facility-level obligations may move rather than vanish."]$j$::jsonb,
  next_milestone = $t$RY2025 reporting deadline$t$,
  next_milestone_date = DATE '2027-03-10',
  next_milestone_note = $t$RY2026 reports due 31 March 2027 unless extended. The final partial repeal is under OMB review; no publication date.$t$,
  confidence = 'confirmed',
  confidence_note = $t$CONFIRMED for the extension (Federal Register interim final rule, published 14 October 2026) and the proposal. HIGH for the OMB submission of 4 December 2026, reported by trade press from OMB's review list. HIGH for the RY2026 date (Beveridge & Diamond).$t$,
  sources = $j$[{"label": "Federal Register: Extending the RY2025 reporting deadline to 10 March 2027", "url": "https://public-inspection.federalregister.gov/2026-20982.pdf", "dated": "2026-12-11"}, {"label": "Federal Register: Reconsideration of the GHGRP, proposed rule (16 Sept. 2025)", "url": "https://www.federalregister.gov/documents/2025/09/16/2025-17923/reconsideration-of-the-greenhouse-gas-reporting-program", "dated": "2026-09-04"}, {"label": "Ethanol Producer Magazine: EPA delivers final rule to partially repeal GHGRP to OMB (7 Dec. 2026)", "url": "https://ethanolproducer.com/articles/epa-delivers-final-rule-to-partially-repeal-ghgrp-to-omb", "dated": "2026-12-11"}, {"label": "Beveridge & Diamond: States expand GHG reporting as EPA delays again", "url": "https://www.bdlaw.com/publications/states-continue-to-expand-ghg-reporting-as-epa-delays-federal-requirements-again/", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'EPA-GHGRP' AND last_verified = DATE '2026-09-04';

UPDATE regulatory_items SET
  stage = 'proposed',
  status_summary = $t$California remains the only state with an enacted corporate climate disclosure law. New York's S9072A passed the Senate in February 2026 but not the Assembly, and New Jersey and Illinois bills are pending. New York's Part 253 is a separate, final facility-level rule.$t$,
  key_points = $j$["New York S9072A, the Climate Corporate Data Accountability Act, passed the Senate 40–22 on 10 February 2026 and was referred to the Assembly Codes Committee, where it still stood when re-checked. It is not law. (The earlier S3456 never passed either chamber.)", "New York 6 NYCRR Part 253 IS final (1 December 2025), but it is facility-level GHG reporting, not corporate disclosure. The number collision with California SB 253 is a real trap.", "New Jersey's S679 (2026–2027 session) succeeds S4117 and is pending; Illinois HB3673 carried over without action. Colorado HB25-1119 was postponed indefinitely in 2025.", "Proposals converge on a USD 1bn revenue threshold modelled on California, so California readiness is largely portable. Note that the Ninth Circuit's November 2026 ruling against California's Scope 3 and climate-risk requirements may shape copies of them."]$j$::jsonb,
  next_milestone = $t$New York Part 253 first annual reports$t$,
  next_milestone_date = DATE '2027-06-01',
  next_milestone_note = $t$2027 state legislative sessions; no dates announced.$t$,
  confidence = 'medium',
  confidence_note = $t$CONFIRMED for New York S9072A and S3456 (the Senate's bill records, read 11 December 2026) and HIGH for Part 253. MEDIUM for New Jersey and Illinois, from secondary trackers of October–November 2026.$t$,
  sources = $j$[{"label": "NY Senate: S9072A (2025–2026)", "url": "https://www.nysenate.gov/legislation/bills/2025/S9072", "dated": "2026-12-11"}, {"label": "NY Senate: S3456 (2025–2026)", "url": "https://www.nysenate.gov/legislation/bills/2025/S3456", "dated": "2026-12-11"}, {"label": "Beveridge & Diamond: States expand GHG reporting", "url": "https://www.bdlaw.com/publications/with-federal-greenhouse-gas-reporting-in-limbo-states-expand-ghg-reporting/", "dated": "2026-09-04"}, {"label": "OneStopESG: US state climate disclosure tracker (Nov. 2026)", "url": "https://onestopesg.com/esg-resources/article/us-state-climate-disclosure-tracker-2", "dated": "2026-12-11"}]$j$::jsonb,
  last_verified = DATE '2026-12-11',
  updated_at = NOW()
WHERE code = 'US-STATES' AND last_verified = DATE '2026-09-04';

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'CA-SB253', DATE '2026-10-12', $t$CARB's initial regulation takes effect$t$, $t$OAL approved 17 CCR §§ 96070–96077, effective 12 October 2026, fixing 10 November 2026 as the first Scope 1 and 2 deadline.$t$, $t$https://content.govdelivery.com/accounts/CARB/bulletins/42ee5c1$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'CA-SB253')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'CA-SB253', DATE '2026-11-09', $t$Ninth Circuit leaves Scope 1 and 2 in place, enjoins Scope 3$t$, $t$Chamber of Commerce v. Sanchez: the Scope 3 requirement, due from 2027, is enjoined as likely compelled speech; severability goes back to the district court.$t$, $t$https://law.justia.com/cases/federal/appellate-courts/ca9/25-5327/25-5327-2026-11-09.html$t$, $t$Keep Scope 1 and 2 reporting on schedule. Scope 3 work done only for SB 253 can wait for the severability ruling.$t$
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'CA-SB253')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'CA-SB261', DATE '2026-11-09', $t$Ninth Circuit enjoins SB 261 in full$t$, $t$The court reversed the denial of a preliminary injunction as to SB 261 in its entirety; no climate risk reports are due.$t$, $t$https://law.justia.com/cases/federal/appellate-courts/ca9/25-5327/25-5327-2026-11-09.html$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'CA-SB261')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'EPA-GHGRP', DATE '2026-10-14', $t$RY2025 deadline moved to 10 March 2027$t$, $t$Interim final rule; RY2026 reports stay due 31 March 2027.$t$, $t$https://public-inspection.federalregister.gov/2026-20982.pdf$t$, $t$File RY2025 by 10 March 2027 and RY2026 by 31 March 2027 unless EPA says otherwise.$t$
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'EPA-GHGRP')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'EPA-GHGRP', DATE '2026-12-04', $t$Final partial repeal sent to OMB review$t$, $t$Content not public until published.$t$, $t$https://ethanolproducer.com/articles/epa-delivers-final-rule-to-partially-repeal-ghgrp-to-omb$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'EPA-GHGRP')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'CSRD-ESRS', DATE '2026-09-21', $t$Revised ESRS published in the Official Journal$t$, $t$Delegated Regulation (EU) 2026/1563, in force 10 November 2026, for financial years from 1 January 2027; voluntary standard published alongside as 2026/1560.$t$, $t$https://eur-lex.europa.eu/eli/reg_del/2026/1563/oj$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'CSRD-ESRS')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'IFRS-S1S2', DATE '2026-10-22', $t$ISSB publishes nature-related disclosures Exposure Draft$t$, $t$Proposed Practice Statement 1, drawing on TNFD; comments close 19 February 2027.$t$, $t$https://www.ifrs.org/projects/work-plan/biodiversity-ecosystems-and-ecosystem-services/ed-cl-nature-related-disclosures/$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'IFRS-S1S2')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'EU-PFAS', DATE '2026-11-19', $t$SEAC adopts its final opinion$t$, $t$A ban with use-specific derogations; the file moves to the Commission to draft a REACH restriction.$t$, $t$https://www.gtlaw.com/ar/insights/2026/11/eu-wide-pfas-restrictions-move-forward-under-reach-potential-implications-for-manufacturers-and-downstream-users$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'EU-PFAS')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'EU-TAXONOMY', DATE '2026-11-26', $t$Revised technical screening criteria adopted$t$, $t$C(2026) 8398 and C(2026) 8397 rewrite the Climate and Environmental Delegated Act criteria, applying from 1 January 2028 after scrutiny.$t$, $t$https://data.consilium.europa.eu/doc/document/ST-16755-2026-INIT/en/pdf$t$, NULL
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'EU-TAXONOMY')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

INSERT INTO regulatory_updates (item_code, update_date, headline, detail, source_url, so_what)
SELECT 'CBAM', DATE '2026-12-01', $t$Provisional deal to extend CBAM to 417 downstream products$t$, $t$From 1 January 2028 once formally adopted; the product list is not yet published.$t$, $t$https://valtioneuvosto.fi/en/-/1410877/council-and-parliament-agree-to-extend-the-carbon-border-adjustment-mechanism-to-downstream-goods$t$, $t$If you import steel or aluminium parts, check the list when it is published: parts outside today's Annex I may come into CBAM in 2028.$t$
WHERE EXISTS (SELECT 1 FROM regulatory_items WHERE code = 'CBAM')
ON CONFLICT (item_code, update_date, headline) DO NOTHING;

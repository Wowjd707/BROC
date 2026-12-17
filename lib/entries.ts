import 'server-only';
import { createServerClient, createServiceClient } from './supabase/server';
import { resolveOrgContext } from './org-context';
import {
  getScope1Factor,
  getScope2LocationFactor,
  getResidualMixFactor,
  getRefrigerantGwp,
} from './emission-factors';
import { calculateEmissionCO2e } from './calculations';
import { normalizeEhsInput } from './conversions';
import {
  METRIC_FAMILIES,
  isSocialGovernanceFamily,
  getMetricDefinition,
  zeroIsAnAnswer,
  type MetricFamily,
} from './social-metrics-core';
import { getCustomFactor } from './custom-factors';
import { calculateScope3, type Scope3Method, type DataQuality as Scope3DataQuality } from './scope3';
import { isEntryDataQuality, type EntryDataQuality } from './entry-data-quality';
import { SCOPE1_SOURCE_TYPES } from './emission-factor-types';
import {
  changedFields, patchChangesNothing,
  type CorrectableTable, type CorrectionPatch, type FieldChange,
} from './entry-correction-core';
import { closedYears, isInClosedYear, type PeriodEventLike } from './period-close-core';
import {
  RECALC_MAX_ENTRIES, asStored, roundLikeColumns, storedFigures, summariseRecalc,
  type RecalcOutcome, type RecalcRequest, type RecalcSummary,
} from './recalc-core';

/**
 * Server-side creation of emission and EHS entries.
 *
 * This is the single authoritative path for turning raw activity data into a
 * stored, fully-attributed CO₂e entry. All emission-factor lookups and the
 * CO₂e calculation happen here on the server, so a browser can never submit an
 * arbitrary factor or CO₂e figure — it sends only the raw activity data. The
 * insert runs under the caller's RLS session (organization scoping enforced by
 * the database).
 */

export interface EmissionEntryInput {
  siteId: string;
  scope: 'scope1' | 'scope2';
  sourceType: string;
  /** GHG Protocol Scope 1 source category. Ignored for Scope 2. */
  scope1Category?: string;
  refrigerantCode?: string;
  quantity: number;
  unit: string;
  entryDate: string;
  accountingMethod?: 'location_based' | 'market_based';
  instrumentType?: string;
  supplierFactor?: number; // market-based contractual factor, kg CO₂e/kWh
  /** measured | calculated | estimated. Defaults to calculated, as the column does. */
  dataQuality?: EntryDataQuality;
  /** Required when dataQuality is 'estimated' — enforced by CHECK in migration 029. */
  estimationMethod?: string;
  notes?: string;
}

export interface EhsEntryInput {
  /** Required for site-level metrics; omitted for entity-level governance metrics. */
  siteId?: string;
  metricType: MetricFamily;
  sourceType: string;
  quantity: number;
  unit: string;
  entryDate: string;
  notes?: string;
  /**
   * Defaults to 'measured' rather than 'calculated' as emissions do: water and
   * waste figures normally come off a meter or a weighbridge ticket, so the
   * honest default differs by metric family.
   */
  dataQuality?: EntryDataQuality;
  /** Required when dataQuality is 'estimated' — enforced by CHECK in migration 029. */
  estimationMethod?: string;
}

export interface Scope3EntryInput {
  categoryNumber: number;
  method: Scope3Method;
  activityValue: number;
  activityUnit: string;
  entryDate: string;
  /** Preferred: reference a factor from the org's library. */
  factorId?: string;
  /** Fallback for supplier-specific data not in the library — requires a cited source. */
  factorValue?: number;
  factorUnit?: string;
  factorSource?: string;
  factorDataYear?: number;
  siteId?: string;
  supplierId?: string;
  description?: string;
  dataQuality?: Scope3DataQuality;
  notes?: string;
}

const SHIPPED_FUELS = new Set<string>([
  ...SCOPE1_SOURCE_TYPES.map((t) => t.value).filter((v) => v !== 'refrigerants'),
  'coal_subbituminous', 'coal_lignite',
]);

const VALID_SCOPE1_CATEGORIES = [
  'stationary_combustion', 'mobile_combustion', 'process_emissions', 'fugitive_emissions',
];

export type EntryResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

interface AuthContext {
  userId: string;
  /**
   * The organization these entries belong to — the ACTIVE one, so a session in
   * practice mode writes into its sandbox. This used to be the home
   * organization, which meant no entry could be created in practice mode at
   * all: every insert policy checks `organization_id = auth_org_id()`, and
   * auth_org_id() is COALESCE(active_organization_id, organization_id). See
   * lib/org-context.ts for the distinction and which to use where.
   */
  organizationId: string;
  role: string;
}

async function resolveAuthContext(): Promise<EntryResult<AuthContext>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) {
    return {
      ok: false,
      status: ctx.status,
      // Keep the entry-specific wording; the shared helper cannot know what the
      // caller was trying to do.
      error: ctx.status === 403 && ctx.error.startsWith('Insufficient')
        ? 'Insufficient role to create entries.'
        : ctx.error,
    };
  }
  return {
    ok: true,
    data: {
      userId: ctx.data.userId,
      organizationId: ctx.data.activeOrganizationId,
      role: ctx.data.role,
    },
  };
}

function validateCommon(
  input: { siteId?: string; quantity?: number; unit?: string; entryDate?: string },
  options: { zeroAllowed?: boolean } = {},
): string | null {
  if (!input.siteId) return 'A site is required.';
  if (input.quantity == null || !Number.isFinite(input.quantity) || input.quantity < 0) {
    return 'Quantity must be a positive number.';
  }
  // Zero is an answer only for counts of rare events (no injuries this month);
  // for anything metered it is a missing reading (lib/social-metrics-core.ts).
  if (input.quantity === 0 && !options.zeroAllowed) {
    return 'Quantity must be a positive number.';
  }
  if (!input.unit) return 'A unit is required.';
  if (!input.entryDate) return 'An entry date is required.';
  return null;
}

type Db = Awaited<ReturnType<typeof createServerClient>>;
type RowFields = Record<string, unknown>;

/**
 * The client that writes entries. Since migration 052 a signed-in user's
 * session cannot insert an entry or change one other than to delete it: only
 * this calculation path writes CO₂e. It writes with the service role, so it
 * bypasses RLS; everything RLS would have checked is checked here first, with
 * the user's own session (their role in resolveAuthContext, the organization
 * they are working in, and every site, supplier and factor they reference),
 * and every write names that organization explicitly.
 */
function entryWriter(): { ok: true; db: ReturnType<typeof createServiceClient> } | { ok: false; status: number; error: string } {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { ok: false, status: 500, error: 'The server cannot save entries: SUPABASE_SERVICE_ROLE_KEY is not set. See docs/INSTALL.md.' };
  }
  return { ok: true, db: createServiceClient() };
}

/** A site or supplier the user names must be one their own session can see. */
async function visible(supabase: Db, table: 'sites' | 'suppliers', id: string | null | undefined): Promise<boolean> {
  if (!id) return true;
  const { data } = await supabase.from(table).select('id').eq('id', id).maybeSingle();
  return !!data;
}

/**
 * A write refused because the reporting year is closed (migration 051) is the
 * user's to resolve, not a server fault: say so with a 409 and the database's
 * own words, which name the year and who can reopen it.
 */
function writeError(error: { message: string }): { ok: false; status: number; error: string } {
  const closed = /reporting year is closed/.test(error.message);
  return { ok: false, status: closed ? 409 : 500, error: error.message };
}

export async function createEmissionEntry(
  input: EmissionEntryInput,
): Promise<EntryResult<unknown>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const priced = await priceEmission(supabase, input);
  if (!priced.ok) return priced;
  const writer = entryWriter();
  if (!writer.ok) return writer;

  const { data, error } = await writer.db
    .from('emission_entries')
    .insert({ ...priced.data, organization_id: auth.data.organizationId, created_by: auth.data.userId } as never)
    .select('*, sites(name)')
    .single();
  if (error) return writeError(error);
  return { ok: true, data };
}

/**
 * Validate the activity data, look up every factor and calculate CO₂e: the
 * stored fields of an emission entry, from raw input. Shared by creating and
 * correcting an entry, so a correction can never carry a number this path did
 * not produce.
 */
async function priceEmission(
  supabase: Db,
  input: EmissionEntryInput,
): Promise<EntryResult<RowFields>> {
  const invalid = validateCommon(input);
  if (invalid) return { ok: false, status: 400, error: invalid };
  if (input.dataQuality && !isEntryDataQuality(input.dataQuality)) {
    return { ok: false, status: 400, error: 'dataQuality must be measured, calculated or estimated.' };
  }
  if (input.dataQuality === 'estimated' && !input.estimationMethod?.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'An estimate must say how it was arrived at. Describe the basis — an estimate without one cannot be assured.',
    };
  }
  if (input.scope !== 'scope1' && input.scope !== 'scope2') {
    return { ok: false, status: 400, error: 'scope must be scope1 or scope2.' };
  }
  if (input.scope1Category && !VALID_SCOPE1_CATEGORIES.includes(input.scope1Category)) {
    return {
      ok: false,
      status: 400,
      error: `Unknown Scope 1 category "${input.scope1Category}". Expected one of: ${VALID_SCOPE1_CATEGORIES.join(', ')}.`,
    };
  }

  // The category must fit the source: refrigerant leaks are fugitive
  // emissions, and fuel burned is combustion, not a leak.
  if (input.scope === 'scope1' && input.scope1Category) {
    if (input.sourceType === 'refrigerants' && input.scope1Category !== 'fugitive_emissions') {
      return { ok: false, status: 400, error: 'Refrigerant losses are fugitive emissions. Set the Scope 1 category to fugitive_emissions.' };
    }
    // Only the fuels the platform ships: an organization-added source (SF₆
    // from switchgear, say) may genuinely be fugitive.
    if (SHIPPED_FUELS.has(input.sourceType) && input.scope1Category === 'fugitive_emissions') {
      return { ok: false, status: 400, error: `Fuel burned (${input.sourceType}) is combustion, not a fugitive emission. Choose stationary_combustion or mobile_combustion.` };
    }
  }

  // The site drives the Scope 2 location factor; also confirms the site is in
  // the caller's org (RLS on the select).
  const { data: site } = await supabase
    .from('sites')
    .select('id, zip_code, country, egrid_subregion')
    .eq('id', input.siteId)
    .maybeSingle();
  if (!site) return { ok: false, status: 400, error: 'Unknown site.' };

  let scope1Factor: number | undefined;
  let biogenicCo2Factor: number | undefined;
  let refrigerantGwp: number | undefined;
  let isMontrealProtocol = false;
  let locationBasedFactor: number | undefined;
  let locationFactorSource: string | undefined;
  let marketBasedFactor: number | undefined;
  let residualMixFactor: number | undefined;
  let residualMixSource: string | undefined;
  let heatFactor: number | undefined;
  let heatFactorSource: string | undefined;
  let emissionFactorSource: string | undefined;

  try {
    if (input.scope === 'scope2') {
      if (input.sourceType === 'district_heating') {
        // Purchased heat or steam: the supplier's factor, entered per site.
        const heat = await getCustomFactor('scope2_heat', input.siteId, input.entryDate);
        if (heat) { heatFactor = heat.factor; heatFactorSource = heat.source; }
      } else if (input.sourceType !== 'renewable_generated') {
        // Location-based: an org custom grid factor for this site overrides
        // the reference table. No reference factor and no custom one means the
        // entry is refused with a message saying what to add — never a
        // built-in number standing in.
        const customLoc = await getCustomFactor('scope2_location', input.siteId, input.entryDate);
        if (customLoc) {
          locationBasedFactor = customLoc.factor;
          locationFactorSource = customLoc.source;
        } else {
          const loc = await getScope2LocationFactor({
            zipCode: site.zip_code, country: site.country, egridSubregion: site.egrid_subregion,
          });
          if (loc) {
            locationBasedFactor = loc.factor;
            // The basis travels with the source, so an entry priced at the US
            // national average (ZIP not in the table) is distinguishable from
            // a genuine ZIP match.
            locationFactorSource = `${loc.source} (${loc.basis})`;
          }
        }

        // Market-based: every row gets one (Scope 2 Guidance). A contract if
        // the user supplied one; otherwise the residual mix for the site's
        // market; otherwise the calculation uses the grid average and records
        // that it did.
        if (input.accountingMethod === 'market_based') {
          if (input.supplierFactor != null && Number.isFinite(input.supplierFactor)) {
            marketBasedFactor = input.supplierFactor;
          }
        } else {
          const customResidual = await getCustomFactor('scope2_residual', input.siteId, input.entryDate);
          const residual = customResidual ?? await getResidualMixFactor(site.country);
          if (residual) { residualMixFactor = residual.factor; residualMixSource = residual.source; }
        }
      }
    } else if (input.sourceType === 'refrigerants') {
      if (!input.refrigerantCode) {
        return { ok: false, status: 400, error: 'A refrigerant type is required.' };
      }
      const rf = await getRefrigerantGwp(input.refrigerantCode);
      const custom = await getCustomFactor('refrigerant', input.refrigerantCode, input.entryDate);
      if (!rf && !custom) return { ok: false, status: 400, error: 'Unknown refrigerant.' };
      // Whether a gas is a Montreal Protocol gas is a property of the gas, so
      // it comes from the reference table even when the GWP is custom.
      isMontrealProtocol = rf?.isMontrealProtocol ?? false;
      refrigerantGwp = custom ? custom.factor : rf!.gwp;
      emissionFactorSource = custom ? custom.source : rf!.source;
    } else {
      const custom = await getCustomFactor('scope1', input.sourceType, input.entryDate);
      const f = await getScope1Factor(input.sourceType);
      // Biogenic CO2 is a property of the fuel, so it comes from the reference
      // table even when the CH4 + N2O factor is the organization's own. A
      // custom biomass factor must therefore exclude biogenic CO2
      // (docs/FACTORS.md), or it would be counted in Scope 1 as well.
      biogenicCo2Factor = f?.biogenicCo2Factor ?? undefined;
      if (custom) {
        scope1Factor = custom.factor;
        emissionFactorSource = custom.source;
      } else {
        if (!f) return { ok: false, status: 400, error: `No emission factor for fuel: ${input.sourceType}` };
        scope1Factor = f.factor;
        emissionFactorSource = f.source;
      }
    }

    const result = calculateEmissionCO2e({
      scope: input.scope,
      sourceType: input.sourceType,
      quantity: input.quantity,
      unit: input.unit,
      accountingMethod: input.accountingMethod,
      locationBasedFactor,
      locationFactorSource,
      marketBasedFactor,
      residualMixFactor,
      residualMixSource,
      heatFactor,
      heatFactorSource,
      instrumentType: input.instrumentType,
      scope1Factor,
      biogenicCo2Factor,
      refrigerantGwp,
      isMontrealProtocol,
      emissionFactorSource,
    });

    return { ok: true, data: {
        site_id: input.siteId,
        entry_date: input.entryDate,
        scope: input.scope,
        source_type: input.sourceType,
        scope1_category: input.scope === 'scope1' ? (input.scope1Category || null) : null,
        source_detail: input.sourceType === 'refrigerants' ? input.refrigerantCode : null,
        quantity: input.quantity,
        unit: input.unit,
        quantity_normalized: result.quantityNormalized,
        unit_normalized: result.unitNormalized,
        co2e_kg: result.co2eKg,
        co2e_kg_location_based: result.co2eKgLocationBased,
        accounting_method: result.accountingMethod,
        instrument_type: result.instrumentType ?? null,
        supplier_emission_factor: result.supplierEmissionFactor ?? null,
        emission_factor_used: result.emissionFactorUsed,
        emission_factor_source: result.emissionFactorSource,
        location_factor_used: result.locationFactorUsed ?? null,
        location_factor_source: result.locationFactorSource ?? null,
        scope2_market_basis: result.scope2MarketBasis ?? null,
        co2e_kg_outside_scopes: result.co2eKgOutsideScopes,
        outside_scopes_basis: result.outsideScopesBasis ?? null,
        // An estimate must carry its basis. Rejected here with a readable
        // message rather than surfacing the raw CHECK violation from Postgres.
        data_quality: input.dataQuality ?? 'calculated',
        estimation_method: input.estimationMethod?.trim() || null,
        notes: input.notes || null,
    } };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Calculation failed.';
    return { ok: false, status: 400, error: message };
  }
}

/**
 * Create a Scope 3 entry. The factor is resolved server-side — either from the
 * org's factor library (preferred, by factorId) or supplied explicitly for
 * supplier-specific data, in which case a cited source is mandatory. The
 * resolved factor is denormalized onto the entry so the reported number stays
 * reproducible even if the library row is later superseded.
 */
export async function createScope3Entry(
  input: Scope3EntryInput,
): Promise<EntryResult<unknown>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;

  if (!input.entryDate) return { ok: false, status: 400, error: 'An entry date is required.' };
  if (input.activityValue == null || !Number.isFinite(input.activityValue) || input.activityValue < 0) {
    return { ok: false, status: 400, error: 'Activity value must be a non-negative number.' };
  }
  if (!input.activityUnit) return { ok: false, status: 400, error: 'An activity unit is required.' };

  const supabase = await createServerClient();

  let factorValue = input.factorValue;
  let factorUnit = input.factorUnit;
  let factorSource = input.factorSource;
  let factorDataYear = input.factorDataYear;
  let factorId: string | null = null;

  if (input.factorId) {
    const { data: factor } = await supabase
      .from('scope3_factors')
      .select('id, factor_value, activity_unit, factor_source, data_year, category_number, is_active')
      .eq('id', input.factorId)
      .maybeSingle();
    if (!factor) return { ok: false, status: 400, error: 'Unknown emission factor.' };
    if (!factor.is_active) return { ok: false, status: 400, error: 'That emission factor is no longer active.' };
    if (factor.category_number !== input.categoryNumber) {
      return {
        ok: false,
        status: 400,
        error: `That factor belongs to category ${factor.category_number}, not ${input.categoryNumber}.`,
      };
    }
    factorId = factor.id;
    factorValue = Number(factor.factor_value);
    factorUnit = factor.activity_unit;
    factorSource = factor.factor_source;
    factorDataYear = factor.data_year;
  }

  if (factorValue == null || !factorUnit || !factorSource) {
    return {
      ok: false,
      status: 400,
      error: 'Select a factor from your library, or supply a factor value, unit, and cited source.',
    };
  }

  if (!(await visible(supabase, 'sites', input.siteId))) return { ok: false, status: 400, error: 'Unknown site.' };
  if (!(await visible(supabase, 'suppliers', input.supplierId))) return { ok: false, status: 400, error: 'Unknown supplier.' };
  const priced = priceScope3({ ...input, factorValue, factorUnit, factorSource, factorDataYear }, factorId);
  if (!priced.ok) return priced;
  const writer = entryWriter();
  if (!writer.ok) return writer;
  const { data, error } = await writer.db
    .from('scope3_entries')
    .insert({ ...priced.data, organization_id: auth.data.organizationId, created_by: auth.data.userId } as never)
    .select('*, suppliers(name), sites(name)')
    .single();
  if (error) return writeError(error);
  return { ok: true, data };
}

/**
 * The stored fields of a Scope 3 entry from its activity data and an already
 * resolved factor. A correction passes the factor the entry was calculated
 * with, so correcting a figure never silently swaps its factor for a newer
 * library row.
 */
function priceScope3(
  input: Scope3EntryInput & { factorValue: number; factorUnit: string; factorSource: string },
  factorId: string | null,
): EntryResult<RowFields> {
  if (!input.entryDate) return { ok: false, status: 400, error: 'An entry date is required.' };
  if (input.activityValue == null || !Number.isFinite(input.activityValue) || input.activityValue < 0) {
    return { ok: false, status: 400, error: 'Activity value must be a non-negative number.' };
  }
  const { factorValue, factorUnit, factorSource, factorDataYear } = input;
  try {
    const result = calculateScope3({
      categoryNumber: input.categoryNumber,
      method: input.method,
      activityValue: input.activityValue,
      activityUnit: input.activityUnit,
      factorValue,
      factorUnit,
      factorSource,
      factorDataYear,
      dataQuality: input.dataQuality,
    });

    return { ok: true, data: {
        site_id: input.siteId || null,
        supplier_id: input.supplierId || null,
        category_number: result.categoryNumber,
        entry_date: input.entryDate,
        description: input.description || null,
        calculation_method: result.method,
        activity_value: result.activityValue,
        activity_unit: result.activityUnit,
        factor_id: factorId,
        factor_value: result.factorValue,
        factor_unit: result.factorUnit,
        factor_source: result.factorSource,
        factor_data_year: result.factorDataYear ?? null,
        co2e_kg: result.co2eKg,
        data_quality: result.dataQuality,
        notes: input.notes || null,
    } };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Calculation failed.';
    return { ok: false, status: 400, error: message };
  }
}

export async function createEhsEntry(input: EhsEntryInput): Promise<EntryResult<unknown>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const priced = await priceEhs(supabase, input);
  if (!priced.ok) return priced;
  const writer = entryWriter();
  if (!writer.ok) return writer;
  const { data, error } = await writer.db
    .from('ehs_entries')
    .insert({ ...priced.data, organization_id: auth.data.organizationId, created_by: auth.data.userId } as never)
    .select('*, sites(name)')
    .single();
  if (error) return writeError(error);
  return { ok: true, data };
}

/** Validate and normalise an EHS entry: its stored fields, for create and correct alike. */
async function priceEhs(supabase: Db, input: EhsEntryInput): Promise<EntryResult<RowFields>> {
  if (!(METRIC_FAMILIES as readonly string[]).includes(input.metricType)) {
    return {
      ok: false,
      status: 400,
      error: `Unknown metric type "${input.metricType}". Expected one of: ${METRIC_FAMILIES.join(', ')}.`,
    };
  }

  // Social and governance metrics are defined in the catalog, so the pair must
  // resolve before anything else is checked — the definition is what says
  // whether a site is required and which unit is acceptable.
  const definition = isSocialGovernanceFamily(input.metricType)
    ? getMetricDefinition(input.metricType, input.sourceType)
    : null;

  if (isSocialGovernanceFamily(input.metricType) && !definition) {
    return {
      ok: false,
      status: 400,
      error: `Unknown ${input.metricType} metric "${input.sourceType}".`,
    };
  }

  // Entity-level metrics (board composition, confirmed corruption cases) are
  // properties of the organization, not of a plant, and are stored with a null
  // site. Everything else still requires one.
  const isOrgLevel = definition?.orgLevel === true;

  const invalid = validateCommon({
    siteId: isOrgLevel ? 'org-level' : input.siteId,
    quantity: input.quantity,
    unit: input.unit,
    entryDate: input.entryDate,
  }, { zeroAllowed: zeroIsAnAnswer(input.metricType, input.sourceType) });
  if (invalid) return { ok: false, status: 400, error: invalid };

  // Checked here rather than left to the CHECK constraint: the raw violation
  // message is unreadable, and this is a field an auditor samples.
  if (input.dataQuality && !isEntryDataQuality(input.dataQuality)) {
    return { ok: false, status: 400, error: 'dataQuality must be measured, calculated or estimated.' };
  }
  if (input.dataQuality === 'estimated' && !input.estimationMethod?.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'An estimated figure needs its basis recorded. Say how it was estimated.',
    };
  }

  let siteId: string | null = null;
  if (!isOrgLevel) {
    const { data: site } = await supabase
      .from('sites')
      .select('id')
      .eq('id', input.siteId!)
      .maybeSingle();
    if (!site) return { ok: false, status: 400, error: 'Unknown site.' };
    siteId = site.id;
  }

  try {
    const { quantityNormalized, unitNormalized } = normalizeEhsInput(
      input.quantity,
      input.unit,
      input.metricType,
      input.sourceType,
    );

    return { ok: true, data: {
        site_id: siteId,
        entry_date: input.entryDate,
        metric_type: input.metricType,
        source_type: input.sourceType,
        quantity: input.quantity,
        unit: input.unit,
        quantity_normalized: quantityNormalized,
        unit_normalized: unitNormalized,
        data_quality: input.dataQuality ?? 'measured',
        estimation_method: input.estimationMethod?.trim() || null,
        notes: input.notes || null,
    } };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Calculation failed.';
    return { ok: false, status: 400, error: message };
  }
}

// ─── Correcting an entry in place ────────────────────────────────────────────
//
// The entry keeps its id, so its evidence stays attached; everything derived
// is recalculated by the same pricing as on creation; the correction records
// who, when and why on the row, and audit_log keeps the row before and after.
// A closed reporting year refuses the update in the database (migration 051).

export interface CorrectionResult {
  entry: unknown;
  changes: FieldChange[];
}

async function loadForCorrection(
  supabase: Db, table: CorrectableTable, id: string,
): Promise<EntryResult<Record<string, unknown>>> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, status: 400, error: 'Unknown entry.' };
  const { data } = await supabase.from(table).select('*').eq('id', id).is('deleted_at', null).maybeSingle();
  if (!data) return { ok: false, status: 404, error: 'That entry does not exist, or has been deleted.' };
  return { ok: true, data: data as Record<string, unknown> };
}

async function writeCorrection(
  table: CorrectableTable, id: string, before: Record<string, unknown>,
  fields: RowFields, auth: { userId: string; organizationId: string }, reason: string, select: string,
): Promise<EntryResult<CorrectionResult>> {
  const changes = changedFields(table, before, { ...before, ...fields });
  if (changes.length === 0) return { ok: false, status: 400, error: 'Nothing would change. Edit a value before saving the correction.' };
  const writer = entryWriter();
  if (!writer.ok) return writer;
  // The row was loaded with the user's session (so it is theirs to see); the
  // write names the organization as well, since the service role bypasses RLS.
  const { data, error } = await writer.db
    .from(table)
    .update({ ...fields, corrected_at: new Date().toISOString(), corrected_by: auth.userId, correction_reason: reason } as never)
    .eq('id', id)
    .eq('organization_id', auth.organizationId)
    .is('deleted_at', null)
    .select(select)
    .maybeSingle();
  if (error) return writeError(error);
  if (!data) return { ok: false, status: 404, error: 'That entry does not exist, or has been deleted.' };
  return { ok: true, data: { entry: data, changes } };
}

const keep = <T,>(given: T | undefined, current: T): T => (given === undefined ? current : given);
const num = (v: unknown): number | undefined => (v == null ? undefined : Number(v));
const str = (v: unknown): string | undefined => (v == null ? undefined : String(v));

/**
 * The activity data a stored emission entry was entered with, with a patch's
 * changes applied: what priceEmission needs to price it again.
 */
function emissionInputFromRow(row: Record<string, unknown>, p: Partial<CorrectionPatch> = {}): EmissionEntryInput {
  return {
    siteId: keep(p.siteId ?? undefined, String(row.site_id)),
    scope: row.scope as EmissionEntryInput['scope'],
    sourceType: String(row.source_type),
    scope1Category: str(row.scope1_category),
    refrigerantCode: row.source_type === 'refrigerants' ? str(row.source_detail) : undefined,
    quantity: keep(p.quantity, Number(row.quantity)),
    unit: keep(p.unit, String(row.unit)),
    entryDate: keep(p.entryDate, String(row.entry_date)),
    accountingMethod: row.accounting_method as EmissionEntryInput['accountingMethod'],
    instrumentType: str(row.instrument_type),
    supplierFactor: p.supplierFactor === undefined ? num(row.supplier_emission_factor) : (p.supplierFactor ?? undefined),
    dataQuality: keep(p.dataQuality, String(row.data_quality ?? 'calculated')) as EntryDataQuality,
    estimationMethod: keep(p.estimationMethod, (row.estimation_method as string | null) ?? null) ?? undefined,
    notes: keep(p.notes, (row.notes as string | null) ?? null) ?? undefined,
  };
}

export async function correctEmissionEntry(id: string, p: CorrectionPatch): Promise<EntryResult<CorrectionResult>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const loaded = await loadForCorrection(supabase, 'emission_entries', id);
  if (!loaded.ok) return loaded;
  const row = loaded.data;
  if (patchChangesNothing('emission_entries', row, p)) {
    return { ok: false, status: 400, error: 'Nothing would change. Edit a value before saving the correction.' };
  }
  const input = emissionInputFromRow(row, p);
  const priced = await priceEmission(supabase, input);
  if (!priced.ok) return priced;
  return writeCorrection('emission_entries', id, row, priced.data, auth.data, p.reason, '*, sites(name)');
}

export async function correctEhsEntry(id: string, p: CorrectionPatch): Promise<EntryResult<CorrectionResult>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const loaded = await loadForCorrection(supabase, 'ehs_entries', id);
  if (!loaded.ok) return loaded;
  const row = loaded.data;
  if (patchChangesNothing('ehs_entries', row, p)) {
    return { ok: false, status: 400, error: 'Nothing would change. Edit a value before saving the correction.' };
  }
  const input: EhsEntryInput = {
    siteId: keep(p.siteId ?? undefined, str(row.site_id)),
    metricType: row.metric_type as EhsEntryInput['metricType'],
    sourceType: String(row.source_type),
    quantity: keep(p.quantity, Number(row.quantity)),
    unit: keep(p.unit, String(row.unit)),
    entryDate: keep(p.entryDate, String(row.entry_date)),
    dataQuality: keep(p.dataQuality, String(row.data_quality ?? 'measured')) as EntryDataQuality,
    estimationMethod: keep(p.estimationMethod, (row.estimation_method as string | null) ?? null) ?? undefined,
    notes: keep(p.notes, (row.notes as string | null) ?? null) ?? undefined,
  };
  const priced = await priceEhs(supabase, input);
  if (!priced.ok) return priced;
  return writeCorrection('ehs_entries', id, row, priced.data, auth.data, p.reason, '*, sites(name)');
}

export async function correctScope3Entry(id: string, p: CorrectionPatch): Promise<EntryResult<CorrectionResult>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const loaded = await loadForCorrection(supabase, 'scope3_entries', id);
  if (!loaded.ok) return loaded;
  const row = loaded.data;
  if (patchChangesNothing('scope3_entries', row, p)) {
    return { ok: false, status: 400, error: 'Nothing would change. Edit a value before saving the correction.' };
  }
  // The factor the entry was calculated with, as stored on it: a correction
  // to the activity never swaps in a newer library factor.
  const priced = priceScope3({
    categoryNumber: Number(row.category_number),
    method: row.calculation_method as Scope3Method,
    activityValue: keep(p.quantity, Number(row.activity_value)),
    activityUnit: String(row.activity_unit),
    entryDate: keep(p.entryDate, String(row.entry_date)),
    factorValue: Number(row.factor_value),
    factorUnit: String(row.factor_unit),
    factorSource: String(row.factor_source),
    factorDataYear: num(row.factor_data_year),
    siteId: str(row.site_id),
    supplierId: str(row.supplier_id),
    description: keep(p.description, (row.description as string | null) ?? null) ?? undefined,
    dataQuality: keep(p.dataQuality, String(row.data_quality)) as Scope3DataQuality,
    notes: keep(p.notes, (row.notes as string | null) ?? null) ?? undefined,
  }, (row.factor_id as string | null) ?? null);
  if (!priced.ok) return priced;
  return writeCorrection('scope3_entries', id, row, priced.data, auth.data, p.reason, '*, suppliers(name), sites(name)');
}

/**
 * Delete an entry (soft: it stays in the table and the audit log, out of every
 * figure). Done here rather than from the browser for the same reason as a
 * correction: since migration 052 only the server writes entry rows. A closed
 * reporting year refuses it (409).
 */
export async function deleteEntry(table: CorrectableTable, id: string): Promise<EntryResult<{ id: string }>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();
  const loaded = await loadForCorrection(supabase, table, id);
  if (!loaded.ok) return loaded;
  const writer = entryWriter();
  if (!writer.ok) return writer;
  const { data, error } = await writer.db
    .from(table)
    .update({ deleted_at: new Date().toISOString(), deleted_by: auth.data.userId } as never)
    .eq('id', id)
    .eq('organization_id', auth.data.organizationId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle();
  if (error) return writeError(error);
  if (!data) return { ok: false, status: 404, error: 'That entry does not exist, or has been deleted.' };
  return { ok: true, data: { id } };
}

// ─── Recalculating entries at current factors ────────────────────────────────
//
// See lib/recalc-core.ts. A preview writes nothing; apply writes each entry
// whose figures move as a correction, with the reason given.

export async function recalculateEmissionEntries(
  req: RecalcRequest,
): Promise<EntryResult<{ summary: RecalcSummary; outcomes: RecalcOutcome[] }>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth;
  const supabase = await createServerClient();

  let query = supabase
    .from('emission_entries')
    .select('*, sites(name)')
    .is('deleted_at', null)
    .gte('entry_date', req.from)
    .lte('entry_date', req.to)
    .order('entry_date')
    .order('id')
    .limit(RECALC_MAX_ENTRIES + 1);
  if (req.siteIds) query = query.in('site_id', req.siteIds);
  const { data, error } = await query;
  if (error) return { ok: false, status: 500, error: error.message };

  // A closed year refuses the write in the database anyway; knowing which
  // years are closed lets the preview say so before anyone presses Apply.
  const [{ data: org }, { data: events }] = await Promise.all([
    supabase.from('organizations').select('reporting_year_start').eq('id', auth.data.organizationId).maybeSingle(),
    supabase.from('reporting_period_events').select('year, action, seq').order('seq'),
  ]);
  const fyStart = Number((org as { reporting_year_start?: number } | null)?.reporting_year_start ?? 1);
  const closed = closedYears((events ?? []) as PeriodEventLike[]);

  const rows = (data ?? []) as Record<string, unknown>[];
  const truncated = rows.length > RECALC_MAX_ENTRIES;
  const outcomes: RecalcOutcome[] = [];

  for (const row of rows.slice(0, RECALC_MAX_ENTRIES)) {
    const base = {
      id: String(row.id),
      siteId: String(row.site_id),
      siteName: (row.sites as { name?: string } | null)?.name ?? '',
      entryDate: String(row.entry_date),
      scope: row.scope as 'scope1' | 'scope2',
      sourceType: String(row.source_type),
      before: storedFigures(row),
    };
    const priced = await priceEmission(supabase, emissionInputFromRow(row));
    if (!priced.ok) {
      outcomes.push({ ...base, status: 'failed', error: priced.error });
      continue;
    }
    const fields = roundLikeColumns(priced.data as Record<string, unknown>);
    const after = asStored(storedFigures(fields));
    const moved = changedFields('emission_entries', row, { ...row, ...fields }).length > 0;
    if (!moved) {
      outcomes.push({ ...base, status: 'unchanged', after: base.before });
      continue;
    }
    if (isInClosedYear(base.entryDate, closed, fyStart)) {
      outcomes.push({ ...base, status: 'locked', after });
      continue;
    }
    if (req.apply) {
      const written = await writeCorrection(
        'emission_entries', base.id, row, priced.data, auth.data, req.reason ?? 'Recalculated at current factors', 'id',
      );
      if (!written.ok) {
        outcomes.push({ ...base, status: 'failed', after, error: written.error });
        continue;
      }
    }
    outcomes.push({ ...base, status: 'changed', after });
  }

  return {
    ok: true,
    data: { summary: summariseRecalc(outcomes, { truncated, applied: req.apply }), outcomes },
  };
}

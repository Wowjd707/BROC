/**
 * Which grid a US site's electricity is priced on. Pure, shared by the server
 * pricing (lib/emission-factors.ts), data review and the site screens.
 */

/** The basis recorded on an entry priced at the US average. */
export const US_NATIONAL_AVERAGE_BASIS = 'US national average';

/**
 * True when a stored location-factor source says the entry was priced at the
 * US national average: "eGRID2023 (US national average)".
 */
export function pricedAtNationalAverage(locationFactorSource: string | null | undefined): boolean {
  return !!locationFactorSource && locationFactorSource.includes(`(${US_NATIONAL_AVERAGE_BASIS})`);
}

/** Where to look up a site's subregion by ZIP code. */
export const POWER_PROFILER_URL = 'https://www.epa.gov/egrid/power-profiler';

/** eGRID subregion acronyms are four capital letters (SRVC, NWPP). */
export function isSubregionShape(v: string): boolean {
  return /^[A-Z]{4}$/.test(v);
}

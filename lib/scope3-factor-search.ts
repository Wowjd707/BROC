/**
 * Finding one factor in a large library.
 *
 * A spend-based library has a factor per industry (the EPA/Cornerstone set has
 * 1,016 NAICS-6 codes), which no dropdown can present. People search two ways:
 * by code, often a prefix they know ("3311" for steel), or by a word or two
 * from the industry name ("steel mills"). Both are supported; every word must
 * appear, in any order, so a search narrows as it is typed.
 */

export interface SearchableFactor {
  id: string;
  activity_key: string;
  label: string | null;
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function searchFactors<T extends SearchableFactor>(factors: T[], query: string, limit = 12): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const terms = words(q);
  if (terms.length === 0) return [];
  const isCode = /^[0-9][0-9.\-]*$/.test(q);

  const scored: { f: T; rank: number }[] = [];
  for (const f of factors) {
    const key = f.activity_key.toLowerCase();
    const label = (f.label ?? '').toLowerCase();
    let rank: number | null = null;
    if (isCode) {
      if (key === q) rank = 0;
      else if (key.startsWith(q)) rank = 1;
    } else {
      const haystack = `${key} ${label}`;
      if (terms.every((t) => haystack.includes(t))) {
        // A label that starts with the first word reads as the better match.
        rank = label.startsWith(terms[0]) ? 2 : words(label).some((w) => w.startsWith(terms[0])) ? 3 : 4;
      }
    }
    if (rank !== null) scored.push({ f, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || a.f.activity_key.localeCompare(b.f.activity_key));
  return scored.slice(0, limit).map((s) => s.f);
}

/** Libraries this small stay a plain dropdown; above it, search. */
export const SEARCH_THRESHOLD = 25;

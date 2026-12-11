import 'server-only';
import { createServerClient } from './supabase/server';
import { parseCsvToObjects } from './csv';
import { mapFactorCsvRow, duplicateFactorRows } from './factor-import-core';
import { fetchAll } from './fetch-all';
import type { ImportSummary, ImportRowError } from './import-core';

/**
 * Bulk-import Scope 3 emission factors into the organization's library.
 *
 * Unlike activity-data import, factors are inserted in a single batch: a factor
 * library is a coherent published set, and a half-loaded library would silently
 * produce entries calculated against an incomplete reference. So all rows are
 * validated first, and nothing is written unless every row is valid.
 */
export async function importScope3FactorCsv(csvText: string): Promise<ImportSummary> {
  const { rows } = parseCsvToObjects(csvText);

  const errors: ImportRowError[] = [];
  const mapped = [];

  for (let i = 0; i < rows.length; i++) {
    const result = mapFactorCsvRow(rows[i]);
    if (result.ok) mapped.push(result.row);
    else errors.push({ line: i + 1, message: result.error });
  }

  // All-or-nothing: refuse to load a partial library.
  if (errors.length > 0) {
    return { imported: 0, failed: errors.length, errors };
  }
  if (mapped.length === 0) {
    return { imported: 0, failed: 1, errors: [{ line: 0, message: 'No data rows found in the file.' }] };
  }

  const supabase = await createServerClient();

  // RLS limits this to the caller's organization: the library is per org.
  const { data: existing, error: readError } = await fetchAll((from, to) => supabase
    .from('scope3_factors')
    .select('category_number, method, activity_key, region, effective_from')
    .eq('is_active', true)
    .order('id').range(from, to));
  if (readError) {
    return { imported: 0, failed: mapped.length, errors: [{ line: 0, message: readError.message }] };
  }
  const duplicates = duplicateFactorRows(mapped, (existing ?? []) as never);
  if (duplicates.length > 0) {
    const shown = duplicates.slice(0, 20);
    if (duplicates.length > shown.length) {
      shown.push({ line: 0, message: `…and ${duplicates.length - shown.length} more. Nothing was imported.` });
    }
    return { imported: 0, failed: duplicates.length, errors: shown };
  }

  const { error } = await supabase.from('scope3_factors').insert(mapped);

  if (error) {
    return { imported: 0, failed: mapped.length, errors: [{ line: 0, message: error.message }] };
  }

  return { imported: mapped.length, failed: 0, errors: [] };
}

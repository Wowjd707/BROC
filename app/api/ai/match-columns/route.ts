import { NextRequest, NextResponse } from 'next/server';
import { claimAiCall } from '@/lib/ai/usage';
import { createServerClient } from '@/lib/supabase/server';
import { getAiProvider, AiProviderError } from '@/lib/ai';
import { buildMatchColumnsPrompt, parseColumnMatches, AI_TASK_MAX_TOKENS } from '@/lib/ai/tasks';
import { resolveOrgContext } from '@/lib/org-context';
import { mappableFields, fieldLabel, FIELD_HINTS } from '@/lib/column-mapping-core';
import { FAMILY_COLUMNS, type EntryFamily } from '@/lib/staged-import-core';

/**
 * Suggest which column of an unfamiliar file holds which field.
 *
 * Unlike the other AI routes, the content here is the user's own file, so it
 * comes from the browser: the column names and a few values from each. That
 * cannot be used to send arbitrary text to the deployment's model and read
 * the answer back, because the answer is reduced to field → column pairs that
 * name real fields and the columns that were sent, and nothing else is
 * returned. Nothing is saved; the matching screen shows the suggestions and a
 * person confirms them.
 */
export async function POST(request: NextRequest) {
  const provider = getAiProvider();
  if (!provider) {
    return NextResponse.json({ error: 'AI assistance is not configured on this deployment.' }, { status: 503 });
  }

  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  let body: { family?: unknown; columns?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const family = body.family as EntryFamily;
  if (typeof family !== 'string' || !(family in FAMILY_COLUMNS)) {
    return NextResponse.json({ error: 'Unknown kind of data.' }, { status: 400 });
  }
  const columns = Array.isArray(body.columns) ? body.columns : null;
  const ok = columns && columns.length > 0 && columns.length <= 60 && columns.every((c) =>
    c && typeof c === 'object' && typeof c.name === 'string' && c.name.length <= 100
    && Array.isArray(c.values) && c.values.length <= 3 && c.values.every((v: unknown) => typeof v === 'string' && v.length <= 200));
  if (!ok) {
    return NextResponse.json({ error: 'Send up to 60 columns, each with a name and up to three values.' }, { status: 400 });
  }
  const cols = columns as { name: string; values: string[] }[];

  const fields = mappableFields(family);
  const prompt = buildMatchColumnsPrompt({
    family,
    fields: fields.map((f) => ({ key: f, label: fieldLabel(f), description: FIELD_HINTS[f] ?? '' })),
    columns: cols,
  });

  // One request from the organization's daily allowance (migration 062),
  // taken only once the request is known to be valid.
  const overLimit = await claimAiCall(await createServerClient());
  if (overLimit) return NextResponse.json({ error: overLimit }, { status: 429 });

  try {
    const result = await provider.complete({
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
      maxTokens: AI_TASK_MAX_TOKENS.match_import_columns,
    });
    if (result.stopReason === 'refusal') {
      return NextResponse.json({ error: 'The model declined to answer this request.' }, { status: 422 });
    }
    const matches = parseColumnMatches(result.text ?? '', fields, cols.map((c) => c.name));
    return NextResponse.json({ columns: matches, provider: result.providerId, model: result.model });
  } catch (error) {
    if (error instanceof AiProviderError) {
      return NextResponse.json({ error: error.message, retryable: error.retryable }, { status: error.retryable ? 503 : 502 });
    }
    throw error;
  }
}

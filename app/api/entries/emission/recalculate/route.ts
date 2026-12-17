import { NextRequest, NextResponse } from 'next/server';
import { recalculateEmissionEntries } from '@/lib/entries';
import { parseRecalcRequest } from '@/lib/recalc-core';

/**
 * Price stored Scope 1 and 2 entries again at the factors in force now.
 * `apply: false` previews and writes nothing; `apply: true` writes each entry
 * whose figures move as a correction carrying `reason`. See lib/recalc-core.ts.
 */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = parseRecalcRequest(body);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await recalculateEmissionEntries(parsed.request);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}

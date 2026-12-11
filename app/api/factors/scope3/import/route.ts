import { NextRequest, NextResponse } from 'next/server';
import { importScope3FactorCsv } from '@/lib/factor-import';
import { resolveOrgContext } from '@/lib/org-context';

// Factor libraries are large; allow more than the activity-data importer.
const MAX_CSV_BYTES = 10_000_000; // ~10 MB

export async function POST(request: NextRequest) {
  // The database refuses a viewer's insert anyway (RLS); checking first gives
  // a plain answer instead of a policy error, before a large file is parsed.
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  let body: { csv?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const csv = body.csv;
  if (typeof csv !== 'string' || csv.trim() === '') {
    return NextResponse.json({ error: 'No CSV content provided.' }, { status: 400 });
  }
  if (csv.length > MAX_CSV_BYTES) {
    return NextResponse.json({ error: 'CSV exceeds the 10 MB limit.' }, { status: 413 });
  }

  const summary = await importScope3FactorCsv(csv);
  return NextResponse.json(summary);
}

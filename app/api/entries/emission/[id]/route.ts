import { NextRequest, NextResponse } from 'next/server';
import { correctEmissionEntry, deleteEntry } from '@/lib/entries';
import { parsePatch } from '@/lib/entry-correction-core';

/**
 * Correct an entry in place. The body carries only the activity data being
 * changed and the reason; the server recalculates everything derived from it
 * (lib/entries.ts). A closed reporting year answers 409.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = parsePatch(body);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const result = await correctEmissionEntry(id, parsed.patch);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}

/** Delete the entry (soft delete, by the server; see lib/entries.ts deleteEntry). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await deleteEntry('emission_entries', id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}

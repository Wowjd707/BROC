import { NextRequest, NextResponse } from 'next/server';
import { closeYear, reopenYear } from '@/lib/period-close';

/**
 * Close or reopen a reporting year (admin only; the database checks too).
 * Body: { action: 'close', year, note? } or { action: 'reopen', year, reason }.
 */
export async function POST(request: NextRequest) {
  let body: { action?: unknown; year?: unknown; note?: unknown; reason?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 1990 || year > 2200) {
    return NextResponse.json({ error: 'Not a reporting year.' }, { status: 400 });
  }
  if (body.action === 'close') {
    const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 2000) : null;
    const r = await closeYear(year, note);
    return r.ok ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  if (body.action === 'reopen') {
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 2000) : '';
    const r = await reopenYear(year, reason);
    return r.ok ? NextResponse.json(r.data) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  return NextResponse.json({ error: 'action must be close or reopen.' }, { status: 400 });
}

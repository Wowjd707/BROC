import { NextRequest, NextResponse } from 'next/server';
import { submitRequest } from '@/lib/site-requests';

/**
 * POST { token, values, note } — a site contact sends the month's figures.
 *
 * Public: the contact holds a link, not a session, so lib/site-requests.ts
 * reads and writes with the service role, keyed by the token and nothing
 * else. What is written is only the submission on that one request; entries
 * are created later, when an editor accepts it. Once sent, it cannot be
 * changed from the link.
 */
export async function POST(request: NextRequest) {
  let body: { token?: unknown; values?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const result = await submitRequest({ token: body.token, values: body.values, note: body.note });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, lineErrors: result.lineErrors }, { status: result.status });
  }
  return NextResponse.json({ ok: true });
}

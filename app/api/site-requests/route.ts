import { NextRequest, NextResponse } from 'next/server';
import { createRequests, sendRequest } from '@/lib/site-requests';

/**
 * POST { period, dueDate, sites: [{ siteId, lines? }], send, reminderIntervalDays, reminderMax }
 *
 * Makes a request per site for the month, to each site's data contact, and
 * if `send` emails them. Each site gets its own result: one site without a
 * contact does not stop the rest.
 */
export async function POST(request: NextRequest) {
  let body: {
    period?: unknown; dueDate?: unknown; sites?: unknown; send?: unknown;
    reminderIntervalDays?: unknown; reminderMax?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const created = await createRequests({
    period: body.period,
    dueDate: body.dueDate,
    sites: body.sites,
    reminderIntervalDays: body.reminderIntervalDays,
    reminderMax: body.reminderMax,
  });
  if (!created.ok) return NextResponse.json({ error: created.error }, { status: created.status });

  const results = [];
  for (const r of created.data) {
    if (!r.requestId || body.send !== true) { results.push({ ...r, sent: false }); continue; }
    const sent = await sendRequest(r.requestId, 'request', request.nextUrl.origin);
    results.push(sent.ok ? { ...r, sent: true } : { ...r, sent: false, sendError: sent.error });
  }
  return NextResponse.json({ results });
}

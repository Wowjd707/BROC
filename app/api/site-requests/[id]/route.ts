import { NextRequest, NextResponse } from 'next/server';
import { acceptRequest, sendRequest, setRequestStatus, rollBackAcceptance, setRequestSchedule } from '@/lib/site-requests';

/**
 * POST { action } on one request:
 *   send         email it (first time)
 *   remind       email a reminder
 *   mark_sent    record it as sent, for a link passed on by hand
 *   cancel       withdraw it
 *   accept       turn the submission into entries; { include: [line keys] }
 *                adds lines that already have an entry this month
 *   roll_back    release an acceptance that did not finish
 *   schedule     automatic reminders: { intervalDays (null = off), max }
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { action?: unknown; include?: unknown; intervalDays?: unknown; max?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const result =
    body.action === 'send' ? await sendRequest(id, 'request', request.nextUrl.origin)
    : body.action === 'remind' ? await sendRequest(id, 'reminder', request.nextUrl.origin)
    : body.action === 'mark_sent' ? await setRequestStatus(id, 'sent')
    : body.action === 'cancel' ? await setRequestStatus(id, 'cancelled')
    : body.action === 'accept' ? await acceptRequest(id, body.include)
    : body.action === 'roll_back' ? await rollBackAcceptance(id)
    : body.action === 'schedule' ? await setRequestSchedule(id, body.intervalDays, body.max)
    : null;

  if (!result) return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true, result: result.data });
}

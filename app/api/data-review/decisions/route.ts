import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/supabase/server';
import { resolveOrgContext } from '@/lib/org-context';
import { parseDecisionInput } from '@/lib/review-decisions-core';

/**
 * Dismiss a data review finding with a reason, or reopen one.
 *
 * Written with the caller's own session, so RLS decides the organization and
 * the role, and the table's trigger records who and when (migration 058).
 * The role is checked here first only to give a plain answer.
 */
export async function POST(request: NextRequest) {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return NextResponse.json({ error: ctx.error }, { status: ctx.status });

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const parsed = parseDecisionInput(raw);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.value;

  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from('data_review_decisions')
    .insert({
      organization_id: ctx.data.activeOrganizationId,
      finding_id: d.findingId,
      action: d.action,
      reason: d.reason,
      finding_kind: d.kind,
      finding_headline: d.headline,
      finding_period: d.period,
    })
    .select('finding_id, action, reason, created_by, created_at, seq')
    .single();

  if (error) {
    // The trigger's own messages ("already dismissed", "only a dismissed
    // finding can be reopened") are written for people; pass them on.
    if (error.code === '23514') return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ error: 'The decision could not be saved.' }, { status: 500 });
  }

  return NextResponse.json({
    decision: {
      findingId: data.finding_id,
      action: data.action,
      reason: data.reason,
      createdBy: data.created_by,
      createdAt: data.created_at,
      seq: data.seq,
    },
  });
}

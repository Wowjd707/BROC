import { createServerClient } from '@/lib/supabase/server';
import { resolveScope } from '@/lib/scope-filter';
import { buildAnomalyReport } from '@/lib/anomaly';
import { DataReviewClient } from './DataReviewClient';
import { activeOrg } from '@/lib/active-org';
import { getAiStatus } from '@/lib/ai';
import { loadDocumentCheckList } from '@/lib/evidence-check';
import { fetchAll } from '@/lib/fetch-all';
import type { DecisionEvent } from '@/lib/review-decisions-core';

export default async function DataReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; asOf?: string }>;
}) {
  const supabase = await createServerClient();
  const { scope: rawScope, asOf } = await searchParams;
  const scope = await resolveScope(rawScope);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: userProfile } = await supabase
    .from('users')
    .select('role, organizations!users_organization_id_fkey(reporting_year_start), active_organization:organizations!users_active_organization_id_fkey(reporting_year_start)')
    .eq('id', user.id)
    .single();

  const org = activeOrg(userProfile);
  const fyStart: number = org?.reporting_year_start ?? 1;

  // Default to the last COMPLETE month. Reviewing the current month would
  // report every site as behind simply because the month is still running.
  const now = new Date();
  const lastComplete = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const defaultMonth = `${lastComplete.getFullYear()}-${String(lastComplete.getMonth() + 1).padStart(2, '0')}`;
  const asOfMonth = /^\d{4}-\d{2}$/.test(asOf ?? '') ? asOf! : defaultMonth;

  const [report, documentChecks, { data: decisionRows }] = await Promise.all([
    buildAnomalyReport(scope.siteIds, asOfMonth),
    loadDocumentCheckList(scope.siteIds, asOfMonth),
    // Every decision the organization has made (RLS scopes it). The client
    // takes the latest per finding; the history is small next to the entries.
    fetchAll((from, to) => supabase
      .from('data_review_decisions')
      .select('finding_id, action, reason, created_by, created_at, seq')
      .order('seq')
      .range(from, to)),
  ]);
  const canEdit = userProfile?.role === 'admin' || userProfile?.role === 'editor';

  const decisions: DecisionEvent[] = (decisionRows ?? []).map((r) => ({
    findingId: r.finding_id,
    action: r.action as DecisionEvent['action'],
    reason: r.reason,
    createdBy: r.created_by,
    createdAt: r.created_at,
    seq: Number(r.seq),
  }));
  const actorIds = [...new Set(decisions.map((d) => d.createdBy).filter((x): x is string => !!x))];
  const { data: actors } = actorIds.length
    ? await supabase.from('users').select('id, first_name, last_name, email').in('id', actorIds)
    : { data: [] };
  const people: Record<string, string> = Object.fromEntries((actors ?? []).map((u) => [
    u.id, [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.email,
  ]));
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  return (
    <DataReviewClient
      report={report}
      scopeLabel={scope.label}
      asOfMonth={asOfMonth}
      fyStart={fyStart}
      rawScope={rawScope ?? null}
      aiEnabled={getAiStatus().enabled}
      canEdit={canEdit}
      documentChecks={documentChecks}
      decisions={decisions}
      people={people}
      today={today}
    />
  );
}

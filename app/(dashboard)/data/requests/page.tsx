import { createServerClient } from '@/lib/supabase/server';
import { resolveScope } from '@/lib/scope-filter';
import { loadRequestsPage } from '@/lib/site-requests';
import { defaultPeriod, isPeriod } from '@/lib/site-request-core';
import { RequestsClient } from './RequestsClient';

export default async function SiteRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; month?: string }>;
}) {
  const supabase = await createServerClient();
  const { scope: rawScope, month } = await searchParams;
  const scope = await resolveScope(rawScope);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from('users').select('role').eq('id', user.id).single();
  const canEdit = profile?.role === 'admin' || profile?.role === 'editor';

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const period = isPeriod(month) ? month : defaultPeriod(today);
  const { sites, requests } = await loadRequestsPage(scope.siteIds, period);

  return (
    <RequestsClient
      key={`${period}:${rawScope ?? ''}`}
      period={period}
      today={today}
      sites={sites}
      requests={requests}
      canEdit={canEdit}
      scopeLabel={scope.label}
    />
  );
}

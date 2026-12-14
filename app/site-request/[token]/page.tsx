import { notFound } from 'next/navigation';
import { createServiceClient } from '@/lib/supabase/server';
import { BRANDING } from '@/lib/branding';
import { isWellFormedRequestToken, lineOption, periodLabel, type RequestLine, type Submission } from '@/lib/site-request-core';
import { SiteRequestForm, type FormLine } from './SiteRequestForm';

/**
 * The page a site contact opens from the monthly request email. Public: read
 * with the service role by token, like the supplier survey (app/survey).
 * It shows only what the request asks for: the site's name, the month and
 * the lines, never earlier figures or anything else in the workspace.
 */
export default async function SiteRequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isWellFormedRequestToken(token)) notFound();

  const service = createServiceClient();
  const { data: r } = await service
    .from('site_data_requests')
    .select('period, contact_name, lines, due_date, status, submission, submitted_at, sites(name), organizations(name)')
    .eq('token', token)
    .maybeSingle();
  if (!r) notFound();

  const lines: FormLine[] = ((r.lines as unknown as RequestLine[]) ?? []).map((l) => {
    const option = lineOption(l.key);
    return {
      ...l,
      units: option?.units ?? [{ value: l.unit, label: l.unit }],
      zeroAllowed: option?.zeroAllowed ?? false,
      wholeNumber: option?.wholeNumber ?? false,
    };
  });

  return (
    <SiteRequestForm
      token={token}
      productName={BRANDING.productName}
      organizationName={(r.organizations as unknown as { name: string } | null)?.name ?? ''}
      siteName={(r.sites as unknown as { name: string } | null)?.name ?? 'Your site'}
      period={r.period}
      monthLabel={periodLabel(r.period)}
      contactName={r.contact_name}
      dueDate={r.due_date}
      status={r.status}
      lines={lines}
      submission={(r.submission as unknown as Submission | null) ?? null}
      submittedAt={r.submitted_at}
    />
  );
}

import { notFound } from 'next/navigation';
import { createServerClient } from '@/lib/supabase/server';
import { yearCloseView } from '@/lib/period-close';
import { YearClosePanel } from './YearClosePanel';

/** A reporting year's last close against today. See YearClosePanel. */
export default async function YearClosePage({ params }: { params: Promise<{ year: string }> }) {
  const { year: raw } = await params;
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 1990 || year > 2200) notFound();

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const view = await yearCloseView(year);
  const actorIds = [...new Set((view.status?.events ?? []).map((e) => e.created_by).filter((x): x is string => !!x))];
  const [{ data: actors }, { data: sites }] = await Promise.all([
    actorIds.length ? supabase.from('users').select('id, first_name, last_name, email').in('id', actorIds) : Promise.resolve({ data: [] }),
    supabase.from('sites').select('id, name'),
  ]);
  const people = Object.fromEntries((actors ?? []).map((u) => [
    u.id as string, [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || (u.email as string),
  ]));
  const siteNames = Object.fromEntries((sites ?? []).map((s) => [s.id as string, s.name as string]));
  return <YearClosePanel year={year} view={view} people={people} sites={siteNames} />;
}

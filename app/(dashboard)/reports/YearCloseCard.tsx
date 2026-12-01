'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';
import { yearStatuses, yearLabel, type PeriodEventLike } from '@/lib/period-close-core';
import { Lock, LockOpen, ArrowRight } from 'lucide-react';

/**
 * The selected reporting year's close: whether it is closed, by whom and when,
 * and the admin's actions to close or reopen it. Closing locks every entry in
 * the year in the database and records what the year held; reopening needs a
 * reason, which stays on record.
 */
export function YearCloseCard({
  year, fyStart, events, isAdmin, people,
}: {
  year: number;
  fyStart: number;
  events: PeriodEventLike[];
  isAdmin: boolean;
  people: Record<string, string>;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [dialog, setDialog] = useState<'close' | 'reopen' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const status = yearStatuses(events).get(year) ?? null;
  const label = yearLabel(year, fyStart);
  const who = (id: string | null) => (id && people[id]) || 'an admin';
  const close = status?.lastClose ?? null;
  const reopen = status?.reopenedAfter ?? null;

  async function submit() {
    if (dialog === 'reopen' && text.trim().length < 10) { setError('Say why the year is being reopened.'); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/reporting-periods', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dialog === 'close' ? { action: 'close', year, note: text } : { action: 'reopen', year, reason: text }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { setError(out.error ?? 'That did not work.'); return; }
      if (dialog === 'close' && out.figuresError) {
        toast(`${label} is closed. Its figures could not be recorded yet; open "What changed since close" to retry.`, 'error');
      } else {
        toast(dialog === 'close' ? `${label} is closed.` : `${label} is open again.`, 'success');
      }
      setDialog(null);
      setText('');
      router.refresh();
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="pt-5 pb-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${status?.closed ? 'bg-gray-100 text-gray-700' : 'bg-emerald-50 text-emerald-600'}`}>
            {status?.closed ? <Lock className="w-5 h-5" /> : <LockOpen className="w-5 h-5" />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-semibold text-gray-900 text-sm">The {label} reporting year</h2>
              <Badge variant={status?.closed ? 'secondary' : reopen ? 'warning' : 'default'}>{status?.closed ? 'Closed' : reopen ? 'Reopened' : 'Open'}</Badge>
            </div>
            <p className="text-sm text-gray-500 mt-1">
              {status?.closed && close ? (
                <>Closed {formatDate(close.created_at)} by {who(close.created_by)} with {(close.entry_count ?? 0).toLocaleString('en-US')} entries. Its entries and business metrics cannot change until an admin reopens it.{close.note ? <> Note: “{close.note}”</> : null}</>
              ) : reopen && close ? (
                <>Reopened {formatDate(reopen.created_at)} by {who(reopen.created_by)}: “{reopen.note}”. It was closed {formatDate(close.created_at)}; changes since then are listed.</>
              ) : (
                <>Entries can still be added, corrected and deleted. Close the year once its figures are final: the database then refuses any change to them, and the figures and entries at that moment are kept.</>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {close && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/reports/close/${year}`}>What changed since close <ArrowRight className="w-3.5 h-3.5 ml-1" /></Link>
              </Button>
            )}
            {isAdmin && (status?.closed
              ? <Button variant="outline" size="sm" onClick={() => { setDialog('reopen'); setText(''); setError(null); }}>Reopen…</Button>
              : <Button size="sm" onClick={() => { setDialog('close'); setText(''); setError(null); }}>Close {label}…</Button>)}
          </div>
        </div>
      </CardContent>

      <Dialog open={dialog !== null} onOpenChange={(o) => { if (!o) setDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog === 'close' ? `Close the ${label} reporting year` : `Reopen the ${label} reporting year`}</DialogTitle>
            <DialogDescription>
              {dialog === 'close'
                ? 'Every emission, Scope 3, water, waste, social and governance entry dated in the year, and its business metric values, will be locked: no one can add, correct or delete them until an admin reopens the year. The entries and headline figures as they stand now are kept, so any later change can be compared against them.'
                : 'Entries in the year can be changed again once it is reopened. The reason is kept with the year\'s history, and changes made since the close are listed against it.'}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label required={dialog === 'reopen'}>{dialog === 'close' ? 'Note (optional)' : 'Reason for reopening'}</Label>
            <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={dialog === 'close' ? 'e.g. Figures as assured by the external verifier' : 'e.g. Restating Scope 2 after the utility rebilled March'} />
          </div>
          {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            <Button onClick={submit} disabled={busy}>{busy ? 'Working…' : dialog === 'close' ? `Close ${label}` : `Reopen ${label}`}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

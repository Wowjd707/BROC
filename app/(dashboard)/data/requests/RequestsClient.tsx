'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/toast';
import { formatDate } from '@/lib/utils';
import { shiftMonth } from '@/lib/anomaly-core';
import {
  REQUESTABLE_LINES, LINE_GROUPS, lineOption, periodLabel, isEmailAddress, isOverdue, requestLink, STATUS_LABELS,
  requestReminderState,
  type RequestLine, type RequestStatus, type SubmittedFile,
} from '@/lib/site-request-core';
import { REMINDER_INTERVAL_CHOICES, DEFAULT_REMINDER_MAX, MAX_REMINDERS } from '@/lib/survey-reminder-core';
import { EVIDENCE_BUCKET } from '@/lib/evidence-core';
import type { SiteRow, RequestRow } from '@/lib/site-requests';
import {
  ArrowLeft, Send, Link2, Bell, X, ChevronDown, ChevronRight, CheckCircle2, AlertTriangle, Pencil, Plus,
} from 'lucide-react';

interface Props {
  period: string;
  today: string;
  sites: SiteRow[];
  requests: RequestRow[];
  canEdit: boolean;
  scopeLabel: string;
}

const LIVE = (r: RequestRow) => r.status !== 'cancelled';

function unitLabel(key: string, unit: string | null): string {
  return lineOption(key)?.units.find((u) => u.value === unit)?.label ?? unit ?? '';
}

function fmtQty(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

export function RequestsClient({ period, today, sites, requests: initialRequests, canEdit, scopeLabel }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { toast } = useToast();

  // Not state: router.refresh() after each action brings the new list as props.
  const requests = initialRequests;
  const [contacts, setContacts] = useState(() =>
    Object.fromEntries(sites.map((s) => [s.id, { name: s.contactName ?? '', email: s.contactEmail ?? '' }])));
  const [editingContact, setEditingContact] = useState<string | null>(null);
  const [contactDraft, setContactDraft] = useState({ name: '', email: '' });
  const [customLines, setCustomLines] = useState<Record<string, RequestLine[]>>({});
  const [editingLines, setEditingLines] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dueDate, setDueDate] = useState('');
  // Automatic reminders for what is sent from here: weekly, up to three, unless changed.
  const [remindEvery, setRemindEvery] = useState<string>('7');
  const [remindMax, setRemindMax] = useState<number>(DEFAULT_REMINDER_MAX);
  const [busy, setBusy] = useState<string | null>(null);
  const [include, setInclude] = useState<Record<string, Set<string>>>({});

  const liveBySite = useMemo(() => {
    const m = new Map<string, RequestRow>();
    for (const r of requests) if (LIVE(r)) m.set(r.siteId, r);
    return m;
  }, [requests]);

  const linesFor = (s: SiteRow) => customLines[s.id] ?? s.defaultLines;
  const hasContact = (siteId: string) => isEmailAddress(contacts[siteId]?.email);

  /** A site can be sent to now: a contact, something to ask, and no request beyond "not sent". */
  const sendable = (s: SiteRow) => {
    const live = liveBySite.get(s.id);
    if (live) return live.status === 'pending';
    return hasContact(s.id) && linesFor(s).length > 0;
  };

  const counts = useMemo(() => {
    const c = { waiting: 0, overdue: 0, review: 0, accepted: 0, noContact: 0, notAsked: 0 };
    for (const s of sites) {
      const r = liveBySite.get(s.id);
      if (!r) { if (!hasContact(s.id)) c.noContact += 1; else c.notAsked += 1; continue; }
      if (r.status === 'submitted') c.review += 1;
      else if (r.status === 'accepted') c.accepted += 1;
      else { c.waiting += 1; if (isOverdue({ status: r.status, due_date: r.dueDate }, today)) c.overdue += 1; }
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sites, liveBySite, contacts, today]);

  const months = useMemo(() => {
    const current = today.slice(0, 7);
    return Array.from({ length: 13 }, (_, i) => shiftMonth(current, -i));
  }, [today]);

  function setMonth(m: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set('month', m);
    router.push(`${pathname}?${params.toString()}`);
  }

  async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, data };
    } catch {
      return { ok: false, data: { error: 'Could not reach the server.' } };
    }
  }

  async function act(r: RequestRow, action: string, extra: Record<string, unknown> = {}) {
    setBusy(r.id);
    const { ok, data } = await post(`/api/site-requests/${r.id}`, { action, ...extra });
    setBusy(null);
    if (!ok) { toast((data.error as string) ?? 'That did not work.', 'error'); return; }
    if (action === 'accept') {
      const out = data.result as { created: number; skipped: number; failed: { key: string; error: string }[] };
      toast(
        out.failed.length > 0
          ? `${out.created} entr${out.created === 1 ? 'y' : 'ies'} created; ${out.failed.length} could not be — see the request.`
          : `${out.created} entr${out.created === 1 ? 'y' : 'ies'} created.`,
        out.failed.length > 0 ? 'error' : 'success',
      );
    } else {
      toast({ send: 'Request sent.', remind: 'Reminder sent.', mark_sent: 'Marked as sent.', cancel: 'Request cancelled.', roll_back: 'Released. It can be accepted again.', schedule: 'Reminders updated.' }[action] ?? 'Done.', 'success');
    }
    router.refresh();
  }

  async function sendSelected() {
    const chosen = sites.filter((s) => selected.has(s.id) && sendable(s));
    if (chosen.length === 0) return;
    setBusy('bulk');
    let sent = 0;
    const problems: string[] = [];
    const toCreate = chosen.filter((s) => !liveBySite.get(s.id));
    if (toCreate.length > 0) {
      const { ok, data } = await post('/api/site-requests', {
        period, dueDate: dueDate || null, send: true,
        reminderIntervalDays: remindEvery === 'off' ? null : Number(remindEvery), reminderMax: remindMax,
        sites: toCreate.map((s) => (customLines[s.id] ? { siteId: s.id, lines: customLines[s.id] } : { siteId: s.id })),
      });
      if (!ok) problems.push((data.error as string) ?? 'The requests could not be made.');
      for (const r of (data.results as { siteId: string; sent: boolean; error?: string; sendError?: string }[] | undefined) ?? []) {
        if (r.sent) sent += 1;
        else problems.push(r.error ?? r.sendError ?? 'Not sent.');
      }
    }
    for (const s of chosen.filter((x) => liveBySite.get(x.id)?.status === 'pending')) {
      const { ok, data } = await post(`/api/site-requests/${liveBySite.get(s.id)!.id}`, { action: 'send' });
      if (ok) sent += 1; else problems.push((data.error as string) ?? 'Not sent.');
    }
    setBusy(null);
    setSelected(new Set());
    if (problems.length === 0) toast(sent === 1 ? 'Request sent.' : `${sent} requests sent.`, 'success');
    else toast(`${sent} sent. ${[...new Set(problems)].slice(0, 2).join(' ')}`, 'error');
    router.refresh();
  }

  /** Makes requests without emailing, for links passed on by hand. */
  async function createOnly(s: SiteRow) {
    setBusy(s.id);
    const { ok, data } = await post('/api/site-requests', {
      period, dueDate: dueDate || null, send: false,
      reminderIntervalDays: remindEvery === 'off' ? null : Number(remindEvery), reminderMax: remindMax,
      sites: [customLines[s.id] ? { siteId: s.id, lines: customLines[s.id] } : { siteId: s.id }],
    });
    setBusy(null);
    const r = (data.results as { error?: string }[] | undefined)?.[0];
    if (!ok || r?.error) { toast(r?.error ?? (data.error as string) ?? 'The request could not be made.', 'error'); return; }
    toast('Request made. Copy its link from the row.', 'success');
    router.refresh();
  }

  async function remindAllWaiting() {
    const waiting = requests.filter((r) => r.status === 'sent');
    if (waiting.length === 0) return;
    setBusy('bulk');
    let ok = 0;
    for (const r of waiting) {
      const res = await post(`/api/site-requests/${r.id}`, { action: 'remind' });
      if (res.ok) ok += 1;
    }
    setBusy(null);
    toast(ok === waiting.length ? `${ok} reminder${ok === 1 ? '' : 's'} sent.` : `${ok} of ${waiting.length} reminders sent.`, ok === waiting.length ? 'success' : 'error');
    router.refresh();
  }

  async function saveContact(siteId: string) {
    const name = contactDraft.name.trim();
    const email = contactDraft.email.trim();
    if (email && !isEmailAddress(email)) { toast('That email address does not look right.', 'error'); return; }
    setBusy(siteId);
    const { error } = await createClient()
      .from('sites')
      .update({ data_contact_name: name || null, data_contact_email: email || null })
      .eq('id', siteId);
    setBusy(null);
    if (error) { toast('The contact could not be saved.', 'error'); return; }
    setContacts((prev) => ({ ...prev, [siteId]: { name, email } }));
    setEditingContact(null);
  }

  function copyLink(r: RequestRow) {
    const url = requestLink(window.location.origin, r.token);
    navigator.clipboard?.writeText(url).then(
      () => toast('Link copied. Anyone with it can send this month\'s figures for the site.', 'success'),
      () => toast(url, 'success'),
    );
  }

  function statusBadge(r: RequestRow | undefined, siteId: string) {
    if (!r) {
      return hasContact(siteId)
        ? <Badge variant="outline">Not requested</Badge>
        : <Badge variant="secondary">No contact</Badge>;
    }
    if (isOverdue({ status: r.status, due_date: r.dueDate }, today)) return <Badge variant="destructive">Overdue</Badge>;
    const variant = { pending: 'outline', sent: 'blue', submitted: 'warning', accepted: 'default', cancelled: 'secondary' }[r.status] as
      'outline' | 'blue' | 'warning' | 'default' | 'secondary';
    return <Badge variant={variant}>{STATUS_LABELS[r.status as RequestStatus] ?? r.status}</Badge>;
  }

  const selectable = sites.filter((s) => sendable(s));
  const allSelected = selectable.length > 0 && selectable.every((s) => selected.has(s.id));

  return (
    <div className="space-y-5">
      <div>
        <Link href="/data" className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700">
          <ArrowLeft size={12} />Environmental Data Entry
        </Link>
        <div className="flex items-start justify-between gap-4 mt-2 flex-wrap">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">Site data requests</h1>
            <p className="text-sm text-gray-500 mt-1 max-w-2xl">
              Ask each site&apos;s contact for the month&apos;s figures. They get a link to a short form, no account needed.
              What they send waits here until you accept it into entries. {scopeLabel}
            </p>
          </div>
          <select
            value={period}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm bg-white"
            aria-label="Month"
          >
            {months.map((m) => <option key={m} value={m}>{periodLabel(m)}</option>)}
          </select>
        </div>
      </div>

      <Card>
        <CardContent className="py-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><span className="text-gray-500">Sites</span> <span className="font-medium text-gray-900">{sites.length}</span></div>
          <div><span className="text-gray-500">Waiting</span> <span className="font-medium text-gray-900">{counts.waiting}</span>
            {counts.overdue > 0 && <span className="text-red-600"> ({counts.overdue} overdue)</span>}</div>
          <div><span className="text-gray-500">Ready to review</span> <span className="font-medium text-gray-900">{counts.review}</span></div>
          <div><span className="text-gray-500">Accepted</span> <span className="font-medium text-gray-900">{counts.accepted}</span></div>
          <div><span className="text-gray-500">Not asked yet</span> <span className="font-medium text-gray-900">{counts.notAsked}</span></div>
          {counts.noContact > 0 && <div><span className="text-gray-500">No contact</span> <span className="font-medium text-gray-900">{counts.noContact}</span></div>}
        </CardContent>
      </Card>

      {canEdit && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-500">
            Due date <span className="text-gray-400">(optional)</span>
            <input
              type="date"
              value={dueDate}
              min={today}
              onChange={(e) => setDueDate(e.target.value)}
              className="block mt-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-900"
            />
          </label>
          <label className="text-xs text-gray-500">
            Automatic reminders
            <span className="flex items-center gap-1.5 mt-1">
              <select
                value={remindEvery}
                onChange={(e) => setRemindEvery(e.target.value)}
                className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm text-gray-900 bg-white"
              >
                <option value="off">Off</option>
                {REMINDER_INTERVAL_CHOICES.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
              </select>
              {remindEvery !== 'off' && (
                <>
                  <span className="text-gray-400">up to</span>
                  <select
                    value={remindMax}
                    onChange={(e) => setRemindMax(Number(e.target.value))}
                    aria-label="Most reminders"
                    className="rounded-lg border border-gray-200 px-2 py-1.5 text-sm text-gray-900 bg-white"
                  >
                    {Array.from({ length: Math.min(MAX_REMINDERS, 10) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </>
              )}
            </span>
          </label>
          <Button onClick={sendSelected} disabled={busy !== null || ![...selected].some((id) => selectable.some((s) => s.id === id))}>
            <Send size={14} className="mr-1.5" />
            Send to selected ({[...selected].filter((id) => selectable.some((s) => s.id === id)).length})
          </Button>
          {requests.some((r) => r.status === 'sent') && (
            <Button variant="outline" onClick={remindAllWaiting} disabled={busy !== null}>
              <Bell size={14} className="mr-1.5" />Remind everyone waiting
            </Button>
          )}
        </div>
      )}

      <Card>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                {canEdit && (
                  <th className="pl-4 py-3 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select every site that can be sent to"
                      checked={allSelected}
                      disabled={selectable.length === 0}
                      onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((s) => s.id)) : new Set())}
                    />
                  </th>
                )}
                <th className="px-4 py-3 font-medium">Site</th>
                <th className="px-4 py-3 font-medium">Contact</th>
                <th className="px-4 py-3 font-medium">Asking for</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {sites.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400">No active sites in scope.</td></tr>
              )}
              {sites.map((s) => {
                const r = liveBySite.get(s.id);
                const lines = r ? r.lines : linesFor(s);
                const isOpen = expanded === s.id;
                const contact = contacts[s.id];
                return (
                  <SiteRowView
                    key={s.id}
                    site={s}
                    request={r}
                    lines={lines}
                    open={isOpen}
                    canEdit={canEdit}
                    busy={busy}
                    selected={selected.has(s.id)}
                    selectable={sendable(s)}
                    contact={contact}
                    editingContact={editingContact === s.id}
                    contactDraft={contactDraft}
                    editingLines={editingLines === s.id}
                    include={include[s.id] ?? new Set()}
                    statusBadge={statusBadge(r, s.id)}
                    onToggle={() => setExpanded(isOpen ? null : s.id)}
                    onSelect={(on) => setSelected((prev) => { const n = new Set(prev); if (on) n.add(s.id); else n.delete(s.id); return n; })}
                    onEditContact={() => { setEditingContact(s.id); setContactDraft({ ...contact }); }}
                    onContactDraft={setContactDraft}
                    onSaveContact={() => saveContact(s.id)}
                    onCancelContact={() => setEditingContact(null)}
                    onEditLines={() => setEditingLines(editingLines === s.id ? null : s.id)}
                    onLinesChange={(next) => setCustomLines((prev) => ({ ...prev, [s.id]: next }))}
                    onInclude={(key, on) => setInclude((prev) => {
                      const n = new Set(prev[s.id] ?? []); if (on) n.add(key); else n.delete(key);
                      return { ...prev, [s.id]: n };
                    })}
                    onCreateOnly={() => createOnly(s)}
                    onAct={(action, extra) => r && act(r, action, extra)}
                    onCopy={() => r && copyLink(r)}
                    today={today}
                  />
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <p className="text-xs text-gray-400 max-w-3xl">
        Each request asks for what the site has reported in the past year, in the unit it used last; change the list
        before sending if this month is different. Accepting creates one entry per figure, dated the last day of the
        month, measured unless the contact marked it an estimate, with a note saying it came from this request. A figure
        already entered for the month is left out unless you tick it.
      </p>
    </div>
  );
}

// ─── One site ────────────────────────────────────────────────────────────────

interface RowProps {
  site: SiteRow;
  request: RequestRow | undefined;
  lines: RequestLine[];
  open: boolean;
  canEdit: boolean;
  busy: string | null;
  selected: boolean;
  selectable: boolean;
  contact: { name: string; email: string };
  editingContact: boolean;
  contactDraft: { name: string; email: string };
  editingLines: boolean;
  include: Set<string>;
  statusBadge: React.ReactNode;
  today: string;
  onToggle: () => void;
  onSelect: (on: boolean) => void;
  onEditContact: () => void;
  onContactDraft: (d: { name: string; email: string }) => void;
  onSaveContact: () => void;
  onCancelContact: () => void;
  onEditLines: () => void;
  onLinesChange: (lines: RequestLine[]) => void;
  onInclude: (key: string, on: boolean) => void;
  onCreateOnly: () => void;
  onAct: (action: string, extra?: Record<string, unknown>) => void;
  onCopy: () => void;
}

function SiteRowView(p: RowProps) {
  const r = p.request;
  const busy = p.busy !== null;
  const cols = p.canEdit ? 6 : 5;

  return (
    <>
      <tr className={p.open ? 'bg-gray-50/60' : 'hover:bg-gray-50/50'}>
        {p.canEdit && (
          <td className="pl-4 py-3 align-top">
            <input
              type="checkbox"
              aria-label={`Select ${p.site.name}`}
              checked={p.selected}
              disabled={!p.selectable}
              onChange={(e) => p.onSelect(e.target.checked)}
            />
          </td>
        )}
        <td className="px-4 py-3 align-top">
          <button onClick={p.onToggle} className="inline-flex items-center gap-1 font-medium text-gray-900 text-left">
            {p.open ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
            {p.site.name}
          </button>
        </td>
        <td className="px-4 py-3 align-top">
          {p.editingContact ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                value={p.contactDraft.name}
                onChange={(e) => p.onContactDraft({ ...p.contactDraft, name: e.target.value })}
                placeholder="Name"
                aria-label="Contact name"
                className="w-32 rounded-md border border-gray-200 px-2 py-1 text-xs"
              />
              <input
                value={p.contactDraft.email}
                onChange={(e) => p.onContactDraft({ ...p.contactDraft, email: e.target.value })}
                placeholder="name@site.com"
                aria-label="Contact email"
                className="w-44 rounded-md border border-gray-200 px-2 py-1 text-xs"
              />
              <Button size="sm" onClick={p.onSaveContact} disabled={busy}>Save</Button>
              <Button size="sm" variant="outline" onClick={p.onCancelContact}>Cancel</Button>
            </div>
          ) : p.contact.email ? (
            <div className="flex items-start gap-1.5">
              <div className="min-w-0">
                {p.contact.name && <p className="text-gray-900 truncate">{p.contact.name}</p>}
                <p className="text-xs text-gray-500 truncate">{p.contact.email}</p>
              </div>
              {p.canEdit && (
                <button onClick={p.onEditContact} className="text-gray-300 hover:text-gray-600" aria-label={`Change the contact for ${p.site.name}`}>
                  <Pencil size={12} />
                </button>
              )}
            </div>
          ) : p.canEdit ? (
            <button onClick={p.onEditContact} className="text-xs text-emerald-700 hover:underline">Add contact</button>
          ) : (
            <span className="text-xs text-gray-400">None</span>
          )}
          {r && r.contactEmail !== p.contact.email && (
            <p className="text-[11px] text-gray-400 mt-0.5">This month asked {r.contactEmail}</p>
          )}
        </td>
        <td className="px-4 py-3 align-top text-gray-600">
          {p.lines.length === 0 ? (
            <span className="text-xs text-amber-700">Nothing reported yet. Choose what to ask for.</span>
          ) : (
            <span>{p.lines.length} figure{p.lines.length === 1 ? '' : 's'}</span>
          )}
        </td>
        <td className="px-4 py-3 align-top">
          {p.statusBadge}
          {r?.sentAt && r.status === 'sent' && (
            <p className="text-[11px] text-gray-400 mt-1">
              Sent {formatDate(r.sentAt)}{r.reminderCount > 0 ? ` · ${r.reminderCount} reminder${r.reminderCount === 1 ? '' : 's'}` : ''}
            </p>
          )}
          {r?.dueDate && (r.status === 'sent' || r.status === 'pending') && (
            <p className="text-[11px] text-gray-400">Due {formatDate(r.dueDate)}</p>
          )}
        </td>
        <td className="px-4 py-3 align-top text-right whitespace-nowrap">
          {r && (r.status === 'pending' || r.status === 'sent') && (
            <button onClick={p.onCopy} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 mr-3">
              <Link2 size={12} />Copy link
            </button>
          )}
          {p.canEdit && r?.status === 'sent' && (
            <button onClick={() => p.onAct('remind')} disabled={busy} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900 mr-3">
              <Bell size={12} />Remind
            </button>
          )}
          {r?.status === 'submitted' && (
            <button onClick={p.onToggle} className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-1 text-xs text-amber-800">
              Review
            </button>
          )}
        </td>
      </tr>

      {p.open && (
        <tr className="bg-gray-50/60">
          <td colSpan={cols} className="px-4 pb-5 pt-1">
            <div className="pl-5 space-y-4">
              {!r && <PlannedLines {...p} />}
              {r && (r.status === 'pending' || r.status === 'sent') && <AskedLines {...p} request={r} />}
              {r && (r.status === 'submitted' || r.status === 'accepted') && <Submitted {...p} request={r} />}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Before a request exists: what will be asked, and changing it. */
function PlannedLines(p: RowProps) {
  const [adding, setAdding] = useState('');
  const keys = new Set(p.lines.map((l) => l.key));
  const groups = LINE_GROUPS;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Will ask for</p>
        {p.canEdit && (
          <button onClick={p.onEditLines} className="text-xs text-emerald-700 hover:underline">
            {p.editingLines ? 'Done' : 'Change'}
          </button>
        )}
      </div>
      {p.lines.length === 0 && !p.editingLines && (
        <p className="text-xs text-gray-500">{p.site.name} has no energy, water, waste, safety or workforce figures in the past year to go on.</p>
      )}
      <ul className="space-y-1">
        {p.lines.map((l) => (
          <li key={l.key} className="flex items-center gap-2 text-sm">
            <span className="text-gray-800">{l.label}</span>
            {p.editingLines ? (
              <>
                <select
                  value={l.unit}
                  onChange={(e) => p.onLinesChange(p.lines.map((x) => (x.key === l.key ? { ...x, unit: e.target.value } : x)))}
                  aria-label={`Unit for ${l.label}`}
                  className="rounded border border-gray-200 px-1.5 py-0.5 text-xs"
                >
                  {lineOption(l.key)?.units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                </select>
                <button onClick={() => p.onLinesChange(p.lines.filter((x) => x.key !== l.key))} aria-label={`Stop asking for ${l.label}`} className="text-gray-300 hover:text-red-600">
                  <X size={13} />
                </button>
              </>
            ) : (
              <span className="text-xs text-gray-400">in {unitLabel(l.key, l.unit)}</span>
            )}
            {p.site.previous[l.key] && (
              <span className="text-xs text-gray-400">
                · {p.site.previous[l.key].month}: {fmtQty(p.site.previous[l.key].quantity)} {unitLabel(l.key, p.site.previous[l.key].unit)}
              </span>
            )}
            {p.site.alreadyEntered.includes(l.key) && <span className="text-xs text-amber-700">· already entered this month</span>}
          </li>
        ))}
      </ul>
      {p.editingLines && (
        <div className="flex items-center gap-2">
          <select value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Add a figure" className="rounded-md border border-gray-200 px-2 py-1 text-xs">
            <option value="">Add a figure…</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {REQUESTABLE_LINES.filter((o) => o.group === g && !keys.has(o.key)).map((o) => (
                  <option key={o.key} value={o.key}>{o.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={!adding}
            onClick={() => {
              const o = lineOption(adding)!;
              p.onLinesChange([...p.lines, { key: o.key, label: o.label, unit: o.units[0].value }]);
              setAdding('');
            }}
          >
            <Plus size={12} className="mr-1" />Add
          </Button>
        </div>
      )}
      {p.canEdit && p.lines.length > 0 && (
        <p className="text-xs text-gray-500">
          Tick the site and use <strong>Send to selected</strong>, or{' '}
          <button onClick={p.onCreateOnly} disabled={p.busy !== null || !isEmailAddress(p.contact.email)} className="text-emerald-700 hover:underline disabled:text-gray-400 disabled:no-underline">
            make the request without emailing
          </button>{' '}
          to pass the link on yourself.
        </p>
      )}
    </div>
  );
}

/** A request out and waiting. */
function AskedLines(p: RowProps & { request: RequestRow }) {
  const r = p.request;
  return (
    <div className="space-y-3">
      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">Asked for</p>
      <ul className="space-y-1 text-sm text-gray-800">
        {r.lines.map((l) => <li key={l.key}>{l.label} <span className="text-xs text-gray-400">in {unitLabel(l.key, l.unit)}</span></li>)}
      </ul>
      <ReminderLine request={r} today={p.today} canEdit={p.canEdit} busy={p.busy !== null} onAct={p.onAct} />
      {p.canEdit && (
        <div className="flex flex-wrap gap-2">
          {r.status === 'pending' && (
            <>
              <Button size="sm" onClick={() => p.onAct('send')} disabled={p.busy !== null}><Send size={12} className="mr-1" />Email it</Button>
              <Button size="sm" variant="outline" onClick={() => p.onAct('mark_sent')} disabled={p.busy !== null}>I sent the link myself</Button>
            </>
          )}
          <Button size="sm" variant="outline" onClick={() => p.onAct('cancel')} disabled={p.busy !== null}>Cancel request</Button>
        </div>
      )}
      <p className="text-xs text-gray-400">To change what is asked, cancel this request and make a new one.</p>
    </div>
  );
}

/** What came back, beside the last figures, and accepting it. */
function Submitted(p: RowProps & { request: RequestRow }) {
  const r = p.request;
  const sub = r.submission!;
  const accepted = r.status === 'accepted';
  const unfinished = accepted && !r.acceptance;

  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-500">
        From {r.contactName || r.contactEmail}{r.submittedAt ? `, ${formatDate(r.submittedAt)}` : ''}
        {r.acceptedAt ? ` · accepted ${formatDate(r.acceptedAt)}` : ''}
      </p>
      <table className="text-sm">
        <thead>
          <tr className="text-left text-xs text-gray-400">
            <th className="pr-6 py-1 font-normal">Figure</th>
            <th className="pr-6 py-1 font-normal text-right">{periodLabel(r.period)}</th>
            <th className="pr-6 py-1 font-normal text-right">Last figure</th>
            <th className="py-1 font-normal">{accepted ? 'Result' : ''}</th>
          </tr>
        </thead>
        <tbody>
          {sub.values.map((v) => {
            const label = r.lines.find((l) => l.key === v.key)?.label ?? v.key;
            const prev = p.site.previous[v.key];
            const change = prev && !v.none && prev.unit === v.unit && prev.quantity > 0
              ? ((v.quantity! - prev.quantity) / prev.quantity) * 100
              : null;
            const already = p.site.alreadyEntered.includes(v.key);
            const outcome = r.acceptance?.[v.key];
            return (
              <tr key={v.key} className="align-top">
                <td className="pr-6 py-1.5">
                  <p className="text-gray-800">{label}</p>
                  {v.note && <p className="text-xs text-gray-500">{v.note}</p>}
                  {(v.files ?? []).map((f) => <FileLink key={f.path} file={f} />)}
                </td>
                <td className="pr-6 py-1.5 text-right tabular-nums whitespace-nowrap">
                  {v.none ? <span className="text-gray-400">None this month</span> : (
                    <span className="text-gray-900 font-medium">{fmtQty(v.quantity!)} <span className="font-normal text-gray-500">{unitLabel(v.key, v.unit)}</span></span>
                  )}
                  {v.estimated && <p className="text-[11px] text-amber-700">estimate</p>}
                  {change !== null && Math.abs(change) >= 25 && (
                    <p className={`text-[11px] ${Math.abs(change) >= 50 ? 'text-red-600' : 'text-amber-700'}`}>
                      {change > 0 ? '+' : ''}{change.toFixed(0)}% on {prev!.month}
                    </p>
                  )}
                </td>
                <td className="pr-6 py-1.5 text-right tabular-nums text-gray-500 whitespace-nowrap">
                  {prev ? <>{fmtQty(prev.quantity)} {unitLabel(v.key, prev.unit)}<span className="block text-[11px] text-gray-400">{prev.month}</span></> : '—'}
                </td>
                <td className="py-1.5 text-xs">
                  {accepted && outcome?.entryId && <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} />Entered{(v.files?.length ?? 0) > 0 && !outcome.evidenceError ? ', with its document' : ''}</span>}
                  {accepted && outcome?.evidenceError && <span className="block text-amber-700">{outcome.evidenceError}</span>}
                  {accepted && outcome?.skipped && <span className="text-gray-500">{outcome.skipped}</span>}
                  {accepted && outcome?.error && <span className="inline-flex items-start gap-1 text-red-600"><AlertTriangle size={12} className="mt-0.5 shrink-0" />Not entered: {outcome.error}</span>}
                  {!accepted && already && !v.none && (
                    <label className="inline-flex items-center gap-1.5 text-amber-800">
                      <input type="checkbox" checked={p.include.has(v.key)} onChange={(e) => p.onInclude(v.key, e.target.checked)} disabled={!p.canEdit} />
                      Already entered this month; add this one too
                    </label>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {sub.note && <p className="text-sm text-gray-700 border-l-2 border-gray-200 pl-3">{sub.note}</p>}
      {p.canEdit && r.status === 'submitted' && (
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => p.onAct('accept', { include: [...p.include] })} disabled={p.busy !== null}>
            <CheckCircle2 size={13} className="mr-1" />Accept into entries
          </Button>
          <span className="text-xs text-gray-400">A figure that looks wrong: ask the contact, then enter it by hand instead.</span>
        </div>
      )}
      {p.canEdit && unfinished && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-2">
          <p>Accepting this request did not finish. Check {p.site.name}&apos;s entries for {periodLabel(r.period)} before trying again: some figures may have gone in.</p>
          <Button size="sm" variant="outline" onClick={() => p.onAct('roll_back')} disabled={p.busy !== null}>Release it to accept again</Button>
        </div>
      )}
    </div>
  );
}

/** Automatic reminders for one waiting request: where it stands, and changing it. */
function ReminderLine({ request: r, today, canEdit, busy, onAct }: {
  request: RequestRow; today: string; canEdit: boolean; busy: boolean;
  onAct: (action: string, extra?: Record<string, unknown>) => void;
}) {
  const state = requestReminderState(r, new Date(`${today}T12:00:00`));
  const every = REMINDER_INTERVAL_CHOICES.find((c) => c.days === r.reminderIntervalDays)?.label.toLowerCase()
    ?? (r.reminderIntervalDays ? `every ${r.reminderIntervalDays} days` : null);
  let text: string;
  if (state.kind === 'off') text = 'Automatic reminders off.';
  else if (state.kind === 'finished') text = `Automatic reminders finished: ${state.sent} sent.`;
  else if (state.kind === 'scheduled') {
    text = `Reminding ${every}, up to ${r.reminderMax}. Next: ${state.due ? 'with the next daily run' : formatDate(state.nextAt.toISOString())}.`;
  } else text = `Reminders ${every}, up to ${r.reminderMax}, once it is sent.`;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
      <Bell size={12} className="text-gray-400" />
      <span>{text}</span>
      {canEdit && (
        <select
          value={r.reminderIntervalDays == null ? 'off' : String(r.reminderIntervalDays)}
          disabled={busy}
          onChange={(e) => onAct('schedule', { intervalDays: e.target.value === 'off' ? null : Number(e.target.value), max: r.reminderMax })}
          aria-label="Change automatic reminders"
          className="rounded border border-gray-200 px-1.5 py-0.5 text-xs bg-white"
        >
          <option value="off">Off</option>
          {REMINDER_INTERVAL_CHOICES.map((c) => <option key={c.days} value={c.days}>{c.label}</option>)}
        </select>
      )}
    </div>
  );
}

/** A document the contact attached, opened through a short-lived link. */
function FileLink({ file }: { file: SubmittedFile }) {
  const [opening, setOpening] = useState(false);
  async function open() {
    setOpening(true);
    const { data } = await createClient().storage.from(EVIDENCE_BUCKET).createSignedUrl(file.path, 300);
    setOpening(false);
    if (data?.signedUrl) window.open(data.signedUrl, '_blank', 'noopener');
  }
  return (
    <button onClick={open} disabled={opening} className="block text-xs text-emerald-700 hover:underline text-left">
      {opening ? 'Opening…' : file.name}
    </button>
  );
}

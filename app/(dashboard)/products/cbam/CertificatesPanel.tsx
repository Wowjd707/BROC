'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DrawerContent } from '@/components/ui/dialog';
import { DrawerShell } from '@/components/ui/drawer-shell';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { AlertTriangle, Plus, Ticket } from 'lucide-react';
import type { DeclarationRow, ImportRow } from '@/lib/cbam-core';
import {
  yearPosition, quarterChecks, txProblems, HOLDING_FROM_YEAR, TX_LABEL,
  type CertificateTx, type HoldingCheckRow, type QuarterCheck, type TxKind,
} from '@/lib/cbam-certificates-core';
import { today } from '../eudr/types';

const t = (n: number, dp = 0) => n.toLocaleString(undefined, { maximumFractionDigits: dp });
const eur = (n: number, dp = 0) => n.toLocaleString(undefined, { style: 'currency', currency: 'EUR', maximumFractionDigits: dp });
const num = (v: string) => (v.trim() ? Number(v.replace(/,/g, '')) : null);

const STATUS: Record<QuarterCheck['status'], { label: string; variant: 'default' | 'secondary' | 'destructive' | 'warning' | 'outline' }> = {
  not_required: { label: 'Not required', variant: 'secondary' },
  upcoming: { label: 'Upcoming', variant: 'outline' },
  met: { label: 'Met', variant: 'default' },
  short: { label: 'Short', variant: 'destructive' },
};

interface Props {
  year: number;
  imports: ImportRow[];
  decl: DeclarationRow | null;
  transactions: CertificateTx[];
  holdingChecks: HoldingCheckRow[];
  canEdit: boolean;
  isAdmin: boolean;
  onChanged: () => void;
}

/**
 * Certificates for one year's imports: what is needed, bought and held, the
 * deadlines that come with them, and from 2027 the quarter-end check.
 * Figures and rules live in lib/cbam-certificates-core.ts.
 */
export function CertificatesPanel({ year, imports, decl, transactions, holdingChecks, canEdit, isAdmin, onChanged }: Props) {
  const now = today();
  const pos = yearPosition(imports, decl, transactions, year);
  const checks = quarterChecks(imports, transactions, holdingChecks, year, now);
  const rows = transactions.filter((x) => x.emissions_year === year);
  const [open, setOpen] = useState<null | { tx: CertificateTx | null }>(null);
  const [registryFor, setRegistryFor] = useState<QuarterCheck | null>(null);

  const deadlines = [
    { label: 'Certificates on sale', date: pos.salesOpen, cite: 'Art. 20(1)' },
    { label: 'Surrender by', date: pos.surrenderBy, cite: 'Art. 22(1)' },
    { label: 'Repurchase requests by', date: pos.repurchaseRequestBy, cite: 'Art. 23(1)' },
    { label: 'Unused certificates cancelled', date: pos.cancelledOn, cite: 'Art. 24' },
  ];

  return (
    <div className="space-y-5">
      <p className="text-sm text-gray-600 max-w-3xl">
        CBAM certificates are bought, held and surrendered in the CBAM registry. Record each movement here as the registry
        shows it, and BROC keeps count against what the {year} imports need. One certificate covers one tonne of CO₂e.
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card><CardContent className="py-3">
          <p className="text-xs text-gray-500">Needed for {year}</p>
          <p className="text-2xl font-semibold text-gray-900">{t(pos.needed)}</p>
          <p className="text-xs text-gray-500">{pos.incompleteImports > 0
            ? <span className="text-amber-700">may grow: {pos.incompleteImports} import{pos.incompleteImports === 1 ? '' : 's'} without emissions</span>
            : pos.freeAllocationPending
              ? <span className="text-amber-700">before the free allocation adjustment</span>
              : 'after recorded deductions'}</p>
        </CardContent></Card>
        <Card><CardContent className="py-3">
          <p className="text-xs text-gray-500">Bought</p>
          <p className="text-2xl font-semibold text-gray-900">{t(pos.bought)}</p>
          <p className="text-xs text-gray-500">{pos.bought > 0 ? `${eur(pos.spentEur)} · avg ${eur(pos.averagePaidEur ?? 0, 2)}` : 'none recorded'}</p>
        </CardContent></Card>
        <Card><CardContent className="py-3">
          <p className="text-xs text-gray-500">Held now</p>
          <p className="text-2xl font-semibold text-gray-900">{t(pos.held)}</p>
          <p className="text-xs text-gray-500">{pos.surrendered > 0 ? `${t(pos.surrendered)} surrendered` : 'none surrendered yet'}</p>
        </CardContent></Card>
        <Card><CardContent className="py-3">
          <p className="text-xs text-gray-500">Still to buy</p>
          <p className={`text-2xl font-semibold ${pos.toBuy > 0 ? 'text-amber-700' : 'text-gray-900'}`}>{t(pos.toBuy)}</p>
          <p className="text-xs text-gray-500">{pos.toBuy === 0 ? 'covered'
            : pos.toBuyCostEur != null ? `about ${eur(pos.toBuyCostEur)}, by ${pos.surrenderBy}` : `by ${pos.surrenderBy}`}</p>
        </CardContent></Card>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {deadlines.map((d) => (
          <div key={d.label} className={`rounded-md border px-3 py-2 ${d.date < now ? 'border-gray-100 bg-gray-50 text-gray-400' : 'border-gray-200 bg-white'}`}>
            <p className="text-xs">{d.label}</p>
            <p className={`text-sm font-medium ${d.date < now ? '' : 'text-gray-900'}`}>{d.date}</p>
            <p className="text-[11px] text-gray-400">{d.cite}</p>
          </div>
        ))}
      </div>

      {year === 2026 && (
        <p className="text-sm text-gray-600 rounded-md bg-gray-50 border border-gray-100 px-3 py-2 max-w-3xl">
          Certificates for 2026 imports are bought from 1 February 2027, each priced at the average for the quarter the goods
          were imported (Art. 21(1a)), and surrendered by 30 September 2027. No quarter-end holding applies to 2026: that
          starts with 2027 imports (Art. 22(2)).
        </p>
      )}
      {pos.toBuyCostEur == null && pos.toBuy > 0 && year === 2026 && (
        <p className="text-xs text-gray-500">Record the four 2026 quarterly prices on the Declaration tab for a cost estimate.</p>
      )}
      {/* Mid-year, buying ahead of imports still to come is not surplus. */}
      {pos.excess > 0 && (now > `${year}-12-31` || pos.surrendered > 0) && (
        <p className="text-sm text-amber-800 rounded-md bg-amber-50 border border-amber-100 px-3 py-2 flex gap-2 max-w-3xl">
          <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          {t(pos.excess)} certificate{pos.excess === 1 ? ' is' : 's are'} held beyond what is left to surrender for {year}.
          Ask for a repurchase by {pos.repurchaseRequestBy}, or unused certificates are cancelled on {pos.cancelledOn} without
          compensation (Art. 23, 24).
        </p>
      )}

      {year >= HOLDING_FROM_YEAR && (
        <div className="space-y-2">
          <div>
            <p className="text-sm font-medium text-gray-900">Quarter-end holding (Art. 22(2))</p>
            <p className="text-xs text-gray-500 max-w-3xl">
              At each quarter end the account must hold certificates for at least 50% of the embedded emissions imported since
              1 January, from the end of the quarter after the 50-tonne threshold is crossed (Art. 22(2a)). The registry measures
              this against default values without the mark-up, or last year&rsquo;s certificates for the same goods and origin,
              after the free allocation adjustment. BROC&rsquo;s figure is an estimate from your recorded emissions; when you have
              the registry&rsquo;s figure, {canEdit ? 'click the quarter to record it' : 'an editor can record it'} and it is used instead.
            </p>
          </div>
          <div className="border border-gray-100 rounded-lg bg-white overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 text-left">
                <tr>
                  <th className="px-3 py-2">Quarter end</th>
                  <th className="hidden sm:table-cell px-3 py-2 text-right">t CO₂e to date</th>
                  <th className="px-3 py-2 text-right">Required</th>
                  <th className="px-3 py-2 text-right">Held</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {checks.map((c) => (
                  <tr key={c.quarter} className={canEdit ? 'hover:bg-gray-50 cursor-pointer' : undefined}
                    onClick={canEdit ? () => setRegistryFor(c) : undefined}>
                    <td className="px-3 py-2"><p className="text-gray-900">Q{c.quarter}</p><p className="text-xs text-gray-500 whitespace-nowrap">{c.end}</p></td>
                    <td className="hidden sm:table-cell px-3 py-2 text-right text-gray-700">
                      {t(c.embeddedToDate, 1)}
                      {c.incompleteToDate > 0 && <span className="block text-xs text-amber-700">{c.incompleteToDate} missing</span>}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <span className="text-gray-900">{t(c.required)}</span>
                      <span className="block text-xs text-gray-500" title={c.registry?.source}>{c.registry ? 'registry' : 'estimate'}</span>
                    </td>
                    <td className="px-3 py-2 text-right text-gray-700">{t(c.held)}</td>
                    <td className="px-3 py-2">
                      <Badge variant={STATUS[c.status].variant} className="whitespace-nowrap">{STATUS[c.status].label}</Badge>
                      {c.status !== 'not_required' && c.shortfall > 0 && <span className="block text-xs text-gray-500 mt-0.5">{c.status === 'upcoming' ? `${t(c.shortfall)} more needed` : `${t(c.shortfall)} short`}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-gray-900">Certificates for {year}</p>
          {canEdit && <Button size="sm" onClick={() => setOpen({ tx: null })}><Plus size={14} className="mr-1.5" />Record</Button>}
        </div>
        {rows.length === 0 ? (
          <Card><CardContent className="py-8 text-center text-sm text-gray-500">
            <Ticket className="mx-auto mb-2 text-gray-300" />
            Nothing recorded for {year}. Record each purchase, surrender, repurchase or cancellation as the registry shows it.
          </CardContent></Card>
        ) : (
          <div className="border border-gray-100 rounded-lg bg-white overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 text-left">
                <tr>
                  <th className="px-3 py-2">Date</th><th className="px-3 py-2">What</th>
                  <th className="px-3 py-2 text-right">Certificates</th>
                  <th className="hidden sm:table-cell px-3 py-2 text-right">Price</th>
                  <th className="hidden md:table-cell px-3 py-2">Registry reference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {rows.map((x) => (
                  <tr key={x.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setOpen({ tx: x })}>
                    <td className="px-3 py-2 text-gray-900 whitespace-nowrap">{x.transaction_date}</td>
                    <td className="px-3 py-2 text-gray-700">{TX_LABEL[x.kind]}</td>
                    <td className={`px-3 py-2 text-right whitespace-nowrap ${x.kind === 'purchase' ? 'text-gray-900' : 'text-gray-600'}`}>
                      {x.kind === 'purchase' ? '+' : '−'}{t(Number(x.quantity))}
                    </td>
                    <td className="hidden sm:table-cell px-3 py-2 text-right text-gray-700 whitespace-nowrap">{x.price_eur == null ? '—' : eur(Number(x.price_eur), 2)}</td>
                    <td className="hidden md:table-cell px-3 py-2 font-mono text-xs text-gray-600">{x.registry_reference ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={!!open} onOpenChange={(o) => { if (!o) setOpen(null); }}>
        {open && (
          <DrawerContent className="max-w-xl">
            <TxForm tx={open.tx} year={year} all={transactions} canEdit={canEdit} isAdmin={isAdmin}
              onCancel={() => setOpen(null)} onSaved={() => { setOpen(null); onChanged(); }} />
          </DrawerContent>
        )}
      </Dialog>

      <Dialog open={!!registryFor} onOpenChange={(o) => { if (!o) setRegistryFor(null); }}>
        {registryFor && (
          <DrawerContent className="max-w-xl">
            <RegistryForm check={registryFor} year={year} isAdmin={isAdmin}
              onCancel={() => setRegistryFor(null)} onSaved={() => { setRegistryFor(null); onChanged(); }} />
          </DrawerContent>
        )}
      </Dialog>
    </div>
  );
}

function TxForm({ tx, year, all, canEdit, isAdmin, onCancel, onSaved }: {
  tx: CertificateTx | null; year: number; all: CertificateTx[]; canEdit: boolean; isAdmin: boolean;
  onCancel: () => void; onSaved: () => void;
}) {
  const supabase = createClient();
  const [d, setD] = useState({
    kind: (tx?.kind ?? 'purchase') as TxKind,
    date: tx?.transaction_date ?? (today() < '2027-02-01' ? '2027-02-01' : today()),
    quantity: tx ? String(tx.quantity) : '',
    price: tx?.price_eur == null ? '' : String(tx.price_eur),
    ref: tx?.registry_reference ?? '',
    notes: tx?.notes ?? '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const readOnly = !canEdit;
  const priced = d.kind === 'purchase' || d.kind === 'repurchase';

  async function save() {
    const draft = {
      kind: d.kind, transaction_date: d.date, emissions_year: year,
      quantity: num(d.quantity) ?? NaN, price_eur: priced ? num(d.price) : null,
    };
    const problems = txProblems(draft, all.filter((x) => x.id !== tx?.id));
    if (problems.length) { setError(problems[0]); return; }
    setSaving(true);
    const payload = { ...draft, registry_reference: d.ref.trim() || null, notes: d.notes.trim() || null };
    const res = tx
      ? await supabase.from('cbam_certificate_transactions').update(payload).eq('id', tx.id).select('id')
      : await supabase.from('cbam_certificate_transactions').insert(payload).select('id');
    setSaving(false);
    if (res.error || !res.data?.length) { setError(res.error?.message ?? 'Not saved. You may not have permission to change it.'); return; }
    onSaved();
  }

  async function remove() {
    setConfirmDelete(false);
    const { data, error: err } = await supabase.from('cbam_certificate_transactions').delete().eq('id', tx!.id).select('id');
    if (err || !data?.length) setError(err?.message ?? 'Not deleted. Only an admin can delete a record.'); else onSaved();
  }

  return (
    <DrawerShell
      title={tx ? `${TX_LABEL[tx.kind]} · ${tx.transaction_date}` : 'Record certificates'}
      subtitle={`Certificates for ${year} emissions, as the CBAM registry shows them`}
      footer={<>
        {tx && isAdmin && <Button variant="ghost" className="mr-auto text-gray-500" onClick={() => setConfirmDelete(true)}>Delete</Button>}
        <Button variant="outline" onClick={onCancel}>{readOnly ? 'Close' : 'Cancel'}</Button>
        {!readOnly && <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>}
      </>}
    >
      <fieldset disabled={readOnly} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <Label required>What happened</Label>
            <Select value={d.kind} onValueChange={(v) => set('kind', v as TxKind)} disabled={readOnly}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="purchase">Bought</SelectItem>
                <SelectItem value="surrender">Surrendered with the declaration</SelectItem>
                <SelectItem value="repurchase">Repurchased by the Commission</SelectItem>
                <SelectItem value="cancellation">Cancelled (unused)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div><Label required>Date</Label><Input type="date" value={d.date} min="2027-02-01" onChange={(e) => set('date', e.target.value)} /></div>
          <div><Label required>Certificates</Label><Input value={d.quantity} onChange={(e) => set('quantity', e.target.value)} inputMode="numeric" /></div>
          {priced && (
            <div>
              <Label required={d.kind === 'purchase'}>{d.kind === 'purchase' ? 'Price paid per certificate (EUR)' : 'Price refunded per certificate (EUR)'}</Label>
              <Input value={d.price} onChange={(e) => set('price', e.target.value)} inputMode="decimal" />
            </div>
          )}
          <div className="sm:col-span-2"><Label>Registry reference</Label><Input value={d.ref} onChange={(e) => set('ref', e.target.value)} className="font-mono" /></div>
          <div className="sm:col-span-2"><Label>Notes</Label><Textarea rows={2} value={d.notes} onChange={(e) => set('notes', e.target.value)} /></div>
        </div>
      </fieldset>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this record?"
        description="It stops counting towards the year's certificates. The audit trail keeps a record that it existed."
        confirmLabel="Delete"
        onConfirm={remove}
      />
    </DrawerShell>
  );
}

function RegistryForm({ check, year, isAdmin, onCancel, onSaved }: {
  check: QuarterCheck; year: number; isAdmin: boolean; onCancel: () => void; onSaved: () => void;
}) {
  const supabase = createClient();
  const [required, setRequired] = useState(check.registry ? String(check.registry.required_certificates) : '');
  const [source, setSource] = useState(check.registry?.source ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function save() {
    const n = num(required);
    if (n == null || !(n >= 0)) { setError('Enter the number of certificates the registry requires, zero or more.'); return; }
    if (!source.trim()) { setError('Say where the figure comes from, for example the registry screen and its date.'); return; }
    setSaving(true);
    const payload = { year, quarter: check.quarter, required_certificates: n, source: source.trim() };
    const res = check.registry
      ? await supabase.from('cbam_holding_checks').update(payload).eq('id', check.registry.id).select('id')
      : await supabase.from('cbam_holding_checks').insert(payload).select('id');
    setSaving(false);
    if (res.error || !res.data?.length) { setError(res.error?.message ?? 'Not saved. You may not have permission to change it.'); return; }
    onSaved();
  }

  async function remove() {
    setConfirmRemove(false);
    const { data, error: err } = await supabase.from('cbam_holding_checks').delete().eq('id', check.registry!.id).select('id');
    if (err || !data?.length) setError(err?.message ?? 'Not removed. Only an admin can remove a registry figure.'); else onSaved();
  }

  return (
    <DrawerShell
      title={`Registry figure · Q${check.quarter} ${year}`}
      subtitle={`Certificates required on the account at ${check.end}`}
      footer={<>
        {check.registry && isAdmin && <Button variant="ghost" className="mr-auto text-gray-500" onClick={() => setConfirmRemove(true)}>Remove</Button>}
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
      </>}
    >
      <p className="text-sm text-gray-600">
        BROC&rsquo;s estimate for this quarter is {t(check.estimate)}: half of the {t(check.embeddedToDate, 1)} t CO₂e recorded so far,
        before any free allocation adjustment. The registry&rsquo;s figure replaces it.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div><Label required>Certificates required</Label><Input value={required} onChange={(e) => setRequired(e.target.value)} inputMode="decimal" /></div>
        <div className="sm:col-span-2"><Label required>Source</Label><Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="CBAM registry, account overview, and date" /></div>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remove the registry figure?"
        description={`Q${check.quarter} goes back to BROC's estimate of ${t(check.estimate)}. The audit trail keeps a record of the figure.`}
        confirmLabel="Remove"
        onConfirm={remove}
      />
    </DrawerShell>
  );
}

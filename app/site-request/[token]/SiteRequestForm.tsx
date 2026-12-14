'use client';

import { useState } from 'react';
import { formatDate } from '@/lib/utils';
import { createClient } from '@/lib/supabase/client';
import { EVIDENCE_ACCEPT_ATTRIBUTE, EVIDENCE_BUCKET, formatBytes, validateUpload } from '@/lib/evidence-core';
import { MAX_FILES_PER_LINE, type RequestLine, type Submission, type SubmittedFile } from '@/lib/site-request-core';

export interface FormLine extends RequestLine {
  units: { value: string; label: string }[];
  /** A count of rare events: 0 is the answer when there were none. */
  zeroAllowed: boolean;
  wholeNumber: boolean;
}

interface Props {
  token: string;
  productName: string;
  organizationName: string;
  siteName: string;
  period: string;
  monthLabel: string;
  contactName: string | null;
  dueDate: string | null;
  status: string;
  lines: FormLine[];
  submission: Submission | null;
  submittedAt: string | null;
}

interface Answer { quantity: string; unit: string; none: boolean; estimated: boolean; note: string; files: SubmittedFile[] }

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 py-10 px-4">
      <div className="max-w-2xl mx-auto">{children}</div>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Shell>
      <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
        <h1 className="text-xl font-semibold text-gray-900 mb-2">{title}</h1>
        <div className="text-sm text-gray-500">{children}</div>
      </div>
    </Shell>
  );
}

export function SiteRequestForm(p: Props) {
  const [answers, setAnswers] = useState<Record<string, Answer>>(() =>
    Object.fromEntries(p.lines.map((l) => [l.key, { quantity: '', unit: l.unit, none: false, estimated: false, note: '', files: [] }])));
  const [uploading, setUploading] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Submission | null>(p.status === 'submitted' || p.status === 'accepted' ? p.submission : null);

  const by = p.organizationName ? `${p.organizationName} · ` : '';

  if (p.status === 'cancelled') {
    return <Notice title="This request was withdrawn">Nothing more is needed for {p.siteName} for {p.monthLabel}. You can close this window.</Notice>;
  }

  if (sent) {
    const label = (key: string) => p.lines.find((l) => l.key === key)?.label ?? key;
    const unitLabel = (key: string, unit: string | null) =>
      p.lines.find((l) => l.key === key)?.units.find((u) => u.value === unit)?.label ?? unit ?? '';
    return (
      <Shell>
        <div className="bg-white rounded-2xl border border-gray-200 p-8">
          <h1 className="text-xl font-semibold text-gray-900">Thank you</h1>
          <p className="text-sm text-gray-500 mt-1">
            {p.siteName}&apos;s figures for {p.monthLabel} were received
            {p.submittedAt ? ` on ${formatDate(p.submittedAt)}` : ''}. If one is wrong, tell the person who asked you for them.
          </p>
          <table className="w-full text-sm mt-5">
            <tbody className="divide-y divide-gray-100">
              {sent.values.map((v) => (
                <tr key={v.key}>
                  <td className="py-2 pr-3 text-gray-700">{label(v.key)}</td>
                  <td className="py-2 text-right text-gray-900 tabular-nums">
                    {v.none ? <span className="text-gray-400">None this month</span> : `${v.quantity!.toLocaleString('en-US')} ${unitLabel(v.key, v.unit)}`}
                    {v.estimated && <span className="ml-2 text-xs text-amber-700">estimate</span>}
                    {(v.files?.length ?? 0) > 0 && (
                      <span className="block text-xs text-gray-400">{v.files!.map((f) => f.name).join(', ')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {sent.note && <p className="text-sm text-gray-600 mt-4">{sent.note}</p>}
        </div>
      </Shell>
    );
  }

  function set(key: string, patch: Partial<Answer>) {
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
    setLineErrors((prev) => { const n = { ...prev }; delete n[key]; return n; });
  }

  async function attach(line: FormLine, file: File) {
    setLineErrors((prev) => { const n = { ...prev }; delete n[line.key]; return n; });
    const check = validateUpload({ fileName: file.name, contentType: file.type, sizeBytes: file.size });
    if (!check.ok) { setLineErrors((prev) => ({ ...prev, [line.key]: check.error })); return; }
    setUploading(line.key);
    try {
      const res = await fetch('/api/site-request/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: p.token, lineKey: line.key, fileName: file.name, contentType: file.type, sizeBytes: file.size }),
      });
      const slot = await res.json().catch(() => ({}));
      if (!res.ok) { setLineErrors((prev) => ({ ...prev, [line.key]: slot.error ?? 'The document could not be uploaded.' })); return; }
      const { error: uploadError } = await createClient().storage
        .from(EVIDENCE_BUCKET)
        .uploadToSignedUrl(slot.path, slot.uploadToken, file, { contentType: file.type });
      if (uploadError) { setLineErrors((prev) => ({ ...prev, [line.key]: 'The document could not be uploaded. Please try again.' })); return; }
      const added: SubmittedFile = { path: slot.path, name: slot.name, contentType: file.type, size: file.size };
      setAnswers((prev) => ({ ...prev, [line.key]: { ...prev[line.key], files: [...prev[line.key].files, added] } }));
    } catch {
      setLineErrors((prev) => ({ ...prev, [line.key]: 'Could not reach the server. Check your connection and try again.' }));
    } finally {
      setUploading(null);
    }
  }

  function detach(key: string, path: string) {
    setAnswers((prev) => ({ ...prev, [key]: { ...prev[key], files: prev[key].files.filter((f) => f.path !== path) } }));
  }

  async function submit() {
    setSending(true);
    setError(null);
    try {
      const values = p.lines.map((l) => ({ key: l.key, ...answers[l.key] }));
      const res = await fetch('/api/site-request/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: p.token, values, note }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? 'The figures could not be sent.');
        setLineErrors(body.lineErrors ?? {});
        return;
      }
      setSent({
        values: p.lines.map((l) => {
          const a = answers[l.key];
          return a.none
            ? { key: l.key, quantity: null, unit: null, none: true, estimated: false, note: a.note || null, files: a.files }
            : { key: l.key, quantity: Number(a.quantity.replace(/,/g, '')), unit: a.unit, none: false, estimated: a.estimated, note: a.note || null, files: a.files };
        }),
        note: note.trim() || null,
      });
      window.scrollTo({ top: 0 });
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  return (
    <Shell>
      <p className="text-xs font-medium text-emerald-700 uppercase tracking-wide">{by}{p.productName}</p>
      <h1 className="text-2xl font-semibold text-gray-900 mt-1">{p.siteName} · {p.monthLabel}</h1>
      <p className="text-sm text-gray-600 mt-2">
        {p.contactName ? `Hello ${p.contactName}. ` : ''}
        Enter each figure as it appears on the bill, ticket or log for {p.monthLabel}. If there was none this month,
        tick &ldquo;None this month&rdquo; (or enter 0 for a count of injuries or hires) so it is not mistaken for a
        figure that was missed. Attaching the bill helps whoever checks the numbers later.
        {p.dueDate ? <> Please send by <strong>{formatDate(p.dueDate)}</strong>.</> : null}
      </p>

      <div className="mt-6 bg-white rounded-2xl border border-gray-200 divide-y divide-gray-100">
        {p.lines.map((l) => {
          const a = answers[l.key];
          const err = lineErrors[l.key];
          return (
            <div key={l.key} className="p-5">
              <label className="block text-sm font-medium text-gray-900" htmlFor={`q-${l.key}`}>{l.label}</label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  id={`q-${l.key}`}
                  inputMode={l.wholeNumber ? 'numeric' : 'decimal'}
                  value={a.quantity}
                  disabled={a.none}
                  onChange={(e) => set(l.key, { quantity: e.target.value })}
                  placeholder="0"
                  aria-invalid={!!err}
                  className={`w-40 rounded-lg border px-3 py-2 text-sm tabular-nums disabled:bg-gray-50 disabled:text-gray-300 ${err ? 'border-red-400' : 'border-gray-300'}`}
                />
                {l.units.length > 1 ? (
                  <select
                    value={a.unit}
                    disabled={a.none}
                    onChange={(e) => set(l.key, { unit: e.target.value })}
                    aria-label={`Unit for ${l.label}`}
                    className="rounded-lg border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-50 disabled:text-gray-300"
                  >
                    {l.units.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                  </select>
                ) : (
                  <span className="text-sm text-gray-500">{l.units[0]?.label}</span>
                )}
                {l.zeroAllowed ? (
                  <span className="text-xs text-gray-400 ml-1">Enter 0 if there were none</span>
                ) : (
                  <label className="inline-flex items-center gap-1.5 text-sm text-gray-600 ml-1">
                    <input type="checkbox" checked={a.none} onChange={(e) => set(l.key, { none: e.target.checked, estimated: false })} />
                    None this month
                  </label>
                )}
                <label className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                  <input type="checkbox" checked={a.estimated} disabled={a.none} onChange={(e) => set(l.key, { estimated: e.target.checked })} />
                  Estimate
                </label>
              </div>
              <input
                value={a.note}
                onChange={(e) => set(l.key, { note: e.target.value })}
                maxLength={500}
                placeholder={a.estimated ? 'How was the estimate made? (required)' : 'Note, e.g. invoice or meter number (optional)'}
                aria-label={`Note for ${l.label}`}
                className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-1.5 text-sm"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {a.files.map((f) => (
                  <span key={f.path} className="inline-flex items-center gap-1.5 rounded-md bg-gray-100 px-2 py-1 text-xs text-gray-700">
                    {f.name} <span className="text-gray-400">{formatBytes(f.size)}</span>
                    <button type="button" onClick={() => detach(l.key, f.path)} aria-label={`Remove ${f.name}`} className="text-gray-400 hover:text-red-600">×</button>
                  </span>
                ))}
                {a.files.length < MAX_FILES_PER_LINE && (
                  <label className={`inline-flex items-center rounded-md border border-dashed border-gray-300 px-2 py-1 text-xs ${uploading ? 'text-gray-300' : 'text-gray-600 hover:border-gray-400 cursor-pointer'}`}>
                    {uploading === l.key ? 'Uploading…' : /^(scope[12]|water|waste):/.test(l.key) ? 'Attach the bill' : 'Attach a document'}
                    <input
                      type="file"
                      className="sr-only"
                      accept={EVIDENCE_ACCEPT_ATTRIBUTE}
                      disabled={uploading !== null}
                      aria-label={`Attach a document to ${l.label}`}
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) attach(l, f); }}
                    />
                  </label>
                )}
              </div>
              {err && <p className="text-xs text-red-600 mt-1.5">{err}</p>}
            </div>
          );
        })}
        <div className="p-5">
          <label className="block text-sm font-medium text-gray-900" htmlFor="general-note">Anything else? <span className="font-normal text-gray-400">(optional)</span></label>
          <textarea
            id="general-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            rows={2}
            className="mt-2 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
            placeholder="A meter change, a shutdown, a bill still to come…"
          />
        </div>
      </div>

      {error && <p className="text-sm text-red-600 mt-4" role="alert">{error}</p>}
      <div className="mt-5 flex items-center justify-between gap-4">
        <p className="text-xs text-gray-400">Once sent, the figures cannot be changed from this page.</p>
        <button
          onClick={submit}
          disabled={sending || uploading !== null}
          className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {sending ? 'Sending…' : 'Send figures'}
        </button>
      </div>
    </Shell>
  );
}

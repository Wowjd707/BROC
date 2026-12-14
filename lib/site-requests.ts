import 'server-only';
import { createServerClient, createServiceClient } from './supabase/server';
import { resolveOrgContext } from './org-context';
import { fetchAll } from './fetch-all';
import { applyScope } from './scope-filter';
import { shiftMonth } from './anomaly-core';
import { createEmissionEntry, createEhsEntry } from './entries';
import { BRANDING } from './branding';
import { surveyEmailConfig } from './survey-email';
import { renderSiteRequestEmail, type SiteRequestEmailKind } from './site-request-email-render';
import { EVIDENCE_BUCKET, validateUpload, sanitizeFileName } from './evidence-core';
import { isReminderDue, parseSchedule, DEFAULT_REMINDER_MAX } from './survey-reminder-core';
import {
  linesFromHistory, parseLines, parseSubmission, planAcceptance, isEmailAddress, isPeriod, lineOption, requestFileFolder,
  isWellFormedRequestToken, MAX_FILES_PER_REQUEST,
  type RequestLine, type Submission,
} from './site-request-core';

type Service = ReturnType<typeof createServiceClient>;

/** Families a site contact can be asked for, besides emissions. */
const EHS_FAMILIES = ['water', 'waste', 'safety', 'workforce', 'training'];

/**
 * Monthly data requests to site contacts (migration 059): loading the page,
 * making and sending requests, and accepting what comes back.
 *
 * Requests are made, cancelled and accepted with the editor's own session, so
 * RLS decides the organization. Sending reads the request with the service
 * role only after the caller's session has shown it can see it, the same
 * order as the supplier survey emails (app/api/survey-email).
 */

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** Months of history the default lines and the comparisons are drawn from. */
const HISTORY_MONTHS = 13;

export interface SiteRow {
  id: string;
  name: string;
  contactName: string | null;
  contactEmail: string | null;
  /** What a new request asks for by default: what the site has reported. */
  defaultLines: RequestLine[];
  /** Streams with an entry in the period already. */
  alreadyEntered: string[];
  /** Latest earlier month's figure per stream, as entered, for comparison. */
  previous: Record<string, { month: string; quantity: number; unit: string }>;
}

export interface RequestRow {
  id: string;
  siteId: string;
  period: string;
  contactName: string | null;
  contactEmail: string;
  lines: RequestLine[];
  dueDate: string | null;
  token: string;
  status: string;
  sentAt: string | null;
  reminderCount: number;
  lastRemindedAt: string | null;
  /** Automatic reminders: days between them (null = off), and how many at most. */
  reminderIntervalDays: number | null;
  reminderMax: number;
  submission: Submission | null;
  submittedAt: string | null;
  acceptance: Record<string, { entryId?: string; skipped?: string; error?: string; evidenceError?: string }> | null;
  acceptedAt: string | null;
  createdAt: string;
}

interface HistoryEntry { siteId: string; key: string; unit: string; entryDate: string; quantity: number }

async function loadHistory(siteIds: string[] | null, period: string): Promise<HistoryEntry[]> {
  const supabase = await createServerClient();
  const start = `${shiftMonth(period, -(HISTORY_MONTHS - 1))}-01`;
  const end = `${shiftMonth(period, 1)}-01`;
  const [{ data: emissions }, { data: ehs }] = await Promise.all([
    fetchAll((from, to) => applyScope(
      supabase.from('emission_entries')
        .select('id, site_id, scope, source_type, unit, entry_date, quantity')
        .is('deleted_at', null).gte('entry_date', start).lt('entry_date', end),
      siteIds,
    ).order('id').range(from, to)),
    fetchAll((from, to) => applyScope(
      supabase.from('ehs_entries')
        .select('id, site_id, metric_type, source_type, unit, entry_date, quantity')
        .is('deleted_at', null).in('metric_type', EHS_FAMILIES)
        .gte('entry_date', start).lt('entry_date', end),
      siteIds,
    ).order('id').range(from, to)),
  ]);
  const out: HistoryEntry[] = [];
  for (const r of (emissions ?? []) as { site_id: string; scope: string; source_type: string; unit: string; entry_date: string; quantity: number }[]) {
    out.push({ siteId: r.site_id, key: `${r.scope}:${r.source_type}`, unit: r.unit, entryDate: r.entry_date, quantity: Number(r.quantity) });
  }
  for (const r of (ehs ?? []) as { site_id: string | null; metric_type: string; source_type: string; unit: string; entry_date: string; quantity: number }[]) {
    if (!r.site_id) continue;
    out.push({ siteId: r.site_id, key: `${r.metric_type}:${r.source_type}`, unit: r.unit, entryDate: r.entry_date, quantity: Number(r.quantity) });
  }
  return out;
}

/** The latest month before `period` with figures, summed where the unit matches its latest entry. */
function previousFigures(entries: HistoryEntry[], period: string): SiteRow['previous'] {
  const byKey = new Map<string, HistoryEntry[]>();
  for (const e of entries) {
    if (e.entryDate.slice(0, 7) >= period) continue;
    byKey.set(e.key, [...(byKey.get(e.key) ?? []), e]);
  }
  const out: SiteRow['previous'] = {};
  for (const [key, list] of byKey) {
    const month = list.reduce((m, e) => (e.entryDate.slice(0, 7) > m ? e.entryDate.slice(0, 7) : m), '');
    const inMonth = list.filter((e) => e.entryDate.slice(0, 7) === month).sort((a, b) => b.entryDate.localeCompare(a.entryDate));
    const unit = inMonth[0].unit;
    out[key] = { month, unit, quantity: inMonth.filter((e) => e.unit === unit).reduce((s, e) => s + e.quantity, 0) };
  }
  return out;
}

export function toRequestRow(r: Record<string, unknown>): RequestRow {
  return {
    id: r.id as string,
    siteId: r.site_id as string,
    period: r.period as string,
    contactName: (r.contact_name as string | null) ?? null,
    contactEmail: r.contact_email as string,
    lines: (r.lines as RequestLine[]) ?? [],
    dueDate: (r.due_date as string | null) ?? null,
    token: r.token as string,
    status: r.status as string,
    sentAt: (r.sent_at as string | null) ?? null,
    reminderCount: Number(r.reminder_count ?? 0),
    lastRemindedAt: (r.last_reminded_at as string | null) ?? null,
    reminderIntervalDays: (r.reminder_interval_days as number | null) ?? null,
    reminderMax: Number(r.reminder_max ?? 3),
    submission: (r.submission as Submission | null) ?? null,
    submittedAt: (r.submitted_at as string | null) ?? null,
    acceptance: (r.acceptance as RequestRow['acceptance']) ?? null,
    acceptedAt: (r.accepted_at as string | null) ?? null,
    createdAt: r.created_at as string,
  };
}

const REQUEST_COLUMNS =
  'id, site_id, period, contact_name, contact_email, lines, due_date, token, status, sent_at, reminder_count, last_reminded_at, reminder_interval_days, reminder_max, submission, submitted_at, acceptance, accepted_at, created_at';

/** Everything the requests page shows for one month. */
export async function loadRequestsPage(siteIds: string[] | null, period: string): Promise<{
  sites: SiteRow[];
  requests: RequestRow[];
}> {
  const supabase = await createServerClient();
  const [{ data: sites }, { data: requests }, history] = await Promise.all([
    applyScope(
      supabase.from('sites').select('id, name, data_contact_name, data_contact_email').eq('is_active', true).order('name'),
      siteIds,
      'id',
    ),
    applyScope(
      supabase.from('site_data_requests').select(REQUEST_COLUMNS).eq('period', period).order('created_at'),
      siteIds,
    ),
    loadHistory(siteIds, period),
  ]);

  const bySite = new Map<string, HistoryEntry[]>();
  for (const h of history) bySite.set(h.siteId, [...(bySite.get(h.siteId) ?? []), h]);

  return {
    sites: (sites ?? []).map((s) => {
      const entries = bySite.get(s.id) ?? [];
      return {
        id: s.id,
        name: s.name,
        contactName: s.data_contact_name,
        contactEmail: s.data_contact_email,
        defaultLines: linesFromHistory(entries.filter((e) => e.entryDate.slice(0, 7) < period)),
        alreadyEntered: [...new Set(entries.filter((e) => e.entryDate.slice(0, 7) === period).map((e) => e.key))],
        previous: previousFigures(entries, period),
      };
    }),
    requests: (requests ?? []).map((r) => toRequestRow(r as Record<string, unknown>)),
  };
}

// ─── Making requests ─────────────────────────────────────────────────────────

export interface CreateResult { siteId: string; requestId?: string; error?: string }

/**
 * One request per site for the period, to the site's current contact. A
 * site that already has a live request for the month keeps it.
 */
export async function createRequests(input: {
  period: unknown;
  dueDate: unknown;
  sites: unknown;
  reminderIntervalDays?: unknown;
  reminderMax?: unknown;
}): Promise<Result<CreateResult[]>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  if (!isPeriod(input.period)) return { ok: false, status: 400, error: 'Choose the month to ask for.' };
  const period = input.period;
  const dueDate = input.dueDate == null || input.dueDate === '' ? null : input.dueDate;
  if (dueDate !== null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate))) {
    return { ok: false, status: 400, error: 'The due date must be a date.' };
  }
  if (!Array.isArray(input.sites) || input.sites.length === 0) {
    return { ok: false, status: 400, error: 'Choose at least one site.' };
  }
  if (input.sites.length > 500) return { ok: false, status: 400, error: 'At most 500 sites at a time.' };
  const schedule = parseSchedule(input.reminderIntervalDays ?? null, input.reminderMax ?? DEFAULT_REMINDER_MAX);
  if (!schedule.ok) return { ok: false, status: 400, error: schedule.error };

  const supabase = await createServerClient();
  const asked = input.sites as { siteId?: unknown; lines?: unknown }[];
  const siteIds = asked.map((s) => s.siteId).filter((x): x is string => typeof x === 'string');
  const { data: sites } = await supabase
    .from('sites').select('id, name, data_contact_name, data_contact_email').in('id', siteIds);
  const siteById = new Map((sites ?? []).map((s) => [s.id, s]));
  const history = await loadHistory(siteIds, period);

  const results: CreateResult[] = [];
  for (const a of asked) {
    const siteId = typeof a.siteId === 'string' ? a.siteId : '';
    const site = siteById.get(siteId);
    if (!site) { results.push({ siteId, error: 'Site not found.' }); continue; }
    if (!isEmailAddress(site.data_contact_email)) {
      results.push({ siteId, error: `${site.name} has no data contact yet.` });
      continue;
    }
    let lines: RequestLine[];
    if (a.lines !== undefined) {
      const parsed = parseLines(a.lines);
      if (!parsed.ok) { results.push({ siteId, error: parsed.error }); continue; }
      lines = parsed.lines;
    } else {
      lines = linesFromHistory(history.filter((h) => h.siteId === siteId && h.entryDate.slice(0, 7) < period));
      if (lines.length === 0) {
        results.push({ siteId, error: `${site.name} has no figures to go on yet. Choose what to ask for.` });
        continue;
      }
    }
    const { data, error } = await supabase
      .from('site_data_requests')
      .insert({
        organization_id: ctx.data.activeOrganizationId,
        site_id: siteId,
        period,
        contact_name: site.data_contact_name,
        contact_email: site.data_contact_email!,
        lines: lines as never,
        due_date: dueDate,
        reminder_interval_days: schedule.reminder_interval_days,
        reminder_max: schedule.reminder_max,
      })
      .select('id')
      .single();
    if (error) {
      results.push({
        siteId,
        error: error.code === '23505' ? `${site.name} already has a request for this month.` : 'The request could not be saved.',
      });
      continue;
    }
    results.push({ siteId, requestId: data.id });
  }
  return { ok: true, data: results };
}

// ─── Sending ────────────────────────────────────────────────────────────────

/**
 * Emails one request from the signed-in editor: checks their role and that
 * their own session can see the request, then sends.
 */
export async function sendRequest(
  requestId: string,
  kind: SiteRequestEmailKind,
  fallbackAppUrl: string,
): Promise<Result<null>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  if (ctx.data.inPracticeMode) {
    return { ok: false, status: 400, error: 'The practice workspace never sends email. Copy the link instead.' };
  }
  // RLS answers "is this request in my workspace?"; the service role cannot.
  const supabase = await createServerClient();
  const { data: visible } = await supabase.from('site_data_requests').select('id').eq('id', requestId).maybeSingle();
  if (!visible) return { ok: false, status: 404, error: 'Request not found.' };
  const sent = await sendRequestEmail(createServiceClient(), requestId, kind, { fallbackAppUrl });
  return sent.ok ? { ok: true, data: null } : { ok: false, status: sent.status, error: sent.error };
}

export type SendOutcome =
  | { ok: true }
  | { ok: false; status: number; error: string; skipped?: boolean };

/**
 * Emails one request, first time or as a reminder, with the service role. The
 * caller has already decided the request may be sent: an editor's session
 * (sendRequest) or the daily job's schedule (sendDueSiteRequestReminders).
 *
 * The status and counts move only after the email service accepts the
 * message, and a reminder claims its slot first so two runs cannot send two
 * (the same pattern as lib/survey-email.ts). A practice workspace never sends.
 */
export async function sendRequestEmail(
  service: Service,
  requestId: string,
  kind: SiteRequestEmailKind,
  options: { fallbackAppUrl?: string; now?: Date } = {},
): Promise<SendOutcome> {
  const config = surveyEmailConfig(options.fallbackAppUrl);
  if (config.missing.length > 0) {
    return {
      ok: false,
      status: 503,
      error: `Email is not set up: add ${config.missing.join(', ')} to the app's environment variables (see docs/DEPLOY.md). Copy the link instead.`,
    };
  }

  const { data: r } = await service
    .from('site_data_requests')
    .select('id, token, period, contact_name, contact_email, lines, due_date, status, reminder_count, last_reminded_at, sites(name), organizations(name, sandbox_of)')
    .eq('id', requestId)
    .single();
  if (!r) return { ok: false, status: 404, error: 'Request not found.' };
  const org = r.organizations as unknown as { name: string; sandbox_of: string | null } | null;
  if (org?.sandbox_of) {
    return { ok: false, status: 400, error: 'The practice workspace never sends email.', skipped: true };
  }
  if (r.status !== 'pending' && r.status !== 'sent') {
    return { ok: false, status: 409, error: 'This request has been answered or cancelled.', skipped: true };
  }
  if (kind === 'reminder' && r.status !== 'sent') {
    return { ok: false, status: 409, error: 'Send the request before reminding.', skipped: true };
  }

  const now = options.now ?? new Date();
  const previous = r.reminder_count ?? 0;
  if (kind === 'reminder') {
    const { data: claimed } = await service
      .from('site_data_requests')
      .update({ reminder_count: previous + 1, last_reminded_at: now.toISOString() })
      .eq('id', r.id).eq('reminder_count', previous).eq('status', 'sent').select('id');
    if (!claimed || claimed.length === 0) return { ok: false, status: 409, error: 'A reminder was just sent.', skipped: true };
  }

  const site = r.sites as unknown as { name: string } | null;
  const email = renderSiteRequestEmail({
    kind,
    appUrl: config.appUrl,
    token: r.token,
    organizationName: org?.name ?? '',
    siteName: site?.name ?? 'Your site',
    period: r.period,
    contactName: r.contact_name,
    lines: (r.lines as unknown as RequestLine[]) ?? [],
    dueDate: r.due_date,
    productName: BRANDING.productName,
    logoUrl: BRANDING.wordmarkSrc === '/brand/broc-wordmark.svg' ? `${config.appUrl}/brand/broc-wordmark-email.png` : null,
    now,
  });

  let failure: string | null = null;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': kind === 'reminder' ? `site-request-reminder-${r.id}-${previous + 1}` : `site-request-${r.id}-${now.toISOString().slice(0, 16)}`,
      },
      body: JSON.stringify({
        from: `${BRANDING.productName} <${config.from}>`,
        to: r.contact_email,
        subject: email.subject,
        html: email.html,
        text: email.text,
      }),
    });
    if (!res.ok) {
      let detail = `${res.status}`;
      try {
        const body = (await res.json()) as { message?: string; name?: string };
        detail = body.message || body.name || detail;
      } catch { /* keep the status */ }
      failure = `The email service refused the message: ${detail}`;
    }
  } catch (err) {
    failure = `The email service could not be reached: ${err instanceof Error ? err.message : String(err)}`;
  }

  if (failure) {
    if (kind === 'reminder') {
      await service.from('site_data_requests')
        .update({ reminder_count: previous, last_reminded_at: r.last_reminded_at })
        .eq('id', r.id).eq('reminder_count', previous + 1);
    }
    return { ok: false, status: 502, error: failure };
  }
  if (kind === 'request') {
    await service.from('site_data_requests').update({ status: 'sent', sent_at: now.toISOString() }).eq('id', r.id);
  }
  return { ok: true };
}

/**
 * The daily job's share for site requests: every request still waiting whose
 * schedule says a reminder is due, up to `budget` emails. The rule is the
 * supplier survey's (lib/survey-reminder-core.ts), so the page's "next
 * reminder" and the job cannot disagree.
 */
export async function sendDueSiteRequestReminders(
  service: Service,
  now: Date,
  budget: number,
  fallbackAppUrl: string,
): Promise<{ due: number; sent: number; failed: number; errors: string[] }> {
  const { data: rows, error } = await fetchAll((from, to) => service
    .from('site_data_requests')
    .select('id, status, contact_email, sent_at, last_reminded_at, reminder_count, reminder_interval_days, reminder_max, organizations!inner(sandbox_of)')
    .eq('status', 'sent')
    .not('reminder_interval_days', 'is', null)
    .order('id')
    .range(from, to));
  if (error) throw new Error(`Could not read site requests: ${error.message}`);

  const due = (rows ?? []).filter((r) => {
    if ((r.organizations as unknown as { sandbox_of: string | null } | null)?.sandbox_of) return false;
    return isReminderDue(
      { reminder_interval_days: r.reminder_interval_days, reminder_max: r.reminder_max, status: 'active' },
      { status: r.status, email: r.contact_email, sent_at: r.sent_at, last_reminded_at: r.last_reminded_at, reminder_count: r.reminder_count },
      now,
    );
  });

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  for (const r of due.slice(0, Math.max(0, budget))) {
    const result = await sendRequestEmail(service, r.id, 'reminder', { fallbackAppUrl, now });
    if (result.ok) sent++;
    else if (!result.skipped) {
      failed++;
      if (errors.length < 5) errors.push(result.error);
    }
  }
  return { due: due.length, sent, failed, errors };
}

/** Turns automatic reminders on, off, or to another pace for one waiting request. */
export async function setRequestSchedule(requestId: string, intervalDays: unknown, max: unknown): Promise<Result<null>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  const schedule = parseSchedule(intervalDays ?? null, max ?? DEFAULT_REMINDER_MAX);
  if (!schedule.ok) return { ok: false, status: 400, error: schedule.error };
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from('site_data_requests')
    .update({ reminder_interval_days: schedule.reminder_interval_days, reminder_max: schedule.reminder_max })
    .eq('id', requestId)
    .in('status', ['pending', 'sent'])
    .select('id');
  if (error) return { ok: false, status: 409, error: error.message };
  if (!data || data.length === 0) return { ok: false, status: 409, error: 'Only a request still waiting can change its reminders.' };
  return { ok: true, data: null };
}

// ─── Cancelling, marking sent ───────────────────────────────────────────────

export async function setRequestStatus(requestId: string, status: 'cancelled' | 'sent'): Promise<Result<null>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  const supabase = await createServerClient();
  const { data: r } = await supabase.from('site_data_requests').select('status').eq('id', requestId).maybeSingle();
  if (!r) return { ok: false, status: 404, error: 'Request not found.' };
  if (status === 'sent' && r.status !== 'pending') return { ok: false, status: 409, error: 'Only a request not yet sent can be marked sent.' };
  if (status === 'cancelled' && (r.status === 'accepted' || r.status === 'cancelled')) {
    return { ok: false, status: 409, error: 'This request is already finished.' };
  }
  const { error } = await supabase
    .from('site_data_requests')
    .update(status === 'sent' ? { status, sent_at: new Date().toISOString() } : { status })
    .eq('id', requestId);
  if (error) return { ok: false, status: 409, error: error.message };
  // Documents a contact uploaded for a withdrawn request are evidence for
  // nothing: remove them rather than keep files nobody can reach.
  if (status === 'cancelled') await removeRequestFiles(ctx.data.activeOrganizationId, requestId);
  return { ok: true, data: null };
}

async function removeRequestFiles(organizationId: string, requestId: string): Promise<void> {
  const service = createServiceClient();
  const folder = requestFileFolder(organizationId, requestId);
  const { data } = await service.storage.from(EVIDENCE_BUCKET).list(folder, { limit: 1000 });
  const paths = (data ?? []).map((o) => `${folder}/${o.name}`);
  if (paths.length > 0) await service.storage.from(EVIDENCE_BUCKET).remove(paths);
}

// ─── The contact's side: uploads and submission ──────────────────────────────

/** The request a link points at, read with the service role. */
async function requestByToken(service: Service, token: unknown) {
  if (!isWellFormedRequestToken(token)) return null;
  const { data } = await service
    .from('site_data_requests')
    .select('id, organization_id, lines, status')
    .eq('token', token)
    .maybeSingle();
  return data;
}

/**
 * A one-time upload slot for a document the contact is attaching. The file
 * goes from their browser straight to storage, into this request's folder,
 * under a name the server chose; the slot is good only for that path.
 */
export async function createUploadSlot(input: {
  token: unknown; lineKey: unknown; fileName: unknown; contentType: unknown; sizeBytes: unknown;
}): Promise<Result<{ path: string; uploadToken: string; name: string }>> {
  const service = createServiceClient();
  const r = await requestByToken(service, input.token);
  if (!r) return { ok: false, status: 404, error: 'This link is not valid.' };
  if (r.status !== 'pending' && r.status !== 'sent') {
    return { ok: false, status: 409, error: 'These figures have already been sent, or the request was withdrawn.' };
  }
  const lines = (r.lines as unknown as RequestLine[]) ?? [];
  if (typeof input.lineKey !== 'string' || !lines.some((l) => l.key === input.lineKey) || !lineOption(input.lineKey)) {
    return { ok: false, status: 400, error: 'Which figure is this document for?' };
  }
  const fileName = typeof input.fileName === 'string' ? input.fileName : '';
  const contentType = typeof input.contentType === 'string' ? input.contentType : '';
  const sizeBytes = typeof input.sizeBytes === 'number' ? input.sizeBytes : 0;
  const check = validateUpload({ fileName, contentType, sizeBytes });
  if (!check.ok) return { ok: false, status: 400, error: check.error };

  const folder = requestFileFolder(r.organization_id, r.id);
  const { data: existing } = await service.storage.from(EVIDENCE_BUCKET).list(folder, { limit: 1000 });
  if ((existing ?? []).length >= MAX_FILES_PER_REQUEST * 2) {
    return { ok: false, status: 400, error: 'Too many documents have been uploaded for this request.' };
  }

  const name = sanitizeFileName(fileName);
  const path = `${folder}/${crypto.randomUUID()}-${name}`;
  const { data, error } = await service.storage.from(EVIDENCE_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, status: 500, error: 'The document could not be uploaded. Please try again.' };
  return { ok: true, data: { path, uploadToken: data.token, name } };
}

/**
 * The contact sends the month's figures. Only the submission on that one
 * request is written; entries come later, when an editor accepts it.
 * Every attached document must be one uploaded to this request's folder.
 */
export async function submitRequest(input: { token: unknown; values: unknown; note: unknown }): Promise<
  Result<null> & { lineErrors?: Record<string, string> }
> {
  const service = createServiceClient();
  const r = await requestByToken(service, input.token);
  if (!r) return { ok: false, status: 404, error: 'This link is not valid.' };
  if (r.status === 'cancelled') return { ok: false, status: 409, error: 'This request was withdrawn, so nothing was sent.' };
  if (r.status === 'submitted' || r.status === 'accepted') {
    return { ok: false, status: 409, error: 'These figures have already been sent.' };
  }

  const folder = requestFileFolder(r.organization_id, r.id);
  const parsed = parseSubmission((r.lines as unknown as RequestLine[]) ?? [], { values: input.values, note: input.note }, folder);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error, lineErrors: parsed.lineErrors };

  const named = parsed.value.values.flatMap((v) => v.files ?? []);
  if (named.length > 0) {
    const { data: stored } = await service.storage.from(EVIDENCE_BUCKET).list(folder, { limit: 1000 });
    const present = new Set((stored ?? []).map((o) => `${folder}/${o.name}`));
    const missing = named.filter((f) => !present.has(f.path));
    if (missing.length > 0) {
      return { ok: false, status: 400, error: `${missing[0].name} did not finish uploading. Remove it and attach it again.` };
    }
  }

  const { data: saved, error } = await service
    .from('site_data_requests')
    .update({ status: 'submitted', submission: parsed.value as never, submitted_at: new Date().toISOString() })
    .eq('id', r.id)
    .in('status', ['pending', 'sent'])
    .select('id');
  if (error) return { ok: false, status: 500, error: 'The figures could not be saved. Please try again.' };
  if (!saved || saved.length === 0) return { ok: false, status: 409, error: 'These figures have already been sent.' };
  return { ok: true, data: null };
}

// ─── Accepting ──────────────────────────────────────────────────────────────

export interface AcceptOutcome {
  created: number;
  skipped: number;
  failed: { key: string; error: string }[];
}

/**
 * Turns a submission into entries, through lib/entries.ts with the editor's
 * session, then marks the request accepted with what happened to each line.
 *
 * If nothing could be created at all (the server cannot write entries, say),
 * the request stays open so it can be accepted once that is fixed. Otherwise
 * it is accepted even if a line failed: the lines that went in must not go in
 * twice, and the failed one is named so it can be entered by hand.
 */
export async function acceptRequest(requestId: string, include: unknown): Promise<Result<AcceptOutcome>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  const supabase = await createServerClient();
  const { data: row } = await supabase.from('site_data_requests').select(REQUEST_COLUMNS).eq('id', requestId).maybeSingle();
  if (!row) return { ok: false, status: 404, error: 'Request not found.' };
  const r = toRequestRow(row as Record<string, unknown>);
  if (r.status !== 'submitted' || !r.submission) {
    return { ok: false, status: 409, error: 'Only a submitted request can be accepted.' };
  }

  const history = await loadHistory([r.siteId], r.period);
  const alreadyEntered = new Set(history.filter((h) => h.entryDate.slice(0, 7) === r.period).map((h) => h.key));
  const includeSet = new Set(Array.isArray(include) ? include.filter((x): x is string => typeof x === 'string') : []);

  const plan = planAcceptance({
    siteId: r.siteId,
    period: r.period,
    contact: r.contactName?.trim() || r.contactEmail,
    submission: r.submission,
    alreadyEntered,
    include: includeSet,
  });

  // Claim it first. Two reviewers accepting at once would otherwise both turn
  // the submission into entries; only one claim can succeed (migration 059).
  const { data: claimed } = await supabase
    .from('site_data_requests')
    .update({ status: 'accepted' })
    .eq('id', requestId)
    .eq('status', 'submitted')
    .select('id');
  if (!claimed || claimed.length === 0) {
    return { ok: false, status: 409, error: 'This request is already being accepted, or has been.' };
  }

  const acceptance: NonNullable<RequestRow['acceptance']> = {};
  const outcome: AcceptOutcome = { created: 0, skipped: 0, failed: [] };
  for (const step of plan) {
    if (step.action === 'skip') {
      acceptance[step.key] = { skipped: step.reason };
      outcome.skipped += 1;
      continue;
    }
    const result = step.action === 'emission'
      ? await createEmissionEntry(step.input)
      : await createEhsEntry(step.input);
    if (result.ok) {
      const entryId = (result.data as { id: string }).id;
      acceptance[step.key] = { entryId };
      outcome.created += 1;
      // The contact's documents become the entry's evidence, where they were
      // stored: under the organization's own folder, which is what the
      // bucket's read policy checks (migration 019).
      if (step.files.length > 0) {
        const { error: evidenceError } = await supabase.from('evidence_attachments').insert(step.files.map((f) => ({
          record_type: step.action === 'emission' ? 'emission_entry' : 'ehs_entry',
          record_id: entryId,
          storage_path: f.path,
          file_name: f.name,
          content_type: f.contentType || null,
          size_bytes: f.size || null,
          description: `Sent by ${r.contactName?.trim() || r.contactEmail} with the ${r.period} site data request.`,
        })));
        if (evidenceError) {
          acceptance[step.key] = { entryId, evidenceError: `The entry was made, but its document could not be attached: ${evidenceError.message}` };
        }
      }
    } else {
      acceptance[step.key] = { error: result.error };
      outcome.failed.push({ key: step.key, error: result.error });
    }
  }

  const attempted = plan.filter((p) => p.action !== 'skip').length;
  if (attempted > 0 && outcome.created === 0) {
    // Nothing went in: give the request back, so it can be accepted once the
    // cause is fixed.
    await supabase.from('site_data_requests').update({ status: 'submitted' }).eq('id', requestId);
    return { ok: false, status: 500, error: `No entry could be created: ${outcome.failed[0]?.error ?? 'unknown error'}. The request is still open.` };
  }

  const { error } = await supabase
    .from('site_data_requests')
    .update({ acceptance: acceptance as never })
    .eq('id', requestId);
  if (error) {
    return { ok: false, status: 500, error: `The entries were created but their record on the request could not be saved: ${error.message}` };
  }
  return { ok: true, data: outcome };
}

/**
 * Releases an acceptance that claimed a request but never recorded what it
 * did (the server stopped part way). Check the site's entries for the month
 * first: some lines may have gone in.
 */
export async function rollBackAcceptance(requestId: string): Promise<Result<null>> {
  const ctx = await resolveOrgContext(['admin', 'editor']);
  if (!ctx.ok) return { ok: false, status: ctx.status, error: ctx.error };
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from('site_data_requests')
    .update({ status: 'submitted' })
    .eq('id', requestId)
    .eq('status', 'accepted')
    .is('acceptance', null)
    .select('id');
  if (error) return { ok: false, status: 409, error: error.message };
  if (!data || data.length === 0) return { ok: false, status: 409, error: 'There is no unfinished acceptance to release.' };
  return { ok: true, data: null };
}

/**
 * Monthly data requests to a site's data contact (migration 059).
 *
 * An editor asks a site's contact for one month's figures, line by line. The
 * contact answers through a link, without an account. An editor then
 * accepts the answers into entries, which go through the same server path as
 * typing them in (lib/entries.ts).
 *
 * Pure and dependency-light so it is unit-testable.
 */
import { SCOPE1_SOURCE_TYPES, SCOPE2_SOURCE_TYPES, suggestScope1Category } from './emission-factor-types';
import { getUnitsForSource, WASTE_UNITS, WATER_UNITS } from './conversions';
import { WASTE_DISPOSAL_METHODS, WATER_ENTRY_SOURCES } from './entry-sources';
import { shiftMonth } from './anomaly-core';
import { SOCIAL_GOVERNANCE_METRICS, zeroIsAnAnswer } from './social-metrics-core';
import { reminderState, type ReminderState } from './survey-reminder-core';
import { lastDayOfMonth } from './review-decisions-core';

// ─── What can be asked for ──────────────────────────────────────────────────

/** One line of a request. `key` is the stream, as the data review names it. */
export interface RequestLine {
  key: string;
  label: string;
  /** The unit the contact is asked in: the one the site used last. */
  unit: string;
}

export type LineGroup = 'Scope 2' | 'Scope 1' | 'Water' | 'Waste' | 'Safety' | 'Workforce' | 'Training';

export interface LineOption {
  key: string;
  label: string;
  group: LineGroup;
  units: { value: string; label: string }[];
  /** A count of rare events: zero is an answer, not a missing figure. */
  zeroAllowed: boolean;
  /** Counts and days are whole numbers. */
  wholeNumber: boolean;
}

export const LINE_GROUPS: LineGroup[] = ['Scope 2', 'Scope 1', 'Water', 'Waste', 'Safety', 'Workforce', 'Training'];

const SOCIAL_GROUPS: Record<string, LineGroup> = { safety: 'Safety', workforce: 'Workforce', training: 'Training' };
const SOCIAL_UNIT_LABELS: Record<string, string> = { hours: 'hours', count: 'count', days: 'days' };

const WASTE_OPTIONS = [...WASTE_DISPOSAL_METHODS.non_hazardous, ...WASTE_DISPOSAL_METHODS.hazardous.map((o) => ({
  ...o, label: `Hazardous — ${o.label}`,
}))];

/**
 * Every line a request may carry. Refrigerant losses are left out: they need
 * a refrigerant chosen and are found by a service visit, not read off a
 * monthly bill. So are governance metrics, which belong to the organization
 * rather than to a site.
 */
export const REQUESTABLE_LINES: LineOption[] = [
  ...SCOPE2_SOURCE_TYPES.map((o) => ({
    key: `scope2:${o.value}`, label: o.label, group: 'Scope 2' as const, units: getUnitsForSource('scope2', o.value),
    zeroAllowed: false, wholeNumber: false,
  })),
  ...SCOPE1_SOURCE_TYPES.filter((o) => o.value !== 'refrigerants').map((o) => ({
    key: `scope1:${o.value}`, label: o.label, group: 'Scope 1' as const, units: getUnitsForSource('scope1', o.value),
    zeroAllowed: false, wholeNumber: false,
  })),
  ...WATER_ENTRY_SOURCES.map((o) => ({
    key: `water:${o.value}`, label: `Water: ${o.label}`, group: 'Water' as const, units: WATER_UNITS,
    zeroAllowed: false, wholeNumber: false,
  })),
  ...WASTE_OPTIONS.map((o) => ({
    key: `waste:${o.value}`, label: `Waste: ${o.label}`, group: 'Waste' as const, units: WASTE_UNITS,
    zeroAllowed: false, wholeNumber: false,
  })),
  ...SOCIAL_GOVERNANCE_METRICS.filter((m) => !m.orgLevel && SOCIAL_GROUPS[m.metricType]).map((m) => ({
    key: `${m.metricType}:${m.sourceType}`,
    label: m.label,
    group: SOCIAL_GROUPS[m.metricType],
    units: [{ value: m.canonicalUnit, label: SOCIAL_UNIT_LABELS[m.canonicalUnit] ?? m.canonicalUnit }],
    zeroAllowed: zeroIsAnAnswer(m.metricType, m.sourceType),
    wholeNumber: m.canonicalUnit === 'count' || m.canonicalUnit === 'days',
  })),
];

const BY_KEY = new Map(REQUESTABLE_LINES.map((o) => [o.key, o]));

export function lineOption(key: string): LineOption | null {
  return BY_KEY.get(key) ?? null;
}

const GROUP_ORDER = Object.fromEntries(LINE_GROUPS.map((g, i) => [g, i])) as Record<LineGroup, number>;

function lineFor(key: string, unit: string | null): RequestLine | null {
  const option = lineOption(key);
  if (!option) return null;
  const known = unit && option.units.some((u) => u.value === unit);
  return { key, label: option.label, unit: known ? unit! : option.units[0].value };
}

function sortLines(lines: RequestLine[]): RequestLine[] {
  const pos = (k: string) => REQUESTABLE_LINES.findIndex((o) => o.key === k);
  return [...lines].sort((a, b) =>
    GROUP_ORDER[lineOption(a.key)!.group] - GROUP_ORDER[lineOption(b.key)!.group] || pos(a.key) - pos(b.key));
}

/**
 * The lines a site is asked for by default: every requestable stream it has
 * reported in the window, in the unit it used most recently.
 */
export function linesFromHistory(history: { key: string; unit: string; entryDate: string }[]): RequestLine[] {
  const latest = new Map<string, { unit: string; entryDate: string }>();
  for (const h of history) {
    const seen = latest.get(h.key);
    if (!seen || h.entryDate > seen.entryDate) latest.set(h.key, { unit: h.unit, entryDate: h.entryDate });
  }
  const lines: RequestLine[] = [];
  for (const [key, { unit }] of latest) {
    const line = lineFor(key, unit);
    if (line) lines.push(line);
  }
  return sortLines(lines);
}

export const MAX_LINES = 40;

/** Checks the lines an editor sends; labels are always taken from the list, never from the request. */
export function parseLines(raw: unknown): { ok: true; lines: RequestLine[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Ask for at least one figure.' };
  if (raw.length > MAX_LINES) return { ok: false, error: `Ask for at most ${MAX_LINES} figures in one request.` };
  const seen = new Set<string>();
  const lines: RequestLine[] = [];
  for (const item of raw) {
    const key = item && typeof item === 'object' ? (item as { key?: unknown }).key : null;
    const unit = item && typeof item === 'object' ? (item as { unit?: unknown }).unit : null;
    if (typeof key !== 'string' || !lineOption(key)) return { ok: false, error: `"${String(key)}" cannot be requested.` };
    if (seen.has(key)) continue;
    seen.add(key);
    const option = lineOption(key)!;
    if (typeof unit === 'string' && !option.units.some((u) => u.value === unit)) {
      return { ok: false, error: `${option.label} cannot be given in ${unit}.` };
    }
    lines.push(lineFor(key, typeof unit === 'string' ? unit : null)!);
  }
  return { ok: true, lines: sortLines(lines) };
}

// ─── Periods, addresses ──────────────────────────────────────────────────────

/** Requests go out for the month just finished. */
export function defaultPeriod(today: string): string {
  return shiftMonth(today.slice(0, 7), -1);
}

export function isPeriod(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function periodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The same loose check the database applies (migration 059). */
export { isEmailAddress } from './email-shape';

// ─── What the contact sends ──────────────────────────────────────────────────

/** A document the contact attached to a figure: the bill, the hauler's ticket. */
export interface SubmittedFile {
  /** Where it was stored, under the request's own folder (requestFileFolder). */
  path: string;
  name: string;
  contentType: string;
  size: number;
}

export interface SubmittedValue {
  key: string;
  /** Null when the contact reports no activity for the line. */
  quantity: number | null;
  unit: string | null;
  /** No activity this month: no bill, no delivery, no pickup. */
  none: boolean;
  /** The figure is an estimate; `note` then says how it was arrived at. */
  estimated: boolean;
  note: string | null;
  /** Absent on submissions made before files could be attached. */
  files?: SubmittedFile[];
}

export interface Submission {
  values: SubmittedValue[];
  note: string | null;
}

export const MAX_NOTE_LENGTH = 500;
export const MAX_GENERAL_NOTE_LENGTH = 2000;
/** Documents per figure, and per request. */
export const MAX_FILES_PER_LINE = 3;
export const MAX_FILES_PER_REQUEST = 20;

/**
 * The storage folder a request's attachments go in, inside the private
 * evidence bucket. The organization leads, as for every evidence object, so
 * the bucket's policies (migration 019) let the organization read them and
 * nobody else.
 */
export function requestFileFolder(organizationId: string, requestId: string): string {
  return `${organizationId}/site_data_request/${requestId}`;
}

function parseFiles(raw: unknown, folder: string | null): SubmittedFile[] | string {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return 'The attachments could not be read.';
  if (raw.length > MAX_FILES_PER_LINE) return `Attach at most ${MAX_FILES_PER_LINE} documents to one figure.`;
  const files: SubmittedFile[] = [];
  for (const f of raw) {
    const o = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
    const path = typeof o.path === 'string' ? o.path : '';
    // Only a file uploaded for this request: the folder is fixed by the
    // server, and nothing may climb out of it.
    if (!folder || !path.startsWith(`${folder}/`) || path.includes('..') || path.slice(folder.length + 1).includes('/')) {
      return 'An attachment was not uploaded for this request. Remove it and attach it again.';
    }
    files.push({
      path,
      name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 200) : 'document',
      contentType: typeof o.contentType === 'string' ? o.contentType : '',
      size: typeof o.size === 'number' && Number.isFinite(o.size) ? o.size : 0,
    });
  }
  return files;
}

/**
 * Checks what the contact sent against what was asked. Every line needs an
 * answer, a figure or "none this month", so a blank cannot be mistaken for a
 * zero. Where zero is a real answer (no injuries), zero is the answer and
 * "none" means the same. Errors are keyed by line, for the form to show
 * beside each.
 *
 * `fileFolder` is the request's attachment folder; without it, attachments
 * are refused.
 */
export function parseSubmission(
  lines: RequestLine[],
  raw: unknown,
  fileFolder: string | null = null,
): { ok: true; value: Submission } | { ok: false; error: string; lineErrors: Record<string, string> } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as { values?: unknown; note?: unknown };
  const given = new Map<string, Record<string, unknown>>();
  if (Array.isArray(body.values)) {
    for (const v of body.values) {
      if (v && typeof v === 'object' && typeof (v as { key?: unknown }).key === 'string') {
        given.set((v as { key: string }).key, v as Record<string, unknown>);
      }
    }
  }

  const lineErrors: Record<string, string> = {};
  const values: SubmittedValue[] = [];
  let fileCount = 0;
  for (const line of lines) {
    const v = given.get(line.key) ?? {};
    const option = lineOption(line.key);
    const note = typeof v.note === 'string' && v.note.trim() ? v.note.trim() : null;
    if (note && note.length > MAX_NOTE_LENGTH) {
      lineErrors[line.key] = `Keep the note under ${MAX_NOTE_LENGTH} characters.`;
      continue;
    }
    const files = parseFiles(v.files, fileFolder);
    if (typeof files === 'string') {
      lineErrors[line.key] = files;
      continue;
    }
    fileCount += files.length;

    if (v.none === true) {
      if (option?.zeroAllowed) {
        values.push({ key: line.key, quantity: 0, unit: line.unit, none: false, estimated: false, note, files });
      } else {
        values.push({ key: line.key, quantity: null, unit: null, none: true, estimated: false, note, files });
      }
      continue;
    }
    const rawQty = typeof v.quantity === 'string' ? v.quantity.replace(/,/g, '').trim() : v.quantity;
    const quantity = typeof rawQty === 'number' ? rawQty : typeof rawQty === 'string' && rawQty !== '' ? Number(rawQty) : NaN;
    if (!Number.isFinite(quantity)) {
      lineErrors[line.key] = option?.zeroAllowed
        ? 'Enter the number. If there were none, enter 0.'
        : 'Enter the figure, or tick "None this month".';
      continue;
    }
    if (quantity < 0 || (quantity === 0 && !option?.zeroAllowed)) {
      lineErrors[line.key] = 'Enter a figure above zero. If there was none, tick "None this month".';
      continue;
    }
    if (option?.wholeNumber && !Number.isInteger(quantity)) {
      lineErrors[line.key] = 'Enter a whole number.';
      continue;
    }
    const unit = typeof v.unit === 'string' ? v.unit : line.unit;
    if (!option || !option.units.some((u) => u.value === unit)) {
      lineErrors[line.key] = 'Choose a unit from the list.';
      continue;
    }
    const estimated = v.estimated === true;
    if (estimated && !note) {
      lineErrors[line.key] = 'Say how the estimate was made, in the note.';
      continue;
    }
    values.push({ key: line.key, quantity, unit, none: false, estimated, note, files });
  }

  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  if (note && note.length > MAX_GENERAL_NOTE_LENGTH) {
    return { ok: false, error: `Keep the comment under ${MAX_GENERAL_NOTE_LENGTH} characters.`, lineErrors };
  }
  if (fileCount > MAX_FILES_PER_REQUEST) {
    return { ok: false, error: `Attach at most ${MAX_FILES_PER_REQUEST} documents in all.`, lineErrors };
  }
  if (Object.keys(lineErrors).length > 0) {
    const n = Object.keys(lineErrors).length;
    return { ok: false, error: n === 1 ? 'One figure needs another look.' : `${n} figures need another look.`, lineErrors };
  }
  return { ok: true, value: { values, note } };
}

// ─── Accepting into entries ──────────────────────────────────────────────────

type EntryQuality = { dataQuality: 'measured' | 'estimated'; estimationMethod?: string };

export type AcceptStep =
  | {
    key: string;
    action: 'emission';
    files: SubmittedFile[];
    input: {
      siteId: string; scope: 'scope1' | 'scope2'; sourceType: string; scope1Category?: string;
      quantity: number; unit: string; entryDate: string; notes: string;
    } & EntryQuality;
  }
  | {
    key: string;
    action: 'ehs';
    files: SubmittedFile[];
    input: {
      siteId: string; metricType: 'water' | 'waste' | 'safety' | 'workforce' | 'training'; sourceType: string;
      quantity: number; unit: string; entryDate: string; notes: string;
    } & EntryQuality;
  }
  | { key: string; action: 'skip'; reason: string };

/**
 * What accepting a submission will do, line by line. A line with an entry
 * already in that month for the site is left out unless the reviewer chose
 * to add it anyway (`include`): two bills for one month are possible, a
 * duplicate is likelier. "None this month" creates nothing; it is kept on the
 * request as the contact's answer. A zero where zero is an answer (no
 * injuries) is entered, because it is the month's figure.
 *
 * Entries are dated the month's last day and say where they came from. Each
 * keeps the documents attached to its figure.
 */
export function planAcceptance(args: {
  siteId: string;
  period: string;
  contact: string;
  submission: Submission;
  alreadyEntered: Set<string>;
  include: Set<string>;
}): AcceptStep[] {
  const { siteId, period, contact, submission, alreadyEntered, include } = args;
  const entryDate = lastDayOfMonth(period);
  return submission.values.map((v): AcceptStep => {
    if (v.none) return { key: v.key, action: 'skip', reason: 'None this month, as reported.' };
    if (alreadyEntered.has(v.key) && !include.has(v.key)) {
      return { key: v.key, action: 'skip', reason: 'Already entered for this month.' };
    }
    const sep = v.key.indexOf(':');
    const prefix = v.key.slice(0, sep);
    const sourceType = v.key.slice(sep + 1);
    const notes = [`Site data request ${period}, from ${contact}.`, v.note].filter(Boolean).join(' ');
    const quality: EntryQuality = v.estimated
      ? { dataQuality: 'estimated', estimationMethod: v.note ?? 'Estimate by the site contact.' }
      : { dataQuality: 'measured' };
    const files = v.files ?? [];
    if (prefix === 'scope1' || prefix === 'scope2') {
      return {
        key: v.key,
        action: 'emission',
        files,
        input: {
          siteId, scope: prefix, sourceType,
          ...(prefix === 'scope1' ? { scope1Category: suggestScope1Category(sourceType) ?? undefined } : {}),
          quantity: v.quantity!, unit: v.unit!, entryDate, notes, ...quality,
        },
      };
    }
    if (prefix === 'water' || prefix === 'waste' || prefix === 'safety' || prefix === 'workforce' || prefix === 'training') {
      return {
        key: v.key,
        action: 'ehs',
        files,
        input: { siteId, metricType: prefix, sourceType, quantity: v.quantity!, unit: v.unit!, entryDate, notes, ...quality },
      };
    }
    return { key: v.key, action: 'skip', reason: 'This line cannot be entered.' };
  });
}

// ─── Status ─────────────────────────────────────────────────────────────────

export type RequestStatus = 'pending' | 'sent' | 'submitted' | 'accepted' | 'cancelled';

export const STATUS_LABELS: Record<RequestStatus, string> = {
  pending: 'Not sent',
  sent: 'Waiting',
  submitted: 'Ready to review',
  accepted: 'Accepted',
  cancelled: 'Cancelled',
};

/** Past the due date and still unanswered. */
export function isOverdue(r: { status: string; due_date: string | null }, today: string): boolean {
  return (r.status === 'sent' || r.status === 'pending') && !!r.due_date && r.due_date < today;
}

/** The link a contact opens. */
export function requestLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, '')}/site-request/${token}`;
}

/** The same token shape the supplier survey accepts. */
export function isWellFormedRequestToken(token: unknown): token is string {
  return typeof token === 'string' && /^[0-9a-f]{32,128}$/i.test(token);
}

// ─── Automatic reminders ────────────────────────────────────────────────────

/**
 * Where a request stands on its own reminder schedule (migration 060). The
 * rule is the supplier survey's, applied to the request's own two numbers,
 * so the page and the daily job agree.
 */
export function requestReminderState(
  r: {
    status: string; contactEmail: string; sentAt: string | null; lastRemindedAt: string | null;
    reminderCount: number; reminderIntervalDays: number | null; reminderMax: number;
  },
  now: Date,
): ReminderState {
  return reminderState(
    { reminder_interval_days: r.reminderIntervalDays, reminder_max: r.reminderMax, status: 'active' },
    {
      status: r.status === 'pending' ? 'pending' : r.status === 'sent' ? 'sent' : 'submitted',
      email: r.contactEmail,
      sent_at: r.sentAt,
      last_reminded_at: r.lastRemindedAt,
      reminder_count: r.reminderCount,
    },
    now,
  );
}

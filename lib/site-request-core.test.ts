import { describe, it, expect } from 'vitest';
import {
  REQUESTABLE_LINES, lineOption, linesFromHistory, parseLines, defaultPeriod, periodLabel, isPeriod,
  isEmailAddress, parseSubmission, planAcceptance, isOverdue, requestLink, isWellFormedRequestToken,
  requestFileFolder, MAX_FILES_PER_LINE,
  type RequestLine,
} from './site-request-core';
import { zeroIsAnAnswer } from './social-metrics-core';

const ELEC: RequestLine = { key: 'scope2:electricity', label: 'Electricity (Grid)', unit: 'kWh' };
const GAS: RequestLine = { key: 'scope1:natural_gas', label: 'Natural Gas', unit: 'therms' };
const WATER: RequestLine = { key: 'water:municipal_consumption', label: 'Water', unit: 'gallons' };

describe('what can be asked for', () => {
  it('covers Scope 1 fuels, Scope 2, water and waste, but not refrigerants', () => {
    expect(lineOption('scope2:electricity')?.group).toBe('Scope 2');
    expect(lineOption('scope1:natural_gas')?.units.map((u) => u.value)).toContain('therms');
    expect(lineOption('water:municipal_consumption')?.group).toBe('Water');
    expect(lineOption('waste:hazardous_treated')?.label).toMatch(/Hazardous/);
    expect(lineOption('scope1:refrigerants')).toBeNull();
    expect(lineOption('governance:board_seats')).toBeNull();
    expect(new Set(REQUESTABLE_LINES.map((l) => l.key)).size).toBe(REQUESTABLE_LINES.length);
  });

  it('builds the default lines from history, in the unit used last, in a fixed order', () => {
    const lines = linesFromHistory([
      { key: 'water:municipal_consumption', unit: 'gallons', entryDate: '2026-10-31' },
      { key: 'scope1:natural_gas', unit: 'therms', entryDate: '2026-09-30' },
      { key: 'scope1:natural_gas', unit: 'CCF', entryDate: '2026-10-31' },
      { key: 'scope2:electricity', unit: 'kWh', entryDate: '2026-10-31' },
      { key: 'scope1:refrigerants', unit: 'kg', entryDate: '2026-10-31' },
      { key: 'scope2:electricity', unit: 'furlongs', entryDate: '2026-11-30' },
    ]);
    expect(lines.map((l) => l.key)).toEqual(['scope2:electricity', 'scope1:natural_gas', 'water:municipal_consumption']);
    expect(lines[1].unit).toBe('CCF');
    // A unit the form does not offer falls back to the stream's first unit.
    expect(lines[0].unit).toBe(lineOption('scope2:electricity')!.units[0].value);
  });

  it('checks the lines an editor sends, taking labels from the list', () => {
    const ok = parseLines([{ key: 'scope2:electricity', unit: 'MWh', label: 'Injected' }, { key: 'scope2:electricity' }]);
    expect(ok.ok && ok.lines).toEqual([{ key: 'scope2:electricity', label: 'Electricity (Grid)', unit: 'MWh' }]);
    expect(parseLines([]).ok).toBe(false);
    expect(parseLines([{ key: 'scope1:refrigerants' }]).ok).toBe(false);
    expect(parseLines([{ key: 'scope2:electricity', unit: 'gallons' }]).ok).toBe(false);
  });
});

describe('periods and addresses', () => {
  it('asks for the month just finished', () => {
    expect(defaultPeriod('2026-12-14')).toBe('2026-11');
    expect(defaultPeriod('2027-01-03')).toBe('2026-12');
    expect(periodLabel('2026-11')).toBe('November 2026');
    expect(isPeriod('2026-11')).toBe(true);
    expect(isPeriod('2026-13')).toBe(false);
  });

  it('applies the database\'s email check', () => {
    expect(isEmailAddress('jo@plant.example')).toBe(true);
    expect(isEmailAddress('Jo Smith')).toBe(false);
    expect(isEmailAddress('jo@')).toBe(false);
  });
});

describe('what the contact sends', () => {
  it('accepts a figure or "none this month" for every line', () => {
    const r = parseSubmission([ELEC, GAS, WATER], {
      values: [
        { key: 'scope2:electricity', quantity: '41,200', unit: 'kWh' },
        { key: 'scope1:natural_gas', none: true, quantity: 'ignored' },
        { key: 'water:municipal_consumption', quantity: 1800, unit: 'gallons', estimated: true, note: 'Meter broken; average of last 3 bills.' },
      ],
      note: '  Thanks  ',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.values[0]).toMatchObject({ quantity: 41200, unit: 'kWh', none: false });
    expect(r.value.values[1]).toMatchObject({ none: true, quantity: null });
    expect(r.value.values[2]).toMatchObject({ estimated: true });
    expect(r.value.note).toBe('Thanks');
  });

  it('refuses blanks, zeros, foreign units and estimates without a basis, line by line', () => {
    const r = parseSubmission([ELEC, GAS, WATER], {
      values: [
        { key: 'scope2:electricity', quantity: '' },
        { key: 'scope1:natural_gas', quantity: 0, unit: 'therms' },
        { key: 'water:municipal_consumption', quantity: 5, unit: 'kWh' },
      ],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.lineErrors)).toEqual(['scope2:electricity', 'scope1:natural_gas', 'water:municipal_consumption']);
    const est = parseSubmission([ELEC], { values: [{ key: 'scope2:electricity', quantity: 5, unit: 'kWh', estimated: true }] });
    expect(!est.ok && est.lineErrors['scope2:electricity']).toMatch(/estimate/);
  });

  it('ignores answers to lines that were not asked', () => {
    const r = parseSubmission([ELEC], { values: [{ key: 'scope2:electricity', quantity: 1, unit: 'kWh' }, { key: 'scope1:diesel', quantity: 9 }] });
    expect(r.ok && r.value.values.map((v) => v.key)).toEqual(['scope2:electricity']);
  });
});

describe('accepting into entries', () => {
  const submission = {
    values: [
      { key: 'scope2:electricity', quantity: 41200, unit: 'kWh', none: false, estimated: false, note: null },
      { key: 'scope1:natural_gas', quantity: 820, unit: 'therms', none: false, estimated: true, note: 'Bill late; same as last November.' },
      { key: 'water:municipal_consumption', quantity: null, unit: null, none: true, estimated: false, note: null },
      { key: 'waste:non_hazardous_landfilled', quantity: 2.4, unit: 'metric_tons', none: false, estimated: false, note: 'Hauler ticket 7781' },
    ],
    note: null,
  };

  it('makes an entry per figure, dated the month\'s last day, saying where it came from', () => {
    const plan = planAcceptance({
      siteId: 's1', period: '2026-11', contact: 'Jo Smith', submission, alreadyEntered: new Set(), include: new Set(),
    });
    expect(plan.map((p) => p.action)).toEqual(['emission', 'emission', 'skip', 'ehs']);
    const [elec, gas, , waste] = plan;
    expect(elec.action === 'emission' && elec.input).toMatchObject({
      scope: 'scope2', sourceType: 'electricity', quantity: 41200, entryDate: '2026-11-30', dataQuality: 'measured',
    });
    expect(elec.action === 'emission' && elec.input.notes).toBe('Site data request 2026-11, from Jo Smith.');
    expect(gas.action === 'emission' && gas.input).toMatchObject({
      scope1Category: 'stationary_combustion', dataQuality: 'estimated', estimationMethod: 'Bill late; same as last November.',
    });
    expect(waste.action === 'ehs' && waste.input).toMatchObject({ metricType: 'waste', sourceType: 'non_hazardous_landfilled' });
    expect(waste.action === 'ehs' && waste.input.notes).toMatch(/Hauler ticket 7781$/);
  });

  it('leaves out a line already entered for the month unless the reviewer adds it', () => {
    const args = { siteId: 's1', period: '2026-11', contact: 'Jo', submission, alreadyEntered: new Set(['scope2:electricity']) };
    expect(planAcceptance({ ...args, include: new Set() })[0]).toMatchObject({ action: 'skip', reason: /Already entered/ });
    expect(planAcceptance({ ...args, include: new Set(['scope2:electricity']) })[0].action).toBe('emission');
  });
});

describe('status and links', () => {
  it('is overdue only while unanswered and past due', () => {
    expect(isOverdue({ status: 'sent', due_date: '2026-12-10' }, '2026-12-14')).toBe(true);
    expect(isOverdue({ status: 'submitted', due_date: '2026-12-10' }, '2026-12-14')).toBe(false);
    expect(isOverdue({ status: 'sent', due_date: null }, '2026-12-14')).toBe(false);
  });

  it('builds and recognises the link', () => {
    expect(requestLink('https://app.example/', 'ab12')).toBe('https://app.example/site-request/ab12');
    expect(isWellFormedRequestToken('a'.repeat(64))).toBe(true);
    expect(isWellFormedRequestToken('../etc')).toBe(false);
  });
});

describe('safety, workforce and training lines', () => {
  const HOURS: RequestLine = { key: 'safety:hours_worked', label: 'Hours worked', unit: 'hours' };
  const LTI: RequestLine = { key: 'safety:lost_time_incidents', label: 'Lost-time injuries', unit: 'count' };
  const HEAD: RequestLine = { key: 'workforce:headcount', label: 'Headcount', unit: 'count' };

  it('offers site-level social metrics in their own unit, and knows where zero is an answer', () => {
    expect(lineOption('safety:hours_worked')).toMatchObject({ group: 'Safety', zeroAllowed: false, wholeNumber: false });
    expect(lineOption('safety:lost_time_incidents')).toMatchObject({ zeroAllowed: true, wholeNumber: true });
    expect(lineOption('workforce:headcount')).toMatchObject({ group: 'Workforce', zeroAllowed: false, wholeNumber: true });
    expect(lineOption('training:training_hours')?.units).toEqual([{ value: 'hours', label: 'hours' }]);
    expect(zeroIsAnAnswer('safety', 'lost_time_incidents')).toBe(true);
  });

  it('takes zero injuries as a figure, and "none" on an injury line as zero', () => {
    const r = parseSubmission([HOURS, LTI], {
      values: [{ key: 'safety:hours_worked', quantity: 18400, unit: 'hours' }, { key: 'safety:lost_time_incidents', none: true }],
    });
    expect(r.ok && r.value.values[1]).toMatchObject({ quantity: 0, none: false, unit: 'count' });
    const zero = parseSubmission([LTI], { values: [{ key: 'safety:lost_time_incidents', quantity: '0', unit: 'count' }] });
    expect(zero.ok && zero.value.values[0].quantity).toBe(0);
  });

  it('refuses zero hours, fractional headcount and a blank injury count', () => {
    const r = parseSubmission([HOURS, HEAD, LTI], {
      values: [
        { key: 'safety:hours_worked', quantity: 0, unit: 'hours' },
        { key: 'workforce:headcount', quantity: 41.5, unit: 'count' },
        { key: 'safety:lost_time_incidents', quantity: '' },
      ],
    });
    expect(!r.ok && r.lineErrors).toMatchObject({
      'safety:hours_worked': /above zero/,
      'workforce:headcount': /whole number/,
      'safety:lost_time_incidents': /enter 0/,
    });
  });

  it('enters a zero injury count, and social figures as EHS entries', () => {
    const plan = planAcceptance({
      siteId: 's1', period: '2026-11', contact: 'Jo', alreadyEntered: new Set(), include: new Set(),
      submission: { note: null, values: [
        { key: 'safety:lost_time_incidents', quantity: 0, unit: 'count', none: false, estimated: false, note: null },
        { key: 'workforce:headcount', quantity: 212, unit: 'count', none: false, estimated: false, note: null },
      ] },
    });
    expect(plan[0]).toMatchObject({ action: 'ehs', input: { metricType: 'safety', sourceType: 'lost_time_incidents', quantity: 0 } });
    expect(plan[1]).toMatchObject({ action: 'ehs', input: { metricType: 'workforce', quantity: 212, entryDate: '2026-11-30' } });
  });
});

describe('attachments', () => {
  const folder = requestFileFolder('11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222');
  const file = (name: string) => ({ path: `${folder}/${name}`, name, contentType: 'application/pdf', size: 1200 });

  it('keeps documents uploaded to the request\'s own folder and carries them to the entry', () => {
    const r = parseSubmission([ELEC], { values: [{ key: 'scope2:electricity', quantity: 5, unit: 'kWh', files: [file('a-bill.pdf')] }] }, folder);
    expect(r.ok && r.value.values[0].files).toEqual([file('a-bill.pdf')]);
    if (!r.ok) return;
    const [step] = planAcceptance({ siteId: 's', period: '2026-11', contact: 'Jo', submission: r.value, alreadyEntered: new Set(), include: new Set() });
    expect(step.action === 'emission' && step.files).toEqual([file('a-bill.pdf')]);
  });

  it('refuses a path outside the folder, a climb out of it, or too many documents', () => {
    const bad = (files: unknown) => parseSubmission([ELEC], { values: [{ key: 'scope2:electricity', quantity: 5, unit: 'kWh', files }] }, folder);
    expect(bad([{ ...file('x.pdf'), path: 'other-org/site_data_request/x/x.pdf' }]).ok).toBe(false);
    expect(bad([{ ...file('x.pdf'), path: `${folder}/../../x.pdf` }]).ok).toBe(false);
    expect(bad([{ ...file('x.pdf'), path: `${folder}/sub/x.pdf` }]).ok).toBe(false);
    expect(bad(Array.from({ length: MAX_FILES_PER_LINE + 1 }, (_, i) => file(`${i}.pdf`))).ok).toBe(false);
    // Without a folder, nothing is accepted.
    expect(parseSubmission([ELEC], { values: [{ key: 'scope2:electricity', quantity: 5, unit: 'kWh', files: [file('a.pdf')] }] }).ok).toBe(false);
  });
});

describe('reminder schedule', () => {
  const base = {
    status: 'sent', contactEmail: 'jo@x.test', sentAt: '2026-12-01T12:00:00Z', lastRemindedAt: null,
    reminderCount: 0, reminderIntervalDays: 7 as number | null, reminderMax: 2,
  };
  it('follows the supplier survey rule: from the send, then from each reminder, up to the most', async () => {
    const { requestReminderState } = await import('./site-request-core');
    const s1 = requestReminderState(base, new Date('2026-12-05T00:00:00Z'));
    expect(s1).toMatchObject({ kind: 'scheduled', due: false, number: 1 });
    expect(requestReminderState(base, new Date('2026-12-09T00:00:00Z'))).toMatchObject({ kind: 'scheduled', due: true });
    expect(requestReminderState({ ...base, reminderCount: 2 }, new Date('2026-12-30T00:00:00Z'))).toMatchObject({ kind: 'finished' });
    expect(requestReminderState({ ...base, reminderIntervalDays: null }, new Date())).toEqual({ kind: 'off' });
    expect(requestReminderState({ ...base, status: 'submitted' }, new Date('2026-12-30T00:00:00Z')).kind).toBe('not_applicable');
    expect(requestReminderState({ ...base, status: 'pending', sentAt: null }, new Date('2026-12-30T00:00:00Z')).kind).toBe('not_applicable');
  });
});

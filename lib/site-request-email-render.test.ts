import { describe, it, expect } from 'vitest';
import { renderSiteRequestEmail } from './site-request-email-render';

const base = {
  kind: 'request' as const,
  appUrl: 'https://app.example/',
  token: 'a'.repeat(64),
  organizationName: 'Acme',
  siteName: 'Davidson <Plant>',
  period: '2026-11',
  contactName: 'Jo',
  lines: Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, label: `Line ${i}`, unit: 'kWh' })),
  dueDate: '2026-12-10',
  productName: 'BROC',
  logoUrl: null,
  now: new Date('2026-12-01T12:00:00Z'),
};

describe('site request email', () => {
  it('names the site, the month, what is asked and by when', () => {
    const m = renderSiteRequestEmail(base);
    expect(m.subject).toBe('Davidson <Plant>: figures for November 2026');
    expect(m.url).toBe(`https://app.example/site-request/${'a'.repeat(64)}`);
    expect(m.text).toContain('- Line 7');
    expect(m.text).toContain('- and 2 more');
    expect(m.text).toContain('Please send them by December 10, 2026.');
  });

  it('escapes what people typed', () => {
    const m = renderSiteRequestEmail(base);
    expect(m.html).not.toContain('<Plant>');
    expect(m.html).toContain('Davidson &lt;Plant&gt;');
  });

  it('says overdue once the due date has passed', () => {
    const m = renderSiteRequestEmail({ ...base, kind: 'reminder', now: new Date('2026-12-14T12:00:00Z') });
    expect(m.subject).toBe('Overdue: Davidson <Plant> figures for November 2026');
    expect(m.text).toContain('which were due on December 10, 2026');
    expect(m.text).not.toContain('Please send them by');
  });
});

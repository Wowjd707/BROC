/**
 * The monthly site data request email and its reminder. Pure; no I/O.
 *
 * Laid out like the supplier survey email (lib/survey-email-render.ts): tables,
 * inline styles, a system font stack, because plant contacts read it in
 * Outlook. Everything typed by a person is HTML-escaped.
 */
import { escapeHtml, formatDueDate } from './survey-email-render';
import { periodLabel, requestLink, type RequestLine } from './site-request-core';

export type SiteRequestEmailKind = 'request' | 'reminder';

export interface SiteRequestEmailInput {
  kind: SiteRequestEmailKind;
  appUrl: string;
  token: string;
  organizationName: string;
  siteName: string;
  period: string;
  contactName: string | null;
  lines: RequestLine[];
  dueDate: string | null;
  productName: string;
  logoUrl: string | null;
  now?: Date;
}

export interface RenderedSiteRequestEmail {
  subject: string;
  html: string;
  text: string;
  url: string;
}

/** Lines listed in the email before the rest are summarised. */
const LISTED = 8;

export function renderSiteRequestEmail(input: SiteRequestEmailInput): RenderedSiteRequestEmail {
  const now = input.now ?? new Date();
  const url = requestLink(input.appUrl, encodeURIComponent(input.token));
  const month = periodLabel(input.period);
  const due = input.dueDate ? formatDueDate(input.dueDate) : null;
  const overdue = !!input.dueDate && input.dueDate.slice(0, 10) < now.toISOString().slice(0, 10);
  const isReminder = input.kind === 'reminder';
  const org = input.organizationName.trim() || input.productName;

  const subject = isReminder
    ? `${overdue ? 'Overdue' : 'Reminder'}: ${input.siteName} figures for ${month}`
    : `${input.siteName}: figures for ${month}`;
  const greeting = input.contactName?.trim() ? `Hello ${input.contactName.trim()},` : 'Hello,';
  const lead = isReminder
    ? `We're still waiting for ${input.siteName}'s figures for ${month}${overdue && due ? `, which were due on ${due}` : ''}. It takes a few minutes with the bills to hand.`
    : `${org} is collecting ${month}'s figures for ${input.siteName}. The link below opens a short form in your browser, with no account or password. Enter each figure from the bill, or mark it as none this month.`;
  const dueLine = due && !overdue ? `Please send them by ${due}.` : null;
  const listed = input.lines.slice(0, LISTED).map((l) => l.label);
  const more = input.lines.length - listed.length;
  const button = 'Enter the figures';

  const e = escapeHtml;
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const logo = input.logoUrl
    ? `<img src="${e(input.logoUrl)}" width="79" height="28" alt="${e(input.productName)}" style="display:block;border:0;height:28px;width:79px;font-family:${font};font-size:22px;font-weight:700;color:#059669;">`
    : `<span style="font-family:${font};font-size:22px;font-weight:700;letter-spacing:1px;color:#059669;">${e(input.productName)}</span>`;
  const items = listed.map((l) => `<li style="margin:0 0 4px 0;">${e(l)}</li>`).join('')
    + (more > 0 ? `<li style="margin:0;color:#6b7280;">and ${more} more</li>` : '');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${e(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
          <tr><td style="padding:0 4px 20px 4px;">${logo}</td></tr>
          <tr>
            <td style="background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:36px 32px;font-family:${font};color:#111827;">
              <h1 style="margin:0 0 16px 0;font-size:20px;line-height:28px;font-weight:600;color:#111827;">${e(`${input.siteName} · ${month}`)}</h1>
              <p style="margin:0 0 12px 0;font-size:15px;line-height:24px;color:#374151;">${e(greeting)}</p>
              <p style="margin:0 0 12px 0;font-size:15px;line-height:24px;color:#374151;">${e(lead)}</p>
              <ul style="margin:0 0 ${dueLine ? '12' : '24'}px 0;padding-left:20px;font-size:14px;line-height:22px;color:#374151;">${items}</ul>
              ${dueLine ? `<p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#111827;font-weight:600;">${e(dueLine)}</p>` : ''}
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" bgcolor="#059669" style="border-radius:8px;">
                    <a href="${e(url)}" target="_blank" style="display:inline-block;padding:12px 24px;font-size:15px;line-height:20px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;background-color:#059669;">${e(button)}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px 0;font-size:13px;line-height:20px;color:#6b7280;">The button not working? Copy this link into your browser:</p>
              <p style="margin:0;font-size:13px;line-height:20px;word-break:break-all;"><a href="${e(url)}" style="color:#047857;text-decoration:underline;">${e(url)}</a></p>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 4px 0 4px;font-family:${font};font-size:12px;line-height:18px;color:#9ca3af;">
              You're receiving this because you're the data contact for ${e(input.siteName)}. The link is for this site and month only, so please don't forward it.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${input.siteName} · ${month}`,
    '',
    greeting,
    '',
    lead,
    '',
    ...listed.map((l) => `- ${l}`),
    ...(more > 0 ? [`- and ${more} more`] : []),
    ...(dueLine ? ['', dueLine] : []),
    '',
    `${button}: ${url}`,
    '',
    `You're receiving this because you're the data contact for ${input.siteName}. The link is for this site and month only, so please don't forward it.`,
  ].join('\n');

  return { subject, html, text, url };
}

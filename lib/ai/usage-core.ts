/**
 * The daily allowance of AI requests per organization (migration 062).
 *
 * AI_DAILY_LIMIT sets it. Unset means the default, which no person's working
 * day comes near; 0 (or "off") turns the cap off. Pure, for testing.
 */
export const DEFAULT_AI_DAILY_LIMIT = 500;

/** The allowance, or null for no cap. A value that is not a whole number falls back to the default. */
export function aiDailyLimit(raw: string | undefined): number | null {
  if (raw == null || raw.trim() === '') return DEFAULT_AI_DAILY_LIMIT;
  const v = raw.trim().toLowerCase();
  if (v === '0' || v === 'off' || v === 'none') return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_AI_DAILY_LIMIT;
}

export function aiLimitMessage(limit: number): string {
  return `This workspace has used its ${limit.toLocaleString('en-US')} AI requests for today. `
    + 'The allowance resets at midnight UTC; whoever runs this deployment can change it with AI_DAILY_LIMIT.';
}

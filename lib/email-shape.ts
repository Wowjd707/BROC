/**
 * The loose email check the database applies to site data contacts
 * (migration 059). It keeps an obvious slip ("jo@", a name typed in the email
 * box) out of a monthly send; it does not claim the address exists.
 */
export function isEmailAddress(s: unknown): s is string {
  return typeof s === 'string' && s.length <= 320 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
}

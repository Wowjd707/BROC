import 'server-only';
import type { createServerClient } from '../supabase/server';
import { aiDailyLimit, aiLimitMessage } from './usage-core';

type Db = Awaited<ReturnType<typeof createServerClient>>;

/**
 * Takes one request from the organization's daily AI allowance, with the
 * caller's own session (the database works out the organization). Returns
 * null if the request may go ahead, or the message to show if not.
 *
 * If the counter is missing (migration 062 not applied) the request goes
 * ahead and the server logs why: a missing migration should not switch AI
 * off. verify_install.sql reports the missing migration.
 */
export async function claimAiCall(supabase: Db): Promise<string | null> {
  const limit = aiDailyLimit(process.env.AI_DAILY_LIMIT);
  if (limit === null) return null;
  const { data, error } = await supabase.rpc('claim_ai_call', { daily_limit: limit });
  if (error) {
    console.warn('[ai] daily allowance not checked (apply migration 062):', error.message);
    return null;
  }
  return data === true ? null : aiLimitMessage(limit);
}

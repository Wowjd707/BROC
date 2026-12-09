import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, createServiceClient } from '@/lib/supabase/server';
import { isInvitableRole, normaliseInviteEmail } from '@/lib/invite-core';

/**
 * Invite a colleague into the caller's organization.
 *
 * Before the October 2026 release pass this route could not produce a working
 * account, for two independent reasons:
 *
 *  1. The profile row was created without an `id`, so it took a random UUID
 *     from the column default. Every RLS policy resolves the caller through
 *     `users.id = auth.uid()`, so the invitee's real auth id matched no
 *     profile and they saw an empty application. Worse, the orphan row held
 *     their email under a UNIQUE constraint, so they could not sign up either.
 *  2. The invite link pointed at `/invite/accept`, which did not exist.
 *
 * Now the profile is created with the id Supabase returns for the invited
 * user, and `/invite/accept` establishes the session and has them set a
 * password.
 */
export async function POST(request: NextRequest) {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // organization_id, NOT the active organization, and deliberately so. A
  // sandbox is a workspace rather than a tenant with members —
  // set_active_organization() refuses any target that is not the caller's own
  // home organization or their own sandbox — so inviting a colleague into one
  // would create a user belonging to a practice area. Membership outlives the
  // session; see lib/org-context.ts.
  const { data: inviter } = await supabase
    .from('users').select('organization_id, role, is_active').eq('id', user.id).single();
  if (!inviter || inviter.role !== 'admin' || !inviter.is_active) {
    return NextResponse.json({ error: 'Only admins can invite team members.' }, { status: 403 });
  }

  let body: { email?: unknown; role?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const email = normaliseInviteEmail(body.email);
  if (!email) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  if (!isInvitableRole(body.role)) {
    return NextResponse.json({ error: 'Role must be editor, viewer or auditor.' }, { status: 400 });
  }
  const role = body.role;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || request.nextUrl.origin;
  const service = createServiceClient();

  // Refuse an address that already has a profile, before asking Supabase to
  // send anything. For someone with a pending invitation from another
  // organization, Supabase hands back that existing, unconfirmed account and
  // re-sends their invitation; the profile insert below then failed, and the
  // clean-up deleted the account, wiping out the other organization's
  // invitation. Case-insensitive, because sign-up stores the address as typed.
  const { data: existing, error: lookupError } = await service
    .from('users').select('id').ilike('email', email.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(1);
  if (lookupError) {
    console.error('[invite] could not check for an existing account:', lookupError.message);
    return NextResponse.json({ error: 'The invitation could not be checked. Try again.' }, { status: 500 });
  }
  if (existing?.length) {
    return NextResponse.json({ error: 'Someone with that email already has an account on this deployment.' }, { status: 400 });
  }

  const { data: invited, error } = await service.auth.admin.inviteUserByEmail(email, {
    data: { organization_id: inviter.organization_id, role },
    redirectTo: `${appUrl.replace(/\/$/, '')}/invite/accept`,
  });

  if (error || !invited?.user) {
    // Supabase's message is usually specific and safe to show ("already
    // registered"). When its mailer fails, though (custom SMTP rejecting the
    // sender, an unverified sending domain), it returns a 500 with no usable
    // message and supabase-js surfaces the literal text "{}". Say what to
    // check instead, and log the detail for whoever reads the server logs.
    const raw = error?.message?.trim() ?? '';
    const unusable = raw === '' || raw === '{}' || (error?.status ?? 0) >= 500;
    if (unusable) console.error('[invite] Supabase could not send the invitation:', error?.status, raw);
    const message = unusable
      ? 'Supabase could not send the invitation email. Check Authentication → Emails → SMTP Settings in Supabase, and the Auth logs (or your email provider\'s logs) for the reason.'
      : raw || 'The invitation could not be sent.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const { error: profileError } = await service.from('users').insert({
    id: invited.user.id,
    email,
    organization_id: inviter.organization_id,
    role,
    is_active: true,
  });

  if (profileError) {
    // Without a profile the invite link leads to an empty, unusable account.
    // Take the auth user back out so the admin can simply try again, but only
    // one this request created: an account Supabase reports as older, or one
    // with a profile, belongs to someone else and is left alone.
    const { data: owned } = await service.from('users').select('id').eq('id', invited.user.id).maybeSingle();
    const createdAt = Date.parse(invited.user.created_at ?? '');
    const createdNow = Number.isFinite(createdAt) && Date.now() - createdAt < 5 * 60_000;
    if (!owned && createdNow) await service.auth.admin.deleteUser(invited.user.id);
    const message = profileError.code === '23505'
      ? 'Someone with that email already has an account on this deployment.'
      : 'The invitation could not be completed.';
    console.error('[invite] profile insert failed:', profileError.message);
    return NextResponse.json({ error: message }, { status: 400 });
  }

  return NextResponse.json({ success: true });
}

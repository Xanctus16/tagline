import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, json, sha256Hex } from './shared.ts';

const INVALID = 'This reset link has expired or was already used. Request a new one from the sign-in page.';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: { token?: unknown; password?: unknown } = {};
  try { body = await req.json(); } catch (_e) { return json({ error: INVALID }, 400); }

  const token = typeof body.token === 'string' ? body.token : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (password.length < 6 || password.length > 72) {
    return json({ error: 'Password must be between 6 and 72 characters.' }, 400);
  }
  if (token.length < 20 || token.length > 200) return json({ error: INVALID }, 400);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false } },
  );

  // At most 10 attempts per IP every 15 minutes, to stop guessing reset tokens.
  const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  const { data: allowed, error: rateErr } = await admin.rpc('rate_limit_hit', {
    p_key: `pwreset-try:ip:${ip}`, p_limit: 10, p_window_seconds: 900,
  });
  if (rateErr) console.error('rate limit check failed', rateErr.message);
  if (allowed === false) {
    return json({ error: 'Too many attempts. Wait a few minutes and try again.' }, 429);
  }

  const { data: row, error: findErr } = await admin.from('password_resets')
    .select('id, user_id')
    .eq('token_hash', await sha256Hex(token))
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  if (findErr) {
    console.error('token lookup failed', findErr.message);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
  if (!row) return json({ error: INVALID }, 400);

  const { error: updateErr } = await admin.auth.admin.updateUserById(row.user_id, { password });
  if (updateErr) {
    console.error('password update failed', updateErr.message);
    return json({ error: 'Could not update your password. Please request a new link.' }, 500);
  }

  // The link is single-use, and any other links for this account are now void
  await admin.from('password_resets')
    .update({ used_at: new Date().toISOString() })
    .eq('user_id', row.user_id)
    .is('used_at', null);

  return json({ ok: true });
});

import { createClient } from 'npm:@supabase/supabase-js@2';
import { CORS, json, sha256Hex, randomToken } from './shared.ts';

const SITE_URL = 'https://xanctus16.github.io/tagline';
const SENDER = { name: 'Tag Line', email: 'chrisanctusoberiko@gmail.com' };
const GENERIC = 'If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body: { email?: unknown } = {};
  try { body = await req.json(); } catch (_e) { /* fall through to the generic reply */ }
  const email = String(body?.email ?? '').trim().toLowerCase();

  // Same reply whether or not the account exists, so the form cannot be used to find accounts
  if (!email.includes('@') || email.length > 254) return json({ ok: true, message: GENERIC });

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    // At most 5 reset requests per email per hour. Over the limit, the same generic reply is sent and no email goes out.
    const { data: allowed, error: rateErr } = await admin.rpc('rate_limit_hit', {
      p_key: `pwreset:email:${email}`, p_limit: 5, p_window_seconds: 3600,
    });
    if (rateErr) console.error('rate limit check failed', rateErr.message);
    if (allowed === false) return json({ ok: true, message: GENERIC });

    const { data: userId, error: lookupErr } = await admin.rpc('user_id_by_email', { p_email: email });
    if (lookupErr) console.error('lookup failed', lookupErr.message);

    if (userId) {
      // Old unused links for this account stop working once a new one is requested
      await admin.from('password_resets')
        .update({ used_at: new Date().toISOString() })
        .eq('user_id', userId)
        .is('used_at', null);

      const token = randomToken();
      const { error: insertErr } = await admin.from('password_resets').insert({
        user_id: userId,
        token_hash: await sha256Hex(token),
        expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      });
      if (insertErr) throw new Error(insertErr.message);

      const link = `${SITE_URL}/reset-password.html?token=${token}`;
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': Deno.env.get('BREVO_API_KEY') ?? '',
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: SENDER,
          to: [{ email }],
          subject: 'Reset your Tag Line password',
          htmlContent: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#14213D">
            <p>Hi,</p>
            <p>We received a request to reset your Tag Line password. Tap the button below to choose a new one. The link expires in one hour.</p>
            <p><a href="${link}" style="display:inline-block;background:#FF6B5B;color:#14213D;padding:12px 18px;border-radius:999px;font-weight:700;text-decoration:none">Reset password</a></p>
            <p>If you didn't ask for this, you can ignore this email. Your password won't change.</p>
            <p style="color:#666;font-size:12px">Tag Line · Seamless Access</p>
          </div>`,
          textContent: `Reset your Tag Line password (link expires in one hour):\n${link}\n\nIf you didn't ask for this, ignore this email.`,
        }),
      });
      if (!res.ok) console.error('brevo send failed', res.status, await res.text());
    }
  } catch (err) {
    // Log only; the user still gets the generic reply
    console.error('reset request error', err instanceof Error ? err.message : err);
  }

  return json({ ok: true, message: GENERIC });
});

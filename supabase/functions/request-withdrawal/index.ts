import { createClient } from "npm:@supabase/supabase-js@2";

// An organizer asks to withdraw money. The 4-digit PIN is checked first. The amount is reserved in the
// database (which enforces the 90%/100% rule and the negative-balance block), then sent to the organizer's
// bank account with a Paystack transfer. The transfer result arrives by webhook (see paystack-webhook).

const CORS = {
  "Access-Control-Allow-Origin": "https://xanctus16.github.io",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const MAX_PIN_TRIES = 5;
const PIN_LOCK_MINUTES = 15;
const PBKDF2_ITER = 100000;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g) || [], (x) => parseInt(x, 16));
async function deriveHex(pin: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, key, 256);
  return toHex(new Uint8Array(bits));
}
// Stored format: pbkdf2$<iterations>$<saltHex>$<hashHex>
async function pinMatches(pin: string, stored: string) {
  const [scheme, iterText, saltHex, hashHex] = stored.split("$");
  if (scheme !== "pbkdf2" || !iterText || !saltHex || !hashHex) return false;
  const candidate = await deriveHex(pin, fromHex(saltHex), Number(iterText));
  if (candidate.length !== hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ hashHex.charCodeAt(i);
  return diff === 0;
}

const paystackHeaders = () => ({
  Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`,
  "Content-Type": "application/json",
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const userId = userData.user.id;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const amount = Math.floor(Number(body?.amount));
  const pin = String(body?.pin || "");
  if (!Number.isFinite(amount) || amount < 1) return json({ error: "Enter an amount above zero." }, 400);
  if (!/^\d{4}$/.test(pin)) return json({ error: "Enter your 4-digit PIN." }, 400);

  const { data: pay } = await admin
    .from("organizer_payouts")
    .select("pin_hash, pin_failed_attempts, pin_locked_until, recipient_code, account_name, account_number, bank_code")
    .eq("profile_id", userId)
    .maybeSingle();
  if (!pay) return json({ error: "Add your bank account first." }, 400);
  if (!pay.pin_hash) return json({ error: "Set your PIN in the bank details form first." }, 400);

  if (pay.pin_locked_until && new Date(pay.pin_locked_until).getTime() > Date.now()) {
    return json({ error: `Too many wrong PIN tries. Try again after ${PIN_LOCK_MINUTES} minutes.` }, 429);
  }
  if (!(await pinMatches(pin, pay.pin_hash))) {
    const tries = (pay.pin_failed_attempts || 0) + 1;
    const locked = tries >= MAX_PIN_TRIES;
    await admin.from("organizer_payouts").update({
      pin_failed_attempts: locked ? 0 : tries,
      pin_locked_until: locked ? new Date(Date.now() + PIN_LOCK_MINUTES * 60e3).toISOString() : null,
    }).eq("profile_id", userId);
    if (locked) return json({ error: `Too many wrong PIN tries. Try again after ${PIN_LOCK_MINUTES} minutes.` }, 429);
    return json({ error: `Wrong PIN. ${MAX_PIN_TRIES - tries} tries left.` }, 401);
  }
  if (pay.pin_failed_attempts) {
    await admin.from("organizer_payouts").update({ pin_failed_attempts: 0, pin_locked_until: null }).eq("profile_id", userId);
  }

  // Register the bank account with Paystack once, so transfers can be sent to it.
  let recipient = pay.recipient_code as string | null;
  if (!recipient) {
    const rc = await fetch(`${PAYSTACK}/transferrecipient`, {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify({
        type: "nuban",
        name: pay.account_name,
        account_number: pay.account_number,
        bank_code: pay.bank_code,
        currency: "NGN",
      }),
    });
    const rcJson = await rc.json().catch(() => ({}));
    recipient = rcJson?.data?.recipient_code ?? null;
    if (!rc.ok || !recipient) {
      console.error("paystack recipient failed", rc.status, JSON.stringify(rcJson));
      return json({ error: "Could not register your bank account for payouts. Try again." }, 502);
    }
    await admin.from("organizer_payouts").update({ recipient_code: recipient }).eq("profile_id", userId);
  }

  // Reserve the amount. This enforces the 90%/100% rule and the negative-balance block.
  const { data: requestId, error: resErr } = await admin.rpc("reserve_withdrawal", {
    p_profile: userId,
    p_amount: amount,
  });
  if (resErr || !requestId) {
    const msg = resErr?.message || "";
    const friendly = msg.includes("available balance") || msg.includes("negative") || msg.includes("at least")
      || msg.includes("bank account")
      ? msg.replace(/^.*?exception:\s*/i, "")
      : "Could not start the payout. Try again.";
    return json({ error: friendly.replace(/^ERROR:\s*/, "") }, 400);
  }

  const reference = `PO-${requestId}`;
  const tr = await fetch(`${PAYSTACK}/transfer`, {
    method: "POST",
    headers: paystackHeaders(),
    body: JSON.stringify({
      source: "balance",
      amount: amount * 100,
      recipient,
      reason: "Tag Line payout",
      reference,
    }),
  });
  const trJson = await tr.json().catch(() => ({}));
  if (!tr.ok || !trJson?.status) {
    console.error("paystack transfer failed", tr.status, JSON.stringify(trJson));
    await admin.from("payout_requests").update({
      status: "failed",
      transfer_reference: reference,
      failure_reason: String(trJson?.message || "Transfer was not accepted").slice(0, 300),
    }).eq("id", requestId);
    return json({ error: "Could not send the payout right now. Your balance is unchanged. Try again later." }, 502);
  }

  const transferStatus = String(trJson?.data?.status || "");
  await admin.from("payout_requests").update({
    transfer_reference: reference,
    transfer_code: trJson?.data?.transfer_code ?? null,
    ...(transferStatus === "success" ? { status: "paid", paid_at: new Date().toISOString() } : {}),
    ...(transferStatus === "otp" ? { failure_reason: "Paystack is asking for transfer approval. Check your Paystack dashboard." } : {}),
  }).eq("id", requestId);

  return json({ ok: true, request_id: requestId, status: transferStatus === "success" ? "paid" : "processing" });
});

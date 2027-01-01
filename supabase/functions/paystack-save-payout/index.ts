import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "https://xanctus16.github.io",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
// Upper-case, punctuation removed, single spaces. "LTD" and "LIMITED" count as the same word.
const strictName = (s: string) =>
  s.toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => (t === "LTD" ? "LIMITED" : t))
    .join(" ");

// Strict: the bank account name must be the same as the CAC (or personal) name, word for word,
// ignoring capitals, punctuation and spacing. Partial matches are not accepted.
function namesMatch(accountName: string, references: string[]) {
  const acc = strictName(accountName);
  if (!acc) return false;
  return references.some((ref) => {
    const r = strictName(ref);
    return r.length > 0 && r === acc;
  });
}

// The 4-digit PIN is stored as a salted PBKDF2 hash, never as plain text.
const PBKDF2_ITER = 100000;
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g) || [], (x) => parseInt(x, 16));
async function deriveHex(pin: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, key, 256);
  return toHex(new Uint8Array(bits));
}
async function hashPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${PBKDF2_ITER}$${toHex(salt)}$${await deriveHex(pin, salt, PBKDF2_ITER)}`;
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
  const bankCode = String(body?.bank_code || "").trim();
  const bankName = String(body?.bank_name || "").trim().slice(0, 120);
  const accountNumber = String(body?.account_number || "").trim();
  if (!/^\d{3,10}$/.test(bankCode) || !bankName) return json({ error: "Choose a bank." }, 400);
  if (!/^\d{10}$/.test(accountNumber)) return json({ error: "Account number must be 10 digits." }, 400);
  const pin = String(body?.pin || "");
  const pinConfirm = String(body?.pin_confirm || "");
  const checkOnly = body?.check_only === true;
  if (!checkOnly && !/^\d{4}$/.test(pin)) return json({ error: "Your PIN must be 4 digits." }, 400);
  if (!checkOnly && pin !== pinConfirm) return json({ error: "The PINs do not match." }, 400);

  const { data: profile } = await admin
    .from("profiles")
    .select("id, role, name, nickname, is_admin, organizer_status")
    .eq("id", userId)
    .maybeSingle();
  const approved = profile && ((profile.role === "organizer" && profile.organizer_status === "approved") || profile.is_admin === true);
  if (!approved) {
    return json({ error: "Only organizers can set up payouts." }, 403);
  }

  // Check the account name with Paystack before saving anything.
  const resolveRes = await fetch(
    `${PAYSTACK}/bank/resolve?account_number=${accountNumber}&bank_code=${bankCode}`,
    { headers: paystackHeaders() },
  );
  const resolved = await resolveRes.json().catch(() => ({}));
  const accountName = resolved?.data?.account_name;
  if (!resolveRes.ok || !resolved?.status || !accountName) {
    console.error("paystack resolve failed", resolveRes.status, JSON.stringify(resolved));
    return json({ error: "Could not verify that account. Check the bank and account number." }, 400);
  }

  // The bank account must be in the organizer's name or the approved organization (CAC) name.
  // Admins are exempt so testing still works.
  if (!profile.is_admin) {
    const { data: approvedApp } = await admin
      .from("organizer_applications")
      .select("org_name")
      .eq("user_id", userId)
      .eq("status", "approved")
      .maybeSingle();
    const references = [profile.name, profile.nickname, approvedApp?.org_name].filter(Boolean) as string[];
    if (!namesMatch(accountName, references)) {
      return json({ error: "The account name does not match your organizer or organization name." }, 400);
    }
  }

  // Check only: the name has been confirmed above, so return it without saving anything.
  if (checkOnly) return json({ ok: true, check_only: true, account_name: accountName });

  // One Paystack account now receives every payment, so no per-organizer subaccount is created.
  // Saving the bank details stores the PIN hash. A changed account number clears the transfer recipient,
  // so the next withdrawal registers the new account with Paystack.
  const { data: existing } = await admin
    .from("organizer_payouts")
    .select("bank_code, account_number")
    .eq("profile_id", userId)
    .maybeSingle();
  const accountChanged = !existing || existing.account_number !== accountNumber || existing.bank_code !== bankCode;

  const { error: saveErr } = await admin.from("organizer_payouts").upsert({
    profile_id: userId,
    bank_name: bankName,
    bank_code: bankCode,
    account_number: accountNumber,
    account_name: accountName,
    pin_hash: await hashPin(pin),
    pin_failed_attempts: 0,
    pin_locked_until: null,
    ...(accountChanged ? { recipient_code: null } : {}),
    updated_at: new Date().toISOString(),
  });
  if (saveErr) return json({ error: "Could not save payout details." }, 500);

  return json({ ok: true, account_name: accountName });
});

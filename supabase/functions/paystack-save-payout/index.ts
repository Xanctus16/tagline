import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
// Words of 2+ letters, upper-cased, punctuation removed.
const nameWords = (s: string) =>
  s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 1);

// The shorter name's words must all appear in the longer one, so "CHRISANCTUS OBERIKO" matches
// "Chrisanctus Oberiko Oghenefejiro" and "ABC LOGISTICS LTD" matches "ABC Logistics".
// A one-word name must match the account name exactly, so a common first name cannot match
// any account that happens to contain it.
function namesMatch(accountName: string, references: string[]) {
  const acc = nameWords(accountName);
  if (!acc.length) return false;
  return references.some((ref) => {
    const r = nameWords(ref);
    if (!r.length) return false;
    const [short, long] = acc.length <= r.length ? [acc, r] : [r, acc];
    if (short.length < 2) return short.length === long.length && short.every((t) => long.includes(t));
    return short.every((t) => long.includes(t));
  });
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

  const businessName = (profile.name || profile.nickname || "Tag Line Organizer").slice(0, 100);
  const { data: existing } = await admin
    .from("organizer_payouts")
    .select("subaccount_code")
    .eq("profile_id", userId)
    .maybeSingle();

  let subaccountCode = existing?.subaccount_code as string | undefined;
  if (subaccountCode) {
    const upd = await fetch(`${PAYSTACK}/subaccount/${subaccountCode}`, {
      method: "PUT",
      headers: paystackHeaders(),
      body: JSON.stringify({ business_name: businessName, settlement_bank: bankCode, account_number: accountNumber }),
    });
    if (!upd.ok) return json({ error: "Could not update your payout account. Try again." }, 502);
  } else {
    const subaccountBody = {
      business_name: businessName,
      settlement_bank: bankCode,
      account_number: accountNumber,
      percentage_charge: 0,
    };
    // Log the request shape without the full account number, to diagnose Paystack validation errors.
    console.log(
      "paystack subaccount request",
      JSON.stringify({
        business_name: businessName,
        business_name_length: businessName.length,
        settlement_bank: bankCode,
        account_number_last4: accountNumber.slice(-4),
        account_name: accountName,
      }),
    );
    const created = await fetch(`${PAYSTACK}/subaccount`, {
      method: "POST",
      headers: paystackHeaders(),
      body: JSON.stringify(subaccountBody),
    });
    const createdJson = await created.json().catch(() => ({}));
    subaccountCode = createdJson?.data?.subaccount_code;
    if (!created.ok || !subaccountCode) {
      console.error("paystack subaccount create failed", created.status, JSON.stringify(createdJson));
      return json({ error: "Could not set up your payout account. Try again." }, 502);
    }
  }

  const { error: saveErr } = await admin.from("organizer_payouts").upsert({
    profile_id: userId,
    bank_name: bankName,
    bank_code: bankCode,
    account_number: accountNumber,
    account_name: accountName,
    subaccount_code: subaccountCode,
    updated_at: new Date().toISOString(),
  });
  if (saveErr) return json({ error: "Could not save payout details." }, 500);

  return json({ ok: true, account_name: accountName });
});

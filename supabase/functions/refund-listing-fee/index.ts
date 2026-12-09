import { createClient } from "npm:@supabase/supabase-js@2";

// An admin rejects a free event, then refunds its NGN 5,000 listing fee in full.
// Refunds stay off until PAYSTACK_REFUNDS_ENABLED is "true", the same switch as buyer refunds.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);

  const { data: reviewerProfile } = await admin
    .from("profiles")
    .select("is_admin")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (reviewerProfile?.is_admin !== true) return json({ error: "Admins only." }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const eventId = String(body?.event_id || "").trim();
  if (!eventId) return json({ error: "Missing event." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, status, listing_fee_reference, listing_fee_refunded_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev) return json({ error: "Event not found." }, 404);
  if (!ev.listing_fee_reference) return json({ error: "No listing fee was paid for this event." }, 409);
  if (ev.status !== "rejected") return json({ error: "Only rejected events are refunded here." }, 409);
  if (ev.listing_fee_refunded_at) return json({ ok: true, already_refunded: true });

  if (Deno.env.get("PAYSTACK_REFUNDS_ENABLED") !== "true") {
    return json({ error: "Refunds are not switched on yet." }, 400);
  }

  const { data: pay } = await admin
    .from("event_listing_payments")
    .select("reference, amount_kobo, refund_status")
    .eq("reference", ev.listing_fee_reference)
    .maybeSingle();
  if (!pay) return json({ error: "Listing payment not found." }, 404);
  if (pay.refund_status === "processing") return json({ ok: true, already_requested: true });

  // No amount is sent, so Paystack refunds the whole listing fee.
  const res = await fetch("https://api.paystack.co/refund", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`, "Content-Type": "application/json" },
    body: JSON.stringify({ transaction: pay.reference }),
  });
  const pj = await res.json().catch(() => ({}));
  if (!res.ok || !pj?.status) {
    console.error("listing fee refund failed", res.status, JSON.stringify(pj));
    return json({ error: "Paystack did not accept the refund. Try again." }, 502);
  }

  const now = new Date().toISOString();
  await admin.from("event_listing_payments").update({
    refund_status: "processing",
    refund_reference: String(pj?.data?.id ?? pay.reference),
    refund_requested_at: now,
  }).eq("reference", pay.reference);
  await admin.from("events").update({ listing_fee_refunded_at: now }).eq("id", ev.id);
  return json({ ok: true, amount_kobo: pay.amount_kobo });
});

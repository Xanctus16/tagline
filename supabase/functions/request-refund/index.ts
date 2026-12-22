import { createClient } from "npm:@supabase/supabase-js@2";

// A buyer asks for 97% back on one pass, up to the refund cutoff. Tag Line keeps 3%.
// Cancelled events refund automatically (see admin-review-cancellation), so this is only for
// buyers who want out before the event. Refunds stay off until PAYSTACK_REFUNDS_ENABLED is "true".

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const DAY_MS = 24 * 3600 * 1000;
const REFUND_SHARE = 0.97; // buyers get back 97%; Tag Line keeps 3%

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

// Refunds stay off until a test refund has been checked. Set PAYSTACK_REFUNDS_ENABLED to "true" to turn them on.
const refundsOn = () => Deno.env.get("PAYSTACK_REFUNDS_ENABLED") === "true";

// Refunds are paid within 2 working days, so weekends are skipped.
function refundDueDate(from: Date): string {
  const d = new Date(from);
  let days = 2;
  while (days > 0) {
    d.setTime(d.getTime() + DAY_MS);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) days--;
  }
  return d.toISOString();
}

// Sends the 97% refund to Paystack for one payment.
async function sendRefund(payment: any): Promise<{ ok: boolean; reason?: string }> {
  if (!refundsOn()) return { ok: false, reason: "Refunds are not switched on yet." };
  const amount = Math.floor(Number(payment.amount_kobo) * REFUND_SHARE);
  const now = new Date();
  const res = await fetch("https://api.paystack.co/refund", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`, "Content-Type": "application/json" },
    body: JSON.stringify({ transaction: payment.reference, amount }),
  });
  const pj = await res.json().catch(() => ({}));
  if (!res.ok || !pj?.status) {
    console.error("paystack refund failed", res.status, JSON.stringify(pj));
    return { ok: false, reason: "Paystack did not accept the refund. Try again." };
  }
  await admin.from("payments").update({
    refund_status: "processing",
    refund_amount_kobo: amount,
    refund_requested_at: now.toISOString(),
    refund_reference: String(pj?.data?.id ?? payment.reference),
    refund_due_at: refundDueDate(now),
  }).eq("reference", payment.reference);
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const userId = userData.user.id;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const ticketId = String(body?.ticket_id || "").trim();
  if (!ticketId) return json({ error: "Missing pass." }, 400);

  const { data: ticket } = await admin
    .from("tickets")
    .select("id, event_id, user_id, status, price")
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket || ticket.user_id !== userId) return json({ error: "Pass not found." }, 404);
  if (ticket.status !== "valid") return json({ error: "This pass cannot be refunded." }, 400);
  if (!(Number(ticket.price) > 0)) return json({ error: "Free passes do not need a refund." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, status, starts_at, created_at")
    .eq("id", ticket.event_id)
    .maybeSingle();
  if (!ev) return json({ error: "Event not found." }, 404);
  if (ev.status === "cancelled") {
    return json({ error: "This event was cancelled. Your refund is sent automatically." }, 400);
  }

  // Cutoff: 3 days before the event, or 1 day before when the event was created at short notice.
  const starts = new Date(ev.starts_at).getTime();
  const created = new Date(ev.created_at).getTime();
  const shortNotice = created > starts - 3 * DAY_MS;
  const cutoff = starts - (shortNotice ? DAY_MS : 3 * DAY_MS);
  if (Date.now() >= cutoff) return json({ error: "The refund deadline for this event has passed." }, 400);

  // The pass id is made from the payment reference, so find the payment that bought it.
  const { data: pays } = await admin
    .from("payments")
    .select("*")
    .eq("event_id", ticket.event_id)
    .eq("user_id", userId)
    .eq("status", "paid");
  const pay = (pays || []).find((p) => `TKT-${String(p.reference).slice(3, 19).toUpperCase()}` === ticket.id);
  if (!pay) return json({ error: "We could not find the payment for this pass." }, 404);
  if (pay.refund_status === "processing") return json({ ok: true, already_requested: true });

  const result = await sendRefund(pay);
  if (!result.ok) return json({ error: result.reason }, 400);

  await admin.from("tickets").update({ status: "refunded" }).eq("id", ticket.id);
  return json({ ok: true, amount_kobo: Math.floor(Number(pay.amount_kobo) * REFUND_SHARE) });
});

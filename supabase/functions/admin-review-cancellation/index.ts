import { createClient } from "npm:@supabase/supabase-js@2";

// An admin verifies an organizer's cancellation request. Approving cancels the event, stops sales,
// and refunds every valid pass 97% automatically (Tag Line keeps 3%). Rejecting puts the event
// back to approved. "send_refunds" re-sends any refunds that were not sent yet on a cancelled event.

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

// Refunds every paid pass of a cancelled event that has not been refunded yet.
async function refundCancelledEvent(eventId: string) {
  const { data: pays } = await admin
    .from("payments")
    .select("*")
    .eq("event_id", eventId)
    .eq("status", "paid")
    .is("refund_status", null);
  let sent = 0;
  let failed = 0;
  let reason: string | undefined;
  for (const p of pays || []) {
    const ticketId = `TKT-${String(p.reference).slice(3, 19).toUpperCase()}`;
    const { data: ticket } = await admin.from("tickets").select("status").eq("id", ticketId).maybeSingle();
    if (!ticket || ticket.status !== "valid") continue; // already used or refunded
    const r = await sendRefund(p);
    if (r.ok) {
      sent++;
      await admin.from("tickets").update({ status: "refunded" }).eq("id", ticketId);
    } else {
      failed++;
      reason = r.reason;
    }
  }
  return { sent, failed, reason };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const reviewer = userData.user;

  const { data: reviewerProfile } = await admin
    .from("profiles")
    .select("is_admin")
    .eq("id", reviewer.id)
    .maybeSingle();
  if (reviewerProfile?.is_admin !== true) return json({ error: "Admins only." }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const eventId = String(body?.event_id || "").trim();
  const action = String(body?.action || "");
  if (!eventId) return json({ error: "Missing event." }, 400);
  if (["approve", "reject", "send_refunds"].indexOf(action) < 0) return json({ error: "Choose an action." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, status, cancel_requested_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev) return json({ error: "Event not found." }, 404);

  if (action === "send_refunds") {
    if (ev.status !== "cancelled") return json({ error: "Only cancelled events are refunded." }, 409);
    const refunds = await refundCancelledEvent(ev.id);
    return json({ ok: true, action, refunds });
  }

  if (!ev.cancel_requested_at) return json({ error: "No cancellation is waiting for review." }, 409);

  const now = new Date().toISOString();
  if (action === "approve") {
    const { error } = await admin.from("events").update({
      status: "cancelled", cancelled_at: now, cancelled_by: reviewer.id,
    }).eq("id", ev.id);
    if (error) return json({ error: "Could not cancel the event." }, 500);
    // Free passes carry no payment, so they are voided here. Scanners refuse cancelled passes.
    const { error: voidErr } = await admin.from("tickets").update({ status: "cancelled" })
      .eq("event_id", ev.id).eq("status", "valid").eq("price", 0);
    if (voidErr) console.error("could not void free passes", voidErr.message);
    // Buyers get their 97% back automatically once the cancellation is approved.
    const refunds = await refundCancelledEvent(ev.id);
    return json({ ok: true, action, refunds });
  }

  // The event was live before the request, so it goes back to approved.
  const { error } = await admin.from("events").update({
    status: "approved", cancel_requested_at: null, cancel_reason: null,
  }).eq("id", ev.id);
  if (error) return json({ error: "Could not save the decision." }, 500);
  return json({ ok: true, action });
});

import { createClient } from "npm:@supabase/supabase-js@2";

// An organizer asks to cancel one of their events. An admin must verify and approve it
// (see admin-review-cancellation). Nothing is refunded here.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Admin who is emailed whenever an organizer asks to cancel an event.
const ADMIN_EMAIL = "tagline0916@gmail.com";
const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };
const SITE_URL = "https://xanctus16.github.io/tagline";

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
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
  const eventId = String(body?.event_id || "").trim();
  const reason = String(body?.reason || "").trim().slice(0, 1000);
  if (!eventId) return json({ error: "Missing event." }, 400);
  if (reason.length < 5) return json({ error: "Write a short reason for cancelling." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, name, title, organizer, status, starts_at, created_at, organizer_id, submitted_by, cancel_requested_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev) return json({ error: "Event not found." }, 404);

  const ownerId = ev.organizer_id || ev.submitted_by;
  if (ownerId !== userId) return json({ error: "Only the organizer can request cancellation." }, 403);
  if (ev.status !== "approved") return json({ error: "Only live events can be cancelled." }, 400);
  if (ev.starts_at && new Date(ev.starts_at).getTime() < Date.now()) {
    return json({ error: "This event has already started." }, 400);
  }
  if (ev.cancel_requested_at) return json({ ok: true, already_requested: true });

  // Cancelling closes when refunds close: 3 days before the event, or 1 day for events listed at short notice.
  // Before that, cancelling is only allowed while nobody has paid for a pass, since paid buyers would need refunding.
  const DAY_MS = 24 * 3600 * 1000;
  const starts = new Date(ev.starts_at).getTime();
  const shortNotice = new Date(ev.created_at).getTime() > starts - 3 * DAY_MS;
  const cutoff = starts - (shortNotice ? DAY_MS : 3 * DAY_MS);
  if (Date.now() >= cutoff) {
    const { count } = await admin
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("event_id", ev.id)
      .gt("price", 0);
    if ((count ?? 0) > 0) {
      return json({ error: "Cancelling closes 3 days before the event (1 day for events listed at short notice). Paid passes are already sold." }, 400);
    }
  }

  const { error: updErr } = await admin
    .from("events")
    .update({ status: "pending", cancel_requested_at: new Date().toISOString(), cancel_reason: reason })
    .eq("id", ev.id);
  if (updErr) return json({ error: "Could not save the request. Try again." }, 500);

  // Tell the admin straight away. A failed email does not undo the request.
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (brevoKey) {
    const eventName = escapeHtml(String(ev.name || ev.title || "Untitled event"));
    const organizer = escapeHtml(String(ev.organizer || "Unknown organizer"));
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: SENDER,
          to: [{ email: ADMIN_EMAIL }],
          subject: `Cancellation requested: ${String(ev.name || ev.title || "event")}`,
          htmlContent: `
            <h2>Cancellation requested</h2>
            <p><strong>${eventName}</strong> by ${organizer} has been moved to Pending while you check the request.</p>
            <p><strong>Reason:</strong> ${escapeHtml(reason)}</p>
            <p>Approve the cancellation or keep the event live from the admin page: <a href="${SITE_URL}/admin.html">${SITE_URL}/admin.html</a></p>`,
        }),
      });
      if (!res.ok) console.error("cancellation email failed", res.status, await res.text());
    } catch (err) {
      console.error("cancellation email call failed", err);
    }
  }

  return json({ ok: true });
});

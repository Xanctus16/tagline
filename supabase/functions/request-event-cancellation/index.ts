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
    .select("id, status, starts_at, organizer_id, submitted_by, cancel_requested_at")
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

  const { error: updErr } = await admin
    .from("events")
    .update({ status: "pending", cancel_requested_at: new Date().toISOString(), cancel_reason: reason })
    .eq("id", ev.id);
  if (updErr) return json({ error: "Could not save the request. Try again." }, 500);

  return json({ ok: true });
});

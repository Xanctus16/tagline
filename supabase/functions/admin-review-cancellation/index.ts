import { createClient } from "npm:@supabase/supabase-js@2";

// An admin verifies an organizer's cancellation request. Approving cancels the event (no more
// sales, and buyers can request refunds). Rejecting clears the request and the event goes on.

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
  if (action !== "approve" && action !== "reject") return json({ error: "Choose approve or reject." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, status, cancel_requested_at")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev) return json({ error: "Event not found." }, 404);
  if (!ev.cancel_requested_at) return json({ error: "No cancellation is waiting for review." }, 409);

  const now = new Date().toISOString();
  if (action === "approve") {
    const { error } = await admin.from("events").update({
      status: "cancelled", cancelled_at: now, cancelled_by: reviewer.id,
    }).eq("id", ev.id);
    if (error) return json({ error: "Could not cancel the event." }, 500);
  } else {
    // The event was live before the request, so it goes back to approved.
    const { error } = await admin.from("events").update({
      status: "approved", cancel_requested_at: null, cancel_reason: null,
    }).eq("id", ev.id);
    if (error) return json({ error: "Could not save the decision." }, 500);
  }

  return json({ ok: true, action });
});

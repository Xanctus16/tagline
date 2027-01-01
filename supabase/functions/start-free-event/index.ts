import { createClient } from "npm:@supabase/supabase-js@2";

// An approved organizer submits a free event (every ticket type is free). Tag Line charges a
// listing fee first. The event is only created once Paystack confirms that payment
// (see paystack-webhook), so an unpaid listing never reaches the admin queue.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const SITE_URL = "https://xanctus16.github.io/tagline";
const LISTING_FEE_KOBO = 500000; // NGN 5,000, paid to Tag Line
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const user = userData.user;
  if (!user.email) return json({ error: "Your account has no email address." }, 400);

  const { data: profile } = await admin
    .from("profiles")
    .select("role, organizer_status, is_admin, nickname, name")
    .eq("id", user.id)
    .maybeSingle();
  const approved = profile?.is_admin === true || (profile?.role === "organizer" && profile?.organizer_status === "approved");
  if (!approved) return json({ error: "Only approved organizers can submit events." }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const name = text(body?.name, 120);
  const campus = text(body?.campus, 80);
  const venue = text(body?.venue, 160);
  const date = text(body?.date, 40);
  const category = text(body?.category, 60);
  const desc = text(body?.desc, 2000);
  const imageUrl = text(body?.image_url, 500);
  if (!name || !campus || !venue || !category || !date || Number.isNaN(Date.parse(date))) {
    return json({ error: "Fill in the event name, campus, venue, date and category." }, 400);
  }
  if (imageUrl && !imageUrl.startsWith("https://")) return json({ error: "Poster link is not valid." }, 400);

  // Every ticket type must be free. Paid events go through the normal submit path.
  const rawTiers = Array.isArray(body?.tiers) ? body.tiers : [];
  if (rawTiers.length < 1 || rawTiers.length > 10) return json({ error: "Add between 1 and 10 ticket types." }, 400);
  const tiers: { name: string; price: number; limit: number | null }[] = [];
  for (const t of rawTiers) {
    const tierName = text(t?.name, 60);
    if (!tierName) return json({ error: "Every ticket type needs a name." }, 400);
    if (Number(t?.price || 0) !== 0) return json({ error: "This event has paid tickets. Use the paid listing." }, 400);
    const limit = t?.limit == null ? null : Math.floor(Number(t.limit));
    if (limit !== null && (!Number.isFinite(limit) || limit < 1)) return json({ error: "Ticket limits must be at least 1." }, 400);
    tiers.push({ name: tierName, price: 0, limit });
  }

  const draft = {
    name, campus, venue, date, category, desc, image_url: imageUrl || null, tiers,
    organizer: text(profile?.nickname || profile?.name || "Host", 120),
    // E-voting is only for pageantry events. Kept in the draft so the event gets it once the listing fee is paid.
    voting_enabled: body?.voting_enabled === true && category === "Pageantry & Award Night",
  };
  const reference = `LST-${crypto.randomUUID().replace(/-/g, "")}`;
  const { error: insErr } = await admin.from("event_listing_payments").insert({
    reference,
    profile_id: user.id,
    draft,
    amount_kobo: LISTING_FEE_KOBO,
    status: "pending",
  });
  if (insErr) return json({ error: "Could not start the listing payment. Try again." }, 500);

  const res = await fetch(`${PAYSTACK}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: LISTING_FEE_KOBO,
      currency: "NGN",
      reference,
      callback_url: `${SITE_URL}/organizer_dashboard.html?listing=paid`,
      metadata: { kind: "listing_fee", reference, profile_id: user.id },
    }),
  });
  const pj = await res.json().catch(() => ({}));
  if (!res.ok || !pj?.status || !pj?.data?.authorization_url) {
    await admin.from("event_listing_payments").update({ status: "failed" }).eq("reference", reference);
    return json({ error: "Could not start the listing payment. Try again." }, 502);
  }

  return json({ authorization_url: pj.data.authorization_url, reference });
});

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const SITE_URL = "https://xanctus16.github.io/tagline";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const user = userData.user;
  if (!user.email) return json({ error: "Your account has no email address." }, 400);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const eventId = String(body?.event_id || "").trim();
  const tierName = String(body?.tier_name || "").trim();
  if (!eventId || !tierName) return json({ error: "Missing event or ticket type." }, 400);

  // Price comes from the database, never from the browser.
  const { data: ev } = await admin
    .from("events")
    .select("id, status, starts_at, tiers, ticket_price_ngn, submitted_by, organizer_id")
    .eq("id", eventId)
    .maybeSingle();
  if (!ev || ev.status !== "approved") {
    console.error("paystack initialize: event not available", JSON.stringify({ event_id: eventId, found: !!ev, status: ev?.status ?? null }));
    return json({ error: "This event is not available." }, 404);
  }
  if (ev.starts_at && new Date(ev.starts_at).getTime() + 24 * 3600 * 1000 < Date.now()) {
    return json({ error: "This event has ended." }, 400);
  }

  // Mirror the browser: no tier list means one "Regular Pass" at the event's base price.
  const tiers = Array.isArray(ev.tiers) && ev.tiers.length
    ? ev.tiers
    : [{ name: "Regular Pass", price: ev.ticket_price_ngn }];
  const tier = tiers.find((t: any) => String(t?.name || "").trim() === tierName);
  if (!tier) return json({ error: "Ticket type not found." }, 404);
  // Table tiers are paid by each named member for their own share, through a table link.
  // Ordinary tiers are paid in full, one pass per purchase.
  const tableId = body?.table_id ? String(body.table_id).trim() : "";
  // Full payment: the person who reserved the table pays the whole table in one payment.
  // Each named person still gets their own pass. Split payment is not open yet.
  const tableFull = body?.table_full === true;
  let naira = Math.round(Number(tier.price) || 0);
  let tableSeat: { table_id: string; seat_no: number } | null = null;
  if (tier.table_size && !tableId) {
    return json({ error: "Table tickets are paid by each named member through their table link." }, 400);
  }
  if (!tier.table_size && tableId) {
    return json({ error: "This ticket type is not a table." }, 400);
  }
  if (tableFull && !tableId) {
    return json({ error: "Choose a table to pay for." }, 400);
  }
  if (tableId) {
    const { data: table } = await admin
      .from("ticket_tables")
      .select("id, event_id, tier_name, status, expires_at, leader_id, total_kobo")
      .eq("id", tableId)
      .maybeSingle();
    if (
      !table || table.event_id !== eventId || table.tier_name !== tierName ||
      table.status !== "open" || new Date(table.expires_at).getTime() <= Date.now()
    ) {
      return json({ error: "This table booking is no longer available." }, 409);
    }
    if (tableFull) {
      if (table.leader_id !== user.id) {
        return json({ error: "Only the person who reserved this table can pay for the whole table." }, 403);
      }
      const { count: paidCount, error: paidErr } = await admin
        .from("ticket_table_members")
        .select("seat_no", { count: "exact", head: true })
        .eq("table_id", tableId)
        .not("paid_at", "is", null);
      if (paidErr) return json({ error: "Could not check the table. Try again." }, 500);
      if ((paidCount ?? 0) > 0) {
        return json({ error: "Someone at this table has already paid. The table can no longer be paid in full." }, 409);
      }
      naira = Math.round(Number(table.total_kobo) / 100);
    } else {
      const { data: seat } = await admin
        .from("ticket_table_members")
        .select("seat_no, share_kobo, paid_at")
        .eq("table_id", tableId)
        .eq("profile_id", user.id)
        .maybeSingle();
      if (!seat || seat.paid_at) return json({ error: "Your seat at this table is not available to pay." }, 409);
      naira = Math.round(Number(seat.share_kobo) / 100);
      tableSeat = { table_id: tableId, seat_no: seat.seat_no };
    }
  }
  // Early bird: the lower price applies while its date and pass count allow it.
  let earlyBird: { price: number; max_passes: number | null } | null = null;
  if (!tier.table_size && naira > 0) {
    const { data: eb } = await admin
      .from("event_early_bird")
      .select("tier_name, price, ends_at, max_passes")
      .eq("event_id", eventId)
      .maybeSingle();
    if (eb && eb.tier_name === tierName && eb.price < naira && (!eb.ends_at || new Date(eb.ends_at).getTime() > Date.now())) {
      let left = true;
      if (eb.max_passes !== null) {
        const { data: used, error: usedErr } = await admin.rpc("early_bird_used", { p_event_id: eventId });
        if (usedErr) return json({ error: "Could not check the price. Try again." }, 500);
        left = Number(used) < eb.max_passes;
      }
      if (left) {
        earlyBird = { price: eb.price, max_passes: eb.max_passes };
        naira = eb.price;
      }
    }
  }
  // The buyer was shown the early bird price but it has just ended: do not charge more without asking.
  if (body?.early_bird_price && !earlyBird) {
    return json({ error: "Early bird is sold out. Refresh to see the regular price." }, 409);
  }

  // Promo code: checked here, on the server price. Its use is reserved below, when the payment is recorded.
  const promoRaw = body?.promo_code ? String(body.promo_code).trim() : "";
  let promoId: string | null = null;
  let discountKobo = 0;
  if (promoRaw) {
    if (tableSeat || tableFull) return json({ error: "Promo codes do not apply to table seats yet." }, 400);
    if (earlyBird) return json({ error: "Promo codes can't be combined with the early bird price." }, 400);
    const { data: check, error: checkErr } = await admin.rpc("check_promo_code", {
      p_event_id: eventId, p_code: promoRaw, p_price_naira: naira,
    });
    if (checkErr) return json({ error: "Could not check the code. Try again." }, 500);
    if (!check?.valid) return json({ error: check?.reason || "This code is not valid." }, 400);
    const { data: promoRow } = await admin
      .from("promo_codes")
      .select("id")
      .eq("event_id", eventId)
      .eq("code", check.code)
      .maybeSingle();
    if (!promoRow) return json({ error: "This code is not valid for this event." }, 400);
    promoId = promoRow.id;
    discountKobo = Math.round(Number(check.discount) || 0) * 100;
    naira = Math.round(Number(check.final_price) || 0);
    if (naira <= 0) return json({ error: "This code makes the pass free. Free passes need no code." }, 400);
  }

  if (naira <= 0) return json({ free: true });

  const ownerId = ev.organizer_id || ev.submitted_by;
  const { data: payout } = await admin
    .from("organizer_payouts")
    .select("subaccount_code")
    .eq("profile_id", ownerId)
    .maybeSingle();
  if (!payout) return json({ error: "The organizer has not set up payouts yet." }, 400);

  // Ticket limits: sold tickets plus payments still in progress must stay under the tier's limit.
  const limit = tier.limit == null ? null : Number(tier.limit);
  // A full table payment uses seats already reserved when the table was booked, so the limit is not counted again.
  if (!tableFull && limit !== null && Number.isFinite(limit)) {
    const { count: soldCount } = await admin
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("tier_name", tierName);
    const { count: pendingCount } = await admin
      .from("payments")
      .select("reference", { count: "exact", head: true })
      .eq("event_id", eventId)
      .eq("tier_name", tierName)
      .eq("status", "pending");
    // Seats held for waitlisted people with a live offer, other than this buyer's own.
    const { data: held, error: heldErr } = await admin.rpc("held_seats", {
      p_event: eventId, p_tier: tierName, p_except: user.id,
    });
    if (heldErr) return json({ error: "Could not check tickets. Try again." }, 500);
    if ((soldCount ?? 0) + (pendingCount ?? 0) + Number(held ?? 0) >= limit) {
      return json({ error: "Sorry, this ticket type is sold out." }, 409);
    }
  }

  const reference = `TL-${crypto.randomUUID().replace(/-/g, "")}`;
  const { error: insErr } = await admin.from("payments").insert({
    reference,
    event_id: eventId,
    user_id: user.id,
    tier_name: tierName,
    amount_kobo: naira * 100,
    status: "pending",
    paystack_subaccount: payout.subaccount_code,
    table_id: tableSeat?.table_id ?? null,
    table_seat_no: tableSeat?.seat_no ?? null,
    promo_code_id: promoId,
    discount_kobo: discountKobo,
    ...(earlyBird ? { early_bird: true } : {}),
  });
  if (insErr) return json({ error: "Could not start payment. Try again." }, 500);

  // Reserve the promo use now, so two buyers can't both take the last use. A rejected checkout is marked failed.
  if (promoId) {
    const { data: reserved, error: resErr } = await admin.rpc("reserve_promo_use", { p_promo_id: promoId, p_reference: reference });
    if (resErr) {
      await admin.from("payments").update({ status: "failed" }).eq("reference", reference);
      return json({ error: "Could not check the code. Try again." }, 500);
    }
    if (!reserved) return json({ error: "This promo code has been used up." }, 409);
  }

  // Two buyers can go for the last early bird pass together. Count again with this one included.
  if (earlyBird && earlyBird.max_passes !== null) {
    const { data: used } = await admin.rpc("early_bird_used", { p_event_id: eventId });
    if (Number(used) > earlyBird.max_passes) {
      await admin.from("payments").update({ status: "failed" }).eq("reference", reference);
      return json({ error: "Early bird is sold out. Refresh to see the regular price." }, 409);
    }
  }

  const res = await fetch(`${PAYSTACK}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: naira * 100,
      // Tag Line keeps 3% of each ticket; the organizer's subaccount receives the rest.
      transaction_charge: Math.round(naira * 100 * 0.03),
      currency: "NGN",
      reference,
      subaccount: payout.subaccount_code,
      callback_url: `${SITE_URL}/ticket.html?paid=${reference}`,
      metadata: { event_id: eventId, tier_name: tierName, user_id: user.id },
    }),
  });
  const pj = await res.json().catch(() => ({}));
  if (!res.ok || !pj?.status || !pj?.data?.authorization_url) {
    await admin.from("payments").update({ status: "failed" }).eq("reference", reference);
    return json({ error: "Could not start payment. Try again." }, 502);
  }

  return json({ authorization_url: pj.data.authorization_url, reference });
});

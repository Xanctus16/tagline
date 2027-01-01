import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// A free event's listing fee. The event is created only after Paystack confirms the exact amount.
async function handleListingFee(data: any, reference: string): Promise<Response> {
  const { data: lp } = await admin.from("event_listing_payments").select("*").eq("reference", reference).maybeSingle();
  if (!lp) return new Response("Unknown reference", { status: 200 });
  if (lp.status === "paid") return new Response("Already processed", { status: 200 });

  if (data.status !== "success") {
    await admin.from("event_listing_payments").update({ status: "failed" }).eq("reference", reference);
    return new Response("Charge not successful", { status: 200 });
  }
  if (Number(data.amount) !== lp.amount_kobo) {
    await admin.from("event_listing_payments").update({ status: "needs_review" }).eq("reference", reference);
    console.error("listing fee amount mismatch", JSON.stringify({ reference, charged_kobo: data.amount, expected_kobo: lp.amount_kobo }));
    return new Response("Amount mismatch", { status: 200 });
  }

  const d = lp.draft || {};
  const { data: ev, error: evErr } = await admin.from("events").insert({
    name: d.name,
    campus: d.campus,
    venue: d.venue,
    date: d.date,
    category: d.category,
    price: 0,
    tiers: d.tiers,
    desc: d.desc,
    image_url: d.image_url,
    organizer: d.organizer,
    status: "pending",
    submitted_by: lp.profile_id,
    organizer_id: lp.profile_id,
    listing_fee_reference: reference,
    voting_enabled: d.voting_enabled === true,
  }).select("id").single();

  let eventId = ev?.id as string | undefined;
  if (evErr) {
    if (evErr.code !== "23505") return new Response("Event error", { status: 500 }); // Paystack retries
    // A retry after the event was already created: reuse it.
    const { data: existing } = await admin.from("events").select("id").eq("listing_fee_reference", reference).maybeSingle();
    eventId = existing?.id;
  }

  await admin
    .from("event_listing_payments")
    .update({ status: "paid", paid_at: new Date().toISOString(), event_id: eventId ?? null })
    .eq("reference", reference);
  return new Response("OK", { status: 200 });
}

// A paid vote. The vote is added once, and only if the amount matches what we stored.
async function handleVotePayment(data: any, reference: string): Promise<Response> {
  const { data: vp } = await admin.from("vote_payments").select("*").eq("reference", reference).maybeSingle();
  if (!vp) return new Response("Unknown reference", { status: 200 });
  if (vp.status === "paid") return new Response("Already processed", { status: 200 });

  if (data.status !== "success") {
    await admin.from("vote_payments").update({ status: "failed" }).eq("reference", reference);
    return new Response("Charge not successful", { status: 200 });
  }
  if (Number(data.amount) !== vp.amount_kobo) {
    await admin.from("vote_payments").update({ status: "needs_review" }).eq("reference", reference);
    console.error("vote amount mismatch", JSON.stringify({ reference, charged_kobo: data.amount, expected_kobo: vp.amount_kobo }));
    return new Response("Amount mismatch", { status: 200 });
  }

  // Claim the payment first, so a retried webhook cannot add the votes twice.
  const { data: claimed } = await admin
    .from("vote_payments")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("reference", reference)
    .eq("status", "pending")
    .select("reference");
  if (!claimed || claimed.length === 0) return new Response("Already processed", { status: 200 });

  const { error: vErr } = await admin.from("votes").insert({
    contestant_id: vp.contestant_id,
    award_id: vp.award_id,
    event_id: vp.event_id,
    voter_id: vp.voter_id,
    votes_count: vp.votes_count,
    amount_ngn: vp.amount_kobo / 100,
    status: "paid",
  });
  if (vErr) {
    await admin.from("vote_payments").update({ status: "needs_review" }).eq("reference", reference);
    console.error("vote insert failed", JSON.stringify({ reference, error: vErr.message }));
    return new Response("Vote error", { status: 500 });
  }
  return new Response("OK", { status: 200 });
}

// The buyer paid for every seat at once. All seat passes are issued to the buyer's account, each with
// an id derived from the reference and the seat, so a retried webhook cannot create a second pass.
// Named people do not get passes here. The buyer splits passes to friends afterwards (with a password
// check and each friend's acceptance), so nobody is issued a pass they did not accept.
async function handleTableFullPayment(pay: any, reference: string): Promise<Response> {
  const { data: table } = await admin
    .from("ticket_tables")
    .select("id, event_id, seats, status")
    .eq("id", pay.table_id)
    .maybeSingle();
  if (!table) {
    await admin.from("payments").update({ status: "needs_review" }).eq("reference", reference);
    console.error("table full payment: table missing", JSON.stringify({ reference, table_id: pay.table_id }));
    return new Response("Table not found", { status: 200 });
  }

  const { data: members, error: mErr } = await admin
    .from("ticket_table_members")
    .select("seat_no, profile_id, display_name, share_kobo, paid_at")
    .eq("table_id", pay.table_id)
    .order("seat_no");
  if (mErr || !members) return new Response("Table error", { status: 500 });

  const { data: buyer } = await admin.from("profiles").select("name, nickname").eq("id", pay.user_id).maybeSingle();
  const buyerName = String(buyer?.name || buyer?.nickname || "Attendee").trim().slice(0, 120) || "Attendee";

  const refSlice = reference.slice(3, 19).toUpperCase();
  const issued: string[] = [];
  for (const m of members.filter((x: any) => !x.paid_at)) {
    const ticketId = `TKT-${refSlice}-${m.seat_no}`;
    const { error: tErr } = await admin.from("tickets").insert({
      id: ticketId,
      event_id: pay.event_id,
      user_id: pay.user_id,
      user_name: buyerName,
      tier_name: pay.tier_name,
      price: m.share_kobo / 100,
      status: "valid",
      table_id: pay.table_id,
      seat_no: m.seat_no,
      table_seats: table.seats,
      pass_label: "buyer",
    });
    if (tErr && tErr.code !== "23505") {
      console.error("table full payment: ticket insert failed", JSON.stringify({ reference, seat: m.seat_no, error: tErr.message }));
      return new Response("Ticket error", { status: 500 });
    }
    const { error: seatErr } = await admin
      .from("ticket_table_members")
      .update({ paid_at: new Date().toISOString(), ticket_id: ticketId })
      .eq("table_id", pay.table_id)
      .eq("seat_no", m.seat_no)
      .is("paid_at", null);
    if (seatErr) console.error("table seat update failed", JSON.stringify({ reference, seat: m.seat_no, error: seatErr.message }));
    issued.push(ticketId);
  }

  // Passes are issued, so the payment and the table are now complete.
  await admin.from("payments").update({ status: "paid", paid_at: new Date().toISOString() }).eq("reference", reference);
  await admin.from("ticket_tables").update({ status: "complete" }).eq("id", pay.table_id);

  // Email each pass and tell each named person in the bell. Failures here must not fail the payment.
  const { data: evName } = await admin.from("events").select("name").eq("id", pay.event_id).maybeSingle();
  for (const ticketId of issued) {
    try {
      await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-ticket-email`, {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ticket_id: ticketId }),
      });
    } catch (err) {
      console.error("ticket email call failed", err);
    }
  }
  try {
    const { error: nErr } = await admin.from("notifications").insert({
      profile_id: pay.user_id,
      kind: "ticket_bought",
      title: "Table passes bought",
      body: `${(evName?.name || "Your event").slice(0, 120)} · ${pay.tier_name || "Pass"} · ${issued.length} passes`.slice(0, 300),
      link: "ticket.html",
    });
    if (nErr) console.error("ticket notification failed", JSON.stringify({ reference, error: nErr.message }));
  } catch (err) {
    console.error("ticket notification failed", err);
  }
  return new Response("OK", { status: 200 });
}

// A payout transfer result from Paystack. "success" marks the request paid. A failed or reversed transfer
// marks it failed, which puts the amount back in the organizer's available balance.
async function handleTransferEvent(event: string, data: any): Promise<Response> {
  const reference = String(data?.reference || "");
  if (!reference.startsWith("PO-")) return new Response("Ignored", { status: 200 });
  const requestId = reference.slice(3);
  const { data: req } = await admin.from("payout_requests").select("id, status").eq("id", requestId).maybeSingle();
  if (!req) return new Response("Unknown transfer", { status: 200 });
  if (req.status === "paid" || req.status === "failed") return new Response("Already processed", { status: 200 });

  if (event === "transfer.success") {
    await admin.from("payout_requests").update({
      status: "paid",
      paid_at: new Date().toISOString(),
      transfer_code: data?.transfer_code ?? null,
      failure_reason: null,
    }).eq("id", requestId);
    return new Response("OK", { status: 200 });
  }
  if (event === "transfer.failed" || event === "transfer.reversed") {
    await admin.from("payout_requests").update({
      status: "failed",
      transfer_code: data?.transfer_code ?? null,
      failure_reason: String(data?.reason || data?.gateway_response || event).slice(0, 300),
    }).eq("id", requestId);
    return new Response("OK", { status: 200 });
  }
  return new Response("Ignored", { status: 200 });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  // Paystack signs the raw body with HMAC SHA-512 using the secret key.
  const raw = await req.text();
  const signature = req.headers.get("x-paystack-signature") || "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("PAYSTACK_SECRET_KEY")!),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  if (expected !== signature) return new Response("Invalid signature", { status: 401 });

  let evt: any;
  try { evt = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }
  if (typeof evt?.event === "string" && evt.event.startsWith("transfer.")) {
    return await handleTransferEvent(evt.event, evt.data || {});
  }
  if (evt?.event !== "charge.success") return new Response("Ignored", { status: 200 });

  const data = evt.data || {};
  const reference = String(data.reference || "");
  if (reference.startsWith("LST-")) return await handleListingFee(data, reference);
  if (reference.startsWith("VT-")) return await handleVotePayment(data, reference);
  const { data: pay } = await admin.from("payments").select("*").eq("reference", reference).maybeSingle();
  if (!pay) return new Response("Unknown reference", { status: 200 });
  if (pay.status === "paid") return new Response("Already processed", { status: 200 });

  // The charge must be successful, and the amount must match what we stored.
  if (data.status !== "success") {
    await admin.from("payments").update({ status: "failed" }).eq("reference", reference);
    return new Response("Charge not successful", { status: 200 });
  }
  // The buyer has been charged, so a mismatch is not marked failed. It is kept for manual review
  // (refund or ticket) and logged with both amounts.
  if (Number(data.amount) !== pay.amount_kobo) {
    await admin.from("payments").update({ status: "needs_review" }).eq("reference", reference);
    console.error("payment amount mismatch", JSON.stringify({ reference, charged_kobo: data.amount, expected_kobo: pay.amount_kobo }));
    return new Response("Amount mismatch", { status: 200 });
  }

  // A full table payment: one charge covers every seat, and the buyer holds every seat's pass until they split.
  if (pay.table_id && !pay.table_seat_no) {
    return await handleTableFullPayment(pay, reference);
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("name, nickname")
    .eq("id", pay.user_id)
    .maybeSingle();
  const userName = (profile?.name || profile?.nickname || "Attendee").slice(0, 120);

  // Ticket id is derived from the reference, so a retried webhook cannot create a second ticket.
  const ticketId = `TKT-${reference.slice(3, 19).toUpperCase()}`;
  let tableSeats: number | null = null;
  if (pay.table_id) {
    const { data: tb } = await admin.from("ticket_tables").select("seats").eq("id", pay.table_id).maybeSingle();
    tableSeats = tb?.seats ?? null;
  }
  const { error: tErr } = await admin.from("tickets").insert({
    id: ticketId,
    event_id: pay.event_id,
    user_id: pay.user_id,
    user_name: userName,
    tier_name: pay.tier_name,
    price: pay.amount_kobo / 100,
    status: "valid",
    table_id: pay.table_id ?? null,
    seat_no: pay.table_seat_no ?? null,
    table_seats: tableSeats,
  });
  if (tErr && tErr.code !== "23505") {
    return new Response("Ticket error", { status: 500 });
  }

  // A table seat is now paid. The seat stops being held and records its pass.
  if (pay.table_id && pay.table_seat_no) {
    const { error: mErr } = await admin
      .from("ticket_table_members")
      .update({ paid_at: new Date().toISOString(), ticket_id: ticketId })
      .eq("table_id", pay.table_id)
      .eq("seat_no", pay.table_seat_no)
      .is("paid_at", null);
    if (mErr) console.error("table seat update failed", JSON.stringify({ reference, error: mErr.message }));
  }

  await admin
    .from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("reference", reference);

  // Count the promo code once, now that the money has been confirmed. This runs only on the first success.
  if (pay.promo_code_id) {
    const { error: rErr } = await admin.rpc("redeem_promo_code", { p_promo_id: pay.promo_code_id });
    if (rErr) console.error("promo redeem failed", JSON.stringify({ reference, error: rErr.message }));
  }

  // Email the pass with its QR code. A failure here must not fail the payment.
  try {
    await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-ticket-email`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ticket_id: ticketId }),
    });
  } catch (err) {
    console.error("ticket email call failed", err);
  }

  // Tell the buyer in the bell. A failure here must not fail the payment.
  try {
    const { data: evName } = await admin.from("events").select("name").eq("id", pay.event_id).maybeSingle();
    const tierLabel = pay.tier_name || "Pass";
    const { error: nErr } = await admin.from("notifications").insert({
      profile_id: pay.user_id,
      kind: "ticket_bought",
      title: "Ticket bought",
      body: `${(evName?.name || "Your event").slice(0, 120)} · ${tierLabel}`.slice(0, 300),
      link: "ticket.html",
    });
    if (nErr) console.error("ticket notification failed", JSON.stringify({ reference, error: nErr.message }));
  } catch (err) {
    console.error("ticket notification failed", err);
  }

  return new Response("OK", { status: 200 });
});

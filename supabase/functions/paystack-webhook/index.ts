import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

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
  if (evt?.event !== "charge.success") return new Response("Ignored", { status: 200 });

  const data = evt.data || {};
  const reference = String(data.reference || "");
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

  const { data: profile } = await admin
    .from("profiles")
    .select("name, nickname")
    .eq("id", pay.user_id)
    .maybeSingle();
  const userName = (profile?.name || profile?.nickname || "Attendee").slice(0, 120);

  // Ticket id is derived from the reference, so a retried webhook cannot create a second ticket.
  const ticketId = `TKT-${reference.slice(3, 19).toUpperCase()}`;
  const { error: tErr } = await admin.from("tickets").insert({
    id: ticketId,
    event_id: pay.event_id,
    user_id: pay.user_id,
    user_name: userName,
    tier_name: pay.tier_name,
    price: pay.amount_kobo / 100,
    status: "valid",
  });
  if (tErr && tErr.code !== "23505") {
    return new Response("Ticket error", { status: 500 });
  }

  await admin
    .from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("reference", reference);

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

  return new Response("OK", { status: 200 });
});

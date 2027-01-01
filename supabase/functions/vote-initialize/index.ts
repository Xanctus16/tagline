import { createClient } from "npm:@supabase/supabase-js@2";

// Starts a paid vote: the voter picks a contestant and a number of votes. The price comes from the
// award in the database, never from the browser. Votes are counted only after Paystack confirms the
// payment (see paystack-webhook).

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const PAYSTACK = "https://api.paystack.co";
const SITE_URL = "https://xanctus16.github.io/tagline";
const MAX_VOTES = 100;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in to vote." }, 401);
  const user = userData.user;
  if (!user.email) return json({ error: "Your account has no email address." }, 400);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const contestantId = String(body?.contestant_id || "").trim();
  const votesCount = Number(body?.votes_count);
  if (!contestantId) return json({ error: "Choose a contestant." }, 400);
  if (!Number.isInteger(votesCount) || votesCount < 1 || votesCount > MAX_VOTES) {
    return json({ error: `Choose between 1 and ${MAX_VOTES} votes.` }, 400);
  }

  const { data: ct } = await admin.from("contestants").select("id, award_id, event_id").eq("id", contestantId).maybeSingle();
  if (!ct) return json({ error: "This contestant could not be found." }, 404);

  const { data: aw } = await admin.from("awards").select("id, price_ngn").eq("id", ct.award_id).maybeSingle();
  if (!aw) return json({ error: "This award could not be found." }, 404);
  if (aw.price_ngn == null) return json({ error: "This award is free. Use the free vote instead." }, 400);

  const { data: ev } = await admin
    .from("events")
    .select("id, status, category, voting_enabled, voting_starts_at, voting_ends_at, organizer_id, submitted_by")
    .eq("id", ct.event_id)
    .maybeSingle();
  if (!ev || ev.status !== "approved" || !ev.voting_enabled || ev.category !== "Pageantry & Award Night") {
    return json({ error: "Voting is not open for this event." }, 400);
  }
  const now = Date.now();
  if (ev.voting_starts_at && now < new Date(ev.voting_starts_at).getTime()) return json({ error: "Voting has not started yet." }, 400);
  if (ev.voting_ends_at && now > new Date(ev.voting_ends_at).getTime()) return json({ error: "Voting has ended." }, 400);

  const ownerId = ev.organizer_id || ev.submitted_by;
  const { data: payout } = await admin
    .from("organizer_payouts")
    .select("subaccount_code")
    .eq("profile_id", ownerId)
    .maybeSingle();
  if (!payout) return json({ error: "Voting payments are not set up for this event yet." }, 400);

  const amountKobo = Number(aw.price_ngn) * votesCount * 100;
  const reference = `VT-${crypto.randomUUID().replace(/-/g, "")}`;
  const { error: insErr } = await admin.from("vote_payments").insert({
    reference,
    event_id: ct.event_id,
    award_id: ct.award_id,
    contestant_id: ct.id,
    voter_id: user.id,
    votes_count: votesCount,
    amount_kobo: amountKobo,
  });
  if (insErr) return json({ error: "Could not start payment. Try again." }, 500);

  const res = await fetch(`${PAYSTACK}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("PAYSTACK_SECRET_KEY")!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: amountKobo,
      // Same 3% platform share as tickets. The organizer's subaccount receives the rest.
      transaction_charge: Math.round(amountKobo * 0.03),
      currency: "NGN",
      reference,
      subaccount: payout.subaccount_code,
      callback_url: `${SITE_URL}/voting.html?event=${encodeURIComponent(ct.event_id)}&paid=${reference}`,
      metadata: { kind: "vote", event_id: ct.event_id, contestant_id: ct.id, votes_count: votesCount },
    }),
  });
  const pj = await res.json().catch(() => ({}));
  if (!res.ok || !pj?.status || !pj?.data?.authorization_url) {
    await admin.from("vote_payments").update({ status: "failed" }).eq("reference", reference);
    return json({ error: "Could not start payment. Try again." }, 502);
  }

  return json({ authorization_url: pj.data.authorization_url, reference });
});

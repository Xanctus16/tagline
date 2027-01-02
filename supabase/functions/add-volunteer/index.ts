import { createClient } from "npm:@supabase/supabase-js@2";

// Approves a volunteer to scan one of the organizer's events. The organizer types their 4-digit PIN
// (the same PIN that confirms withdrawals). It is checked here on the server against the stored hash.
// Wrong tries count toward the same lock as withdrawals.
const CORS = {
  "Access-Control-Allow-Origin": "https://xanctus16.github.io",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

const MAX_PIN_TRIES = 5;
const PIN_LOCK_MINUTES = 15;
const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (h: string) => Uint8Array.from(h.match(/.{2}/g) || [], (x) => parseInt(x, 16));
async function deriveHex(pin: string, salt: Uint8Array, iter: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: iter, hash: "SHA-256" }, key, 256);
  return toHex(new Uint8Array(bits));
}
// Stored format: pbkdf2$<iterations>$<saltHex>$<hashHex>
async function pinMatches(pin: string, stored: string) {
  const [scheme, iterText, saltHex, hashHex] = stored.split("$");
  if (scheme !== "pbkdf2" || !iterText || !saltHex || !hashHex) return false;
  const candidate = await deriveHex(pin, fromHex(saltHex), Number(iterText));
  if (candidate.length !== hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) diff |= candidate.charCodeAt(i) ^ hashHex.charCodeAt(i);
  return diff === 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const organizer = userData.user;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const eventId = String(body?.event_id || "").trim();
  const who = String(body?.volunteer || "").trim().slice(0, 254);
  const pin = String(body?.organizer_pin || "");
  if (!UUID.test(eventId)) return json({ error: "Choose an event first." }, 400);
  if (!who) return json({ error: "Enter the volunteer's username or email." }, 400);
  if (!/^\d{4}$/.test(pin)) return json({ error: "Enter your 4-digit PIN to approve." }, 400);

  // Only the event's own organizer can add volunteers.
  const { data: ev } = await admin
    .from("events")
    .select("id")
    .eq("id", eventId)
    .or(`submitted_by.eq.${organizer.id},organizer_id.eq.${organizer.id}`)
    .maybeSingle();
  if (!ev) return json({ error: "You can only add volunteers to your own events." }, 403);

  // At most 5 password tries per organizer and event in 15 minutes.
  const { data: allowed, error: rateErr } = await admin.rpc("rate_limit_hit", {
    p_key: `volunteer-pin:${organizer.id}:${eventId}`, p_limit: 5, p_window_seconds: 900,
  });
  if (rateErr) return json({ error: "Could not check your PIN right now. Try again." }, 500);
  if (allowed === false) return json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);

  // The verification PIN: the organizer's 4-digit PIN, checked against the stored hash.
  const { data: pay } = await admin
    .from("organizer_payouts")
    .select("pin_hash, pin_failed_attempts, pin_locked_until")
    .eq("profile_id", organizer.id)
    .maybeSingle();
  if (!pay?.pin_hash) return json({ error: "Set your 4-digit PIN in the bank details form first." }, 400);
  if (pay.pin_locked_until && new Date(pay.pin_locked_until).getTime() > Date.now()) {
    return json({ error: `Too many wrong PIN tries. Try again after ${PIN_LOCK_MINUTES} minutes.` }, 429);
  }
  if (!(await pinMatches(pin, pay.pin_hash))) {
    const tries = (pay.pin_failed_attempts || 0) + 1;
    const locked = tries >= MAX_PIN_TRIES;
    await admin.from("organizer_payouts").update({
      pin_failed_attempts: locked ? 0 : tries,
      pin_locked_until: locked ? new Date(Date.now() + PIN_LOCK_MINUTES * 60e3).toISOString() : null,
    }).eq("profile_id", organizer.id);
    if (locked) return json({ error: `Too many wrong PIN tries. Try again after ${PIN_LOCK_MINUTES} minutes.` }, 429);
    return json({ error: `That PIN is not right. ${MAX_PIN_TRIES - tries} tries left.` }, 403);
  }
  if (pay.pin_failed_attempts) {
    await admin.from("organizer_payouts").update({ pin_failed_attempts: 0, pin_locked_until: null }).eq("profile_id", organizer.id);
  }

  // The volunteer needs a Tag Line account: found by username or by email.
  let profileId: string | null = null;
  let email = "";
  if (who.includes("@")) {
    email = who.toLowerCase();
    const { data: found, error: idErr } = await admin.rpc("user_id_by_email", { p_email: email });
    if (idErr) return json({ error: "Could not look up that email. Try again." }, 500);
    if (!found) return json({ error: "No Tag Line account uses that email. They need to sign up first." }, 404);
    profileId = String(found);
  } else {
    const pattern = who.replace(/[\\%_]/g, (c) => "\\" + c);
    const { data: rows, error: pErr } = await admin
      .from("profiles")
      .select("id")
      .ilike("nickname", pattern)
      .limit(2);
    if (pErr) return json({ error: "Could not look up that username. Try again." }, 500);
    if (!rows || rows.length === 0) return json({ error: "No Tag Line account has that username." }, 404);
    if (rows.length > 1) return json({ error: "More than one account has that username. Use their email instead." }, 409);
    profileId = rows[0].id;
    const { data: au } = await admin.auth.admin.getUserById(profileId!);
    email = (au?.user?.email || "").toLowerCase();
    if (!email) return json({ error: "That account has no email. Ask them to add one." }, 404);
  }

  // Approved straight away: the organizer's PIN is the approval, so no accept step is needed.
  const { error: upErr } = await admin.from("event_scanners").upsert(
    {
      event_id: eventId,
      email,
      profile_id: profileId,
      invited_by: organizer.id,
      status: "approved",
      approved_at: new Date().toISOString(),
    },
    { onConflict: "event_id,email" },
  );
  if (upErr) {
    console.error("add-volunteer upsert failed", upErr.message);
    return json({ error: "Could not save the volunteer. Try again." }, 500);
  }

  return json({ ok: true, email });
});

import { createClient } from "npm:@supabase/supabase-js@2";

// Emails each valid ticket holder about an event starting in about three hours.
// Runs on a schedule (hourly), called with the service role key. Each ticket is reminded once.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY, { auth: { persistSession: false } });
const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };
const SITE_URL = "https://xanctus16.github.io/tagline";
const MAX_PER_RUN = 200;

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const whenText = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos",
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (token !== SERVICE_KEY) return json({ error: "Not allowed." }, 403);

  // Waitlist offers that ran out, and organizer alerts. A failure here does not stop the reminders.
  for (const fn of ["expire_waitlist_offers", "expire_ticket_tables", "run_organizer_alerts"]) {
    const { error: jobErr } = await admin.rpc(fn);
    if (jobErr) console.error(`${fn} failed`, jobErr.message);
  }

  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return json({ error: "Email is not configured." }, 500);

  // Events starting 2.5 to 3.5 hours from now, so each ticket gets its reminder about 3 hours before.
  // Hourly runs cover each event once; reminder_sent_at stops any repeat.
  const now = Date.now();
  const { data: events, error: evErr } = await admin
    .from("events")
    .select("id, name, title, starts_at, venue, campus, campus_name")
    .eq("status", "approved")
    .gte("starts_at", new Date(now + 2.5 * 3600e3).toISOString())
    .lte("starts_at", new Date(now + 3.5 * 3600e3).toISOString());
  if (evErr) return json({ error: "Could not read events." }, 500);

  let sent = 0;
  let skipped = 0;
  for (const ev of events ?? []) {
    if (sent >= MAX_PER_RUN) break;
    const { data: tickets } = await admin
      .from("tickets")
      .select("id, user_id, user_name")
      .eq("event_id", ev.id)
      .eq("status", "valid")
      .is("reminder_sent_at", null)
      .limit(MAX_PER_RUN);

    const eventName = String(ev.name || ev.title || "Tag Line event");
    const campus = String(ev.campus_name || ev.campus || "");
    const when = ev.starts_at ? whenText(ev.starts_at) : "Tomorrow";

    for (const t of tickets ?? []) {
      if (sent >= MAX_PER_RUN) break;
      const { data: au } = await admin.auth.admin.getUserById(t.user_id);
      const to = au?.user?.email;
      if (!to || to.endsWith("@tagline.local")) { skipped++; continue; }

      const html = `
        <h2>${escapeHtml(eventName)} starts in about 3 hours</h2>
        <p>Hi ${escapeHtml(t.user_name || "there")}, your event starts ${escapeHtml(when)}.</p>
        <p><strong>Venue:</strong> ${escapeHtml(ev.venue || "To be confirmed")}<br>
        <strong>Campus:</strong> ${escapeHtml(campus || "-")}</p>
        <p>Have your pass ready. Your QR code is in your pass email and on your account at <a href="${SITE_URL}/ticket.html">${SITE_URL}/ticket.html</a>.</p>`;

      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          sender: SENDER,
          to: [{ email: to, name: t.user_name || undefined }],
          subject: `Reminder: ${eventName} starts in about 3 hours`,
          htmlContent: html,
        }),
      });
      if (!res.ok) {
        console.error("reminder email failed", res.status, await res.text());
        continue;
      }
      await admin.from("tickets").update({ reminder_sent_at: new Date().toISOString() }).eq("id", t.id);
      // Also show the reminder in the in-app bell. A failure here must not stop the run.
      const { error: noteErr } = await admin.from("notifications").insert({
        profile_id: t.user_id,
        kind: "event_reminder",
        title: `${eventName} starts in about 3 hours`,
        body: `Have your pass ready. ${when}.`,
        link: "ticket.html",
      });
      if (noteErr) console.error("reminder bell note failed", noteErr.message);
      sent++;
    }
  }

  // Volunteers who check people in: about 3 hours before the event, tell each one in the bell to open the scan
  // page. Opening it saves the passes for offline check-in. Each volunteer is told once per event.
  let scannerNotes = 0;
  const { data: soonEvents } = await admin
    .from("events")
    .select("id, name, title, starts_at")
    .eq("status", "approved")
    .gte("starts_at", new Date(now + 2.5 * 3600e3).toISOString())
    .lte("starts_at", new Date(now + 3.5 * 3600e3).toISOString());
  for (const ev of soonEvents ?? []) {
    const { data: scanners } = await admin
      .from("event_scanners")
      .select("profile_id")
      .eq("event_id", ev.id)
      .eq("status", "approved")
      .not("profile_id", "is", null);
    const eventName = String(ev.name || ev.title || "Tag Line event");
    for (const sc of scanners ?? []) {
      if (scannerNotes >= MAX_PER_RUN) break;
      // The scan page saves every event this volunteer checks in on load, so the link needs no event id.
      const link = "verify.html";
      const { data: already } = await admin
        .from("notifications")
        .select("id")
        .eq("profile_id", sc.profile_id)
        .eq("kind", "scanner_offline_reminder")
        .eq("title", `${eventName} starts in about 3 hours`)
        .limit(1);
      if (already && already.length > 0) continue;
      const { error: scErr } = await admin.from("notifications").insert({
        profile_id: sc.profile_id,
        kind: "scanner_offline_reminder",
        title: `${eventName} starts in about 3 hours`,
        body: "Open the scan page now to save the passes for offline check-in.",
        link,
      });
      if (scErr) console.error("scanner reminder note failed", scErr.message);
      else scannerNotes++;
    }
  }

  // Waitlist step: email people whose waitlisted tier was released (the bell note is written when it is released).
  // Runs on the same hourly schedule. Each waitlist row is emailed once.
  let waitlistSent = 0;
  const { data: waiting } = await admin
    .from("event_waitlist")
    .select("event_id, tier_name, profile_id")
    .not("notified_at", "is", null)
    .is("email_sent_at", null)
    .limit(MAX_PER_RUN);
  for (const w of waiting ?? []) {
    const { data: wev } = await admin.from("events").select("name, title").eq("id", w.event_id).maybeSingle();
    const { data: wau } = await admin.auth.admin.getUserById(w.profile_id);
    const wto = wau?.user?.email;
    if (!wto || wto.endsWith("@tagline.local")) {
      await admin.from("event_waitlist").update({ email_sent_at: new Date().toISOString() })
        .eq("event_id", w.event_id).eq("tier_name", w.tier_name).eq("profile_id", w.profile_id);
      continue;
    }
    const wEventName = String(wev?.name || wev?.title || "Tag Line event");
    const wRes = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: SENDER,
        to: [{ email: wto }],
        subject: `A ${w.tier_name} pass is available for ${wEventName}`,
        htmlContent: `
          <h2>A ${escapeHtml(w.tier_name)} pass is available</h2>
          <p>A pass for <strong>${escapeHtml(wEventName)}</strong> was released, and you were on the waitlist.</p>
          <p>You have 24 hours to claim yours on the event page: <a href="${SITE_URL}/index.html">${SITE_URL}/index.html</a>. After that, the pass goes to the next person on the waitlist.</p>`,
      }),
    });
    if (!wRes.ok) {
      console.error("waitlist email failed", wRes.status, await wRes.text());
      continue;
    }
    await admin.from("event_waitlist").update({ email_sent_at: new Date().toISOString() })
      .eq("event_id", w.event_id).eq("tier_name", w.tier_name).eq("profile_id", w.profile_id);
    waitlistSent++;
  }

  return json({ ok: true, sent, skipped, waitlist_sent: waitlistSent });
});

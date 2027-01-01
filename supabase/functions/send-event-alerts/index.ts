import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// Upcoming-event alerts. Runs once a day from the Supabase scheduler (POST, service role Bearer).
// Each opted-in person gets events in the next 7 days from every campus, with their own campus first.
// Each event is sent at most once per person and channel (event_alert_sent).

const SITE_URL = "https://xanctus16.github.io/tagline";
const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };
const WINDOW_DAYS = 7;
const MAX_EMAIL_EVENTS = 20;
const DAY_MS = 24 * 3600 * 1000;

const CORS = { "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") || "mailto:tagline0916@gmail.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as Record<string, string>)[c]);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", {
    timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });

type Ev = { id: string; name: string; campus: string | null; venue: string | null; starts_at: string };

// Own campus first, then the rest, each in date order.
function orderFor(events: Ev[], ownCampus: string | null): Ev[] {
  const own = (e: Ev) => (ownCampus && e.campus === ownCampus ? 0 : 1);
  return [...events].sort((a, b) => own(a) - own(b) || a.starts_at.localeCompare(b.starts_at));
}

async function sendEmail(to: string, name: string, own: Ev[], other: Ev[], unsubUrl: string) {
  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) return false;
  const row = (e: Ev) =>
    `<li><strong>${esc(e.name)}</strong> · ${esc(e.campus || "Campus TBA")} · ${esc(when(e.starts_at))}${e.venue ? ` · ${esc(e.venue)}` : ""}</li>`;
  const section = (title: string, list: Ev[]) =>
    list.length ? `<h3>${esc(title)}</h3><ul>${list.map(row).join("")}</ul>` : "";
  const html = `<p>Hi ${esc(name)},</p>
    <p>Here are upcoming events in the next ${WINDOW_DAYS} days.</p>
    ${section("At your campus", own)}
    ${section("Other campuses", other)}
    <p><a href="${SITE_URL}/index.html">See all events on Tag Line</a></p>
    <p style="font-size:12px;color:#666">You are getting this because you turned on event emails. <a href="${unsubUrl}">Turn them off</a>.</p>`;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: SENDER, to: [{ email: to, name: name || undefined }], subject: "Upcoming events near you on Tag Line", htmlContent: html }),
  });
  return res.ok;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (bearer !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return json({ error: "Not allowed." }, 401);

  const now = new Date();
  const until = new Date(now.getTime() + WINDOW_DAYS * DAY_MS);
  const { data: events } = await admin
    .from("events")
    .select("id, name, campus, venue, starts_at")
    .eq("status", "approved")
    .gte("starts_at", now.toISOString())
    .lte("starts_at", until.toISOString())
    .order("starts_at");
  if (!events || !events.length) return json({ ok: true, events: 0, users: 0 });

  const { data: emailPrefs } = await admin.from("notification_prefs").select("profile_id").eq("email_enabled", true);
  const { data: subs } = await admin.from("push_subscriptions").select("endpoint, profile_id, p256dh, auth");
  const userIds = [...new Set([...(emailPrefs || []).map((p) => p.profile_id), ...(subs || []).map((s) => s.profile_id)])];
  if (!userIds.length) return json({ ok: true, events: events.length, users: 0 });

  const { data: profiles } = await admin.from("profiles").select("id, campus, name, nickname").in("id", userIds);
  const { data: sentRows } = await admin
    .from("event_alert_sent").select("profile_id, event_id, channel").in("profile_id", userIds);
  const sent = new Set((sentRows || []).map((r) => `${r.profile_id}|${r.event_id}|${r.channel}`));
  const emailOn = new Set((emailPrefs || []).map((p) => p.profile_id));
  let pushed = 0;
  let emailed = 0;

  for (const uid of userIds) {
    const profile = (profiles || []).find((p) => p.id === uid);
    const ownCampus = profile?.campus ?? null;
    const name = profile?.name || profile?.nickname || "";
    const ordered = orderFor(events as Ev[], ownCampus);

    // Push: one pop-up per person, summarising the new events.
    const fresh = ordered.filter((e) => !sent.has(`${uid}|${e.id}|push`));
    const userSubs = (subs || []).filter((s) => s.profile_id === uid);
    if (fresh.length && userSubs.length) {
      const first = fresh[0];
      const payload = JSON.stringify({
        title: `${fresh.length} upcoming event${fresh.length === 1 ? "" : "s"} on Tag Line`,
        body: `${first.name}${first.campus ? ` · ${first.campus}` : ""} · ${when(first.starts_at)}`,
        url: `${SITE_URL}/index.html`,
      });
      let delivered = false;
      for (const s of userSubs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
          delivered = true;
        } catch (err: any) {
          // The browser has revoked this subscription: remove it.
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
          } else {
            console.error("push failed", err?.statusCode, err?.body);
          }
        }
      }
      if (delivered) {
        pushed++;
        await admin.from("event_alert_sent").upsert(
          fresh.map((e) => ({ profile_id: uid, event_id: e.id, channel: "push" })),
          { onConflict: "profile_id,event_id,channel" },
        );
      }
    }

    // Email: opted-in people only, with a digest of the events not yet emailed.
    if (emailOn.has(uid)) {
      const freshEmail = ordered.filter((e) => !sent.has(`${uid}|${e.id}|email`)).slice(0, MAX_EMAIL_EVENTS);
      if (freshEmail.length) {
        const { data: au } = await admin.auth.admin.getUserById(uid);
        const to = au?.user?.email;
        if (to) {
          const own = freshEmail.filter((e) => ownCampus && e.campus === ownCampus);
          const other = freshEmail.filter((e) => !(ownCampus && e.campus === ownCampus));
          const ok = await sendEmail(to, name, own, other, `${SITE_URL}/ticket.html#alerts`);
          if (ok) {
            emailed++;
            await admin.from("event_alert_sent").upsert(
              freshEmail.map((e) => ({ profile_id: uid, event_id: e.id, channel: "email" })),
              { onConflict: "profile_id,event_id,channel" },
            );
          }
        }
      }
    }
  }

  return json({ ok: true, events: events.length, users: userIds.length, pushed, emailed });
});

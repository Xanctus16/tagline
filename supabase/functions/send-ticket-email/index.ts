import { createClient } from "npm:@supabase/supabase-js@2";
import QRCode from "npm:qrcode@1.5.4";

// Emails the pass to the attendee with a QR code attached.
// Called by the server after a paid ticket is created, and by the browser after a free claim.
// Only the server or the ticket's own owner can trigger it. Each ticket is emailed once.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY, {
  auth: { persistSession: false },
});
const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const niceDate = (d: string | null) => {
  if (!d) return "Date to be confirmed";
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00:00Z") : new Date(d);
  return Number.isNaN(dt.getTime())
    ? d
    : dt.toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const ticketId = String(body?.ticket_id || "").trim();
  if (!ticketId) return json({ error: "Missing ticket." }, 400);

  const { data: ticket } = await admin
    .from("tickets")
    .select("id, event_id, user_id, user_name, tier_name, price, status, email_sent_at")
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket) return json({ error: "Ticket not found." }, 404);

  if (token !== SERVICE_KEY) {
    const { data: userData } = await admin.auth.getUser(token);
    if (!userData?.user || userData.user.id !== ticket.user_id) {
      return json({ error: "Not allowed." }, 403);
    }
  }

  if (ticket.email_sent_at) return json({ ok: true, emailed: false, already_sent: true });
  if (ticket.status !== "valid") return json({ ok: true, emailed: false, reason: "ticket not valid" });

  const { data: authUser } = await admin.auth.admin.getUserById(ticket.user_id);
  const to = authUser?.user?.email;
  // Accounts that signed up with a phone number have a placeholder email; skip those.
  if (!to || to.endsWith("@tagline.local")) return json({ ok: true, emailed: false, reason: "no email address" });

  const { data: ev } = await admin
    .from("events")
    .select("name, title, date, venue, campus, campus_name, organizer")
    .eq("id", ticket.event_id)
    .maybeSingle();
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return json({ error: "Email is not configured." }, 500);

  const eventName = String(ev?.name || ev?.title || "Tag Line event");
  const campus = String(ev?.campus_name || ev?.campus || "");
  const tier = String(ticket.tier_name || "Regular Pass");
  const price = Number(ticket.price) || 0;

  const png = await QRCode.toBuffer(ticket.id, { type: "png", width: 480, margin: 2 });
  let binary = "";
  for (let i = 0; i < png.length; i++) binary += String.fromCharCode(png[i]);
  const qrBase64 = btoa(binary);

  const html = `
    <h2>Your pass for ${escapeHtml(eventName)}</h2>
    <p>Hi ${escapeHtml(ticket.user_name || "there")}, your pass is confirmed.</p>
    <table cellpadding="6" style="border-collapse:collapse">
      <tr><td><strong>Event</strong></td><td>${escapeHtml(eventName)}</td></tr>
      <tr><td><strong>Date</strong></td><td>${escapeHtml(niceDate(ev?.date ?? null))}</td></tr>
      <tr><td><strong>Venue</strong></td><td>${escapeHtml(ev?.venue || "To be confirmed")}</td></tr>
      ${campus ? `<tr><td><strong>Campus</strong></td><td>${escapeHtml(campus)}</td></tr>` : ""}
      <tr><td><strong>Pass type</strong></td><td>${escapeHtml(tier)}</td></tr>
      <tr><td><strong>Amount</strong></td><td>${price === 0 ? "Free" : "₦" + price.toLocaleString("en-NG")}</td></tr>
      <tr><td><strong>Pass code</strong></td><td><strong>${escapeHtml(ticket.id)}</strong></td></tr>
    </table>
    <p>Show the QR code attached to this email at the entrance. If the scanner doesn't read it, give the pass code above.</p>
    <p>Keep this email safe. Anyone with the pass can enter.</p>
  `;

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: SENDER,
      to: [{ email: to, name: ticket.user_name || undefined }],
      subject: `Your pass for ${eventName}`,
      htmlContent: html,
      attachment: [{ name: `pass-${ticket.id}.png`, content: qrBase64 }],
    }),
  });
  if (!res.ok) {
    console.error("ticket email failed", res.status, await res.text());
    return json({ error: "Could not send the pass email." }, 502);
  }

  await admin.from("tickets").update({ email_sent_at: new Date().toISOString() }).eq("id", ticket.id);
  return json({ ok: true, emailed: true });
});

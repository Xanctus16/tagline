import { createClient } from "npm:@supabase/supabase-js@2";
import QRCode from "npm:qrcode@1.5.4";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

// Emails the pass to the attendee as a PDF (the same design as the pass on the ticket page).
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

// PDF standard fonts only handle plain Latin text, so accents are removed and other characters dropped.
const plain = (s: string) =>
  s.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "").trim();

// Splits text into lines that fit the width (at most three lines).
function wrap(text: string, font: any, size: number, maxWidth: number): string[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? line + " " + w : w;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

const CREAM = rgb(1, 0.984, 0.953);
const ACCENT = rgb(1, 0.482, 0.212);
const INK = rgb(0.13, 0.09, 0.06);
const MUTED = rgb(0.42, 0.36, 0.32);
const WHITE = rgb(1, 1, 1);
const W = 420;
const H = 595;

async function buildPassPdf(opts: {
  passId: string; eventName: string; date: string; venue: string; campus: string;
  tier: string; amountLabel: string; holder: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([W, H]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: CREAM });
  page.drawRectangle({ x: 0, y: H - 64, width: W, height: 64, color: ACCENT });
  page.drawText("TAG LINE", { x: 24, y: H - 36, size: 20, font: bold, color: INK });
  page.drawText("SEAMLESS ACCESS", { x: 24, y: H - 52, size: 8, font: regular, color: INK });

  page.drawText(plain("Pass " + opts.passId), { x: 24, y: H - 90, size: 10, font: regular, color: MUTED });

  let y = H - 118;
  for (const line of wrap(opts.eventName || "Campus Event", bold, 22, W - 48)) {
    page.drawText(line, { x: 24, y, size: 22, font: bold, color: INK });
    y -= 27;
  }

  y -= 10;
  const details = [
    ["Date", opts.date],
    ["Venue", opts.venue],
    ["Campus", opts.campus],
    ["Pass type", opts.tier],
    ["Amount", opts.amountLabel],
    ["Attendee", opts.holder],
  ];
  for (const [label, value] of details) {
    page.drawText(plain(label + ": " + (value || "-")), { x: 24, y, size: 11, font: regular, color: INK });
    y -= 17;
  }

  // Status tag
  const tagText = "VALID ENTRY PASS";
  const tagWidth = bold.widthOfTextAtSize(tagText, 11) + 24;
  const tagY = 262;
  page.drawRectangle({ x: 24, y: tagY, width: tagWidth, height: 24, color: ACCENT });
  page.drawText(tagText, { x: 36, y: tagY + 8, size: 11, font: bold, color: INK });

  // QR code on a white square
  const qrPng = await QRCode.toBuffer(opts.passId, { type: "png", width: 480, margin: 2 });
  const qr = await pdf.embedPng(qrPng);
  const qrSize = 180;
  const qrX = (W - qrSize) / 2;
  page.drawRectangle({ x: qrX - 8, y: 80, width: qrSize + 16, height: qrSize + 16, color: WHITE });
  page.drawImage(qr, { x: qrX, y: 88, width: qrSize, height: qrSize });
  const hint = "Show this QR code at the entrance";
  page.drawText(hint, {
    x: (W - regular.widthOfTextAtSize(hint, 10)) / 2, y: 58, size: 10, font: regular, color: MUTED,
  });
  const code = plain(opts.passId);
  page.drawText(code, {
    x: (W - bold.widthOfTextAtSize(code, 12)) / 2, y: 38, size: 12, font: bold, color: INK,
  });

  return await pdf.save();
}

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

  const pdfBytes = await buildPassPdf({
    passId: ticket.id,
    eventName,
    date: niceDate(ev?.date ?? null),
    venue: String(ev?.venue || "To be confirmed"),
    campus,
    tier,
    amountLabel: price === 0 ? "Free" : "NGN " + price.toLocaleString("en-NG"),
    holder: String(ticket.user_name || ""),
  });
  let binary = "";
  for (let i = 0; i < pdfBytes.length; i++) binary += String.fromCharCode(pdfBytes[i]);
  const pdfBase64 = btoa(binary);

  const html = `
    <h2>Your pass for ${escapeHtml(eventName)}</h2>
    <p>Hi ${escapeHtml(ticket.user_name || "there")}, your pass is confirmed.</p>
    <p>Your pass is attached as a PDF. Show the QR code on it at the entrance. If the scanner doesn't read it, give the pass code: <strong>${escapeHtml(ticket.id)}</strong>.</p>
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
      attachment: [{ name: `TagLine-Pass-${ticket.id}.pdf`, content: pdfBase64 }],
    }),
  });
  if (!res.ok) {
    console.error("ticket email failed", res.status, await res.text());
    return json({ error: "Could not send the pass email." }, 502);
  }

  await admin.from("tickets").update({ email_sent_at: new Date().toISOString() }).eq("id", ticket.id);
  return json({ ok: true, emailed: true });
});

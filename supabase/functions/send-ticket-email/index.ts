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
const INK = rgb(0.1, 0.08, 0.06);
const MUTED = rgb(0.42, 0.36, 0.32);
const BORDER = rgb(0.84, 0.81, 0.77);
const RED = rgb(0.76, 0.23, 0.17);
const WHITE = rgb(1, 1, 1);
const W = 340;
const H = 520;

// Draws the pass in the same layout as the pass card on the ticket page.
async function buildPassPdf(opts: {
  passId: string; eventName: string; date: string; venue: string; campus: string; tableLabel?: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([W, H]);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const mono = await pdf.embedFont(StandardFonts.CourierBold);

  // Card background and border.
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: CREAM });
  page.drawRectangle({ x: 8, y: 8, width: W - 16, height: H - 16, borderColor: BORDER, borderWidth: 1, color: WHITE });

  // Pass code chip at the top.
  const code = plain(opts.passId);
  const chipW = mono.widthOfTextAtSize(code, 10) + 34;
  page.drawRectangle({ x: 24, y: 478, width: chipW, height: 22, borderColor: BORDER, borderWidth: 1, color: CREAM });
  page.drawRectangle({ x: 34, y: 486, width: 6, height: 6, color: RED });
  page.drawText(code, { x: 46, y: 485, size: 10, font: mono, color: INK });

  // Event name (up to three lines).
  let y = 440;
  for (const line of wrap(opts.eventName || "Campus Event", bold, 22, W - 64)) {
    page.drawText(line, { x: 24, y, size: 22, font: bold, color: INK });
    y -= 26;
  }

  // Date, venue and campus.
  y -= 6;
  const details: [string, string][] = [["Date", opts.date], ["Venue", opts.venue], ["Campus", opts.campus]];
  if (opts.tableLabel) details.push(["Table", opts.tableLabel]);
  for (const [label, value] of details) {
    page.drawText(plain(label + ": " + (value || "-")), { x: 24, y, size: 10.5, font: regular, color: INK });
    y -= 16;
  }

  // Validity tag (outlined).
  const tagText = "VALID ENTRY PASS";
  const tagW = bold.widthOfTextAtSize(tagText, 9.5) + 26;
  page.drawRectangle({ x: 24, y: 298, width: tagW, height: 22, borderColor: INK, borderWidth: 1, color: WHITE });
  page.drawText(tagText, { x: 37, y: 305, size: 9.5, font: bold, color: INK });

  // QR code in a bordered box.
  const boxSize = 210;
  const boxX = (W - boxSize) / 2;
  const boxY = 56;
  page.drawRectangle({ x: boxX, y: boxY, width: boxSize, height: boxSize, borderColor: BORDER, borderWidth: 1, color: WHITE });
  const qrPng = await QRCode.toBuffer(opts.passId, { type: "png", width: 480, margin: 1 });
  const qr = await pdf.embedPng(qrPng);
  const qrSize = 184;
  page.drawImage(qr, { x: (W - qrSize) / 2, y: boxY + (boxSize - qrSize) / 2, width: qrSize, height: qrSize });

  const hint = "Show this QR code at the entrance";
  page.drawText(hint, {
    x: (W - regular.widthOfTextAtSize(hint, 9.5)) / 2, y: 36, size: 9.5, font: regular, color: MUTED,
  });

  return await pdf.save();
}

// PNG pass: the same card drawn as SVG and rendered with resvg. If rendering fails for any reason,
// the function falls back to the PDF so the pass still arrives.
let fontCache: Uint8Array[] | null = null;
async function loadFonts(): Promise<Uint8Array[]> {
  if (fontCache) return fontCache;
  const base = "https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/";
  const fonts: Uint8Array[] = [];
  for (const name of ["DejaVuSans.ttf", "DejaVuSans-Bold.ttf"]) {
    const res = await fetch(base + name);
    if (!res.ok) throw new Error("font " + name + " " + res.status);
    fonts.push(new Uint8Array(await res.arrayBuffer()));
  }
  fontCache = fonts;
  return fonts;
}

const xmlEscape = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

// Splits text into lines using a character-width estimate (at most three lines).
function wrapChars(text: string, size: number, maxWidth: number): string[] {
  const maxChars = Math.max(8, Math.floor(maxWidth / (size * 0.62)));
  const words = plain(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const candidate = line ? line + " " + w : w;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}

// The WebAssembly build runs on any server; the native build does not load on Supabase.
let wasmReady: Promise<any> | null = null;
async function getResvg(): Promise<any> {
  if (!wasmReady) {
    wasmReady = (async () => {
      const mod: any = await import("npm:@resvg/resvg-wasm@2.6.2");
      const res = await fetch("https://cdn.jsdelivr.net/npm/@resvg/resvg-wasm@2.6.2/index_bg.wasm");
      if (!res.ok) throw new Error("resvg wasm " + res.status);
      await mod.initWasm(await res.arrayBuffer());
      return mod;
    })();
  }
  return wasmReady;
}

async function buildPassPng(opts: {
  passId: string; eventName: string; date: string; venue: string; campus: string; tableLabel?: string;
}): Promise<Uint8Array> {
  const { Resvg } = await getResvg();
  const fontBuffers = await loadFonts();
  const qrUrl = await QRCode.toDataURL(opts.passId, { type: "image/png", margin: 1, width: 400 });

  // Two-part ticket: main panel with QR and event details, perforation, stub.
  const TW = 720;
  const TH = 320;
  const STUB_X = 560;
  const INK_HEX = "#1a1410";
  const CORAL = "#ff6b5b";
  const TEAL = "#2fb8a8";
  const YELLOW = "#ffc93c";
  const PURPLE = "#8e6cf0";
  const PINK = "#ff8fb1";
  const parts: string[] = [];

  parts.push(`<rect x="0" y="0" width="${TW}" height="${TH}" rx="18" fill="#ffffff"/>`);

  // Colourful shapes on the right of the main panel (the stub covers their overflow).
  const blobs: [number, number, number, string][] = [
    [520, 36, 36, CORAL], [556, 118, 52, TEAL], [518, 212, 30, YELLOW],
    [548, 282, 46, PURPLE], [500, 300, 22, PINK], [492, 20, 18, YELLOW],
  ];
  for (const [cx, cy, r, c] of blobs) parts.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}"/>`);

  // QR box on the left.
  parts.push(`<rect x="24" y="48" width="208" height="208" rx="12" fill="#ffffff" stroke="${INK_HEX}" stroke-width="2"/>`);
  parts.push(`<image href="${qrUrl}" x="36" y="60" width="184" height="184"/>`);
  parts.push(`<text x="128" y="284" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="13" fill="${INK_HEX}">${xmlEscape(plain(opts.passId))}</text>`);

  // Event details, between the QR and the coloured shapes.
  let y = 80;
  for (const line of wrapChars(opts.eventName || "Campus Event", 28, 220)) {
    parts.push(`<text x="262" y="${y}" font-family="DejaVu Sans" font-weight="bold" font-size="28" fill="${INK_HEX}">${xmlEscape(line)}</text>`);
    y += 32;
  }
  y += 8;
  for (const line of wrapChars(opts.date || "", 18, 220)) {
    parts.push(`<text x="262" y="${y}" font-family="DejaVu Sans" font-weight="bold" font-size="18" fill="${INK_HEX}">${xmlEscape(line)}</text>`);
    y += 22;
  }
  y += 6;
  const detailRows: [string, string][] = [["Venue", opts.venue], ["Campus", opts.campus]];
  if (opts.tableLabel) detailRows.push(["Table", opts.tableLabel]);
  for (const [label, value] of detailRows) {
    parts.push(`<text x="262" y="${y}" font-family="DejaVu Sans" font-size="13" fill="${INK_HEX}">${xmlEscape(plain(label + ": " + (value || "-")))}</text>`);
    y += 18;
  }

  // Validity tag.
  parts.push(`<rect x="262.5" y="262.5" width="190" height="26" rx="4" fill="#ffffff" stroke="${INK_HEX}" stroke-width="1.5"/>`);
  parts.push(`<text x="357" y="280" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="11" fill="${INK_HEX}">VALID ENTRY PASS</text>`);

  // Stub with the perforation line and cut-out notches.
  parts.push(`<rect x="${STUB_X}" y="0" width="${TW - STUB_X}" height="${TH}" rx="18" fill="${YELLOW}"/>`);
  parts.push(`<line x1="${STUB_X}" y1="22" x2="${STUB_X}" y2="${TH - 22}" stroke="${INK_HEX}" stroke-width="2" stroke-dasharray="6 6"/>`);
  parts.push(`<circle cx="${STUB_X}" cy="0" r="16" fill="#ffffff"/>`);
  parts.push(`<circle cx="${STUB_X}" cy="${TH}" r="16" fill="#ffffff"/>`);
  parts.push(`<text x="${STUB_X + 80}" y="60" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="18" fill="${INK_HEX}">ADMIT ONE</text>`);
  parts.push(`<text x="${STUB_X + 80}" y="84" text-anchor="middle" font-family="DejaVu Sans" font-size="13" fill="${INK_HEX}">TAG LINE</text>`);
  parts.push(`<text transform="translate(${STUB_X + 110} 300) rotate(-90)" font-family="DejaVu Sans" font-weight="bold" font-size="20" fill="${INK_HEX}">${xmlEscape(plain(opts.passId))}</text>`);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TW}" height="${TH}" viewBox="0 0 ${TW} ${TH}">${parts.join("")}</svg>`;
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1080 },
    font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: "DejaVu Sans" },
  });
  return resvg.render().asPng();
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
    .select("id, event_id, user_id, user_name, tier_name, price, status, email_sent_at, table_id, seat_no, table_seats")
    .eq("id", ticketId)
    .maybeSingle();
  if (!ticket) return json({ error: "Ticket not found." }, 404);

  if (token !== SERVICE_KEY) {
    const { data: userData } = await admin.auth.getUser(token);
    if (!userData?.user || userData.user.id !== ticket.user_id) {
      return json({ error: "Not allowed." }, 403);
    }
  }

  // The owner can ask for the pass again, at most once every five minutes.
  const resend = body?.resend === true && token !== SERVICE_KEY;
  if (ticket.email_sent_at && !resend) return json({ ok: true, emailed: false, already_sent: true });
  if (resend && ticket.email_sent_at && Date.now() - new Date(ticket.email_sent_at).getTime() < 5 * 60 * 1000) {
    return json({ ok: true, emailed: false, reason: "sent recently" });
  }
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

  const passInput = {
    passId: ticket.id,
    eventName,
    date: niceDate(ev?.date ?? null),
    venue: String(ev?.venue || "To be confirmed"),
    campus,
    tableLabel: ticket.table_id
      ? `${tier} · Seat ${ticket.seat_no ?? ""}${ticket.table_seats ? " of " + ticket.table_seats : ""}`
      : undefined,
  };
  let passBytes: Uint8Array;
  let fileName: string;
  let fileLabel: string;
  try {
    passBytes = await buildPassPng(passInput);
    fileName = `TagLine-Pass-${ticket.id}.png`;
    fileLabel = "an image (PNG)";
  } catch (err) {
    console.error("pass png failed, sending PDF instead", err);
    passBytes = await buildPassPdf(passInput);
    fileName = `TagLine-Pass-${ticket.id}.pdf`;
    fileLabel = "a PDF";
  }
  let binary = "";
  for (let i = 0; i < passBytes.length; i++) binary += String.fromCharCode(passBytes[i]);
  const passBase64 = btoa(binary);

  const html = `
    <h2>Your pass for ${escapeHtml(eventName)}</h2>
    <p>Hi ${escapeHtml(ticket.user_name || "there")}, your pass is confirmed.</p>
    <p>Your pass is attached as ${fileLabel}. Show the QR code on it at the entrance. If the scanner doesn't read it, give the pass code: <strong>${escapeHtml(ticket.id)}</strong>.</p>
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
      attachment: [{ name: fileName, content: passBase64 }],
    }),
  });
  if (!res.ok) {
    console.error("ticket email failed", res.status, await res.text());
    return json({ error: "Could not send the pass email." }, 502);
  }

  await admin.from("tickets").update({ email_sent_at: new Date().toISOString() }).eq("id", ticket.id);
  return json({ ok: true, emailed: true });
});

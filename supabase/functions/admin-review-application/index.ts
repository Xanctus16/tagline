import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };
const REJECTED_DOCS_KEEP_DAYS = 30;

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

async function emailApplicant(to: string | undefined, subject: string, html: string) {
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  // Accounts that signed up with a phone number have a placeholder email; skip those.
  if (!brevoKey || !to || to.endsWith("@tagline.local")) return false;
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: SENDER, to: [{ email: to }], subject, htmlContent: html }),
  });
  if (!res.ok) console.error("applicant email failed", res.status, await res.text());
  return res.ok;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const reviewer = userData.user;

  const { data: reviewerProfile } = await admin
    .from("profiles")
    .select("is_admin")
    .eq("id", reviewer.id)
    .maybeSingle();
  if (reviewerProfile?.is_admin !== true) return json({ error: "Admins only." }, 403);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const applicationId = String(body?.application_id || "");
  const action = String(body?.action || "");
  const note = String(body?.note || "").trim().slice(0, 1000);
  if (!applicationId) return json({ error: "Missing application." }, 400);
  if (action !== "approve" && action !== "reject") return json({ error: "Choose approve or reject." }, 400);
  if (action === "reject" && note.length < 5) return json({ error: "Write a reason for rejecting." }, 400);

  const { data: app } = await admin
    .from("organizer_applications")
    .select("id, user_id, status, org_name")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) return json({ error: "Application not found." }, 404);
  if (app.status !== "pending") return json({ error: "This application was already reviewed." }, 409);

  const now = new Date();
  const reviewedAt = now.toISOString();

  if (action === "approve") {
    const { error: appErr } = await admin.from("organizer_applications").update({
      status: "approved", review_note: note || null, reviewed_at: reviewedAt, reviewed_by: reviewer.id, delete_after: null,
    }).eq("id", app.id);
    if (appErr) return json({ error: "Could not save the decision." }, 500);

    const { error: profErr } = await admin.from("profiles").update({
      role: "organizer", verified: true, organizer_status: "approved",
    }).eq("id", app.user_id);
    if (profErr) return json({ error: "Could not update the account." }, 500);

    // In-app notice for the notifications bell. A failure here must not undo the approval.
    const { error: noteErr } = await admin.from("notifications").insert({
      profile_id: app.user_id,
      kind: "organizer_approved",
      title: "You are verified",
      body: "You can now host events. Add your payout account to receive money from paid tickets.",
      link: "organizer_dashboard.html#payoutCard",
    });
    if (noteErr) console.error("approval notice failed", noteErr.message);
  } else {
    const deleteAfter = new Date(now.getTime() + REJECTED_DOCS_KEEP_DAYS * 24 * 3600 * 1000).toISOString();
    const { error: appErr } = await admin.from("organizer_applications").update({
      status: "rejected", review_note: note, reviewed_at: reviewedAt, reviewed_by: reviewer.id, delete_after: deleteAfter,
    }).eq("id", app.id);
    if (appErr) return json({ error: "Could not save the decision." }, 500);

    const { error: profErr } = await admin.from("profiles").update({
      organizer_status: "rejected",
    }).eq("id", app.user_id);
    if (profErr) return json({ error: "Could not update the account." }, 500);
  }

  const { data: authUser } = await admin.auth.admin.getUserById(app.user_id);
  const email = authUser?.user?.email;
  const orgName = escapeHtml(app.org_name);
  let emailed = false;
  if (action === "approve") {
    emailed = await emailApplicant(
      email,
      "Your Tag Line organizer account is verified",
      `<h2>You're verified</h2><p>Your application for <strong>${orgName}</strong> was approved. You can now create events, sell tickets and scan passes.</p><p>Sign in and open My Dashboard to get started.</p>`,
    );
  } else {
    emailed = await emailApplicant(
      email,
      "Your Tag Line verification needs a change",
      `<h2>Your application was not approved</h2><p>We could not verify <strong>${orgName}</strong> yet.</p><p><strong>Reason:</strong> ${escapeHtml(note)}</p><p>You can fix the details and submit again from the verification page.</p>`,
    );
  }

  return json({ ok: true, action, emailed });
});

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const ADMIN_EMAIL = "tagline0916@gmail.com";
const SENDER = { name: "Tag Line", email: "chrisanctusoberiko@gmail.com" };
const BUCKET = "organizer-docs";

// Which credentials each host type may use.
const CREDENTIALS: Record<string, string[]> = {
  student: ["student_id", "faculty_id", "departmental_id", "executive_id"],
  brand: ["cac_certificate"],
  independent: ["association_id", "other_registered_id"],
};

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const escapeHtml = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const user = userData.user;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }

  const hostType = String(body?.host_type || "");
  const credentialType = String(body?.credential_type || "");
  const orgName = String(body?.org_name || "").trim();
  const phone = String(body?.applicant_phone || "").trim();
  const documents: string[] = Array.isArray(body?.documents) ? body.documents.map((d: unknown) => String(d)) : [];

  if (body?.consent !== true) return json({ error: "Please confirm the consent statement." }, 400);
  const termsVersion = String(body?.terms_version || "").trim();
  if (body?.terms_accepted !== true || !termsVersion || termsVersion.length > 20) {
    return json({ error: "Please agree to the Terms and Privacy Policy." }, 400);
  }
  if (!CREDENTIALS[hostType]) return json({ error: "Choose your host type." }, 400);
  if (!CREDENTIALS[hostType].includes(credentialType)) {
    return json({ error: "That credential does not match your host type." }, 400);
  }
  if (orgName.length < 2 || orgName.length > 120) return json({ error: "Enter your organization or brand name." }, 400);
  if (phone && !/^\+?[0-9 ]{7,16}$/.test(phone)) return json({ error: "Enter a valid phone or WhatsApp number." }, 400);
  if (documents.length < 1 || documents.length > 3) return json({ error: "Upload 1 to 3 documents." }, 400);

  // Documents must sit in this applicant's own folder and actually exist in the private bucket.
  for (const path of documents) {
    if (!path.startsWith(`${user.id}/`) || path.includes("..") || path.length > 300) {
      return json({ error: "Document upload is invalid. Please upload again." }, 400);
    }
  }
  const folder = user.id;
  const { data: stored, error: listErr } = await admin.storage.from(BUCKET).list(folder, { limit: 100 });
  if (listErr) return json({ error: "Could not check your uploads. Try again." }, 500);
  const storedNames = new Set((stored || []).map((f) => `${folder}/${f.name}`));
  if (!documents.every((p) => storedNames.has(p))) {
    return json({ error: "Some documents did not upload. Please try again." }, 400);
  }

  const { data: profile } = await admin
    .from("profiles")
    .select("id, name, nickname, campus, organizer_status")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile) return json({ error: "Your profile is not ready yet. Try again in a moment." }, 400);
  if (profile.organizer_status === "approved") return json({ error: "Your account is already verified." }, 400);
  if (profile.organizer_status === "pending") return json({ error: "Your application is already under review." }, 409);

  const { data: application, error: insErr } = await admin
    .from("organizer_applications")
    .insert({
      user_id: user.id,
      host_type: hostType,
      credential_type: credentialType,
      org_name: orgName,
      applicant_phone: phone || null,
      documents,
      consent_given_at: new Date().toISOString(),
      terms_accepted_at: new Date().toISOString(),
      terms_version: termsVersion,
      status: "pending",
    })
    .select("id")
    .single();
  if (insErr || !application) return json({ error: "Could not save your application. Try again." }, 500);

  const { error: statusErr } = await admin
    .from("profiles")
    .update({ organizer_status: "pending" })
    .eq("id", user.id);
  if (statusErr) {
    console.error("could not set pending status", statusErr.message);
    return json({ error: "Could not submit your application. Try again." }, 500);
  }

  // Email the admin. A failed email does not undo the submission; the admin page still shows it.
  const applicantName = profile.name || profile.nickname || "Applicant";
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (brevoKey) {
    const html = `
      <h2>New organizer application</h2>
      <p><strong>Applicant:</strong> ${escapeHtml(applicantName)}</p>
      <p><strong>Email:</strong> ${escapeHtml(user.email || "not set")}</p>
      <p><strong>Phone / WhatsApp:</strong> ${escapeHtml(phone || "not given")}</p>
      <p><strong>Campus:</strong> ${escapeHtml(profile.campus || "not set")}</p>
      <p><strong>Host type:</strong> ${escapeHtml(hostType)}</p>
      <p><strong>Credential:</strong> ${escapeHtml(credentialType)}</p>
      <p><strong>Organization / brand name:</strong> ${escapeHtml(orgName)}</p>
      <p><strong>Documents:</strong> ${documents.length} uploaded</p>
      <p>Review it in the Admin page under Organizer Applications.</p>`;
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevoKey, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: SENDER,
        to: [{ email: ADMIN_EMAIL }],
        subject: `Organizer application: ${orgName}`,
        htmlContent: html,
      }),
    });
    if (!res.ok) console.error("admin email failed", res.status, await res.text());
  } else {
    console.error("BREVO_API_KEY is not set; admin email skipped");
  }

  return json({ ok: true, application_id: application.id });
});

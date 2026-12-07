import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const BUCKET = "organizer-docs";
const LINK_SECONDS = 300;

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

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
  if (!applicationId) return json({ error: "Missing application." }, 400);

  const { data: app } = await admin
    .from("organizer_applications")
    .select("id, documents, status")
    .eq("id", applicationId)
    .maybeSingle();
  if (!app) return json({ error: "Application not found." }, 404);
  const paths: string[] = Array.isArray(app.documents) ? app.documents : [];
  if (paths.length === 0) return json({ error: "No documents are stored for this application." }, 404);

  // Every time a document is opened, record who opened it.
  const { error: logErr } = await admin
    .from("organizer_document_access")
    .insert({ application_id: app.id, admin_id: reviewer.id });
  if (logErr) return json({ error: "Could not record access. Try again." }, 500);

  const { data: signed, error: signErr } = await admin.storage
    .from(BUCKET)
    .createSignedUrls(paths, LINK_SECONDS);
  if (signErr) return json({ error: "Could not open the documents." }, 500);

  return json({
    expires_in: LINK_SECONDS,
    documents: (signed || []).map((s, i) => ({
      name: paths[i].split("/").pop(),
      url: s.signedUrl,
    })),
  });
});

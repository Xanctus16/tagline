import { createClient } from "npm:@supabase/supabase-js@2";

// Deletes documents of rejected applications once their retention period has passed.
// Call it daily with the service role key as the bearer token.
const BUCKET = "organizer-docs";

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (token !== SERVICE_KEY) return new Response("Forbidden", { status: 403 });

  const { data: due, error } = await admin
    .from("organizer_applications")
    .select("id, documents")
    .eq("status", "rejected")
    .lt("delete_after", new Date().toISOString());
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });

  let removedFiles = 0;
  for (const app of due || []) {
    const paths: string[] = Array.isArray(app.documents) ? app.documents : [];
    if (paths.length) {
      const { error: rmErr } = await admin.storage.from(BUCKET).remove(paths);
      if (rmErr) { console.error("remove failed", app.id, rmErr.message); continue; }
      removedFiles += paths.length;
    }
    await admin.from("organizer_applications").update({ documents: [], delete_after: null }).eq("id", app.id);
  }

  return new Response(JSON.stringify({ ok: true, applications: (due || []).length, removedFiles }), {
    headers: { "Content-Type": "application/json" },
  });
});

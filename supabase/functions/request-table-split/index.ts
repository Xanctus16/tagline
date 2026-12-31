import { createClient } from "npm:@supabase/supabase-js@2";

// The buyer of a table pass splits passes to friends. The buyer types their own password, which is checked
// here on the server and never stored. Each friend gets a request; their pass moves only when they accept.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FRIENDS = 10;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const token = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "Please sign in first." }, 401);
  const buyer = userData.user;

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const ticketId = String(body?.ticket_id || "").trim().slice(0, 200);
  const password = String(body?.password || "");
  const friends: string[] = Array.isArray(body?.friends)
    ? body.friends.map((f: unknown) => String(f || "").trim().slice(0, 254)).filter(Boolean)
    : [];
  if (!ticketId) return json({ error: "Choose a pass first." }, 400);
  if (!password) return json({ error: "Enter your password to split the pass." }, 400);
  if (friends.length === 0) return json({ error: "Add at least one friend." }, 400);
  if (friends.length > MAX_FRIENDS) return json({ error: `You can split to up to ${MAX_FRIENDS} friends at once.` }, 400);
  if (new Set(friends.map((f) => f.toLowerCase())).size !== friends.length) {
    return json({ error: "Each friend can only be listed once." }, 400);
  }

  // At most 10 password tries per buyer in 15 minutes.
  const { data: allowed, error: rateErr } = await admin.rpc("rate_limit_hit", {
    p_key: `table-split:${buyer.id}`, p_limit: 10, p_window_seconds: 900,
  });
  if (rateErr) return json({ error: "Could not check your password right now. Try again." }, 500);
  if (allowed === false) return json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);

  if (!buyer.email) return json({ error: "Your account has no email to check the password against." }, 400);
  const checker = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: pwErr } = await checker.auth.signInWithPassword({ email: buyer.email, password });
  if (pwErr) return json({ error: "That password is not right." }, 403);

  // The pass must be a valid, unused seat of a table this buyer holds.
  const { data: tk } = await admin
    .from("tickets")
    .select("id, event_id, user_id, table_id, status")
    .eq("id", ticketId)
    .eq("user_id", buyer.id)
    .maybeSingle();
  if (!tk || !tk.table_id) return json({ error: "Pass not found." }, 404);
  if (tk.status !== "valid") return json({ error: "Only valid passes can be split." }, 400);

  const { data: ev } = await admin.from("events").select("starts_at").eq("id", tk.event_id).maybeSingle();
  if (ev?.starts_at && new Date(ev.starts_at).getTime() < Date.now() + 2 * 3600 * 1000) {
    return json({ error: "Splits close 2 hours before the event." }, 400);
  }

  // The buyer keeps at least one pass of the table, and the unused passes are the ones that can be split.
  const { data: held } = await admin
    .from("tickets")
    .select("id, seat_no")
    .eq("user_id", buyer.id)
    .eq("table_id", tk.table_id)
    .eq("status", "valid")
    .order("seat_no", { ascending: false });
  const open = (held || []).filter((h: any) => h.id);
  const { data: pending } = await admin
    .from("ticket_splits")
    .select("ticket_id")
    .eq("from_user", buyer.id)
    .eq("table_id", tk.table_id)
    .in("status", ["pending"]);
  const busy = new Set((pending || []).map((p: any) => p.ticket_id));
  const available = open.filter((h: any) => !busy.has(h.id));
  if (available.length - 1 < friends.length) {
    return json({ error: "Not enough passes left to split. You keep at least one pass for yourself." }, 400);
  }

  // Resolve each friend to a Tag Line account, by email or username. Unknown or already-holding friends get
  // the same message, so this cannot be used to check which accounts exist.
  const generic = "We could not send a split to one of those people. Check the email or username and try again.";
  const friendIds: string[] = [];
  for (const who of friends) {
    let fid: string | null = null;
    if (who.includes("@")) {
      const { data: found } = await admin.rpc("user_id_by_email", { p_email: who.toLowerCase() });
      fid = found ? String(found) : null;
    } else {
      const pattern = who.replace(/[\\%_]/g, (c) => "\\" + c);
      const { data: rows } = await admin.from("profiles").select("id").ilike("nickname", pattern).limit(2);
      fid = rows && rows.length === 1 ? rows[0].id : null;
    }
    if (!fid || fid === buyer.id) return json({ error: generic }, 404);
    const { data: holds } = await admin
      .from("tickets")
      .select("id")
      .eq("event_id", tk.event_id)
      .eq("user_id", fid)
      .eq("status", "valid")
      .limit(1);
    if (holds && holds.length > 0) return json({ error: generic }, 404);
    if (friendIds.includes(fid)) return json({ error: generic }, 404);
    friendIds.push(fid);
  }

  // Passes to split: the chosen ones, leaving the buyer's own pass and the unsplit seats.
  // The pass the buyer chose goes first; the others are taken from the highest seats down.
  if (!available.some((h: any) => h.id === ticketId)) {
    return json({ error: "This pass already has a split waiting." }, 400);
  }
  const ordered = [available.find((h: any) => h.id === ticketId), ...available.filter((h: any) => h.id !== ticketId)];
  const toSplit = ordered.slice(0, friends.length);
  const { data: maxRow } = await admin
    .from("ticket_splits")
    .select("split_no")
    .eq("table_id", tk.table_id)
    .order("split_no", { ascending: false })
    .limit(1)
    .maybeSingle();
  let nextNo = (maxRow?.split_no || 0) + 1;

  const rows = friendIds.map((fid, i) => ({
    ticket_id: toSplit[i].id,
    table_id: tk.table_id,
    from_user: buyer.id,
    to_user: fid,
    split_no: nextNo++,
    status: "pending",
  }));
  const { data: created, error: insErr } = await admin.from("ticket_splits").insert(rows).select("id, split_no, to_user");
  if (insErr || !created) {
    console.error("request-table-split insert failed", insErr?.message);
    return json({ error: "Could not send the splits. Try again." }, 500);
  }

  const { data: me } = await admin.from("profiles").select("name, nickname").eq("id", buyer.id).maybeSingle();
  const buyerName = String(me?.name || me?.nickname || "Someone").slice(0, 120);
  for (const c of created) {
    await admin.from("notifications").insert({
      profile_id: c.to_user,
      kind: "split_request",
      title: "Split pass request",
      body: `${buyerName} wants to split a table pass to you (split ${c.split_no}).`,
      link: `ticket.html?split=${c.id}`,
    });
  }
  return json({ ok: true, splits: created.map((c: any) => ({ id: c.id, split_no: c.split_no })) });
});

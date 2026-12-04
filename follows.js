/* ==========================================================================
   TLFollows: follows stored in Supabase (table `follows`), keyed by the
   organizer's profile id. Shared by index.html and organizers.html.
   Needs a signed-in Supabase session (RLS: user_id = auth.uid()).
   ========================================================================== */
(function (global) {
  'use strict';
  var ids = new Set();

  function has(orgId) { return !!orgId && ids.has(orgId); }

  async function load(client, user) {
    ids = new Set();
    if (!user) return true;
    var res = await client.from('follows').select('organizer_id').eq('user_id', user.id);
    if (res.error) { console.error('Could not load follows:', res.error); return false; }
    (res.data || []).forEach(function (r) { ids.add(r.organizer_id); });
    return true;
  }

  // Old versions saved follows as organizer NAMES in this browser only.
  // Move the ones that map to exactly one organizer into the database.
  async function migrateLegacy(client, user, nameToIds) {
    if (!user) return;
    var keys = ['cv_follows_' + user.id, 'cv_follows'];
    var names = [];
    keys.forEach(function (k) {
      try { names = names.concat(JSON.parse(localStorage.getItem(k) || '[]')); } catch (e) {}
    });
    if (!names.length) return;
    var rows = [];
    names.forEach(function (n) {
      var list = nameToIds[n] || [];
      if (list.length === 1 && list[0] !== user.id && !ids.has(list[0])) {
        rows.push({ user_id: user.id, organizer_id: list[0] });
        ids.add(list[0]);
      }
    });
    if (rows.length) {
      var res = await client.from('follows').upsert(rows, { onConflict: 'user_id,organizer_id', ignoreDuplicates: true });
      if (res.error) { console.error('Follow migration failed:', res.error); rows.forEach(function (r) { ids.delete(r.organizer_id); }); return; }
    }
    keys.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
  }

  // Returns {ok, following, error}
  async function toggle(client, user, orgId) {
    if (!user || !orgId) return { ok: false, error: 'Sign in to follow organizers.' };
    if (orgId === user.id) return { ok: false, error: "You can't follow yourself." };
    var was = ids.has(orgId), res;
    if (was) {
      res = await client.from('follows').delete().eq('user_id', user.id).eq('organizer_id', orgId);
    } else {
      res = await client.from('follows').upsert({ user_id: user.id, organizer_id: orgId },
        { onConflict: 'user_id,organizer_id', ignoreDuplicates: true });
    }
    if (res.error) { console.error('Follow failed:', res.error); return { ok: false, error: 'Could not save. Please log in again and retry.' }; }
    if (was) ids.delete(orgId); else ids.add(orgId);
    return { ok: true, following: !was };
  }

  global.TLFollows = { has: has, load: load, toggle: toggle, migrateLegacy: migrateLegacy };
})(window);

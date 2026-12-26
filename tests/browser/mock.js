// Mock Supabase client injected before page scripts. Behaviour is driven by window.__cfg.
(function () {
  window.__follows = [];
  window.__myVotes = [];
  var delay = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var cfg = function () { return window.__cfg || {}; };
  var base = 'https://ylbqwgigsvdrglgjcpyu.supabase.co/storage/v1/';
  var EVENT = { id: 'ev1', name: 'Test Night', title: 'Test Night', category: 'Pageantry & Award Night', status: 'approved', voting_enabled: true, campus: 'Ozoro', campus_name: 'Ozoro', date: '2030-01-01', starts_at: '2030-01-01T18:00:00Z', organizer_id: 'org1', organizer_name: 'Org One', image_url: base + 'object/public/event-posters/p.png', price: 0, ticket_price_ngn: 0, tiers: [], description: 'x', desc: 'x' };

  function rowsFor(table, filters) {
    var match = function (r) { return filters.every(function (f) { return String(r[f[0]]) === String(f[1]); }); };
    if (table === 'events') return [EVENT];
    if (table === 'follows') return window.__follows.filter(match);
    if (table === 'awards') return [{ id: 'aw1', name: 'Mr SDU', campus: null, price_ngn: null }];
    if (table === 'contestants') return [
      { id: 'c1', award_id: 'aw1', name: 'Ada', photo_path: 'a.jpg', event_id: 'ev1' },
      { id: 'c2', award_id: 'aw1', name: 'Bola', photo_path: 'b.jpg', event_id: 'ev1' }];
    if (table === 'profiles' && cfg().profile) return [cfg().profile];
    if (table === 'profiles') return [{ id: 'org1', name: 'Org One', nickname: 'orgone', role: 'organizer', verified: true, campus: 'Ozoro', bio: '', avatar_url: null }];
    return [];
  }

  function run(table, st) {
    var h = (cfg().h || {})[table + '.' + st.op] || {};
    return Promise.resolve().then(function () { return h.delay ? delay(h.delay) : null; }).then(function () {
      if (h.err) return { data: null, error: { message: h.err } };
      if (table === 'follows' && st.op === 'insert') {
        var row = Object.assign({}, st.values[0]);
        window.__follows.push(row);
        return { data: row, error: null };
      }
      if (table === 'follows' && st.op === 'delete') {
        window.__follows = window.__follows.filter(function (r) {
          return !st.filters.every(function (f) { return String(r[f[0]]) === String(f[1]); });
        });
        return { data: null, error: null };
      }
      var rows = rowsFor(table, st.filters);
      if (st.single) return { data: rows[0] || null, error: null };
      return { data: rows, error: null };
    });
  }

  function builder(table) {
    var st = { op: 'select', filters: [], single: false, values: null };
    var b = {};
    ['select', 'eq', 'neq', 'in', 'order', 'limit', 'gte', 'lte', 'is', 'or', 'not', 'match'].forEach(function (m) {
      b[m] = function () { if (m === 'eq') st.filters.push([arguments[0], arguments[1]]); return b; };
    });
    b.insert = function (v) { st.op = 'insert'; st.values = v; return b; };
    b.update = function (v) { st.op = 'update'; st.values = v; return b; };
    b.upsert = function (v) { st.op = 'insert'; st.values = v; return b; };
    b.delete = function () { st.op = 'delete'; return b; };
    b.maybeSingle = function () { st.single = true; return b; };
    b.single = function () { st.single = true; return b; };
    b.then = function (res, rej) { return run(table, st).then(res, rej); };
    return b;
  }

  function rpc(name, args) {
    var h = (cfg().h || {})['rpc.' + name] || {};
    return Promise.resolve().then(function () { return h.delay ? delay(h.delay) : null; }).then(function () {
      if (h.err) return { data: null, error: { message: h.err } };
      if (name === 'delete_my_account') return { data: cfg().deleteResult || { ok: true }, error: null };
      if (name === 'my_free_votes') return { data: window.__myVotes, error: null };
      if (name === 'cast_free_vote') { window.__myVotes = [{ award_id: 'aw1', contestant_id: args.p_contestant }]; return { data: null, error: null }; }
      return { data: null, error: null };
    });
  }

  window.__mockClient = {
    from: builder,
    rpc: rpc,
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: cfg().signedOut ? null : { access_token: 'tok', user: { id: 'u1', email: 'x@y.z' } } }, error: null }); },
      getUser: function () { return Promise.resolve({ data: { user: cfg().signedOut ? null : { id: 'u1', email: 'x@y.z' } }, error: null }); },
      onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
      signOut: function () { return Promise.resolve({ error: null }); }
    },
    storage: {
      from: function (bucket) {
        return {
          getPublicUrl: function (path, opts) {
            var t = opts && opts.transform;
            return { data: { publicUrl: t ? base + 'render/image/public/' + bucket + '/' + path + '?width=' + t.width + '&resize=cover' : base + 'object/public/' + bucket + '/' + path } };
          },
          upload: function () { return Promise.resolve({ error: null }); },
          remove: function () { return Promise.resolve({ error: null }); }
        };
      }
    }
  };
})();

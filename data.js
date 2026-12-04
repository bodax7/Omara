/*
 * اتحاد العمارة — طبقة البيانات.
 * Two interchangeable backends with the same functions:
 *  - Supabase (the real shared database, used by every editor's phone and the residents' page)
 *  - Demo (on this device only, with sample data, to try the app before setting up Supabase)
 */
(function (root) {
  'use strict';
  const CFG_KEY = 'emara.config';
  const DEMO_KEY = 'emara.demo';
  const TABLES = ['settings', 'members', 'floors', 'units', 'unit_status', 'fee_rates', 'fee_overrides', 'holders', 'levies',
    'levy_items', 'payments', 'allocations', 'categories', 'recurring', 'entries', 'transfers'];

  function builtConfig() {
    const c = root.APP_CONFIG || {};
    const url = String(c.supabaseUrl || '').trim().replace(/^(https?:\/\/[^/]+).*$/, '$1');
    return url && c.supabaseKey ? { url, key: String(c.supabaseKey).trim() } : null;
  }
  function savedConfig() {
    try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (e) { return null; }
  }

  // ================================================================== Supabase
  function SupabaseBackend(cfg) {
    const sb = root.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
    const api = { mode: 'supabase', sb, cfg, user: null, me: null };

    api.session = async () => {
      const { data } = await sb.auth.getSession();
      api.user = data.session ? data.session.user : null;
      return api.user;
    };
    api.signIn = async (email, password) => {
      const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(authError(error));
      api.user = data.user; return data.user;
    };
    api.signUp = async (name, email, password) => {
      const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { data: { name } } });
      if (error) throw new Error(authError(error));
      if (!data.session) throw new Error('اتعمل الحساب، بس لازم تأكيد الإيميل. افتح الإيميل واضغط رابط التأكيد، أو اقفل «Confirm email» في Supabase.');
      api.user = data.user; return data.user;
    };
    api.signOut = async () => { await sb.auth.signOut(); api.user = null; api.me = null; };
    api.loadMe = async () => {
      if (!api.user) return null;
      const { data, error } = await sb.from('members').select('*').eq('user_id', api.user.id).maybeSingle();
      if (error) throw new Error('مقدرتش أقرا الصلاحيات من قاعدة البيانات (' + error.message + '). شغّل ملف schema.sql تاني في Supabase.');
      api.me = data; return data;
    };

    async function fetchAll(table) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from(table).select('*').order(table === 'members' ? 'created_at' : 'id').range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...data);
        if (data.length < 1000) break;
      }
      return out;
    }
    api.loadAll = async () => {
      const parts = await Promise.all(TABLES.map((t) => fetchAll(t)));
      const db = {};
      TABLES.forEach((t, i) => { db[t] = parts[i].map(numify); });
      db.settings = db.settings[0] || {};
      return db;
    };
    api.loadAudit = async (limit) => {
      const { data, error } = await sb.from('audit_log').select('*').order('id', { ascending: false }).limit(limit || 300);
      if (error) throw new Error(error.message);
      return data;
    };
    api.insert = async (table, row) => {
      const { data, error } = await sb.from(table).insert(row).select().single();
      if (error) throw new Error(dbError(error));
      return numify(data);
    };
    api.insertMany = async (table, rows) => {
      if (!rows.length) return [];
      const { data, error } = await sb.from(table).insert(rows).select();
      if (error) throw new Error(dbError(error));
      return data.map(numify);
    };
    api.update = async (table, id, patch) => {
      const key = table === 'members' ? 'user_id' : 'id';
      const { data, error } = await sb.from(table).update(patch).eq(key, id).select();
      if (error) throw new Error(dbError(error));
      if (!data || !data.length) throw new Error('مش مسموح لك بالتعديل ده');
      return numify(data[0]);
    };
    api.recordPayment = async (p, allocs) => {
      const { data, error } = await sb.rpc('record_payment', { p, p_alloc: allocs });
      if (error) throw new Error(dbError(error));
      return data;
    };
    api.upload = async (blob, ext) => {
      const path = 'receipts/' + new Date().toISOString().slice(0, 7) + '/' + crypto.randomUUID() + '.' + (ext || 'jpg');
      const { error } = await sb.storage.from('files').upload(path, blob, { contentType: blob.type || 'image/jpeg' });
      if (error) throw new Error(error.message);
      return path;
    };
    api.fileUrl = async (path) => {
      const { data, error } = await sb.storage.from('files').createSignedUrl(path, 3600);
      if (error) throw new Error(error.message);
      return data.signedUrl;
    };
    api.residentView = async (token) => {
      const { data, error } = await sb.rpc('resident_view', { p_token: token });
      if (error) throw new Error(error.message);
      return data;
    };
    return api;
  }

  function authError(e) {
    const m = (e.message || '').toLowerCase();
    if (m.includes('invalid login')) return 'الإيميل أو كلمة السر غلط';
    if (m.includes('already registered')) return 'الإيميل ده عامل حساب قبل كده — ادخل بيه';
    if (m.includes('password')) return 'كلمة السر لازم 6 حروف على الأقل';
    if (m.includes('email')) return 'اكتب إيميل صحيح';
    if (m.includes('fetch') || m.includes('network')) return 'مفيش اتصال بالإنترنت';
    return e.message;
  }
  function dbError(e) {
    const m = e.message || '';
    if (m.includes('row-level security')) return 'مش مسموح لك بالعملية دي (محتاج صلاحية المالك)';
    if (m.toLowerCase().includes('fetch')) return 'مفيش اتصال بالإنترنت — العملية متسجّلتش';
    return m;
  }
  const NUM = ['amount', 'opening_balance'];
  function numify(r) { if (r) for (const k of NUM) if (r[k] != null) r[k] = Number(r[k]); return r; }

  // ================================================================== Demo (this device only)
  function DemoBackend() {
    const api = { mode: 'demo', user: { id: 'demo-owner', email: 'demo@local' }, me: null };
    let db = null;
    const save = () => localStorage.setItem(DEMO_KEY, JSON.stringify(db));
    const nextId = (t) => (db[t].reduce((m, r) => Math.max(m, r.id || 0), 0) + 1);
    const now = () => new Date().toISOString();
    const log = (action, tbl, row) => { db.audit_log.unshift({ id: (db.audit_log[0] ? db.audit_log[0].id + 1 : 1), at: now(), user_id: api.user.id, action, tbl, row_id: String(row.id || row.user_id), data: row }); };

    function load() {
      try { db = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch (e) { db = null; }
      if (!db) { db = seedDemo(); save(); }
      api.me = db.members[0];
    }
    api.session = async () => { load(); return api.user; };
    api.signIn = async () => api.user;
    api.signUp = async () => api.user;
    api.signOut = async () => {};
    api.loadMe = async () => { load(); return api.me; };
    api.loadAll = async () => { load(); const c = JSON.parse(JSON.stringify(db)); c.settings = c.settings[0]; return c; };
    api.loadAudit = async (limit) => { load(); return db.audit_log.slice(0, limit || 300); };
    api.insert = async (table, row) => {
      load();
      const r = Object.assign({}, row);
      if (table !== 'members') r.id = nextId(table);
      if (['payments', 'entries', 'transfers', 'levies'].includes(table)) { r.created_by = api.user.id; r.created_at = now(); }
      if (table === 'units' && !r.view_token) r.view_token = Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
      db[table].push(r); log('insert', table, r); save();
      return JSON.parse(JSON.stringify(r));
    };
    api.insertMany = async (table, rows) => { const out = []; for (const r of rows) out.push(await api.insert(table, r)); return out; };
    api.update = async (table, id, patch) => {
      load();
      if (table === 'settings') { Object.assign(db.settings[0], patch); log('update', table, db.settings[0]); save(); return db.settings[0]; }
      const key = table === 'members' ? 'user_id' : 'id';
      const r = db[table].find((x) => x[key] === id);
      if (!r) throw new Error('مش موجود');
      if (r.cancelled_at) throw new Error('العملية دي ملغية ومينفعش تتعدل');
      if (patch.cancelled_at) patch.cancelled_by = api.user.id;
      Object.assign(r, patch); log(patch.cancelled_at ? 'cancel' : 'update', table, r); save();
      return JSON.parse(JSON.stringify(r));
    };
    api.recordPayment = async (p, allocs) => {
      const total = allocs.reduce((s, a) => s + Number(a.amount), 0);
      if (total > Number(p.amount) + 0.001) throw new Error('توزيع الدفعة أكبر من مبلغها');
      const row = await api.insert('payments', Object.assign({ paid_on: now().slice(0, 10), method: 'cash' }, p,
        { unit_id: +p.unit_id, amount: +p.amount, holder_id: p.holder_id ? +p.holder_id : null }));
      for (const a of allocs) await api.insert('allocations', { payment_id: row.id, month: a.month || null, levy_item_id: a.levy_item_id || null, opening: !!a.opening, amount: +a.amount });
      return row.id;
    };
    api.upload = async (blob) => new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    api.fileUrl = async (path) => path;
    api.residentView = async (token) => {
      load();
      const u = db.units.find((x) => x.view_token === token);
      if (!u) return null;
      const s = db.settings[0];
      const live = (x) => !x.cancelled_at;
      const levies = db.levies.filter(live);
      return {
        settings: s,
        unit: { id: u.id, name: u.name, kind: u.kind, opening_balance: u.opening_balance, floor: (db.floors.find((f) => f.id === u.floor_id) || {}).name,
                person: (u.contact === 'tenant' ? u.tenant_name : u.owner_name) || '' },
        status: db.unit_status.filter((x) => x.unit_id === u.id),
        rates: db.fee_rates,
        overrides: db.fee_overrides.filter((x) => x.unit_id === u.id && !x.cancelled),
        levies: db.levy_items.filter((li) => li.unit_id === u.id).map((li) => { const l = levies.find((x) => x.id === li.levy_id); return l && { id: li.id, levy_id: l.id, title: l.title, month: l.month, amount: li.amount }; }).filter(Boolean),
        payments: db.payments.filter((p) => p.unit_id === u.id && live(p)).map((p) => ({ id: p.id, paid_on: p.paid_on, amount: p.amount, receipt_no: p.receipt_no,
          allocations: db.allocations.filter((a) => a.payment_id === p.id).map((a) => ({ month: a.month, levy_item_id: a.levy_item_id, opening: a.opening, amount: a.amount })) })),
        building: {
          collected: db.payments.filter(live).reduce((m, p) => { const k = p.paid_on.slice(0, 7); m[k] = (m[k] || 0) + p.amount; return m; }, {}),
          entries: Object.values(db.entries.filter(live).reduce((m, e) => {
            const cat = (db.categories.find((c) => c.id === e.category_id) || { name: 'أخرى' }).name;
            const k = e.entry_date.slice(0, 7) + e.type + cat;
            m[k] = m[k] || { month: e.entry_date.slice(0, 7), type: e.type, category: cat, total: 0 }; m[k].total += e.amount; return m;
          }, {})),
          units_count: db.units.filter((x) => x.active !== false).length,
        },
      };
    };
    api.reset = () => { localStorage.removeItem(DEMO_KEY); load(); };
    return api;
  }

  /** Sample building identical in shape to the real one (mezzanine factory + 11 floors × 8), with some activity. */
  function seedDemo() {
    const d = {}; TABLES.forEach((t) => { d[t] = []; }); d.audit_log = [];
    const start = '2026-07';
    d.settings = [{ id: 1, building_name: 'عمارة 5 مدينة المستقبل', start_month: start, currency: 'ج.م', receipt_footer: 'شكرًا لالتزامك — اتحاد الشاغلين' }];
    d.members = [{ user_id: 'demo-owner', name: 'مهند (تجربة)', email: 'demo@local', role: 'owner' },
                 { user_id: 'demo-editor', name: 'أحمد', email: 'ahmed@example.com', role: 'pending' }];
    let uid = 0, n = 0;
    d.floors.push({ id: 1, name: 'دور الميزانين', sort: 0, active: true });
    d.units.push({ id: ++uid, floor_id: 1, name: 'المصنع', kind: 'factory', owner_name: 'شركة النور للصناعات', owner_phone: '01000000001', contact: 'owner', opening_balance: 0, view_token: 'demo' + uid, active: true, sort: 0 });
    const names = ['محمد أحمد', 'محمود علي', 'أحمد سمير', 'خالد حسن', 'سيد إبراهيم', 'مصطفى كمال', 'عمرو فتحي', 'ياسر عادل'];
    for (let f = 1; f <= 11; f++) {
      d.floors.push({ id: f + 1, name: root.Logic.floorOrdinal(f), sort: f, active: true });
      for (let j = 1; j <= 8; j++) {
        n++; uid++;
        d.units.push({ id: uid, floor_id: f + 1, name: root.Logic.floorOrdinal(f) + ' نموذج ' + j, kind: 'apartment', owner_name: names[(n + f) % 8], owner_phone: '010' + String(10000000 + n * 7919).slice(0, 8),
          contact: 'owner', opening_balance: n % 13 === 0 ? 450 : 0, view_token: 'demo' + uid, active: true, sort: n });
        d.unit_status.push({ id: d.unit_status.length + 1, unit_id: uid, status: n % 5 === 0 ? 'nonresident' : 'resident', from_month: start });
      }
    }
    d.fee_rates = [['resident', 300], ['nonresident', 200], ['factory', 750], ['shop', 300], ['other', 300]].map(([key, amount], i) => ({ id: i + 1, key, amount, from_month: start }));
    d.holders = [{ id: 1, name: 'مهند', phone: '', kind: 'person', active: true }, { id: 2, name: 'حساب البنك', kind: 'bank', active: true }];
    const cats = [['expense', 'كهرباء', ['إنارة السلم', 'الأسانسير', 'موتور المياه']], ['expense', 'مياه', []], ['expense', 'نظافة', []],
      ['expense', 'البواب', ['مرتب', 'إكراميات']], ['expense', 'الأسانسير', ['صيانة دورية', 'قطع غيار']], ['expense', 'صيانة عامة', ['سباكة', 'كهرباء', 'نجارة', 'دهانات']],
      ['expense', 'أمن وحراسة', []], ['expense', 'مصاريف إدارية', ['أدوات وطباعة', 'مصاريف بنكية']], ['expense', 'أخرى', []],
      ['income', 'إيجار مساحات', ['السطح', 'إعلانات']], ['income', 'تبرعات', []], ['income', 'غرامات', []], ['income', 'فوائد بنكية', []], ['income', 'أخرى', []]];
    let cid = 0;
    for (const [type, name, items] of cats) {
      const pid = ++cid; d.categories.push({ id: pid, type, name, parent_id: null, active: true, sort: cid });
      items.forEach((it) => d.categories.push({ id: ++cid, type, name: it, parent_id: pid, active: true, sort: cid }));
    }
    const catId = (name, parent) => d.categories.find((c) => c.name === name && (parent ? c.parent_id === catId(parent) : !c.parent_id)).id;
    d.recurring = [{ id: 1, type: 'expense', title: 'مرتب البواب', amount: 3500, category_id: catId('البواب'), item_id: catId('مرتب', 'البواب'), holder_id: 1, day: 1, active: true },
                   { id: 2, type: 'expense', title: 'عقد صيانة الأسانسير', amount: 1200, category_id: catId('الأسانسير'), item_id: catId('صيانة دورية', 'الأسانسير'), holder_id: 2, day: 5, active: true }];
    // activity: most units paid month by month; some late; some ahead
    const L = root.Logic;
    const months = L.monthsBetween(start, L.todayMonth());
    let pid = 0, rec = 0;
    for (const u of d.units) {
      const rate = u.kind === 'factory' ? 750 : (d.unit_status.find((s) => s.unit_id === u.id).status === 'resident' ? 300 : 200);
      const lateBy = u.id % 9 === 0 ? 3 : u.id % 7 === 0 ? 1 : 0;
      const payMonths = months.slice(0, Math.max(0, months.length - lateBy));
      for (const m of payMonths) {
        pid++; rec++;
        d.payments.push({ id: pid, unit_id: u.id, paid_on: m + '-' + String(3 + (u.id % 20)).padStart(2, '0'), amount: rate, receipt_no: String(rec),
          holder_id: u.id % 3 === 0 ? 2 : 1, method: u.id % 3 === 0 ? 'transfer' : 'cash', created_by: 'demo-owner', created_at: m + '-05T10:00:00Z',
          sent_at: m + '-05T10:00:00Z', handed_at: m + '-06T10:00:00Z' });
        d.allocations.push({ id: d.allocations.length + 1, payment_id: pid, month: m, levy_item_id: null, opening: false, amount: rate });
      }
      if (u.id % 11 === 0) { // paid 3 months ahead
        const ahead = [L.addMonths(months[months.length - 1], 1), L.addMonths(months[months.length - 1], 2)];
        pid++; rec++;
        d.payments.push({ id: pid, unit_id: u.id, paid_on: months[months.length - 1] + '-08', amount: rate * 2, receipt_no: String(rec), holder_id: 1, method: 'cash', created_by: 'demo-owner', created_at: now0() });
        ahead.forEach((m) => d.allocations.push({ id: d.allocations.length + 1, payment_id: pid, month: m, levy_item_id: null, opening: false, amount: rate }));
      }
    }
    let eid = 0;
    for (const m of months) {
      d.entries.push({ id: ++eid, type: 'expense', entry_date: m + '-01', amount: 3500, category_id: catId('البواب'), item_id: catId('مرتب', 'البواب'), holder_id: 1, description: 'مرتب البواب', recurring_id: 1, recurring_month: m, created_by: 'demo-owner' });
      d.entries.push({ id: ++eid, type: 'expense', entry_date: m + '-05', amount: 1200, category_id: catId('الأسانسير'), item_id: catId('صيانة دورية', 'الأسانسير'), holder_id: 2, description: 'عقد صيانة الأسانسير', recurring_id: 2, recurring_month: m, created_by: 'demo-owner' });
      d.entries.push({ id: ++eid, type: 'expense', entry_date: m + '-12', amount: 900 + (eid % 5) * 80, category_id: catId('كهرباء'), item_id: catId('إنارة السلم', 'كهرباء'), holder_id: 1, description: 'فاتورة كهرباء السلم', created_by: 'demo-owner' });
      d.entries.push({ id: ++eid, type: 'expense', entry_date: m + '-15', amount: 600, category_id: catId('نظافة'), holder_id: 1, description: 'شركة النظافة', created_by: 'demo-owner' });
    }
    d.entries.push({ id: ++eid, type: 'income', entry_date: months[1] + '-10', amount: 2000, category_id: catId('إيجار مساحات'), item_id: catId('السطح', 'إيجار مساحات'), holder_id: 2, description: 'إيجار برج على السطح', created_by: 'demo-owner' });
    d.transfers.push({ id: 1, from_holder: 1, to_holder: 2, amount: 10000, transfer_date: months[2] + '-20', note: 'إيداع في البنك', created_by: 'demo-owner' });
    d.levies.push({ id: 1, title: 'دهان السلم', month: months[months.length - 2], note: 'تطوير', created_by: 'demo-owner' });
    d.units.filter((u) => u.kind === 'apartment').forEach((u, i) => {
      d.levy_items.push({ id: i + 1, levy_id: 1, unit_id: u.id, amount: 250 });
      if (u.id % 4 !== 0) { // most paid the extra amount
        pid++; rec++;
        d.payments.push({ id: pid, unit_id: u.id, paid_on: months[months.length - 1] + '-02', amount: 250, receipt_no: String(rec), holder_id: 1, method: 'cash', created_by: 'demo-owner', created_at: now0(), sent_at: now0(), handed_at: now0() });
        d.allocations.push({ id: d.allocations.length + 1, payment_id: pid, month: null, levy_item_id: i + 1, opening: false, amount: 250 });
      }
    });
    d.members.forEach((m) => { m.created_at = now0(); });
    return d;
    function now0() { return new Date().toISOString(); }
  }

  // ================================================================== choose a backend
  const Data = {
    TABLES,
    backend: null,
    hasConfig() { return !!(builtConfig() || savedConfig()); },
    config() { return builtConfig() || savedConfig(); },
    saveConfig(url, key) { localStorage.setItem(CFG_KEY, JSON.stringify({ url: url.trim().replace(/\/+$/, ''), key: key.trim() })); },
    clearConfig() { localStorage.removeItem(CFG_KEY); },
    useDemo() { localStorage.setItem('emara.mode', 'demo'); },
    leaveDemo() { localStorage.removeItem('emara.mode'); },
    isDemo() { return localStorage.getItem('emara.mode') === 'demo'; },
    start() {
      if (Data.isDemo()) Data.backend = DemoBackend();
      else if (Data.hasConfig() && root.supabase) Data.backend = SupabaseBackend(Data.config());
      else Data.backend = null;
      return Data.backend;
    },
    SupabaseBackend, DemoBackend,
  };
  root.Data = Data;
})(typeof self !== 'undefined' ? self : this);

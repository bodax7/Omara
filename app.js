/*
 * اتحاد العمارة — تطبيق المسؤولين.
 * One page app: hash routes (#/home, #/units, #/pay …), state in S, data through Data.backend, money rules in Logic.
 */
(function (root) {
  'use strict';
  const L = root.Logic, D = root.Data, E = root.Export;
  const S = { db: null, ix: null, me: null, month: null, tab: 'home', form: null, cache: {} };

  // ================================================================== helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const attr = (s) => esc(JSON.stringify(s));
  const $ = (sel) => document.querySelector(sel);
  const cur = () => (S.db && S.db.settings && S.db.settings.currency) || 'ج.م';
  const money = (x) => '<span class="num">' + L.money(x) + '</span> ' + esc(cur());
  const plain = (x) => L.money(x) + ' ' + cur();
  const isOwner = () => !!(S.me && S.me.role === 'owner');
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const unitById = (id) => S.ix.unitsById.get(+id);
  const holderName = (id) => { const h = (S.db.holders || []).find((x) => x.id === +id); return h ? h.name : 'غير محدد'; };
  const memberName = (uid) => { const m = (S.db.members || []).find((x) => x.user_id === uid); return m ? (m.name || m.email) : (uid === 'demo-owner' ? 'مهند (تجربة)' : '—'); };
  const catName = (id) => { const c = S.ix.catsById.get(+id); return c ? c.name : ''; };
  const startMonth = () => (S.db.settings && S.db.settings.start_month) || '2027-01';
  const currentMonth = () => { const t = L.todayMonth(); return t < startMonth() ? startMonth() : t; };
  const fmtDate = (d) => { if (!d) return ''; const s = String(d).slice(0, 10).split('-'); return s[2] + '/' + s[1] + '/' + s[0]; };
  const fmtTime = (d) => { try { return new Date(d).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return String(d); } };

  const KIND = { apartment: 'شقة', factory: 'مصنع', shop: 'محل', other: 'وحدة أخرى' };
  const STATUS = { resident: 'مقيم', nonresident: 'غير مقيم' };
  const RATE = { resident: 'شقة — مقيم', nonresident: 'شقة — غير مقيم', factory: 'المصنع', shop: 'محل', other: 'وحدة أخرى' };
  const METHOD = { cash: 'كاش', transfer: 'تحويل بنكي', instapay: 'إنستاباي', wallet: 'محفظة موبايل', cheque: 'شيك' };
  const PILL = { paid: 'دفع', late: 'متأخر', partial: 'دفع جزء', due: 'لسه مدفعش', ahead: 'دافع مقدّم' };
  const ROLE = { owner: 'المالك (كل الصلاحيات)', editor: 'مسؤول تسجيل', pending: 'مستني موافقة', disabled: 'موقوف' };
  const TBL = { payments: 'دفعة', entries: 'مصروف/إيراد', transfers: 'تحويل', units: 'وحدة', floors: 'دور', fee_rates: 'مبلغ صيانة',
    fee_overrides: 'مبلغ استثنائي', unit_status: 'حالة سكن', holders: 'شخص معاه فلوس', levies: 'مبلغ إضافي', levy_items: 'مبلغ إضافي لوحدة',
    allocations: 'توزيع دفعة', categories: 'تصنيف/بند', recurring: 'مصروف ثابت', settings: 'الإعدادات', members: 'صلاحية' };
  const ACTION = { insert: 'إضافة', update: 'تعديل', cancel: 'إلغاء' };

  function toast(msg, bad) {
    const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 4500 : 2600);
  }
  function sheet(html) {
    closeSheet();
    const v = document.createElement('div'); v.className = 'veil'; v.id = 'veil';
    v.innerHTML = '<div class="sheet">' + html + '</div>';
    v.addEventListener('click', (e) => { if (e.target === v) closeSheet(); });
    document.body.appendChild(v);
  }
  function closeSheet() { const v = $('#veil'); if (v) v.remove(); }
  let busy = false;
  /** Runs an action once (no double taps) and shows any error in Arabic. */
  async function act(fn) {
    if (busy) return; busy = true;
    try { await fn(); } catch (e) { console.error(e); toast(e.message || String(e), true); } finally { busy = false; }
  }
  function go(h) { if (location.hash === h) route(); else location.hash = h; }
  function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function num(id) { return L.r2(parseFloat(String(val(id)).replace(/,/g, '')) || 0); }

  // ================================================================== start-up
  async function boot() {
    document.body.innerHTML = '<div class="spinner"></div>';
    const be = D.start();
    if (!be) return renderSetup();
    try {
      const user = await be.session();
      if (!user) return renderLogin();
      const me = await be.loadMe();
      S.me = me;
      if (!me || me.role === 'pending') return renderPending();
      if (me.role === 'disabled') return renderMessage('الحساب ده موقوف', 'كلّم مالك التطبيق عشان يرجّع صلاحيتك.');
      await reload();
      autoBackup();
      route();
    } catch (e) {
      console.error(e);
      renderMessage('حصلت مشكلة في الاتصال', esc(e.message || e) + '<br><br><button class="btn" onclick="App.boot()">حاول تاني</button>');
    }
  }
  async function reload() {
    S.db = await D.backend.loadAll();
    S.ix = L.index(S.db);
    if (!S.month) S.month = currentMonth();
    S.cache = {};
  }
  async function refresh() { await act(async () => { await reload(); route(); toast('اتحدّثت البيانات'); }); }

  function renderSetup() {
    document.body.innerHTML = `<div class="login card">
      <div class="logo">🏢</div><h2 class="center">إعداد الاتصال</h2>
      <p class="muted">التطبيق ده محتاج قاعدة بيانات Supabase المجانية. لو النسخة اتبنت ومعاها الإعداد مش هتشوف الشاشة دي.</p>
      <label class="f"><span>رابط المشروع (Project URL)</span><input id="cfg-url" type="text" dir="ltr" placeholder="https://xxxx.supabase.co"></label>
      <label class="f"><span>المفتاح العام (anon public key)</span><input id="cfg-key" type="text" dir="ltr" placeholder="eyJ..."></label>
      <button class="btn block" onclick="App.saveConfig()">حفظ ومتابعة</button>
      <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
      <button class="btn sec block" onclick="App.startDemo()">جرّب التطبيق ببيانات تجريبية</button>
      <p class="muted center">التجربة على الموبايل ده بس ومش بتأثر على أي حاجة.</p></div>`;
  }
  function saveConfig() {
    const u = val('cfg-url'), k = val('cfg-key');
    if (!/^https:\/\/.+/.test(u) || k.length < 20) return toast('اكتب الرابط والمفتاح صح', true);
    D.saveConfig(u, k); D.leaveDemo(); boot();
  }
  function startDemo() { D.useDemo(); boot(); }
  function leaveDemo() { D.leaveDemo(); S.db = null; S.me = null; location.hash = ''; boot(); }

  function renderLogin(mode) {
    mode = mode || 'in';
    document.body.innerHTML = `<div class="login card">
      <div class="logo">🏢</div><h2 class="center">اتحاد العمارة</h2>
      <div class="seg"><button class="${mode === 'in' ? 'on' : ''}" onclick="App.renderLogin('in')">دخول</button>
        <button class="${mode === 'up' ? 'on' : ''}" onclick="App.renderLogin('up')">حساب جديد</button></div>
      ${mode === 'up' ? '<label class="f"><span>اسمك</span><input id="lg-name" type="text"></label>' : ''}
      <label class="f"><span>الإيميل</span><input id="lg-email" type="email" dir="ltr" autocomplete="username"></label>
      <label class="f"><span>كلمة السر</span><input id="lg-pass" type="password" dir="ltr" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></label>
      <button class="btn block" onclick="App.doLogin('${mode}')">${mode === 'up' ? 'إنشاء الحساب' : 'دخول'}</button>
      <p class="muted center">${mode === 'up' ? 'أول حساب بيتعمل بيبقى المالك. أي حساب بعده بيستنى موافقة المالك.' : ''}</p>
      <div class="btns" style="justify-content:center"><button class="btn ghost small" onclick="App.changeConfig()">إعداد الاتصال</button></div></div>`;
  }
  async function doLogin(mode) {
    await act(async () => {
      const email = val('lg-email'), pass = $('#lg-pass').value;
      if (mode === 'up') {
        const name = val('lg-name'); if (!name) throw new Error('اكتب اسمك');
        await D.backend.signUp(name, email, pass);
      } else await D.backend.signIn(email, pass);
      boot();
    });
  }
  function changeConfig() { if (root.APP_CONFIG && root.APP_CONFIG.supabaseUrl) return toast('الإعداد متضمّن في النسخة دي'); D.clearConfig(); boot(); }
  function renderPending() {
    renderMessage('مستني موافقة المالك', `اتعمل حسابك${S.me && S.me.email ? ' (' + esc(S.me.email) + ')' : ''}. أول ما المالك يدّيك صلاحية من «المزيد ← المسؤولين والصلاحيات» هتقدر تدخل.
      <div class="btns" style="justify-content:center"><button class="btn" onclick="App.boot()">تحديث</button><button class="btn ghost" onclick="App.signOut()">خروج</button></div>`);
  }
  function renderMessage(title, html) {
    document.body.innerHTML = `<div class="login card center"><div class="logo">🏢</div><h2>${esc(title)}</h2><p>${html}</p></div>`;
  }
  async function signOut() { await D.backend.signOut(); S.db = null; S.me = null; location.hash = ''; boot(); }

  /** Once a day, the owner's phone keeps a full copy of the data (Downloads/اتحاد العمارة). */
  function autoBackup() {
    if (!isOwner() || !root.AndroidBridge || D.backend.mode !== 'supabase') return;
    const k = 'emara.lastBackup';
    if (localStorage.getItem(k) === today()) return;
    try {
      const json = JSON.stringify({ exported_at: new Date().toISOString(), data: S.db });
      E.saveFile('نسخة العمارة ' + today() + '.json', 'application/json', btoa(unescape(encodeURIComponent(json))), false);
      localStorage.setItem(k, today());
    } catch (e) { console.warn('backup', e); }
  }

  // ================================================================== shell & router
  const NAV = [['home', '🏠', 'الرئيسية'], ['units', '🏢', 'الوحدات'], ['moves', '🔁', 'الحركة'], ['reports', '📊', 'التقارير'], ['more', '☰', 'المزيد']];
  const TAB_OF = { home: 'home', receipts: 'home', 'recurring-due': 'home', units: 'units', unit: 'units', 'unit-edit': 'units', pay: 'home',
    payment: 'moves', moves: 'moves', entry: 'moves', 'entry-view': 'moves', transfer: 'moves', 'transfer-view': 'moves',
    reports: 'reports', report: 'reports', more: 'more' };

  function route() {
    if (!S.db) return;
    const raw = location.hash.slice(1) || '/home';
    const [path, qs] = raw.split('?');
    const parts = path.split('/').filter(Boolean);
    const q = Object.fromEntries(new URLSearchParams(qs || ''));
    const page = PAGES[parts[0]] || PAGES.home;
    S.tab = TAB_OF[parts[0]] || 'home';
    let view;
    try { view = page(parts.slice(1), q); } catch (e) { console.error(e); view = { title: 'خطأ', body: '<div class="card">' + esc(e.message) + '</div>' }; }
    paint(view);
  }
  function paint(v) {
    const name = esc(S.db.settings.building_name || 'اتحاد العمارة');
    const title = v.title ? esc(v.title) : name;
    document.body.innerHTML =
      (D.backend.mode === 'demo' ? '<div class="demo-banner">وضع التجربة — البيانات دي تجريبية على الموبايل ده بس. <a href="#" onclick="App.leaveDemo();return false">الخروج من التجربة</a></div>' : '') +
      `<header class="top">${v.back ? `<button class="back" onclick="history.back()" aria-label="رجوع">→</button>` : ''}
        <h1>${title}${v.sub ? '<span class="sub">' + esc(v.sub) + '</span>' : (v.title ? '<span class="sub">' + name + '</span>' : '')}</h1>
        <button class="icon-btn" onclick="App.refresh()" title="تحديث">⟳</button></header>
       <main id="main">${v.body}</main>
       <nav class="tabs">${NAV.map(([k, i, t]) => `<a href="#/${k}" class="${S.tab === k ? 'on' : ''}"><span class="i">${i}</span>${t}</a>`).join('')}</nav>`;
    window.scrollTo(0, 0);
    if (v.after) setTimeout(v.after, 0);
  }

  // ================================================================== home
  function monthNav(hashBase) {
    return `<div class="row between card" style="padding:8px 10px">
      <button class="btn sec small" onclick="App.shiftMonth(-1,'${hashBase}')">‹ السابق</button>
      <b>${esc(L.monthName(S.month))}</b>
      <button class="btn sec small" onclick="App.shiftMonth(1,'${hashBase}')">التالي ›</button></div>`;
  }
  function shiftMonth(n) { const m = L.addMonths(S.month, n); if (m < startMonth()) return toast('التسجيل بيبدأ من ' + L.monthName(startMonth())); S.month = m; route(); }

  function pageHome() {
    const d = L.dashboard(S.ix, S.month);
    const alerts = [];
    const rates = latestRates();
    if (isOwner() && Object.values(rates).every((r) => !r || !r.amount)) alerts.push(['bad', '⚠️', 'مبالغ الصيانة لسه مش متحددة', 'حدّدها عشان التطبيق يحسب المطلوب من كل وحدة', '#/more/fees']);
    const pend = L.receiptsPending(S.ix);
    const notSent = pend.filter((p) => !p.sent_at).length, notHanded = pend.filter((p) => !p.handed_at).length;
    if (pend.length) alerts.push(['warn', '🧾', `${pend.length} إيصال مستني`, `${notSent} لسه متبعتش على واتساب • ${notHanded} لسه متسلّمش باليد`, '#/receipts']);
    const rec = L.recurringDue(S.ix, L.todayMonth(), new Date().getDate());
    if (rec.length) alerts.push(['info', '🗓️', `${rec.length} مصروف ثابت مستني تأكيد`, rec.map((r) => r.title).join('، '), '#/recurring-due']);
    if (isOwner()) {
      const waiting = (S.db.members || []).filter((m) => m.role === 'pending');
      if (waiting.length) alerts.push(['info', '👤', `${waiting.length} حساب مستني موافقتك`, waiting.map((m) => m.name || m.email).join('، '), '#/more/members']);
    }
    const pct = d.percent;
    const k1 = pct >= 90 ? 'ok' : pct >= 60 ? 'warn' : 'bad';
    const top = d.holders.filter((h) => Math.abs(h.balance) > 0.001).sort((a, b) => b.balance - a.balance).slice(0, 3);
    const body = `
      ${alerts.map(([c, i, t, s, h]) => `<div class="alert ${c}" onclick="location.hash='${h}'"><span style="font-size:22px">${i}</span><div class="grow"><b>${esc(t)}</b><span class="small">${esc(s)}</span></div><span class="chev"></span></div>`).join('')}
      ${monthNav('home')}
      <div class="card kpi ${k1}" onclick="location.hash='#/report/month?m=${S.month}'">
        <div class="label">اتحصّل من صيانة ${esc(L.monthName(S.month))}</div>
        <div class="value">${money(d.collected)} <span class="muted">من ${money(d.expected)}</span></div>
        <div class="bar"><i style="width:${Math.min(100, pct)}%;background:var(--${k1 === 'ok' ? 'ok' : k1 === 'warn' ? 'warn' : 'bad'})"></i></div>
        <div class="hint">${d.unpaidCount ? `فاضل <b>${d.unpaidCount}</b> وحدة مدفعتش — اضغط وشوف مين` : 'كل الوحدات دفعت الشهر ده ✓'}</div></div>
      <div class="card kpi ${d.lateCount ? 'bad' : 'ok'}" onclick="location.hash='#/report/late'">
        <div class="label">متأخرات الشهور اللي فاتت</div>
        <div class="value">${money(d.arrears)}</div>
        <div class="hint">${d.lateCount ? `على <b>${d.lateCount}</b> وحدة — ابعت تذكير على واتساب وهيتحصّل أسرع` : 'مفيش متأخرات ✓'}</div></div>
      <div class="card kpi" onclick="location.hash='#/report/holders'">
        <div class="label">رصيد صندوق العمارة</div>
        <div class="value">${money(d.fund)}</div>
        <div class="hint muted">${top.length ? top.map((h) => esc(h.holder.name) + ': ' + L.money(h.balance)).join(' • ') : 'مفيش فلوس متسجلة لسه'}</div></div>
      <div class="actions">
        <a class="btn green" href="#/pay"><span class="i">💵</span>تسجيل دفع</a>
        <a class="btn bad" href="#/entry/expense"><span class="i">🧾</span>مصروف</a>
        <a class="btn" href="#/entry/income"><span class="i">➕</span>إيراد</a></div>`;
    return { body };
  }
  function latestRates(month) {
    const out = {};
    for (const r of S.ix.rates) if (!month || r.from_month <= month) out[r.key] = r;
    return out;
  }

  // ================================================================== units
  function pageUnits(_, q) {
    const term = (q.s || '').trim();
    const units = L.activeUnits(S.ix);
    const sum = (u) => L.unitSummary(S.ix, u, S.month);
    let body = `<input class="search" type="text" placeholder="🔍 دوّر باسم الوحدة أو الساكن أو الرقم" value="${esc(term)}" oninput="App.searchUnits(this.value)" id="unit-search">`;
    body += `<div class="legend"><span><i class="dot paid"></i>دفع</span><span><i class="dot due"></i>لسه/جزء</span><span><i class="dot late"></i>متأخر</span><span><i class="dot ahead"></i>مقدّم</span></div>`;
    body += monthNav('units');
    if (term) {
      const t = term.toLowerCase();
      const hits = units.filter((u) => [u.name, u.owner_name, u.tenant_name, u.owner_phone, u.tenant_phone].some((x) => x && String(x).toLowerCase().includes(t)));
      body += '<div class="card"><ul class="list">' + (hits.map((u) => unitLi(u, sum(u))).join('') || '<div class="empty">مفيش نتايج</div>') + '</ul></div>';
    } else {
      const floors = (S.db.floors || []).filter((f) => f.active !== false).sort((a, b) => a.sort - b.sort);
      for (const f of floors) {
        const us = units.filter((u) => u.floor_id === f.id);
        if (!us.length) continue;
        body += `<div class="floor"><h3>${esc(f.name)}</h3><div class="units">` + us.map((u) => {
          const s = sum(u);
          return `<div class="unit ${s.status}" onclick="location.hash='#/unit/${u.id}'"><b>${esc(L.shortName(S.ix, u))}</b>${(u.owner_name || u.tenant_name) ? `<em>${esc(u.owner_name || u.tenant_name)}</em>` : ''}<span>${esc(PILL[s.status])}</span></div>`;
        }).join('') + '</div></div>';
      }
    }
    if (isOwner()) body += '<a class="btn sec block" href="#/more/structure">إدارة الأدوار والوحدات</a>';
    return { title: 'الوحدات', body };
  }
  function unitLi(u, s) {
    const c = L.unitContact(u);
    return `<li onclick="location.hash='#/unit/${u.id}'"><i class="dot ${s.status}"></i><div class="t"><b>${esc(L.shortName(S.ix, u))} <span class="tag">${esc(L.floorName(S.ix, u))}</span></b>
      <span>${esc(c.name || 'بدون اسم')}${s.overdue > 0 ? ' • متأخر ' + L.money(s.overdue) : ''}</span></div><span class="pill ${s.status}">${PILL[s.status]}</span></li>`;
  }
  let searchTimer = null;
  function searchUnits(v) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { history.replaceState(null, '', '#/units?s=' + encodeURIComponent(v)); route(); const el = $('#unit-search'); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } }, 350);
  }

  function pageUnit([id]) {
    const u = unitById(id);
    if (!u) return { title: 'الوحدة', back: true, body: '<div class="empty">مش موجودة</div>' };
    const s = L.unitSummary(S.ix, u, S.month);
    const c = L.unitContact(u);
    const status = u.kind === 'apartment' ? L.statusFor(S.ix, u, S.month) : null;
    const pays = (S.db.payments || []).filter((p) => p.unit_id === u.id).sort((a, b) => (b.paid_on > a.paid_on ? 1 : b.paid_on < a.paid_on ? -1 : b.id - a.id));
    const body = `
      <div class="card">
        <div class="row between"><div><div class="big">${esc(u.name)}</div><div class="muted">${esc(L.floorName(S.ix, u))} • ${esc(KIND[u.kind])}${status ? ' • ' + STATUS[status] : ''}</div></div>
          <span class="pill ${s.status}">${PILL[s.status]}</span></div>
        ${c.name || c.phone ? `<div class="row" style="margin-top:10px"><div class="grow"><b>${esc(c.name)}</b> <span class="muted">${u.contact === 'tenant' ? '(الساكن)' : '(المالك)'}</span><div class="num muted">${esc(c.phone)}</div></div>
          ${c.phone ? `<a class="btn sec small" href="tel:${esc(c.phone)}">📞</a><button class="btn wa small" onclick='App.waPlain(${attr(c.phone)})'>واتساب</button>` : ''}</div>` : '<p class="muted">مفيش بيانات تواصل — ' + (isOwner() ? '<a href="#/unit-edit/' + u.id + '">أضفها</a>' : 'المالك يضيفها') + '</p>'}
      </div>
      <div class="card">
        <h2>حسابها في ${esc(L.monthName(S.month))}</h2>
        <div class="row between"><span>صيانة الشهر</span><b>${money(s.thisMonth.due)}</b></div>
        <div class="row between"><span>اتدفع منها</span><b>${money(s.thisMonth.paid)}</b></div>
        <div class="row between"><span>متأخر من قبل كده</span><b style="color:${s.overdue > 0 ? 'var(--bad)' : 'inherit'}">${money(s.overdue)}</b></div>
        ${s.ahead.length ? `<div class="row between"><span>دافع مقدّم</span><b style="color:var(--ahead)">${s.ahead.map(L.monthName).join('، ')}</b></div>` : ''}
        ${s.credit > 0.001 ? `<div class="row between"><span>رصيد ليها مش متوزّع</span><b>${money(s.credit)}</b></div>` : ''}
        <div class="btns"><a class="btn green" href="#/pay?unit=${u.id}">💵 تسجيل دفع</a><a class="btn sec" href="#/report/unit?unit=${u.id}">كشف الحساب</a>
          <button class="btn sec" onclick="App.residentLinkSheet(${u.id})">🔗 رابط الساكن</button>
          ${s.overdue > 0 && c.phone ? `<button class="btn wa" onclick="App.remind(${u.id})">تذكير</button>` : ''}
          ${isOwner() ? `<a class="btn ghost" href="#/unit-edit/${u.id}">✏️ تعديل</a>` : ''}</div>
      </div>
      <div class="card"><h2>الدفعات</h2>${pays.length ? '<ul class="list">' + pays.slice(0, 30).map(payLi).join('') + '</ul>' : '<div class="empty">مفيش دفعات لسه</div>'}</div>`;
    return { title: u.name, back: true, body };
  }
  function payLi(p) {
    const u = unitById(p.unit_id);
    const st = p.cancelled_at ? '<span class="pill cancel">ملغية</span>' : (p.sent_at ? '' : '<span class="pill due">متبعتش</span>') + (p.handed_at ? '' : ' <span class="pill gray">متسلّمش</span>');
    return `<li onclick="location.hash='#/payment/${p.id}'"><div class="t"><b>${money(p.amount)} — ${esc(u ? u.name : '')}</b>
      <span>${fmtDate(p.paid_on)} • إيصال ${esc(p.receipt_no || '-')}</span></div>${st}<span class="chev"></span></li>`;
  }
  function waPlain(phone) { E.whatsapp(phone, '', null); }
  function remind(unitId) {
    const u = unitById(unitId), s = L.unitSummary(S.ix, u, S.month), c = L.unitContact(u);
    const late = s.charges.filter((x) => x.month < S.month && x.remaining > 0).map((x) => x.label.replace('صيانة ', ''));
    const text = `السلام عليكم ${c.name ? 'أ/ ' + c.name : ''}\nنذكّر حضرتك بصيانة ${u.name} (${S.db.settings.building_name}):\nالمتأخر ${plain(s.overdue)} عن ${late.join('، ')}.\nكشف حسابك: ${residentLink(u)}\nشكرًا لتعاونك — اتحاد الشاغلين`;
    E.whatsapp(c.phone, text, null);
  }
  function residentLink(u) {
    const cfg = root.APP_CONFIG || {};
    let base = (S.db.settings.view_url || cfg.pagesUrl || '').trim();
    if (!base && D.backend.mode === 'demo') base = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
    if (!base) return '(لسه رابط صفحة السكان مش متحدد — من المزيد ← إعدادات العمارة)';
    if (!base.endsWith('/') && !base.endsWith('.html')) base += '/';
    if (!base.endsWith('.html')) base += 'view.html';
    let link = base + '#t=' + u.view_token;
    if (D.backend.mode === 'demo') link += '&demo=1';
    else if (!(cfg.supabaseUrl) && D.backend.cfg) link += '&u=' + encodeURIComponent(D.backend.cfg.url) + '&k=' + encodeURIComponent(D.backend.cfg.key);
    return link;
  }
  function residentLinkSheet(id) {
    const u = unitById(id), c = L.unitContact(u), link = residentLink(u);
    sheet(`<h2>رابط الساكن — ${esc(u.name)}</h2>
      <p class="muted">الساكن يفتحه ويشوف كشف حساب وحدته وملخص مصاريف العمارة من غير أي تعديل. مفيش أي بيانات لوحدات تانية.</p>
      <div class="card small num" style="word-break:break-all">${esc(link)}</div>
      <div class="btns"><button class="btn" onclick='App.copyText(${attr(link)})'>نسخ</button>
        ${c.phone ? `<button class="btn wa" onclick='App.sendLink(${u.id})'>ابعته على واتساب</button>` : ''}
        ${isOwner() ? `<button class="btn ghost" onclick="App.newToken(${u.id})">تغيير الرابط (القديم يبطل)</button>` : ''}</div>`);
  }
  function copyText(t) { E.copy(t).then(() => toast('اتنسخ'), () => toast('مقدرتش أنسخ — انسخه يدوي', true)); }
  function sendLink(id) {
    const u = unitById(id), c = L.unitContact(u);
    E.whatsapp(c.phone, `السلام عليكم ${c.name ? 'أ/ ' + c.name : ''}\nده رابط كشف حساب ${u.name} في ${S.db.settings.building_name}، تقدر تتابع منه مدفوعاتك والمتأخر والمقدّم وملخص مصاريف العمارة:\n${residentLink(u)}`, null);
  }
  async function newToken(id) {
    await act(async () => {
      const tok = Array.from(crypto.getRandomValues(new Uint8Array(12))).map((b) => b.toString(16).padStart(2, '0')).join('');
      await D.backend.update('units', +id, { view_token: tok });
      await reload(); closeSheet(); residentLinkSheet(id); toast('اتغيّر الرابط — القديم مبقاش شغال');
    });
  }

  // export to the other parts of the file
  root.__AppCore = { S, L, D, E, esc, attr, $, cur, money, plain, isOwner, today, unitById, holderName, memberName, catName, startMonth, currentMonth,
    fmtDate, fmtTime, KIND, STATUS, RATE, METHOD, PILL, ROLE, TBL, ACTION, toast, sheet, closeSheet, act, go, val, num, reload, route,
    latestRates, monthNav, payLi, residentLink, unitLi };
  root.addEventListener && root.addEventListener('hashchange', () => { closeSheet(); route(); });
  const PAGES = root.__AppPages = { home: pageHome, units: pageUnits, unit: pageUnit };
  root.App = Object.assign(root.App || {}, { boot, refresh, saveConfig, startDemo, leaveDemo, renderLogin, doLogin, changeConfig, signOut,
    shiftMonth, searchUnits, waPlain, remind, residentLinkSheet, copyText, sendLink, newToken, esc, route });
})(typeof self !== 'undefined' ? self : this);

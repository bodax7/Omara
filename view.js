/* اتحاد العمارة — صفحة السكان (عرض فقط). بتفتح بلينك فيه رمز الوحدة: view.html#t=… */
(function (root) {
  'use strict';
  const L = root.Logic, E = root.Export;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  root.App = root.App || { esc };
  const money = (x) => L.money(x);
  const V = { data: null, ix: null, unit: null, month: L.todayMonth(), tab: 'me' };

  function params() {
    const h = new URLSearchParams(location.hash.replace(/^#/, '')), s = new URLSearchParams(location.search);
    const g = (k) => h.get(k) || s.get(k) || '';
    return { t: g('t'), u: g('u'), k: g('k'), demo: g('demo') };
  }

  async function fetchView(p) {
    if (p.demo && root.Data) { root.Data.useDemo(); const b = root.Data.start(); return b.residentView(p.t); }
    const cfg = root.APP_CONFIG || {};
    const url = p.u || cfg.supabaseUrl, key = p.k || cfg.supabaseKey;
    if (!url || !key || !root.supabase) throw new Error('اللينك ناقص. اطلب اللينك تاني من مسؤول العمارة.');
    const sb = root.supabase.createClient(url, key, { auth: { persistSession: false } });
    const { data, error } = await sb.rpc('resident_view', { p_token: p.t });
    if (error) throw new Error('مقدرتش أجيب البيانات. جرّب تاني بعد شوية.');
    return data;
  }

  /** Rebuild a small database with this unit only, so the same money rules as the editors' app are used. */
  function toDb(d) {
    const u = Object.assign({ floor_id: 1, active: true, sort: 0 }, d.unit);
    const allocations = [];
    const payments = (d.payments || []).map((p) => {
      for (const a of p.allocations || []) allocations.push(Object.assign({ payment_id: p.id }, a));
      return { id: p.id, unit_id: u.id, paid_on: p.paid_on, amount: +p.amount, receipt_no: p.receipt_no };
    });
    return {
      settings: d.settings, floors: [{ id: 1, name: d.unit.floor || '', sort: 1 }], units: [u],
      unit_status: d.status || [], fee_rates: (d.rates || []).map((r) => Object.assign({}, r, { amount: +r.amount })),
      fee_overrides: (d.overrides || []).map((o) => Object.assign({}, o, { amount: +o.amount })),
      levies: (d.levies || []).map((l) => ({ id: l.levy_id, title: l.title, month: l.month })),
      levy_items: (d.levies || []).map((l) => ({ id: l.id, levy_id: l.levy_id, unit_id: u.id, amount: +l.amount })),
      payments, allocations: allocations.map((a) => Object.assign({}, a, { amount: +a.amount })), entries: [], transfers: [], categories: [],
    };
  }

  async function boot() {
    const p = params();
    if (!p.t) return fail('اللينك ده مش كامل. اطلب لينك وحدتك من مسؤول العمارة.');
    try {
      const d = await fetchView(p);
      if (!d) return fail('اللينك ده مش شغال. ممكن يكون اتغيّر — اطلب اللينك الجديد من مسؤول العمارة.');
      V.data = d;
      const db = toDb(d);
      V.ix = L.index(db);
      V.unit = db.units[0];
      const start = V.ix.start;
      if (V.month < start) V.month = start;
      render();
    } catch (e) { fail(e.message || String(e)); }
  }
  function fail(msg) {
    document.body.innerHTML = `<header class="top"><h1>اتحاد العمارة</h1></header><main id="main"><div class="card empty">${esc(msg)}</div></main>`;
  }

  // ------------------------------------------------------------------ build the page
  function summaryCards() {
    const s = L.unitSummary(V.ix, V.unit, V.month);
    const cur = V.data.settings.currency || 'ج.م';
    const lastAhead = s.ahead.length ? s.ahead[s.ahead.length - 1] : null;
    const k1 = s.overdue > 0
      ? `<div class="card kpi bad"><div class="label">عليك متأخرات</div><div class="value">${money(s.overdue)} ${esc(cur)}</div>
          <div class="hint">${s.lateMonths.length ? 'شهور: ' + s.lateMonths.map(L.monthName).join('، ') : 'من رصيد سابق أو مبلغ إضافي'}. سدادها بيخلّي حسابك نضيف.</div></div>`
      : `<div class="card kpi ok"><div class="label">المتأخرات</div><div class="value">مفيش</div><div class="hint">حسابك منتظم لحد ${esc(L.monthName(L.addMonths(V.month, -1)))}.</div></div>`;
    const tm = s.thisMonth;
    const k2 = tm.remaining > 0
      ? `<div class="card kpi warn"><div class="label">صيانة ${esc(L.monthName(V.month))}</div><div class="value">${money(tm.remaining)} ${esc(cur)}</div><div class="hint">لسه مطلوبة${tm.paid > 0 ? ' (اتدفع منها ' + money(tm.paid) + ')' : ''}.</div></div>`
      : `<div class="card kpi ok"><div class="label">صيانة ${esc(L.monthName(V.month))}</div><div class="value">مدفوعة ✓</div><div class="hint">${money(tm.due)} ${esc(cur)}</div></div>`;
    const k3 = lastAhead
      ? `<div class="card kpi ok"><div class="label">مدفوع مقدّمًا</div><div class="value">${s.ahead.length} ${s.ahead.length === 1 ? 'شهر' : s.ahead.length <= 10 ? 'شهور' : 'شهر'}</div><div class="hint">لحد ${esc(L.monthName(lastAhead))}${(s.charges.find((c) => c.month === lastAhead && c.kind === 'month') || {}).remaining > 0 ? ' (الشهر ده اتدفع جزء منه)' : ''}.</div></div>`
      : '';
    return k1 + k2 + k3;
  }

  function monthsTable() {
    const ch = L.charges(V.ix, V.unit, L.addMonths(V.month, 12)).filter((c) => c.month <= V.month || c.paid > 0);
    const rows = ch.slice().reverse().map((c) => {
      const st = c.remaining <= 0 ? (c.month > V.month ? ['ahead', 'مقدّم'] : ['paid', 'مدفوع']) : c.paid > 0 ? ['partial', 'جزء'] : c.month < V.month ? ['late', 'متأخر'] : ['due', 'مطلوب'];
      return `<tr><td>${esc(c.label)}</td><td class="n">${money(c.due)}</td><td class="n">${money(c.paid)}</td><td><span class="pill ${st[0]}">${st[1]}</span></td></tr>`;
    }).join('');
    return `<div class="card"><h2>الشهور والمبالغ</h2><div style="overflow:auto"><table class="t"><thead><tr><th>البند</th><th class="n">المطلوب</th><th class="n">المدفوع</th><th>الحالة</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="empty">لسه مفيش</td></tr>'}</tbody></table></div></div>`;
  }

  function paymentsList() {
    const ps = (V.data.payments || []).slice().reverse();
    return `<div class="card"><h2>مدفوعاتك</h2><ul class="list">${ps.map((p) => {
      const covers = (p.allocations || []).map((a) => (a.opening ? 'رصيد سابق' : a.levy_item_id ? L.levyTitle(V.ix, a.levy_item_id) : L.monthName(a.month))).join('، ');
      return `<li style="cursor:default"><div class="t"><b>${money(p.amount)} ${esc(V.data.settings.currency || '')}</b><span>${esc(String(p.paid_on).slice(0, 10))}${p.receipt_no ? ' • إيصال ' + esc(p.receipt_no) : ''}${covers ? ' • ' + esc(covers) : ''}</span></div></li>`;
    }).join('') || '<div class="empty">لسه مفيش مدفوعات</div>'}</ul></div>`;
  }

  function buildingCard() {
    const b = V.data.building || {};
    const m = V.month, y = m.slice(0, 4);
    const pick = V.bPeriod === 'year' ? (k) => k.slice(0, 4) === y : (k) => k === m;
    const collected = Object.entries(b.collected || {}).filter(([k]) => pick(k)).reduce((s, [, v]) => s + +v, 0);
    const ents = (b.entries || []).filter((e) => pick(e.month));
    const byCat = (type) => Object.entries(ents.filter((e) => e.type === type).reduce((o, e) => { o[e.category] = (o[e.category] || 0) + +e.total; return o; }, {})).sort((a, c) => c[1] - a[1]);
    const exp = byCat('expense'), inc = byCat('income');
    const te = exp.reduce((s, x) => s + x[1], 0), ti = inc.reduce((s, x) => s + x[1], 0);
    const label = V.bPeriod === 'year' ? 'سنة ' + y : L.monthName(m);
    return `<div class="card"><div class="row between"><h2 style="margin:0">مصاريف العمارة — ${esc(label)}</h2></div>
      <div class="seg" style="margin-top:8px"><button class="${V.bPeriod !== 'year' ? 'on' : ''}" onclick="View.period('month')">الشهر</button><button class="${V.bPeriod === 'year' ? 'on' : ''}" onclick="View.period('year')">السنة</button></div>
      <table class="t"><tbody>
        <tr><td>صيانة اتحصّلت</td><td class="n">${money(collected)}</td></tr>
        ${inc.map(([c, v]) => `<tr><td>إيراد: ${esc(c)}</td><td class="n">${money(v)}</td></tr>`).join('')}
        <tr class="total"><td>إجمالي الداخل</td><td class="n">${money(collected + ti)}</td></tr>
        ${exp.map(([c, v]) => `<tr><td>${esc(c)}</td><td class="n">${money(v)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">مفيش مصروفات</td></tr>'}
        <tr class="total"><td>إجمالي المصروفات</td><td class="n">${money(te)}</td></tr>
      </tbody></table><p class="muted small">ملخص عام للعمارة كلها من غير أسماء.</p></div>`;
  }

  function render() {
    const s = V.data.settings, u = V.data.unit;
    document.title = u.name + ' — ' + s.building_name;
    document.body.innerHTML = `<header class="top"><h1>${esc(u.name)}<span class="sub">${esc(s.building_name)}${u.floor ? ' • ' + esc(u.floor) : ''}</span></h1></header>
      <main id="main">
        ${u.person ? `<p class="muted center">${esc(u.person)}</p>` : ''}
        <div class="row between card" style="padding:8px 10px"><button class="btn sec small" onclick="View.shift(-1)">‹ السابق</button><b>${esc(L.monthName(V.month))}</b><button class="btn sec small" onclick="View.shift(1)">التالي ›</button></div>
        ${summaryCards()}
        ${monthsTable()}
        ${paymentsList()}
        ${buildingCard()}
        <div class="btns"><button class="btn sec" onclick="View.pdf()">كشف حساب PDF</button><button class="btn sec" onclick="View.excel()">كشف حساب إكسيل</button></div>
        <p class="muted center small">الصفحة دي للعرض بس. لأي استفسار كلّم مسؤول العمارة.</p>
      </main>`;
  }

  function spec() {
    const st = L.unitStatement(V.ix, V.unit, V.month);
    const s = V.data.settings;
    return { title: 'كشف حساب ' + V.data.unit.name, subtitle: s.building_name + ' — حتى ' + L.monthName(V.month), file: 'كشف حساب ' + V.data.unit.name,
      sections: [{ title: '', columns: ['التاريخ', 'البيان', 'مطلوب', 'مدفوع', 'الرصيد'], numeric: [2, 3, 4],
        rows: st.rows.map((r) => [r.date, r.label, r.debit || '', r.credit || '', r.balance]),
        totals: ['', 'الإجمالي', st.totalDue, st.totalPaid, st.balance] }] };
  }

  root.View = {
    boot,
    shift(n) { const m = L.addMonths(V.month, n); if (m < V.ix.start) return; V.month = m; render(); },
    period(p) { V.bPeriod = p; render(); },
    pdf() { const sp = spec(); E.exportPdf(sp, sp.file, false).catch((e) => alert(e.message)); },
    excel() { const sp = spec(); E.exportExcel(sp, sp.file, false).catch((e) => alert(e.message)); },
  };
  window.addEventListener('hashchange', () => boot());
})(typeof self !== 'undefined' ? self : this);

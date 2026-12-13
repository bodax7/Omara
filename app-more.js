/* اتحاد العمارة — المزيد: الإعدادات، المبالغ، الأدوار والوحدات، المبالغ الإضافية، الأشخاص، التصنيفات، المصروفات الثابتة، الصلاحيات */
(function (root) {
  'use strict';
  const C = root.__AppCore, P = root.__AppPages;
  const { S, L, D, E, esc, attr, $, money, isOwner, today, unitById, holderName, catName, startMonth, KIND, STATUS, RATE, ROLE,
    toast, sheet, closeSheet, act, go, val, num, reload } = C;
  const ownerOnly = () => ({ title: 'المزيد', back: true, body: '<div class="card empty">الجزء ده للمالك بس.</div>' });
  const refreshPage = async (msg) => { await reload(); C.route(); if (msg) toast(msg); };

  // ================================================================== menu
  function pageMore(parts, q) {
    if (parts.length) {
      const f = SUB[parts[0]];
      if (f) return f(parts.slice(1), q);
    }
    const o = isOwner();
    const items = [
      o && ['#/more/building', '🏢', 'إعدادات العمارة', 'الاسم، العملة، رابط صفحة السكان'],
      o && ['#/more/fees', '💰', 'مبالغ الصيانة', 'المقيم، غير المقيم، المصنع… وتغييرها من شهر معيّن'],
      o && ['#/more/structure', '🧱', 'الأدوار والوحدات', 'إضافة أدوار ووحدات ومصنع ومحلات'],
      o && ['#/more/levies', '➕', 'المبالغ الإضافية', 'تطوير، إصلاحات، أحداث نادرة — تتوزع على الوحدات'],
      ['#/more/holders', '💼', 'الأشخاص اللي معاهم الفلوس', 'وإضافة شخص أو البنك'],
      ['#/more/categories', '🏷️', 'تصنيفات وبنود المصروفات والإيرادات', 'إضافة وتعديل'],
      o && ['#/more/recurring', '🗓️', 'المصروفات الثابتة الشهرية', 'البواب، الأسانسير… بتتسجّل بتأكيد منك'],
      o && ['#/more/members', '👥', 'المسؤولين والصلاحيات', 'مين يقدر يسجّل'],
      root.AndroidBridge && root.AndroidBridge.getWaApps ? ['#/more/whatsapp', '💬', 'الواتساب اللي بيبعت', 'تختار تبعت من واتساب ولا واتساب بيزنس'] : null,
      root.AndroidBridge && root.AndroidBridge.setLock ? ['#/more/lock', '🔒', 'قفل التطبيق', 'ببصمة أو رمز الموبايل'] : null,
      o && ['#/more/backup', '💾', 'نسخة احتياطية', 'ملف كامل بكل البيانات'],
      ['#/report/audit', '🕓', 'سجل التعديلات', 'مين عمل إيه وإمتى'],
    ].filter(Boolean);
    const body = `<div class="card"><div class="row"><div class="logo" style="width:48px;height:48px;font-size:24px;margin:0">👤</div>
        <div class="grow"><b>${esc(S.me.name || '')}</b><div class="muted">${esc(S.me.email || '')} • ${esc(ROLE[S.me.role] || '')}</div></div></div></div>
      <div class="card"><ul class="list">${items.map(([h, i, t, s]) => `<li onclick="location.hash='${h}'"><span style="font-size:22px">${i}</span><div class="t"><b>${t}</b><span>${s}</span></div><span class="chev"></span></li>`).join('')}</ul></div>
      ${D.backend.mode === 'demo' ? '<button class="btn sec block" onclick="App.resetDemo()">إعادة البيانات التجريبية من الأول</button><br>' : ''}
      <button class="btn ghost block" onclick="App.signOut()">تسجيل خروج</button>
      <p class="muted center">اتحاد العمارة • إصدار ${esc((root.APP_CONFIG && root.APP_CONFIG.version) || 'تجريبي')}</p>`;
    return { title: 'المزيد', body };
  }
  function resetDemo() { if (confirm('ترجع البيانات التجريبية زي ما كانت؟')) { D.backend.reset(); reload().then(() => { go('#/home'); toast('رجعت البيانات التجريبية'); }); } }

  // ================================================================== building settings
  function pageBuilding() {
    if (!isOwner()) return ownerOnly();
    const s = S.db.settings, cfg = root.APP_CONFIG || {};
    const body = `<div class="card">
      <label class="f"><span>اسم العمارة (بيظهر في الواجهة والإيصالات)</span><input id="st-name" type="text" value="${esc(s.building_name)}"></label>
      <label class="f"><span>العملة</span><input id="st-cur" type="text" value="${esc(s.currency || 'ج.م')}"></label>
      <label class="f"><span>آخر سطر في الإيصال</span><input id="st-foot" type="text" value="${esc(s.receipt_footer || '')}"></label>
      <label class="f"><span>بداية التسجيل</span><input id="st-start" type="month" value="${esc(s.start_month)}">
        <span class="muted">من الشهر ده التطبيق بيحسب الصيانة. المتأخرات القديمة تتحط «رصيد سابق» في كل وحدة.</span></label>
      <label class="f"><span>رابط صفحة السكان</span><input id="st-view" type="text" dir="ltr" value="${esc(s.view_url || '')}" placeholder="${esc(cfg.pagesUrl || 'https://….github.io/…/')}">
        <span class="muted">${cfg.pagesUrl ? 'سيبه فاضي وهيستخدم ' + esc(cfg.pagesUrl) : 'اللينك اللي بيفتح منه السكان كشف حسابهم'}</span></label>
      <button class="btn block" onclick="App.saveBuilding()">حفظ</button></div>`;
    return { title: 'إعدادات العمارة', back: true, body };
  }
  async function saveBuilding() {
    await act(async () => {
      const name = val('st-name'); if (!name) throw new Error('اكتب اسم العمارة');
      const start = val('st-start');
      if (start !== S.db.settings.start_month && (S.db.payments || []).length && !confirm('تغيير بداية التسجيل بيغيّر حساب كل الوحدات. متأكد؟')) return;
      await D.backend.update('settings', 1, { building_name: name, currency: val('st-cur') || 'ج.م', receipt_footer: val('st-foot'), start_month: start || S.db.settings.start_month,
        view_url: val('st-view') || null });
      S.month = null; await refreshPage('اتحفظ ✓');
    });
  }

  // ================================================================== maintenance amounts
  function pageFees() {
    if (!isOwner()) return ownerOnly();
    const latest = C.latestRates();
    const keys = ['resident', 'nonresident', 'factory', 'shop', 'other'];
    const hist = S.ix.rates.slice().reverse();
    const body = `<div class="card"><h2>المبالغ الحالية</h2>
      <p class="muted">كل وحدة بتاخد مبلغها لوحدها: الشقة على حسب مقيم أو غير مقيم، والمصنع والمحلات بمبلغهم. لو غيّرت مبلغ بيتطبق من الشهر اللي تختاره، والشهور القديمة مبتتغيرش.</p>
      ${keys.map((k) => `<label class="f"><span>${RATE[k]}</span><input id="fee-${k}" type="number" inputmode="decimal" step="0.01" value="${latest[k] ? latest[k].amount : 0}"></label>`).join('')}
      <label class="f"><span>يتطبق من شهر</span><input id="fee-from" type="month" value="${S.month}"></label>
      <button class="btn block" onclick="App.saveFees()">حفظ المبالغ</button></div>
      <div class="card"><h2>تاريخ التغييرات</h2><ul class="list">${hist.map((r) => `<li style="cursor:default"><div class="t"><b>${RATE[r.key]}: ${money(r.amount)}</b><span>من ${L.monthName(r.from_month)}</span></div></li>`).join('')}</ul></div>`;
    return { title: 'مبالغ الصيانة', back: true, body };
  }
  async function saveFees() {
    await act(async () => {
      const from = val('fee-from'); if (!from) throw new Error('اختار الشهر');
      const latest = C.latestRates(from);
      const rows = [];
      for (const k of ['resident', 'nonresident', 'factory', 'shop', 'other']) {
        const v = num('fee-' + k);
        if (!latest[k] || L.r2(latest[k].amount) !== v) rows.push({ key: k, amount: v, from_month: from });
      }
      if (!rows.length) return toast('مفيش تغيير');
      await D.backend.insertMany('fee_rates', rows);
      await refreshPage('اتحفظت المبالغ من ' + L.monthName(from) + ' ✓');
    });
  }

  // ================================================================== floors & units
  function pageStructure() {
    if (!isOwner()) return ownerOnly();
    const floors = (S.db.floors || []).slice().sort((a, b) => a.sort - b.sort);
    const body = `<div class="card"><p class="muted">ضيف أدوار ووحدات (شقق، مصنع، محلات…). الوحدة الجديدة بتبدأ مقيمة، وتقدر تغيّرها من صفحتها.</p>
      <button class="btn block" onclick="App.addFloorSheet()">+ دور جديد</button></div>
      ${floors.map((f) => {
        const us = (S.db.units || []).filter((u) => u.floor_id === f.id).sort((a, b) => a.sort - b.sort);
        return `<div class="card"><div class="row between"><h2 style="margin:0">${esc(f.name)}${f.active === false ? ' <span class="pill gray">مخفي</span>' : ''}</h2>
          <div class="btns" style="margin:0"><button class="btn sec small" onclick="App.addUnitsSheet(${f.id})">+ وحدات</button><button class="btn ghost small" onclick="App.renameFloorSheet(${f.id})">✏️</button></div></div>
          <ul class="list">${us.map((u) => `<li onclick="location.hash='#/unit-edit/${u.id}'"><div class="t"><b>${esc(L.shortName(S.ix, u))} <span class="tag">${KIND[u.kind]}</span>${u.active === false ? ' <span class="pill gray">موقوفة</span>' : ''}</b>
            <span>${esc(L.unitContact(u).name || 'بدون اسم')}</span></div><span class="chev"></span></li>`).join('') || '<div class="empty">مفيش وحدات</div>'}</ul></div>`;
      }).join('')}`;
    return { title: 'الأدوار والوحدات', back: true, body };
  }
  function addFloorSheet() {
    const n = (S.db.floors || []).length;
    sheet(`<h2>دور جديد</h2><label class="f"><span>اسم الدور</span><input id="fl-name" type="text" value="${esc(L.floorOrdinal(n))}"></label>
      <div class="two"><label class="f"><span>عدد الوحدات</span><input id="fl-count" type="number" value="8"></label>
      <label class="f"><span>نوعها</span><select id="fl-kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>
      <div class="btns"><button class="btn" onclick="App.addFloor()">إضافة</button><button class="btn ghost" onclick="App.closeSheet()">رجوع</button></div>`);
  }
  async function addFloor() {
    await act(async () => {
      const name = val('fl-name'); if (!name) throw new Error('اكتب اسم الدور');
      const sort = (S.db.floors || []).reduce((m, f) => Math.max(m, f.sort), 0) + 1;
      const f = await D.backend.insert('floors', { name, sort, active: true });
      await createUnits(f.id, Math.max(0, Math.min(50, num('fl-count'))), val('fl-kind'));
      closeSheet(); await refreshPage('اتضاف الدور ✓');
    });
  }
  function addUnitsSheet(floorId) {
    sheet(`<h2>وحدات جديدة</h2><div class="two"><label class="f"><span>العدد</span><input id="un-count" type="number" value="1"></label>
      <label class="f"><span>النوع</span><select id="un-kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>
      <label class="f"><span>الاسم (لو وحدة واحدة)</span><input id="un-name" type="text" placeholder="مثلًا: محل 1 أو المصنع"></label>
      <div class="btns"><button class="btn" onclick="App.addUnits(${floorId})">إضافة</button><button class="btn ghost" onclick="App.closeSheet()">رجوع</button></div>`);
  }
  async function addUnits(floorId) {
    await act(async () => {
      await createUnits(floorId, Math.max(1, Math.min(50, num('un-count'))), val('un-kind'), val('un-name'));
      closeSheet(); await refreshPage('اتضافت ✓');
    });
  }
  /** Apartments are numbered per floor: "الدور الأول نموذج 1" … ; other units get the next free number ("محل 3"). */
  async function createUnits(floorId, count, kind, name) {
    if (!count) return;
    const floor = (S.db.floors || []).find((f) => f.id === floorId) || { name: '' };
    const label = { apartment: 'نموذج', factory: 'مصنع', shop: 'محل', other: 'وحدة' }[kind] || 'وحدة';
    const num = (u) => parseInt(String(u.name).replace(/^.*\D/, ''), 10) || 0;
    const peers = (S.db.units || []).filter((u) => u.kind === kind && (kind !== 'apartment' || u.floor_id === floorId));
    let next = peers.length ? Math.max(...peers.map(num)) + 1 : 1;
    const maxSort = (S.db.units || []).reduce((m, u) => Math.max(m, u.sort || 0), 0);
    const rows = [];
    for (let i = 0; i < count; i++) {
      const auto = kind === 'apartment' ? (floor.name + ' ' + label + ' ' + (next++)).trim() : label + ' ' + (next++);
      rows.push({ floor_id: floorId, name: count === 1 && name ? name : auto, kind, sort: maxSort + i + 1, active: true, opening_balance: 0, contact: 'owner' });
    }
    const made = await D.backend.insertMany('units', rows);
    const st = made.filter((u) => u.kind === 'apartment').map((u) => ({ unit_id: u.id, status: 'resident', from_month: C.currentMonth() }));
    if (st.length) await D.backend.insertMany('unit_status', st);
  }
  function renameFloorSheet(id) {
    const f = S.db.floors.find((x) => x.id === id);
    sheet(`<h2>تعديل الدور</h2><label class="f"><span>الاسم</span><input id="fl-rename" type="text" value="${esc(f.name)}"></label>
      <label class="f"><span>الترتيب</span><input id="fl-sort" type="number" value="${f.sort}"></label>
      <div class="btns"><button class="btn" onclick="App.renameFloor(${id})">حفظ</button>
      <button class="btn ghost" onclick="App.toggleFloor(${id})">${f.active === false ? 'إظهار' : 'إخفاء'} الدور</button></div>`);
  }
  async function renameFloor(id) {
    await act(async () => {
      const f = S.db.floors.find((x) => x.id === id), name = val('fl-rename');
      if (!name) throw new Error('اكتب اسم الدور');
      await D.backend.update('floors', id, { name, sort: num('fl-sort') });
      if (name !== f.name) {
        for (const u of (S.db.units || []).filter((x) => x.floor_id === id && x.name.startsWith(f.name + ' '))) {
          await D.backend.update('units', u.id, { name: name + u.name.slice(f.name.length) });
        }
      }
      closeSheet(); await refreshPage('اتحفظ ✓');
    });
  }
  async function toggleFloor(id) { const f = S.db.floors.find((x) => x.id === id); await act(async () => { await D.backend.update('floors', id, { active: f.active === false }); closeSheet(); await refreshPage(); }); }

  // ------------------------------------------------------------------ one unit (owner)
  function pageUnitEdit([id]) {
    if (!isOwner()) return ownerOnly();
    const u = unitById(id);
    if (!u) return { title: '', back: true, body: '<div class="empty">مش موجودة</div>' };
    const st = u.kind === 'apartment' ? L.statusFor(S.ix, u, S.month) : null;
    const ovs = (S.db.fee_overrides || []).filter((o) => o.unit_id === u.id && !o.cancelled);
    const hist = (S.db.unit_status || []).filter((x) => x.unit_id === u.id).sort((a, b) => (a.from_month < b.from_month ? -1 : 1));
    const body = `<div class="card"><h2>البيانات</h2>
      <div class="two"><label class="f"><span>الاسم</span><input id="ue-name" type="text" value="${esc(u.name)}"></label>
        <label class="f"><span>النوع</span><select id="ue-kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${u.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="f"><span>الدور</span><select id="ue-floor">${(S.db.floors || []).map((f) => `<option value="${f.id}" ${u.floor_id === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
      <div class="two"><label class="f"><span>اسم المالك</span><input id="ue-oname" type="text" value="${esc(u.owner_name || '')}"></label>
        <label class="f"><span>موبايل المالك</span><input id="ue-ophone" type="tel" dir="ltr" value="${esc(u.owner_phone || '')}"></label></div>
      <div class="two"><label class="f"><span>اسم الساكن (لو مأجّرة)</span><input id="ue-tname" type="text" value="${esc(u.tenant_name || '')}"></label>
        <label class="f"><span>موبايل الساكن</span><input id="ue-tphone" type="tel" dir="ltr" value="${esc(u.tenant_phone || '')}"></label></div>
      <label class="f"><span>الرسايل والإيصالات تروح لـ</span><select id="ue-contact"><option value="owner" ${u.contact !== 'tenant' ? 'selected' : ''}>المالك</option><option value="tenant" ${u.contact === 'tenant' ? 'selected' : ''}>الساكن</option></select></label>
      <label class="f"><span>رصيد سابق (متأخرات قبل ${esc(L.monthName(startMonth()))})</span><input id="ue-open" type="number" inputmode="decimal" step="0.01" value="${u.opening_balance || 0}"></label>
      <label class="f"><span>ملاحظات</span><input id="ue-notes" type="text" value="${esc(u.notes || '')}"></label>
      <label class="check"><input id="ue-active" type="checkbox" ${u.active !== false ? 'checked' : ''}><span>الوحدة شغالة (لو اتلغت مبتظهرش ومبتتحسبش)</span></label>
      <button class="btn block" onclick="App.saveUnit(${u.id})">حفظ البيانات</button></div>
      ${u.kind === 'apartment' ? `<div class="card"><h2>مقيم / غير مقيم</h2>
        <p>الحالة في ${esc(L.monthName(S.month))}: <b>${STATUS[st]}</b> — بيدفع ${money(L.monthlyDue(S.ix, u, S.month))}</p>
        <div class="two"><label class="f"><span>تتغير لـ</span><select id="ue-st"><option value="resident">مقيم</option><option value="nonresident" ${st === 'resident' ? 'selected' : ''}>غير مقيم</option></select></label>
          <label class="f"><span>من شهر</span><input id="ue-st-from" type="month" value="${S.month}"></label></div>
        <button class="btn sec block" onclick="App.saveStatus(${u.id})">تغيير الحالة</button>
        <ul class="list">${hist.map((h) => `<li style="cursor:default"><div class="t"><b>${STATUS[h.status]}</b><span>من ${L.monthName(h.from_month)}</span></div></li>`).join('')}</ul></div>` : ''}
      <div class="card"><h2>مبلغ استثنائي</h2><p class="muted">لو الوحدة دي بتدفع مبلغ مختلف (ظرف خاص). بيتطبق على الشهور اللي تحددها بس.</p>
        ${ovs.map((o) => `<div class="check"><div class="grow"><b>${money(o.amount)}</b><div class="muted">من ${L.monthName(o.from_month)}${o.to_month ? ' لحد ' + L.monthName(o.to_month) : ' ومستمر'}${o.note ? ' — ' + esc(o.note) : ''}</div></div>
          <button class="btn ghost small" onclick="App.cancelOverride(${o.id})">إلغاء</button></div>`).join('')}
        <div class="two"><label class="f"><span>المبلغ</span><input id="ov-amount" type="number" inputmode="decimal" step="0.01"></label>
          <label class="f"><span>السبب</span><input id="ov-note" type="text"></label>
          <label class="f"><span>من شهر</span><input id="ov-from" type="month" value="${S.month}"></label>
          <label class="f"><span>لحد شهر (اختياري)</span><input id="ov-to" type="month"></label></div>
        <button class="btn sec block" onclick="App.addOverride(${u.id})">إضافة المبلغ الاستثنائي</button></div>`;
    return { title: 'تعديل ' + u.name, back: true, body };
  }
  async function saveUnit(id) {
    await act(async () => {
      const name = val('ue-name'); if (!name) throw new Error('اكتب الاسم');
      await D.backend.update('units', id, { name, kind: val('ue-kind'), floor_id: +val('ue-floor'), owner_name: val('ue-oname') || null, owner_phone: val('ue-ophone') || null,
        tenant_name: val('ue-tname') || null, tenant_phone: val('ue-tphone') || null, contact: val('ue-contact'), opening_balance: num('ue-open'),
        notes: val('ue-notes') || null, active: $('#ue-active').checked });
      await refreshPage('اتحفظت ✓');
    });
  }
  async function saveStatus(id) {
    await act(async () => {
      const from = val('ue-st-from'); if (!from) throw new Error('اختار الشهر');
      await D.backend.insert('unit_status', { unit_id: id, status: val('ue-st'), from_month: from });
      await refreshPage('اتغيرت الحالة من ' + L.monthName(from) + ' ✓');
    });
  }
  async function addOverride(id) {
    await act(async () => {
      const amount = num('ov-amount'), from = val('ov-from'), to = val('ov-to');
      if (!from) throw new Error('اختار الشهر');
      if (to && to < from) throw new Error('شهر النهاية قبل البداية');
      await D.backend.insert('fee_overrides', { unit_id: id, amount, from_month: from, to_month: to || null, note: val('ov-note') || null, cancelled: false });
      await refreshPage('اتضاف ✓');
    });
  }
  async function cancelOverride(oid) { if (!confirm('تلغي المبلغ الاستثنائي ده؟')) return; await act(async () => { await D.backend.update('fee_overrides', oid, { cancelled: true }); await refreshPage(); }); }

  // ================================================================== extra amounts (levies)
  function pageLevies() {
    if (!isOwner()) return ownerOnly();
    const levies = (S.db.levies || []).slice().sort((a, b) => b.id - a.id);
    const units = L.activeUnits(S.ix);
    const body = `<div class="card"><h2>مبلغ إضافي جديد</h2>
      <p class="muted">للتطوير أو الإصلاحات أو الأحداث النادرة. بيتضاف على الوحدات اللي تختارها، ويظهر في كشف حسابها ويتدفع زي الصيانة.</p>
      <label class="f"><span>العنوان</span><input id="lv-title" type="text" placeholder="مثلًا: دهان السلم"></label>
      <div class="two"><label class="f"><span>الشهر</span><input id="lv-month" type="month" value="${S.month}"></label>
        <label class="f"><span>المبلغ</span><input id="lv-amount" type="number" inputmode="decimal" step="0.01"></label></div>
      <label class="f"><span>الطريقة</span><select id="lv-mode"><option value="each">نفس المبلغ على كل وحدة</option><option value="equal">المبلغ ده إجمالي يتقسم بالتساوي</option></select></label>
      <label class="f"><span>على مين</span><select id="lv-who" onchange="document.getElementById('lv-pick').style.display=this.value==='pick'?'block':'none'">
        <option value="all">كل الوحدات</option><option value="apartment">الشقق بس</option><option value="resident">الشقق المقيمة بس</option><option value="pick">أختار بنفسي</option></select></label>
      <div id="lv-pick" style="display:none;max-height:260px;overflow:auto">${units.map((u) => `<label class="check"><input type="checkbox" class="lv-u" value="${u.id}"><span>${esc(L.shortName(S.ix, u))} <span class="muted">${esc(L.floorName(S.ix, u))}</span></span></label>`).join('')}</div>
      <label class="f"><span>ملاحظة</span><input id="lv-note" type="text"></label>
      <button class="btn block" onclick="App.saveLevy()">إضافة المبلغ</button></div>
      <div class="card"><h2>المبالغ السابقة</h2><ul class="list">${levies.map((l) => {
        const items = (S.db.levy_items || []).filter((x) => x.levy_id === l.id);
        const total = L.sum(items, (x) => x.amount);
        const ids = new Set(items.map((x) => x.id));
        const paid = L.sum((S.ix.allocs || []).filter((a) => ids.has(a.levy_item_id)), (a) => a.amount);
        return `<li style="cursor:default"><div class="t"><b>${esc(l.title)} ${l.cancelled_at ? '<span class="pill cancel">ملغي</span>' : ''}</b>
          <span>${L.monthName(l.month)} • ${items.length} وحدة • الإجمالي ${L.money(total)} • اتحصّل ${L.money(paid)}</span></div>
          ${l.cancelled_at || paid > 0 ? '' : `<button class="btn ghost small" onclick="App.cancelSheet('levies', ${l.id})">إلغاء</button>`}</li>`;
      }).join('') || '<div class="empty">مفيش</div>'}</ul></div>`;
    return { title: 'المبالغ الإضافية', back: true, body };
  }
  async function saveLevy() {
    await act(async () => {
      const title = val('lv-title'), month = val('lv-month'), amount = num('lv-amount'), mode = val('lv-mode'), who = val('lv-who');
      if (!title) throw new Error('اكتب العنوان');
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      let units = L.activeUnits(S.ix);
      if (who === 'apartment') units = units.filter((u) => u.kind === 'apartment');
      if (who === 'resident') units = units.filter((u) => u.kind === 'apartment' && L.statusFor(S.ix, u, month) === 'resident');
      if (who === 'pick') { const ids = new Set([...document.querySelectorAll('.lv-u:checked')].map((x) => +x.value)); units = units.filter((u) => ids.has(u.id)); }
      if (!units.length) throw new Error('مفيش وحدات مختارة');
      const split = L.splitLevy(amount, units.map((u) => u.id), mode);
      if (!confirm(`هيتضاف «${title}» على ${units.length} وحدة — الإجمالي ${L.money(L.sum(split, (x) => x.amount))}. متأكد؟`)) return;
      const lv = await D.backend.insert('levies', { title, month, note: val('lv-note') || null });
      await D.backend.insertMany('levy_items', split.map((x) => ({ levy_id: lv.id, unit_id: x.unit_id, amount: x.amount })));
      await refreshPage('اتضاف المبلغ على ' + units.length + ' وحدة ✓');
    });
  }

  // ================================================================== people holding money
  function pageHoldersAdmin() {
    const hb = L.holderBalances(S.ix);
    const body = `${isOwner() ? `<div class="card"><h2>إضافة شخص أو حساب بنك</h2>
      <div class="two"><label class="f"><span>الاسم</span><input id="h-name" type="text"></label><label class="f"><span>الموبايل</span><input id="h-phone" type="tel" dir="ltr"></label></div>
      <label class="f"><span>النوع</span><select id="h-kind"><option value="person">شخص</option><option value="bank">حساب بنك</option></select></label>
      <button class="btn block" onclick="App.addHolder()">إضافة</button></div>` : ''}
      <div class="card"><h2>الأشخاص</h2><ul class="list">${(S.db.holders || []).map((h) => {
        const b = (hb.holders.find((x) => x.holder.id === h.id) || {}).balance || 0;
        return `<li style="cursor:default"><div class="t"><b>${esc(h.name)} ${h.kind === 'bank' ? '<span class="tag">بنك</span>' : ''} ${h.active === false ? '<span class="pill gray">موقوف</span>' : ''}</b><span>معاه ${L.money(b)}</span></div>
          ${isOwner() ? `<button class="btn ghost small" onclick="App.toggleHolder(${h.id})">${h.active === false ? 'تفعيل' : 'إيقاف'}</button>` : ''}</li>`;
      }).join('') || '<div class="empty">لسه مفيش</div>'}</ul></div>`;
    return { title: 'الأشخاص اللي معاهم الفلوس', back: true, body };
  }
  async function addHolder() {
    await act(async () => {
      const name = val('h-name'); if (!name) throw new Error('اكتب الاسم');
      await D.backend.insert('holders', { name, phone: val('h-phone') || null, kind: val('h-kind'), active: true });
      await refreshPage('اتضاف ✓');
    });
  }
  async function toggleHolder(id) {
    const h = S.db.holders.find((x) => x.id === id);
    await act(async () => { await D.backend.update('holders', id, { active: h.active === false }); await refreshPage(); });
  }

  // ================================================================== categories & items
  function pageCategories(_, q) {
    const type = q.t === 'income' ? 'income' : 'expense';
    const cats = (S.db.categories || []).filter((c) => c.type === type && !c.parent_id).sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const body = `<div class="seg"><button class="${type === 'expense' ? 'on' : ''}" onclick="location.hash='#/more/categories?t=expense'">المصروفات</button>
      <button class="${type === 'income' ? 'on' : ''}" onclick="location.hash='#/more/categories?t=income'">الإيرادات</button></div>
      <button class="btn block" style="margin-bottom:12px" onclick="App.newCatSheet('${type}', null)">+ تصنيف جديد</button>
      ${cats.map((c) => {
        const items = (S.db.categories || []).filter((x) => x.parent_id === c.id);
        return `<div class="card"><div class="row between"><h2 style="margin:0">${esc(c.name)} ${c.active === false ? '<span class="pill gray">مخفي</span>' : ''}</h2>
          <div class="btns" style="margin:0"><button class="btn sec small" onclick="App.newCatSheet('${type}', ${c.id})">+ بند</button>
          ${isOwner() ? `<button class="btn ghost small" onclick="App.editCatSheet(${c.id})">✏️</button>` : ''}</div></div>
          ${items.length ? '<div class="btns">' + items.map((it) => `<span class="pill ${it.active === false ? 'gray' : 'ahead'}" ${isOwner() ? `onclick="App.editCatSheet(${it.id})" style="cursor:pointer"` : ''}>${esc(it.name)}</span>`).join('') + '</div>' : ''}</div>`;
      }).join('')}`;
    return { title: 'التصنيفات والبنود', back: true, body };
  }
  function editCatSheet(id) {
    const c = S.ix.catsById.get(id);
    sheet(`<h2>تعديل «${esc(c.name)}»</h2><label class="f"><span>الاسم</span><input id="cat-rename" type="text" value="${esc(c.name)}"></label>
      <div class="btns"><button class="btn" onclick="App.saveCat(${id})">حفظ</button><button class="btn ghost" onclick="App.toggleCat(${id})">${c.active === false ? 'إظهار' : 'إخفاء'}</button></div>
      <p class="muted">الإخفاء مبيمسحش القديم — بس مش هيظهر في الاختيارات.</p>`);
  }
  async function saveCat(id) { await act(async () => { await D.backend.update('categories', id, { name: val('cat-rename') }); closeSheet(); await refreshPage('اتحفظ ✓'); }); }
  async function toggleCat(id) { const c = S.ix.catsById.get(id); await act(async () => { await D.backend.update('categories', id, { active: c.active === false }); closeSheet(); await refreshPage(); }); }

  // ================================================================== fixed monthly expenses
  function pageRecurring() {
    if (!isOwner()) return ownerOnly();
    const list = S.db.recurring || [];
    const body = `<div class="card"><h2>مصروف ثابت جديد</h2><p class="muted">كل شهر يظهرلك تنبيه في الرئيسية تراجع المبلغ وتسجّله بضغطة.</p>
      <label class="f"><span>الاسم</span><input id="rc-title" type="text" placeholder="مثلًا: مرتب البواب"></label>
      <div class="two"><label class="f"><span>المبلغ</span><input id="rc-amount" type="number" inputmode="decimal"></label><label class="f"><span>يوم في الشهر</span><input id="rc-day" type="number" value="1" min="1" max="28"></label></div>
      <label class="f"><span>التصنيف</span><select id="rc-cat" onchange="App.rcCat(this.value)">${C.catOptions('expense', '')}</select></label>
      <label class="f"><span>البند</span><select id="rc-item"><option value="">— بدون بند —</option></select></label>
      <label class="f"><span>من فلوس مين</span><select id="rc-holder">${C.holderOptions('', true)}</select></label>
      <button class="btn block" onclick="App.addRecurring()">إضافة</button></div>
      <div class="card"><h2>الموجود</h2><ul class="list">${list.map((r) => `<li style="cursor:default"><div class="t"><b>${esc(r.title)} — ${money(r.amount)} ${r.active ? '' : '<span class="pill gray">موقوف</span>'}</b>
        <span>${esc(catName(r.category_id))} • يوم ${r.day} • ${esc(holderName(r.holder_id))}</span></div>
        <button class="btn ghost small" onclick="App.toggleRecurring(${r.id})">${r.active ? 'إيقاف' : 'تشغيل'}</button></li>`).join('') || '<div class="empty">مفيش</div>'}</ul></div>`;
    return { title: 'المصروفات الثابتة', back: true, body };
  }
  function rcCat(v) { const el = $('#rc-item'); if (el) el.innerHTML = C.catOptions('expense', '', v); }
  async function addRecurring() {
    await act(async () => {
      const title = val('rc-title'), amount = num('rc-amount'), day = Math.max(1, Math.min(28, num('rc-day') || 1));
      if (!title) throw new Error('اكتب الاسم'); if (!val('rc-cat')) throw new Error('اختار التصنيف');
      await D.backend.insert('recurring', { type: 'expense', title, amount, day, category_id: +val('rc-cat'), item_id: val('rc-item') ? +val('rc-item') : null,
        holder_id: val('rc-holder') ? +val('rc-holder') : null, active: true });
      await refreshPage('اتضاف ✓');
    });
  }
  async function toggleRecurring(id) { const r = S.db.recurring.find((x) => x.id === id); await act(async () => { await D.backend.update('recurring', id, { active: !r.active }); await refreshPage(); }); }

  // ================================================================== members & permissions
  function pageMembers() {
    if (!isOwner()) return ownerOnly();
    const ms = (S.db.members || []).slice().sort((a, b) => ['pending', 'owner', 'editor', 'disabled'].indexOf(a.role) - ['pending', 'owner', 'editor', 'disabled'].indexOf(b.role));
    const body = `<div class="card"><h2>إزاي حد ينضم؟</h2><p class="small">١) يثبّت التطبيق. ٢) يختار «حساب جديد» ويكتب اسمه وإيميله. ٣) يظهر هنا «مستني موافقة» وانت تختار صلاحيته.</p>
      <p class="small"><b>مسؤول تسجيل</b>: يسجّل دفع ومصروف وإيراد وتحويل ويلغي عملية (الإلغاء بيتسجّل باسمه). <b>المالك</b>: كل حاجة + الإعدادات والمبالغ والوحدات والصلاحيات.</p></div>
      <div class="card"><ul class="list">${ms.map((m) => `<li style="cursor:default"><div class="t"><b>${esc(m.name || '')} ${m.user_id === S.me.user_id ? '<span class="tag">انت</span>' : ''}</b><span dir="ltr">${esc(m.email || '')}</span></div>
        <select style="width:auto;min-height:38px" onchange="App.setRole('${m.user_id}', this.value)" ${m.user_id === S.me.user_id ? 'disabled' : ''}>
          ${['pending', 'editor', 'owner', 'disabled'].map((r) => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select></li>`).join('')}</ul></div>`;
    return { title: 'المسؤولين والصلاحيات', back: true, body };
  }
  async function setRole(uid, role) {
    if (role === 'owner' && !confirm('المالك بيقدر يغيّر كل حاجة. تدّيله الصلاحية دي؟')) { C.route(); return; }
    await act(async () => { await D.backend.update('members', uid, { role }); await refreshPage('اتحفظت الصلاحية ✓'); });
  }

  // ================================================================== lock & backup
  function pageLock() {
    const B = root.AndroidBridge;
    const on = B && B.getLock && B.getLock();
    const body = `<div class="card"><p>لما يكون شغال، التطبيق بيطلب البصمة أو رمز الموبايل كل ما يتفتح.</p>
      <label class="check"><input type="checkbox" ${on ? 'checked' : ''} onchange="App.setLock(this.checked)"><span>قفل التطبيق</span></label></div>`;
    return { title: 'قفل التطبيق', back: true, body };
  }
  function setLock(on) { if (root.AndroidBridge && root.AndroidBridge.setLock) { root.AndroidBridge.setLock(!!on); toast(on ? 'القفل اشتغل' : 'القفل اتلغى'); } }

  function pageWhatsApp() {
    const B = root.AndroidBridge;
    let info = { whatsapp: false, business: false, choice: 'ask' };
    try { info = JSON.parse(B.getWaApps()); } catch (e) { /* keep defaults */ }
    const opts = [
      ['ask', 'اسألني كل مرة', 'قبل كل رسالة تختار تبعت من أنهي واحد', true],
      ['whatsapp', 'واتساب', info.whatsapp ? 'كل الرسايل تطلع منه على طول' : 'مش متثبّت على الموبايل', info.whatsapp],
      ['business', 'واتساب بيزنس', info.business ? 'كل الرسايل تطلع منه على طول' : 'مش متثبّت على الموبايل', info.business],
    ];
    const body = `<div class="card"><p>الإيصالات والتذكيرات تتبعت من أنهي واتساب؟</p>
      ${opts.map(([k, t, d, ok]) => `<label class="check"><input type="radio" name="wa" value="${k}" ${info.choice === k ? 'checked' : ''} ${ok ? '' : 'disabled'} onchange="App.setWaApp(this.value)">
        <span><b>${t}</b><br><span class="muted small">${d}</span></span></label>`).join('')}
      <p class="muted small">الاختيار ده محفوظ على الموبايل ده بس، وكل مسؤول بيختار على موبايله.</p></div>`;
    return { title: 'الواتساب اللي بيبعت', back: true, body };
  }
  function setWaApp(v) { if (root.AndroidBridge && root.AndroidBridge.setWaApp) { root.AndroidBridge.setWaApp(v); toast('اتحفظ ✓'); } }

  function pageBackup() {
    if (!isOwner()) return ownerOnly();
    const last = localStorage.getItem('emara.lastBackup');
    const body = `<div class="card"><p>البيانات كلها محفوظة أونلاين. وكمان موبايل المالك بيحفظ نسخة كاملة كل يوم أول ما يفتح التطبيق في «التنزيلات».</p>
      <p class="muted">آخر نسخة تلقائية: ${last ? esc(C.fmtDate(last)) : 'لسه'}</p>
      <button class="btn block" onclick="App.backupNow()">حفظ نسخة كاملة دلوقتي</button>
      <button class="btn sec block" style="margin-top:8px" onclick="App.backupExcel()">كل الحركة في ملف إكسيل</button></div>`;
    return { title: 'نسخة احتياطية', back: true, body };
  }
  function backupNow() {
    const json = JSON.stringify({ exported_at: new Date().toISOString(), data: S.db });
    E.saveFile('نسخة العمارة ' + today() + '.json', 'application/json', btoa(unescape(encodeURIComponent(json))), true);
    localStorage.setItem('emara.lastBackup', today());
  }
  async function backupExcel() {
    await act(async () => {
      const unitName = (id) => (unitById(id) || {}).name || '';
      const spec = { title: 'كل حركة ' + S.db.settings.building_name, subtitle: 'حتى ' + C.fmtDate(today()), sheetPerSection: true, file: 'كل الحركة ' + today(), sections: [
        { title: 'الدفعات', columns: ['رقم', 'التاريخ', 'الوحدة', 'المبلغ', 'إيصال', 'مع', 'طريقة', 'ملغية', 'سبب الإلغاء'],
          rows: (S.db.payments || []).map((p) => [p.id, p.paid_on, unitName(p.unit_id), p.amount, p.receipt_no || '', holderName(p.holder_id), C.METHOD[p.method] || '', p.cancelled_at ? 'نعم' : '', p.cancel_reason || '']) },
        { title: 'توزيع الدفعات', columns: ['رقم الدفعة', 'الشهر', 'مبلغ إضافي', 'رصيد سابق', 'المبلغ'],
          rows: (S.db.allocations || []).map((a) => [a.payment_id, a.month || '', a.levy_item_id ? C.levyTitle(a.levy_item_id) : '', a.opening ? 'نعم' : '', a.amount]) },
        { title: 'المصروفات والإيرادات', columns: ['رقم', 'التاريخ', 'النوع', 'التصنيف', 'البند', 'الوصف', 'المبلغ', 'مع', 'ملغي'],
          rows: (S.db.entries || []).map((e) => [e.id, e.entry_date, e.type === 'expense' ? 'مصروف' : 'إيراد', catName(e.category_id), catName(e.item_id), e.description || '', e.amount, holderName(e.holder_id), e.cancelled_at ? 'نعم' : '']) },
        { title: 'التحويلات', columns: ['رقم', 'التاريخ', 'من', 'إلى', 'المبلغ', 'ملغي'],
          rows: (S.db.transfers || []).map((t) => [t.id, t.transfer_date, holderName(t.from_holder), holderName(t.to_holder), t.amount, t.cancelled_at ? 'نعم' : '']) },
        { title: 'الوحدات', columns: ['الوحدة', 'الدور', 'النوع', 'المالك', 'موبايل المالك', 'الساكن', 'موبايل الساكن', 'رصيد سابق'],
          rows: L.activeUnits(S.ix).map((u) => [u.name, L.floorName(S.ix, u), KIND[u.kind], u.owner_name || '', u.owner_phone || '', u.tenant_name || '', u.tenant_phone || '', u.opening_balance || 0]) },
      ] };
      await E.exportExcel(spec, spec.file, true);
    });
  }

  const SUB = { building: pageBuilding, fees: pageFees, structure: pageStructure, levies: pageLevies, holders: pageHoldersAdmin, categories: pageCategories,
    recurring: pageRecurring, members: pageMembers, lock: pageLock, whatsapp: pageWhatsApp, backup: pageBackup };
  Object.assign(P, { more: pageMore, 'unit-edit': pageUnitEdit });
  Object.assign(root.App, { resetDemo, saveBuilding, saveFees, addFloorSheet, addFloor, addUnitsSheet, addUnits, renameFloorSheet, renameFloor, toggleFloor,
    saveUnit, saveStatus, addOverride, cancelOverride, saveLevy, addHolder, toggleHolder, editCatSheet, saveCat, toggleCat, rcCat, addRecurring, toggleRecurring,
    setRole, setLock, setWaApp, backupNow, backupExcel });
})(typeof self !== 'undefined' ? self : this);

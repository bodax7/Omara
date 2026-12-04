/* اتحاد العمارة — تسجيل الدفع والإيصالات والمصروفات والإيرادات والتحويلات */
(function (root) {
  'use strict';
  const C = root.__AppCore, P = root.__AppPages;
  const { S, L, D, E, esc, attr, $, money, plain, isOwner, today, unitById, holderName, memberName, catName, fmtDate, fmtTime,
    METHOD, toast, sheet, closeSheet, act, go, val, num, reload } = C;

  // ================================================================== record a payment
  function unitOptions(selected) {
    const floors = (S.db.floors || []).filter((f) => f.active !== false).sort((a, b) => a.sort - b.sort);
    const units = L.activeUnits(S.ix);
    return '<option value="">— اختار الوحدة —</option>' + floors.map((f) => {
      const us = units.filter((u) => u.floor_id === f.id);
      if (!us.length) return '';
      return `<optgroup label="${esc(f.name)}">` + us.map((u) => {
        const c = L.unitContact(u);
        return `<option value="${u.id}" ${+selected === u.id ? 'selected' : ''}>${esc(u.name)}${c.name ? ' — ' + esc(c.name) : ''}</option>`;
      }).join('') + '</optgroup>';
    }).join('');
  }
  function holderOptions(selected, withNone) {
    const hs = (S.db.holders || []).filter((h) => h.active !== false);
    return (withNone ? '<option value="">— مش محدد —</option>' : '') + hs.map((h) => `<option value="${h.id}" ${+selected === h.id ? 'selected' : ''}>${esc(h.name)}</option>`).join('');
  }
  function defaultHolder() {
    const hs = (S.db.holders || []).filter((h) => h.active !== false);
    const mine = hs.find((h) => S.me && h.name && S.me.name && h.name.trim() === S.me.name.trim());
    return (mine || hs[0] || {}).id || '';
  }

  function pagePay(_, q) {
    if (!S.form || S.form.kind !== 'pay' || (q.unit && +q.unit !== +S.form.unit_id)) {
      S.form = { kind: 'pay', unit_id: q.unit ? +q.unit : '', date: today(), receipt_no: L.nextReceiptNo(S.db), holder_id: defaultHolder(),
        method: 'cash', payer: '', note: '', photo: null, photoUrl: '', amount: 0, items: [] };
      if (S.form.unit_id) prepareUnit(true);
    }
    const f = S.form;
    const u = f.unit_id ? unitById(f.unit_id) : null;
    const allocated = L.sum(f.items.filter((i) => i.checked), (i) => i.amount);
    const diff = L.r2(f.amount - allocated);
    const body = `
      <div class="card">
        <label class="f"><span>الوحدة</span><select id="pay-unit" onchange="App.payUnit(this.value)">${unitOptions(f.unit_id)}</select></label>
        ${u ? unitHint(u) : ''}
        <div class="two">
          <label class="f"><span>المبلغ المدفوع</span><input id="pay-amount" type="number" inputmode="decimal" min="0" step="0.01" value="${f.amount || ''}" oninput="App.payAmount(this.value)"></label>
          <label class="f"><span>التاريخ</span><input id="pay-date" type="date" value="${f.date}" onchange="App.payField('date', this.value)"></label>
        </div>
      </div>
      ${u ? `<div class="card"><h2>عن أنهي شهور؟</h2>
        <p class="muted">اتختار تلقائي من الأقدم للأحدث، وتقدر تعدّل. علّم على أي شهر أو غيّر مبلغه.</p>
        <div id="alloc-list">${allocList(f)}</div>
        <div class="total-line ${diff < 0 ? 'bad' : ''}" id="alloc-total">${allocTotal(f)}</div></div>` : ''}
      <div class="card">
        <div class="two">
          <label class="f"><span>رقم الإيصال</span><input id="pay-receipt" type="text" inputmode="numeric" value="${esc(f.receipt_no)}" oninput="App.payField('receipt_no', this.value)"></label>
          <label class="f"><span>طريقة الدفع</span><select onchange="App.payField('method', this.value)">${Object.entries(METHOD).map(([k, v]) => `<option value="${k}" ${f.method === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        </div>
        <label class="f"><span>الفلوس مع مين</span><select onchange="App.payField('holder_id', this.value)">${holderOptions(f.holder_id, true)}</select>
          ${!(S.db.holders || []).length ? '<span class="muted">' + (isOwner() ? '<a href="#/more/holders">أضف الأشخاص اللي معاهم الفلوس</a>' : 'المالك لسه مضافش أشخاص') + '</span>' : ''}</label>
        <label class="f"><span>اسم اللي دفع (لو غير صاحب الوحدة)</span><input type="text" value="${esc(f.payer)}" oninput="App.payField('payer', this.value)"></label>
        <label class="f"><span>ملاحظة</span><input type="text" value="${esc(f.note)}" oninput="App.payField('note', this.value)"></label>
        ${photoPicker('pay')}
      </div>
      <button class="btn green block" onclick="App.savePayment()" ${u ? '' : 'disabled'}>حفظ الدفعة</button>
      <p class="muted center">بعد الحفظ هيظهرلك الإيصال وزرار «ابعت الإيصال على واتساب».</p>`;
    return { title: 'تسجيل دفع', back: true, body };
  }
  function unitHint(u) {
    const s = L.unitSummary(S.ix, u, S.month);
    return `<div class="alert ${s.overdue > 0 ? 'bad' : 'info'}" style="cursor:default"><div class="grow small">
      صيانة الشهر ${plain(s.thisMonth.due)}${s.thisMonth.paid ? ' (اتدفع ' + plain(s.thisMonth.paid) + ')' : ''}
      ${s.overdue > 0 ? '<br><b>متأخر ' + plain(s.overdue) + '</b>' : ''}${s.ahead.length ? '<br>دافع مقدّم لحد ' + L.monthName(s.ahead[s.ahead.length - 1]) : ''}</div></div>`;
  }
  /** Fills the months list for the chosen unit; the amount starts as everything owed until this month. */
  function prepareUnit(setAmount) {
    const f = S.form, u = unitById(f.unit_id);
    if (!u) { f.items = []; return; }
    const choices = L.allocationChoices(S.ix, u, S.month);
    f.choices = choices;
    if (setAmount) {
      const owed = L.sum(choices.filter((c) => !c.label.includes('(مقدّم)')), (c) => c.remaining);
      f.amount = owed > 0 ? owed : (choices[0] ? choices[0].remaining : 0);
    }
    applySuggestion();
  }
  function applySuggestion() {
    const f = S.form, u = unitById(f.unit_id);
    const sug = L.suggestAllocation(S.ix, u, f.amount || 0, S.month);
    const byKey = new Map(sug.items.map((i) => [i.key, i.amount]));
    f.items = (f.choices || []).map((c) => ({ ...c, checked: byKey.has(c.key), amount: byKey.get(c.key) || 0 }));
    // months further ahead than the list (very large advance payments)
    for (const i of sug.items) if (!f.items.some((x) => x.key === i.key)) f.items.push({ ...i, checked: true });
  }
  function allocList(f) {
    if (!f.items.length) return '<div class="empty">مفيش حاجة مستحقة على الوحدة دي</div>';
    return f.items.map((it, i) => `<div class="check">
      <input type="checkbox" ${it.checked ? 'checked' : ''} onchange="App.allocToggle(${i}, this.checked)">
      <div class="grow"><b class="small">${esc(it.label)}</b><div class="muted">المطلوب ${L.money(it.remaining)}</div></div>
      <div style="width:110px"><input type="number" inputmode="decimal" step="0.01" min="0" value="${it.checked ? it.amount : ''}" ${it.checked ? '' : 'disabled'} oninput="App.allocAmount(${i}, this.value)"></div></div>`).join('');
  }
  function allocTotal(f) {
    const allocated = L.sum(f.items.filter((i) => i.checked), (i) => i.amount);
    const diff = L.r2(f.amount - allocated);
    if (diff < -0.001) return `<span>الموزّع ${L.money(allocated)}</span><span>أكبر من المدفوع بـ ${L.money(-diff)} — عدّل</span>`;
    if (diff > 0.001) return `<span>الموزّع ${L.money(allocated)}</span><span>${L.money(diff)} رصيد للوحدة</span>`;
    return `<span>الموزّع ${L.money(allocated)}</span><span>✓ مظبوط</span>`;
  }
  function refreshAlloc() {
    const el = $('#alloc-list'); if (el) el.innerHTML = allocList(S.form);
    refreshTotal();
  }
  function refreshTotal() {
    const t = $('#alloc-total'); if (!t) return;
    const f = S.form; const diff = L.r2(f.amount - L.sum(f.items.filter((i) => i.checked), (i) => i.amount));
    t.className = 'total-line' + (diff < -0.001 ? ' bad' : ''); t.innerHTML = allocTotal(f);
  }
  function payUnit(v) { S.form.unit_id = v ? +v : ''; prepareUnit(true); C.route(); }
  function payAmount(v) { S.form.amount = L.r2(parseFloat(v) || 0); if (S.form.unit_id) { applySuggestion(); refreshAlloc(); } }
  function payField(k, v) { S.form[k] = v; }
  function allocToggle(i, on) {
    const it = S.form.items[i]; it.checked = on;
    if (on) {
      const used = L.sum(S.form.items.filter((x, j) => x.checked && j !== i), (x) => x.amount);
      it.amount = L.r2(Math.max(0, Math.min(it.remaining, S.form.amount - used))) || it.remaining;
    } else it.amount = 0;
    refreshAlloc();
  }
  function allocAmount(i, v) { S.form.items[i].amount = L.r2(parseFloat(v) || 0); refreshTotal(); }

  async function savePayment() {
    await act(async () => {
      const f = S.form;
      if (!f.unit_id) throw new Error('اختار الوحدة');
      if (!(f.amount > 0)) throw new Error('اكتب المبلغ');
      const items = f.items.filter((i) => i.checked && i.amount > 0);
      const allocated = L.sum(items, (i) => i.amount);
      if (allocated > f.amount + 0.001) throw new Error('الموزّع على الشهور أكبر من المبلغ المدفوع');
      for (const i of items) if (i.amount > i.remaining + 0.001) throw new Error('مبلغ «' + i.label + '» أكبر من المطلوب');
      const dupe = (S.db.payments || []).find((p) => !p.cancelled_at && f.receipt_no && String(p.receipt_no) === String(f.receipt_no).trim());
      if (dupe && !confirm('رقم الإيصال ' + f.receipt_no + ' مستخدم قبل كده. تسجّل برضه؟')) return;
      let photo = null;
      if (f.photo) photo = await D.backend.upload(f.photo, 'jpg');
      const p = { unit_id: f.unit_id, paid_on: f.date || today(), amount: f.amount, receipt_no: String(f.receipt_no || '').trim(), photo,
        holder_id: f.holder_id ? +f.holder_id : null, method: f.method, payer_name: f.payer || null, note: f.note || null };
      const id = await D.backend.recordPayment(p, items.map((i) => ({ month: i.month, levy_item_id: i.levy_item_id, opening: i.opening, amount: i.amount })));
      S.form = null;
      await reload();
      toast('اتسجّلت الدفعة ✓');
      go('#/payment/' + id + '?new=1');
    });
  }

  // ------------------------------------------------------------------ photos
  function photoPicker(kind) {
    const f = S.form;
    return `<div class="photo-pick" onclick="document.getElementById('photo-in').click()">
      ${f.photoUrl ? `<img src="${f.photoUrl}" alt="">` : '📷 صورة الإيصال / الفاتورة (اختياري)'}
      <input id="photo-in" type="file" accept="image/*" style="display:none" onchange="App.pickPhoto(this.files[0])"></div>
      ${f.photoUrl ? '<button class="btn ghost small" onclick="App.dropPhoto()" style="margin-top:6px">شيل الصورة</button>' : ''}`;
  }
  async function pickPhoto(file) {
    if (!file) return;
    await act(async () => {
      const blob = await E.compressImage(file);
      S.form.photo = blob; S.form.photoUrl = URL.createObjectURL(blob);
      C.route();
    });
  }
  function dropPhoto() { S.form.photo = null; S.form.photoUrl = ''; C.route(); }
  async function openPhoto(path) {
    await act(async () => {
      const url = await D.backend.fileUrl(path);
      sheet(`<h2>الصورة</h2><img src="${esc(url)}" style="width:100%;border-radius:12px"><div class="btns"><button class="btn" onclick="App.closeSheet()">إغلاق</button></div>`);
    });
  }

  // ================================================================== payment & receipt
  function receiptData(p) {
    const u = unitById(p.unit_id) || { name: '' };
    const c = L.unitContact(u);
    const al = (S.db.allocations || []).filter((a) => a.payment_id === p.id);
    const covers = al.map((a) => (a.opening ? 'رصيد سابق' : a.levy_item_id ? levyTitle(a.levy_item_id) : L.monthName(a.month)) + ' — ' + L.money(a.amount));
    const rest = L.r2(p.amount - L.sum(al, (a) => a.amount));
    if (rest > 0.001) covers.push('رصيد مقدّم — ' + L.money(rest));
    return { building: S.db.settings.building_name, receiptNo: p.receipt_no, date: C.fmtDate(p.paid_on), unit: u.name, floor: u.name.includes(L.floorName(S.ix, u)) ? '' : L.floorName(S.ix, u),
      person: p.payer_name || c.name, amount: L.money(p.amount), currency: C.cur(), covers, method: METHOD[p.method] || '',
      holder: p.holder_id ? holderName(p.holder_id) : '', by: memberName(p.created_by), footer: S.db.settings.receipt_footer, cancelled: !!p.cancelled_at,
      phone: c.phone, name: c.name, coversShort: al.map((a) => (a.opening ? 'رصيد سابق' : a.levy_item_id ? levyTitle(a.levy_item_id) : L.monthName(a.month))) };
  }
  function levyTitle(itemId) {
    const li = (S.db.levy_items || []).find((x) => x.id === itemId);
    const l = li && (S.db.levies || []).find((x) => x.id === li.levy_id);
    return l ? l.title : 'مبلغ إضافي';
  }
  function pagePayment([id], q) {
    const p = (S.db.payments || []).find((x) => x.id === +id);
    if (!p) return { title: 'الدفعة', back: true, body: '<div class="empty">مش موجودة</div>' };
    const r = receiptData(p);
    const body = `
      ${q.new ? '<div class="alert info" style="cursor:default"><span style="font-size:22px">✅</span><div class="grow"><b>اتسجّلت الدفعة</b>ابعت الإيصال للساكن، ولما تسلّمه الإيصال الورقي علّم «اتسلّم باليد».</div></div>' : ''}
      <div class="card"><img class="receipt-img" id="receipt-img" alt="الإيصال"></div>
      ${p.cancelled_at ? `<div class="alert bad" style="cursor:default"><div class="grow"><b>العملية دي ملغية</b>${esc(p.cancel_reason || '')} — ${fmtTime(p.cancelled_at)} بواسطة ${esc(memberName(p.cancelled_by))}</div></div>` : `
      <div class="card">
        <button class="btn wa block" onclick="App.sendReceipt(${p.id})">📲 ابعت الإيصال على واتساب ${p.sent_at ? '(اتبعت ✓)' : ''}</button>
        <div class="row" style="margin-top:10px">
          <div class="grow">${p.handed_at ? '✅ اتسلّم الإيصال الورقي باليد<div class="muted">' + fmtTime(p.handed_at) + '</div>' : '⏳ لسه متسلّمش الإيصال الورقي'}</div>
          ${p.handed_at ? '' : `<button class="btn green" onclick="App.markHanded(${p.id})">اتسلّم باليد ✓</button>`}</div>
        ${!r.phone ? '<p class="muted">مفيش رقم موبايل للوحدة دي — ' + (isOwner() ? '<a href="#/unit-edit/' + p.unit_id + '">أضفه</a>' : 'المالك يضيفه') + '</p>' : ''}
      </div>`}
      <div class="card small">
        <div class="row between"><span>سجّلها</span><b>${esc(memberName(p.created_by))} — ${fmtTime(p.created_at)}</b></div>
        ${p.sent_at ? `<div class="row between"><span>اتبعتت واتساب</span><b>${fmtTime(p.sent_at)}</b></div>` : ''}
        ${p.note ? `<div class="row between"><span>ملاحظة</span><b>${esc(p.note)}</b></div>` : ''}
        <div class="btns">${p.photo ? `<button class="btn sec small" onclick='App.openPhoto(${attr(p.photo)})'>🖼️ صورة الإيصال الورقي</button>` : ''}
          <a class="btn sec small" href="#/unit/${p.unit_id}">الوحدة</a>
          <button class="btn sec small" onclick="App.saveReceiptImage(${p.id})">حفظ صورة الإيصال</button>
          ${p.cancelled_at ? '' : `<button class="btn ghost small" style="color:var(--bad)" onclick="App.cancelSheet('payments', ${p.id})">إلغاء العملية</button>`}</div>
      </div>`;
    return { title: 'إيصال رقم ' + (p.receipt_no || p.id), back: true, body, after: () => { const img = $('#receipt-img'); if (img) img.src = E.receiptPng(r); } };
  }
  function receiptText(p, r) {
    return `السلام عليكم ${r.name ? 'أ/ ' + r.name : ''}\nتم استلام ${r.amount} ${r.currency} صيانة ${r.unit} (${r.building})` +
      (r.coversShort.length ? `\nعن: ${r.coversShort.join('، ')}` : '') + `\nرقم الإيصال: ${p.receipt_no || '-'} — بتاريخ ${r.date}` +
      `\nكشف حسابك: ${C.residentLink(unitById(p.unit_id))}\nشكرًا لحضرتك`;
  }
  async function sendReceipt(id) {
    await act(async () => {
      const p = S.db.payments.find((x) => x.id === id), r = receiptData(p);
      if (!r.phone) throw new Error('مفيش رقم موبايل للوحدة دي');
      E.whatsapp(r.phone, receiptText(p, r), E.receiptPng(r));
      if (!p.sent_at) { await D.backend.update('payments', id, { sent_at: new Date().toISOString() }); await reload(); C.route(); }
    });
  }
  async function markHanded(id) {
    await act(async () => { await D.backend.update('payments', id, { handed_at: new Date().toISOString() }); await reload(); C.route(); toast('تمام — اتسلّم ✓'); });
  }
  function saveReceiptImage(id) {
    const p = S.db.payments.find((x) => x.id === id), r = receiptData(p);
    E.saveFile('إيصال ' + (p.receipt_no || id) + ' - ' + r.unit + '.png', 'image/png', E.receiptPng(r).split(',')[1], true);
  }

  /** Cancelling keeps the record (and who cancelled it) — nothing is ever deleted. */
  function cancelSheet(table, id) {
    sheet(`<h2>إلغاء العملية</h2><p class="muted">العملية هتفضل ظاهرة في السجل على إنها ملغية، ومش هتدخل في أي حساب. مينفعش ترجع بعد الإلغاء.</p>
      <label class="f"><span>السبب</span><input id="cancel-reason" type="text" placeholder="مثلًا: اتسجّلت غلط"></label>
      <div class="btns"><button class="btn bad" onclick="App.doCancel('${table}', ${id})">إلغاء العملية</button><button class="btn ghost" onclick="App.closeSheet()">رجوع</button></div>`);
  }
  async function doCancel(table, id) {
    await act(async () => {
      const reason = val('cancel-reason');
      if (!reason) throw new Error('اكتب سبب الإلغاء');
      await D.backend.update(table, id, { cancelled_at: new Date().toISOString(), cancel_reason: reason });
      closeSheet(); await reload(); C.route(); toast('اتلغت العملية');
    });
  }

  function pageReceipts() {
    const list = L.receiptsPending(S.ix).sort((a, b) => b.id - a.id);
    const body = `<div class="card"><p class="muted">الإيصالات اللي لسه متبعتتش على واتساب أو متسلّمتش باليد.</p>
      ${list.length ? '<ul class="list">' + list.map(C.payLi).join('') + '</ul>' : '<div class="empty">كل الإيصالات اتبعتت واتسلّمت ✓</div>'}</div>`;
    return { title: 'إيصالات مستنية', back: true, body };
  }

  // ================================================================== movements list
  function pageMoves(_, q) {
    const t = q.t || 'pay';
    const m = q.m || S.month;
    const inMonth = (d) => String(d).slice(0, 7) === m;
    let rows = '', total = 0;
    if (t === 'pay') {
      const ps = (S.db.payments || []).filter((p) => inMonth(p.paid_on)).sort((a, b) => b.id - a.id);
      total = L.sum(ps.filter((p) => !p.cancelled_at), (p) => p.amount);
      rows = ps.map(C.payLi).join('');
    } else if (t === 'expense' || t === 'income') {
      const es = (S.db.entries || []).filter((e) => e.type === t && inMonth(e.entry_date)).sort((a, b) => (b.entry_date > a.entry_date ? 1 : -1) || b.id - a.id);
      total = L.sum(es.filter((e) => !e.cancelled_at), (e) => e.amount);
      rows = es.map((e) => `<li onclick="location.hash='#/entry-view/${e.id}'"><div class="t"><b>${money(e.amount)} — ${esc(catName(e.category_id) || 'بدون تصنيف')}${e.item_id ? ' / ' + esc(catName(e.item_id)) : ''}</b>
        <span>${fmtDate(e.entry_date)}${e.description ? ' • ' + esc(e.description) : ''} • ${esc(holderName(e.holder_id))}</span></div>${e.cancelled_at ? '<span class="pill cancel">ملغي</span>' : ''}${e.photo ? '🖼️' : ''}<span class="chev"></span></li>`).join('');
    } else {
      const ts = (S.db.transfers || []).filter((x) => inMonth(x.transfer_date)).sort((a, b) => b.id - a.id);
      total = L.sum(ts.filter((x) => !x.cancelled_at), (x) => x.amount);
      rows = ts.map((x) => `<li onclick="location.hash='#/transfer-view/${x.id}'"><div class="t"><b>${money(x.amount)}</b><span>${esc(holderName(x.from_holder))} ← ${esc(holderName(x.to_holder))} • ${fmtDate(x.transfer_date)}${x.note ? ' • ' + esc(x.note) : ''}</span></div>${x.cancelled_at ? '<span class="pill cancel">ملغي</span>' : ''}<span class="chev"></span></li>`).join('');
    }
    const tabs = [['pay', 'دفعات'], ['expense', 'مصروفات'], ['income', 'إيرادات'], ['transfer', 'تحويلات']];
    const addHref = { pay: '#/pay', expense: '#/entry/expense', income: '#/entry/income', transfer: '#/transfer' }[t];
    const body = `<div class="seg">${tabs.map(([k, n]) => `<button class="${t === k ? 'on' : ''}" onclick="location.hash='#/moves?t=${k}&m=${m}'">${n}</button>`).join('')}</div>
      <div class="row between card" style="padding:8px 10px">
        <button class="btn sec small" onclick="location.hash='#/moves?t=${t}&m=${L.addMonths(m, -1)}'">‹ السابق</button><b>${esc(L.monthName(m))}</b>
        <button class="btn sec small" onclick="location.hash='#/moves?t=${t}&m=${L.addMonths(m, 1)}'">التالي ›</button></div>
      <a class="btn block" href="${addHref}" style="margin-bottom:12px">+ إضافة</a>
      <div class="card"><div class="row between"><b>الإجمالي</b><b>${money(total)}</b></div>
      ${rows ? '<ul class="list">' + rows + '</ul>' : '<div class="empty">مفيش حاجة في الشهر ده</div>'}</div>`;
    return { title: 'الحركة', body };
  }

  // ================================================================== expenses & other income
  function catOptions(type, selected, parent) {
    const cats = (S.db.categories || []).filter((c) => c.type === type && c.active !== false && (parent ? c.parent_id === +parent : !c.parent_id))
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
    return `<option value="">${parent ? '— بدون بند —' : '— اختار التصنيف —'}</option>` + cats.map((c) => `<option value="${c.id}" ${+selected === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  }
  function pageEntry([type], q) {
    type = type === 'income' ? 'income' : 'expense';
    if (!S.form || S.form.kind !== 'entry' || S.form.type !== type) {
      S.form = { kind: 'entry', type, date: today(), amount: '', category_id: q.cat || '', item_id: '', holder_id: defaultHolder(), description: '', photo: null, photoUrl: '' };
    }
    const f = S.form;
    const body = `<div class="card">
      <div class="two"><label class="f"><span>المبلغ</span><input id="en-amount" type="number" inputmode="decimal" step="0.01" value="${esc(f.amount)}" oninput="App.formField('amount', this.value)"></label>
        <label class="f"><span>التاريخ</span><input type="date" value="${f.date}" onchange="App.formField('date', this.value)"></label></div>
      <label class="f"><span>التصنيف</span><div class="row"><select class="grow" onchange="App.entryCat(this.value)">${catOptions(type, f.category_id)}</select>
        <button class="btn sec small" onclick="App.newCatSheet('${type}', null)">+ جديد</button></div></label>
      ${f.category_id ? `<label class="f"><span>البند</span><div class="row"><select class="grow" onchange="App.formField('item_id', this.value)">${catOptions(type, f.item_id, f.category_id)}</select>
        <button class="btn sec small" onclick="App.newCatSheet('${type}', ${f.category_id})">+ بند</button></div></label>` : ''}
      <label class="f"><span>${type === 'expense' ? 'اتدفع من فلوس مين' : 'الفلوس مع مين'}</span><select onchange="App.formField('holder_id', this.value)">${holderOptions(f.holder_id, true)}</select></label>
      <label class="f"><span>الوصف</span><input type="text" value="${esc(f.description)}" oninput="App.formField('description', this.value)" placeholder="${type === 'expense' ? 'مثلًا: فاتورة كهرباء السلم' : 'مثلًا: إيجار السطح'}"></label>
      ${photoPicker('entry')}</div>
      <button class="btn ${type === 'expense' ? 'bad' : 'green'} block" onclick="App.saveEntry()">حفظ ${type === 'expense' ? 'المصروف' : 'الإيراد'}</button>`;
    return { title: type === 'expense' ? 'مصروف جديد' : 'إيراد جديد', back: true, body };
  }
  function formField(k, v) { S.form[k] = v; }
  function entryCat(v) { S.form.category_id = v; S.form.item_id = ''; C.route(); }
  function newCatSheet(type, parent) {
    sheet(`<h2>${parent ? 'بند جديد تحت «' + esc(catName(parent)) + '»' : (type === 'expense' ? 'تصنيف مصروف جديد' : 'تصنيف إيراد جديد')}</h2>
      <label class="f"><span>الاسم</span><input id="cat-name" type="text"></label>
      <div class="btns"><button class="btn" onclick="App.addCat('${type}', ${parent || 'null'})">إضافة</button><button class="btn ghost" onclick="App.closeSheet()">رجوع</button></div>`);
    setTimeout(() => { const el = $('#cat-name'); if (el) el.focus(); }, 50);
  }
  async function addCat(type, parent) {
    await act(async () => {
      const name = val('cat-name'); if (!name) throw new Error('اكتب الاسم');
      const row = await D.backend.insert('categories', { type, name, parent_id: parent || null, active: true, sort: 50 });
      await reload(); closeSheet();
      if (S.form && S.form.kind === 'entry') { if (parent) S.form.item_id = row.id; else { S.form.category_id = row.id; S.form.item_id = ''; } }
      C.route(); toast('اتضاف ✓');
    });
  }
  async function saveEntry() {
    await act(async () => {
      const f = S.form, amount = L.r2(parseFloat(f.amount) || 0);
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      if (!f.category_id) throw new Error('اختار التصنيف');
      let photo = null;
      if (f.photo) photo = await D.backend.upload(f.photo, 'jpg');
      const row = await D.backend.insert('entries', { type: f.type, entry_date: f.date || today(), amount, category_id: +f.category_id, item_id: f.item_id ? +f.item_id : null,
        holder_id: f.holder_id ? +f.holder_id : null, description: f.description || null, photo, recurring_id: f.recurring_id || null, recurring_month: f.recurring_month || null });
      const t = f.type; S.form = null; await reload(); toast('اتسجّل ✓');
      go('#/moves?t=' + t + '&m=' + String(row.entry_date).slice(0, 7));
    });
  }
  function pageEntryView([id]) {
    const e = (S.db.entries || []).find((x) => x.id === +id);
    if (!e) return { title: '', back: true, body: '<div class="empty">مش موجود</div>' };
    const body = `<div class="card">
      <div class="big">${money(e.amount)}</div>
      <div class="muted">${e.type === 'expense' ? 'مصروف' : 'إيراد'} • ${fmtDate(e.entry_date)}</div>
      ${e.cancelled_at ? `<div class="alert bad" style="cursor:default;margin-top:10px"><div><b>ملغي</b>${esc(e.cancel_reason || '')} — ${fmtTime(e.cancelled_at)}</div></div>` : ''}
      <div class="row between" style="margin-top:10px"><span>التصنيف</span><b>${esc(catName(e.category_id))}${e.item_id ? ' / ' + esc(catName(e.item_id)) : ''}</b></div>
      <div class="row between"><span>${e.type === 'expense' ? 'من فلوس' : 'مع'}</span><b>${esc(holderName(e.holder_id))}</b></div>
      ${e.description ? `<div class="row between"><span>الوصف</span><b>${esc(e.description)}</b></div>` : ''}
      <div class="row between"><span>سجّله</span><b>${esc(memberName(e.created_by))} — ${fmtTime(e.created_at)}</b></div>
      <div class="btns">${e.photo ? `<button class="btn sec" onclick='App.openPhoto(${attr(e.photo)})'>🖼️ الصورة</button>` : ''}
        ${e.cancelled_at ? '' : `<button class="btn ghost" style="color:var(--bad)" onclick="App.cancelSheet('entries', ${e.id})">إلغاء العملية</button>`}</div></div>`;
    return { title: e.type === 'expense' ? 'مصروف' : 'إيراد', back: true, body };
  }

  // ================================================================== transfers between people holding money
  function pageTransfer() {
    if (!S.form || S.form.kind !== 'transfer') S.form = { kind: 'transfer', from: defaultHolder(), to: '', amount: '', date: today(), note: '' };
    const f = S.form;
    const bal = L.holderBalances(S.ix).holders;
    const balOf = (id) => { const h = bal.find((x) => x.holder.id === +id); return h ? h.balance : 0; };
    const body = `<div class="card"><p class="muted">لما فلوس تتنقل من شخص لشخص أو تتحط في البنك.</p>
      <label class="f"><span>من</span><select onchange="App.formField('from', this.value); App.route()">${holderOptions(f.from)}</select>
        ${f.from ? '<span class="muted">معاه ' + L.money(balOf(f.from)) + '</span>' : ''}</label>
      <label class="f"><span>إلى</span><select onchange="App.formField('to', this.value)">${'<option value="">— اختار —</option>' + holderOptions(f.to)}</select></label>
      <div class="two"><label class="f"><span>المبلغ</span><input type="number" inputmode="decimal" step="0.01" value="${esc(f.amount)}" oninput="App.formField('amount', this.value)"></label>
        <label class="f"><span>التاريخ</span><input type="date" value="${f.date}" onchange="App.formField('date', this.value)"></label></div>
      <label class="f"><span>ملاحظة</span><input type="text" value="${esc(f.note)}" oninput="App.formField('note', this.value)"></label></div>
      <button class="btn block" onclick="App.saveTransfer()">حفظ التحويل</button>`;
    return { title: 'تحويل فلوس', back: true, body };
  }
  async function saveTransfer() {
    await act(async () => {
      const f = S.form, amount = L.r2(parseFloat(f.amount) || 0);
      if (!f.from || !f.to) throw new Error('اختار من وإلى');
      if (+f.from === +f.to) throw new Error('اختار شخصين مختلفين');
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      await D.backend.insert('transfers', { from_holder: +f.from, to_holder: +f.to, amount, transfer_date: f.date || today(), note: f.note || null });
      S.form = null; await reload(); toast('اتسجّل التحويل ✓'); go('#/report/holders');
    });
  }
  function pageTransferView([id]) {
    const x = (S.db.transfers || []).find((t) => t.id === +id);
    if (!x) return { title: '', back: true, body: '<div class="empty">مش موجود</div>' };
    const body = `<div class="card"><div class="big">${money(x.amount)}</div><div class="muted">${esc(holderName(x.from_holder))} ← ${esc(holderName(x.to_holder))} • ${fmtDate(x.transfer_date)}</div>
      ${x.note ? '<p>' + esc(x.note) + '</p>' : ''}${x.cancelled_at ? `<div class="alert bad" style="cursor:default"><div><b>ملغي</b>${esc(x.cancel_reason || '')}</div></div>` : ''}
      <div class="row between"><span>سجّله</span><b>${esc(memberName(x.created_by))} — ${fmtTime(x.created_at)}</b></div>
      ${x.cancelled_at ? '' : `<div class="btns"><button class="btn ghost" style="color:var(--bad)" onclick="App.cancelSheet('transfers', ${x.id})">إلغاء العملية</button></div>`}</div>`;
    return { title: 'تحويل', back: true, body };
  }

  // ================================================================== fixed monthly expenses waiting for confirmation
  function pageRecurringDue() {
    const m = L.todayMonth();
    const list = L.recurringDue(S.ix, m, new Date().getDate());
    const body = `<div class="card"><p class="muted">المصروفات الثابتة بتاعة ${esc(L.monthName(m))}. راجع المبلغ واضغط «سجّل».</p>
      ${list.length ? list.map((r) => `<div class="check"><div class="grow"><b>${esc(r.title)}</b><div class="muted">${esc(catName(r.category_id))} • ${esc(holderName(r.holder_id))} • يوم ${r.day}</div></div>
        <div style="width:110px"><input id="rec-${r.id}" type="number" inputmode="decimal" value="${r.amount}"></div>
        <button class="btn green small" onclick="App.confirmRecurring(${r.id})">سجّل</button></div>`).join('') : '<div class="empty">مفيش حاجة مستنية ✓</div>'}</div>`;
    return { title: 'مصروفات ثابتة', back: true, body };
  }
  async function confirmRecurring(id) {
    await act(async () => {
      const r = S.db.recurring.find((x) => x.id === id), amount = num('rec-' + id);
      if (!(amount > 0)) throw new Error('اكتب المبلغ');
      await D.backend.insert('entries', { type: r.type, entry_date: today(), amount, category_id: r.category_id, item_id: r.item_id, holder_id: r.holder_id,
        description: r.title, recurring_id: r.id, recurring_month: L.todayMonth() });
      await reload(); C.route(); toast('اتسجّل ✓');
    });
  }

  Object.assign(P, { pay: pagePay, payment: pagePayment, receipts: pageReceipts, moves: pageMoves, entry: pageEntry, 'entry-view': pageEntryView,
    transfer: pageTransfer, 'transfer-view': pageTransferView, 'recurring-due': pageRecurringDue });
  Object.assign(C, { unitOptions, holderOptions, catOptions, receiptData, levyTitle });
  Object.assign(root.App, { payUnit, payAmount, payField, allocToggle, allocAmount, savePayment, pickPhoto, dropPhoto, openPhoto, sendReceipt, markHanded,
    saveReceiptImage, cancelSheet, doCancel, formField, entryCat, newCatSheet, addCat, saveEntry, saveTransfer, confirmRecurring, closeSheet });
})(typeof self !== 'undefined' ? self : this);

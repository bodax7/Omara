/* اتحاد العمارة — التقارير (عرض + تصدير إكسيل و PDF) */
(function (root) {
  'use strict';
  const C = root.__AppCore, P = root.__AppPages;
  const { S, L, D, E, esc, money, plain, isOwner, unitById, holderName, memberName, catName, fmtDate, fmtTime, STATUS, PILL, TBL, ACTION,
    toast, act, startMonth } = C;

  // Every report is built once as a "spec" and shown on screen, in Excel and in PDF from the same numbers.
  const specs = {};
  function showSpec(spec, extraTop) {
    specs.current = spec;
    let h = (extraTop || '') + `<div class="card"><div class="row between"><div><b>${esc(spec.title)}</b><div class="muted">${esc(spec.subtitle || '')}</div></div></div>
      <div class="btns"><button class="btn sec small" onclick="App.exportReport('xlsx')">⬇️ إكسيل</button><button class="btn sec small" onclick="App.exportReport('pdf')">⬇️ PDF</button>
      <button class="btn sec small" onclick="App.exportReport('pdf', true)">📤 مشاركة PDF</button></div></div>`;
    for (const s of spec.sections) {
      h += `<div class="card">${s.title ? '<h2>' + esc(s.title) + '</h2>' : ''}${s.note ? '<p class="muted">' + esc(s.note) + '</p>' : ''}
        ${s.rows.length ? `<div class="table-wrap"><table class="t"><thead><tr>${s.columns.map((c, i) => `<th class="${(s.numeric || []).includes(i) ? 'n' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>
        ${s.rows.map((r, ri) => `<tr class="${(s.rowClass && s.rowClass[ri]) || ''}" ${s.links && s.links[ri] ? `onclick="location.hash='${s.links[ri]}'" style="cursor:pointer"` : ''}>${r.map((v, i) => `<td class="${(s.numeric || []).includes(i) ? 'n' : ''}">${cell(v, s.html && s.html[ri] && s.html[ri][i])}</td>`).join('')}</tr>`).join('')}
        ${s.totals ? `<tr class="total">${s.totals.map((v, i) => `<td class="${(s.numeric || []).includes(i) ? 'n' : ''}">${cell(v)}</td>`).join('')}</tr>` : ''}
        </tbody></table></div>` : '<div class="empty">' + esc(s.empty || 'مفيش بيانات') + '</div>'}</div>`;
    }
    return h;
  }
  function cell(v, html) { if (html) return html; return typeof v === 'number' ? L.money(v) : esc(v == null ? '' : v); }
  async function exportReport(kind, share) {
    const spec = specs.current; if (!spec) return;
    await act(async () => {
      toast('جاري التجهيز…');
      if (kind === 'xlsx') await E.exportExcel(spec, spec.file || spec.title, share);
      else await E.exportPdf(spec, spec.file || spec.title, share);
      toast('اتحفظ الملف ✓');
    });
  }
  const sub = () => S.db.settings.building_name + ' • ' + new Date().toLocaleDateString('ar-EG');

  // ================================================================== list
  function pageReports() {
    const items = [
      ['#/report/month?m=' + S.month, '📅', 'حالة شهر', 'مين دفع، مين لسه، مين متأخر، مين دافع مقدّم'],
      ['#/report/late', '⏰', 'المتأخرين', 'كل وحدة عليها متأخرات + تذكير واتساب'],
      ['#/report/unit', '🏠', 'كشف حساب وحدة', 'كل المطلوب والمدفوع بالتفصيل'],
      ['#/report/building', '🏢', 'كشف حساب العمارة', 'الإيرادات والمصروفات بالبنود لأي فترة'],
      ['#/report/holders', '💼', 'الفلوس مع مين', 'رصيد كل شخص والبنك'],
      ['#/report/year?y=' + S.month.slice(0, 4), '📘', 'التقرير السنوي', 'للجمعية العمومية: شهر بشهر + البنود + المتأخرات'],
      ['#/report/audit', '🕓', 'سجل التعديلات', 'مين سجّل أو ألغى إيه وإمتى'],
    ];
    return { title: 'التقارير', body: '<div class="card"><ul class="list">' + items.map(([h, i, t, s]) =>
      `<li onclick="location.hash='${h}'"><span style="font-size:24px">${i}</span><div class="t"><b>${t}</b><span>${s}</span></div><span class="chev"></span></li>`).join('') + '</ul></div>' };
  }

  // ================================================================== month status
  function pageMonth(_, q) {
    const m = q.m || S.month;
    const rep = L.monthReport(S.ix, m);
    const show = q.f || 'unpaid';
    const groups = { unpaid: [rep.unpaid, 'لسه مدفعتش'], paid: [rep.paid, 'دفعت'], late: [rep.late, 'متأخرة من شهور قبل كده'], ahead: [rep.ahead, 'دافعة مقدّم'] };
    const all = (list) => ({
      columns: ['الوحدة', 'الدور', 'الاسم', 'صيانة الشهر', 'اتدفع', 'متأخر قبل كده', 'الحالة'], numeric: [3, 4, 5],
      rows: list.map((r) => [L.shortName(S.ix, r.unit), r.floor, L.unitContact(r.unit).name, r.due, r.paid, r.overdue, PILL[r.status] + (r.ahead.length ? ' (لحد ' + L.monthName(r.ahead[r.ahead.length - 1]) + ')' : '')]),
      links: list.map((r) => '#/unit/' + r.unit.id),
    });
    const spec = { title: 'حالة صيانة ' + L.monthName(m), subtitle: sub(), file: 'حالة ' + L.monthName(m), sheetPerSection: true,
      sections: [
        { title: 'الملخص', columns: ['البند', 'القيمة'], numeric: [1], rows: [['المطلوب الشهر ده', rep.expected], ['اتحصّل', rep.collected], ['النسبة', (rep.expected ? Math.round(rep.collected / rep.expected * 100) : 0) + '%'],
          ['وحدات دفعت', rep.paid.length + ''], ['وحدات لسه', rep.unpaid.length + ''], ['وحدات متأخرة', rep.late.length + ''], ['وحدات دافعة مقدّم', rep.ahead.length + '']] },
        Object.assign({ title: groups[show][1] + ' (' + groups[show][0].length + ')' }, all(groups[show][0])),
      ] };
    // Excel/PDF get all four lists
    spec.full = Object.keys(groups).map((k) => Object.assign({ title: groups[k][1] + ' (' + groups[k][0].length + ')' }, all(groups[k][0])));
    const exportSpec = Object.assign({}, spec, { sections: [spec.sections[0]].concat(spec.full) });
    const top = `<div class="row between card" style="padding:8px 10px">
        <button class="btn sec small" onclick="location.hash='#/report/month?m=${L.addMonths(m, -1)}&f=${show}'">‹</button><b>${esc(L.monthName(m))}</b>
        <button class="btn sec small" onclick="location.hash='#/report/month?m=${L.addMonths(m, 1)}&f=${show}'">›</button></div>
      <div class="seg">${Object.entries(groups).map(([k, [list, t]]) => `<button class="${show === k ? 'on' : ''}" onclick="location.hash='#/report/month?m=${m}&f=${k}'">${t.split(' ')[0]} ${list.length}</button>`).join('')}</div>`;
    const html = showSpec(spec, top);
    specs.current = exportSpec;
    return { title: 'حالة شهر', back: true, body: html };
  }

  // ================================================================== late units
  function pageLate() {
    const m = S.month;
    const list = L.arrearsList(S.ix, m);
    const spec = { title: 'المتأخرين حتى ' + L.monthName(m), subtitle: sub(), file: 'المتأخرين ' + L.monthName(m), sections: [{
      columns: ['الوحدة', 'الدور', 'الاسم', 'الموبايل', 'المتأخر', 'عن'], numeric: [4],
      rows: list.map((r) => { const c = L.unitContact(r.unit); return [L.shortName(S.ix, r.unit), r.floor, c.name, c.phone, r.overdue,
        r.charges.filter((x) => x.month < m && x.remaining > 0).map((x) => x.label.replace('صيانة ', '')).join('، ')]; }),
      totals: ['الإجمالي', '', list.length + ' وحدة', '', L.sum(list, (r) => r.overdue), ''],
      links: list.map((r) => '#/unit/' + r.unit.id),
      html: list.map((r) => { const c = L.unitContact(r.unit); return [null, null, null, c.phone ? `<button class="btn wa small" onclick="event.stopPropagation();App.remind(${r.unit.id})">تذكير</button>` : '<span class="muted">مفيش رقم</span>', null, null]; }),
      empty: 'مفيش متأخرات ✓',
    }] };
    return { title: 'المتأخرين', back: true, body: showSpec(spec, list.length ? '<div class="alert info" style="cursor:default"><div class="small">زرار «تذكير» بيفتح واتساب على رقم الوحدة ورسالة جاهزة فيها المتأخر ورابط كشف الحساب.</div></div>' : '') };
  }

  // ================================================================== unit statement
  function pageUnitStatement(_, q) {
    const u = q.unit ? unitById(q.unit) : null;
    const picker = `<div class="card"><label class="f"><span>الوحدة</span><select onchange="location.hash='#/report/unit?unit='+this.value">${C.unitOptions(q.unit)}</select></label></div>`;
    if (!u) return { title: 'كشف حساب وحدة', back: true, body: picker };
    const upto = q.upto || S.month;
    const st = L.unitStatement(S.ix, u, upto);
    const sm = L.unitSummary(S.ix, u, upto);
    const c = L.unitContact(u);
    const spec = { title: 'كشف حساب ' + u.name, subtitle: S.db.settings.building_name + ' • ' + L.floorName(S.ix, u) + (c.name ? ' • ' + c.name : '') + ' • حتى ' + L.monthName(upto), file: 'كشف حساب ' + u.name,
      sections: [
        { title: 'الحركة', columns: ['التاريخ', 'البيان', 'مطلوب', 'مدفوع', 'الرصيد'], numeric: [2, 3, 4],
          rows: st.rows.map((r) => [fmtDate(r.date), r.label, r.debit || '', r.credit || '', r.balance]),
          totals: ['', 'الإجمالي', st.totalDue, st.totalPaid, st.balance] },
        { title: 'الخلاصة', columns: ['البند', 'القيمة'], numeric: [1], rows: [
          ['متأخر من قبل ' + L.monthName(upto), sm.overdue], ['مطلوب ' + L.monthName(upto), sm.thisMonth.remaining],
          ['دافع مقدّم لحد', sm.ahead.length ? L.monthName(sm.ahead[sm.ahead.length - 1]) : '—'], ['رصيد مش متوزّع', sm.credit]] },
      ] };
    return { title: 'كشف حساب ' + u.name, back: true, body: picker + showSpec(spec) };
  }

  // ================================================================== building statement
  function pageBuilding(_, q) {
    const y = S.month.slice(0, 4);
    const preset = q.p || 'month';
    let from = q.from, to = q.to;
    if (!from || !to) {
      if (preset === 'year') { from = y + '-01-01'; to = y + '-12-31'; }
      else if (preset === 'all') { from = startMonth() + '-01'; to = '2999-12-31'; }
      else { from = S.month + '-01'; to = S.month + '-31'; }
    }
    const bs = L.buildingStatement(S.ix, from, to);
    const label = preset === 'all' ? 'من البداية' : fmtDate(from) + ' — ' + fmtDate(to > '2900' ? C.today() : to);
    const catRows = (groups) => { const rows = []; for (const g of groups) { rows.push([g.name, '', g.total]); for (const it of g.items) if (it.name !== '—') rows.push(['', it.name, it.total]); } return rows; };
    const spec = { title: 'كشف حساب العمارة', subtitle: S.db.settings.building_name + ' • ' + label, file: 'كشف حساب العمارة ' + label.replace(/\//g, '-'),
      sections: [
        { title: 'الخلاصة', columns: ['البند', 'القيمة'], numeric: [1], rows: [
          ['رصيد أول المدة', bs.opening], ['إجمالي الإيرادات', bs.totalIncome], ['إجمالي المصروفات', bs.totalExpense], ['الصافي', bs.net], ['رصيد آخر المدة', bs.closing]] },
        { title: 'إيرادات الوحدات', columns: ['البند', 'القيمة'], numeric: [1], rows: [
          ['صيانة شهرية', bs.units.maintenance], ['مبالغ إضافية', bs.units.extras], ['متأخرات قديمة (رصيد سابق)', bs.units.opening], ['رصيد مقدّم مش متوزّع', bs.units.ahead]],
          totals: ['الإجمالي', bs.units.total] },
        { title: 'إيرادات أخرى', columns: ['التصنيف', 'البند', 'القيمة'], numeric: [2], rows: catRows(bs.income), totals: ['الإجمالي', '', L.sum(bs.income, (g) => g.total)], empty: 'مفيش' },
        { title: 'المصروفات بالبنود', columns: ['التصنيف', 'البند', 'القيمة'], numeric: [2], rows: catRows(bs.expense), totals: ['الإجمالي', '', bs.totalExpense], empty: 'مفيش' },
        { title: 'تفاصيل المصروفات والإيرادات', columns: ['التاريخ', 'النوع', 'التصنيف', 'الوصف', 'القيمة'], numeric: [4],
          rows: bs.entries.slice().sort((a, b) => (a.entry_date < b.entry_date ? -1 : 1)).map((e) => [fmtDate(e.entry_date), e.type === 'expense' ? 'مصروف' : 'إيراد',
            catName(e.category_id) + (e.item_id ? ' / ' + catName(e.item_id) : ''), e.description || '', e.type === 'expense' ? -e.amount : e.amount]),
          links: bs.entries.map((e) => '#/entry-view/' + e.id), empty: 'مفيش' },
      ] };
    // the detailed list must keep the same order as its links
    spec.sections[4].links = bs.entries.slice().sort((a, b) => (a.entry_date < b.entry_date ? -1 : 1)).map((e) => '#/entry-view/' + e.id);
    const top = `<div class="seg">${[['month', 'الشهر'], ['year', 'السنة'], ['all', 'من البداية'], ['custom', 'فترة']].map(([k, t]) =>
      `<button class="${preset === k ? 'on' : ''}" onclick="location.hash='#/report/building?p=${k}'">${t}</button>`).join('')}</div>
      ${preset === 'custom' ? `<div class="card two"><label class="f"><span>من</span><input type="date" id="b-from" value="${from}"></label><label class="f"><span>إلى</span><input type="date" id="b-to" value="${to}"></label>
        <button class="btn block" style="grid-column:1/-1" onclick="location.hash='#/report/building?p=custom&from='+document.getElementById('b-from').value+'&to='+document.getElementById('b-to').value">عرض</button></div>` : ''}`;
    return { title: 'كشف حساب العمارة', back: true, body: showSpec(spec, top) };
  }

  // ================================================================== money holders
  function pageHolders() {
    const hb = L.holderBalances(S.ix);
    const spec = { title: 'الفلوس مع مين', subtitle: sub(), sections: [{ columns: ['الشخص', 'الرصيد'], numeric: [1],
      rows: hb.holders.map((h) => [h.holder.name + (h.holder.kind === 'bank' ? ' (بنك)' : '') + (h.holder.active === false ? ' — موقوف' : ''), h.balance]),
      totals: ['الإجمالي (رصيد الصندوق)', hb.total], empty: 'لسه مفيش أشخاص' }] };
    const top = `<div class="btns" style="margin-bottom:12px"><a class="btn" href="#/transfer">🔁 تحويل بين شخصين</a>${isOwner() ? '<a class="btn sec" href="#/more/holders">إضافة شخص</a>' : ''}</div>`;
    return { title: 'الفلوس مع مين', back: true, body: showSpec(spec, top) };
  }

  // ================================================================== yearly report for the general assembly
  function pageYear(_, q) {
    const y = q.y || S.month.slice(0, 4);
    const months = L.monthsBetween(y + '-01', y + '-12').filter((m) => m >= startMonth());
    const rows = []; let cl = 0;
    for (const m of months) {
      const rep = L.monthReport(S.ix, m);
      const bs = L.buildingStatement(S.ix, m + '-01', m + '-31');
      rows.push([L.monthName(m), rep.expected, rep.collected, rep.expected ? Math.round(rep.collected / rep.expected * 100) + '%' : '—', bs.units.total, L.sum(bs.income, (g) => g.total), bs.totalExpense, bs.net, bs.closing]);
      cl = bs.closing;
    }
    const ys = L.buildingStatement(S.ix, y + '-01-01', y + '-12-31');
    // arrears as they stand after December (or now, for the current year)
    const late = L.arrearsList(S.ix, y + '-12' < L.todayMonth() ? L.addMonths(y + '-12', 1) : S.month);
    const spec = { title: 'التقرير السنوي ' + y, subtitle: S.db.settings.building_name, file: 'التقرير السنوي ' + y, sheetPerSection: true, sections: [
      { title: 'شهر بشهر', columns: ['الشهر', 'المطلوب', 'المحصّل منه', 'النسبة', 'إيراد الوحدات', 'إيرادات أخرى', 'المصروفات', 'الصافي', 'الرصيد'], numeric: [1, 2, 4, 5, 6, 7, 8], rows,
        totals: ['السنة', L.sum(rows, (r) => r[1]), L.sum(rows, (r) => r[2]), '', ys.units.total, L.sum(ys.income, (g) => g.total), ys.totalExpense, ys.net, cl] },
      { title: 'المصروفات بالتصنيف', columns: ['التصنيف', 'القيمة', 'النسبة'], numeric: [1], rows: ys.expense.map((g) => [g.name, g.total, ys.totalExpense ? Math.round(g.total / ys.totalExpense * 100) + '%' : '']), totals: ['الإجمالي', ys.totalExpense, '100%'] },
      { title: 'الإيرادات الأخرى', columns: ['التصنيف', 'القيمة'], numeric: [1], rows: ys.income.map((g) => [g.name, g.total]), empty: 'مفيش' },
      { title: 'المتأخرات في آخر السنة', columns: ['الوحدة', 'الاسم', 'المتأخر'], numeric: [2], rows: late.map((r) => [r.unit.name, L.unitContact(r.unit).name, r.overdue]), totals: ['الإجمالي', late.length + ' وحدة', L.sum(late, (r) => r.overdue)], empty: 'مفيش متأخرات' },
    ] };
    const top = `<div class="row between card" style="padding:8px 10px"><button class="btn sec small" onclick="location.hash='#/report/year?y=${+y - 1}'">‹ ${+y - 1}</button><b>${y}</b>
      <button class="btn sec small" onclick="location.hash='#/report/year?y=${+y + 1}'">${+y + 1} ›</button></div>`;
    return { title: 'التقرير السنوي', back: true, body: showSpec(spec, top) };
  }

  // ================================================================== audit log
  function pageAudit() {
    const key = 'audit';
    if (!S.cache[key]) {
      D.backend.loadAudit(400).then((rows) => { S.cache[key] = rows; C.route(); }).catch((e) => toast(e.message, true));
      return { title: 'سجل التعديلات', back: true, body: '<div class="spinner"></div>' };
    }
    const rows = S.cache[key].filter((r) => r.tbl !== 'allocations' && r.tbl !== 'levy_items');
    const describe = (r) => {
      const d = r.action === 'update' || r.action === 'cancel' ? (r.data && r.data.new) || r.data : r.data;
      if (!d) return '';
      if (r.tbl === 'payments') { const u = unitById(d.unit_id); return L.money(d.amount) + ' — ' + (u ? u.name : '') + (d.receipt_no ? ' — إيصال ' + d.receipt_no : '') + (r.action === 'cancel' ? ' — السبب: ' + (d.cancel_reason || '') : ''); }
      if (r.tbl === 'entries') return (d.type === 'expense' ? 'مصروف ' : 'إيراد ') + L.money(d.amount) + ' — ' + catName(d.category_id) + (d.description ? ' — ' + d.description : '');
      if (r.tbl === 'transfers') return L.money(d.amount) + ': ' + holderName(d.from_holder) + ' ← ' + holderName(d.to_holder);
      if (r.tbl === 'fee_rates') return (C.RATE[d.key] || d.key) + ': ' + L.money(d.amount) + ' من ' + L.monthName(d.from_month);
      if (r.tbl === 'members') return (d.name || d.email || '') + ' — ' + (C.ROLE[d.role] || d.role);
      if (r.tbl === 'units') { return d.name || ''; }
      return d.name || d.title || '';
    };
    const spec = { title: 'سجل التعديلات', subtitle: sub() + ' • آخر ' + rows.length + ' عملية', sections: [{
      columns: ['الوقت', 'مين', 'العملية', 'على', 'التفاصيل'],
      rows: rows.map((r) => [fmtTime(r.at), memberName(r.user_id), ACTION[r.action] || r.action, TBL[r.tbl] || r.tbl, describe(r)]),
      rowClass: rows.map((r) => (r.action === 'cancel' ? '' : '')), empty: 'السجل فاضي' }] };
    return { title: 'سجل التعديلات', back: true, body: showSpec(spec) };
  }

  function pageReport(parts, q) {
    const f = { month: pageMonth, late: pageLate, unit: pageUnitStatement, building: pageBuilding, holders: pageHolders, year: pageYear, audit: pageAudit }[parts[0]];
    return f ? f(parts.slice(1), q) : pageReports();
  }

  Object.assign(P, { reports: pageReports, report: pageReport });
  Object.assign(root.App, { exportReport });
})(typeof self !== 'undefined' ? self : this);

/*
 * اتحاد العمارة — حسابات الفلوس (بدون أي واجهة). نفس الملف بيستخدمه تطبيق المسؤولين وصفحة السكان والاختبارات.
 * Money logic only: dues, what each payment covers, arrears, advances, statements and reports.
 *
 * db = { settings, floors, units, unit_status, fee_rates, fee_overrides, holders, levies, levy_items,
 *        payments, allocations, categories, recurring, entries, transfers }
 * Months are "YYYY-MM" strings. Cancelled records are ignored everywhere.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ small helpers
  const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
  const sum = (arr, f) => r2(arr.reduce((s, x) => s + (Number(f ? f(x) : x) || 0), 0));

  function monthOf(date) {
    const d = typeof date === 'string' ? date : new Date(date).toISOString();
    return d.slice(0, 7);
  }
  function addMonths(m, n) {
    let y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    return y + '-' + String(mo + 1).padStart(2, '0');
  }
  function monthsBetween(a, b) { // inclusive, empty when b < a
    const out = [];
    for (let m = a; m <= b; m = addMonths(m, 1)) { out.push(m); if (out.length > 600) break; }
    return out;
  }
  function todayMonth(now) { const d = now ? new Date(now) : new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

  const AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  function monthName(m) { return AR_MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }

  const live = (x) => !x.cancelled_at;

  // ------------------------------------------------------------------ indexes (built once per data load)
  function index(db) {
    const ix = { db };
    ix.unitsById = new Map((db.units || []).map((u) => [u.id, u]));
    ix.floorsById = new Map((db.floors || []).map((f) => [f.id, f]));
    ix.statusByUnit = group((db.unit_status || []).slice().sort(cmp('from_month')), 'unit_id');
    ix.rates = (db.fee_rates || []).slice().sort((a, b) => (a.from_month < b.from_month ? -1 : a.from_month > b.from_month ? 1 : (a.id || 0) - (b.id || 0)));
    ix.overridesByUnit = group((db.fee_overrides || []).filter((o) => !o.cancelled), 'unit_id');
    const liveLevies = new Map((db.levies || []).filter(live).map((l) => [l.id, l]));
    ix.leviesById = liveLevies;
    ix.levyItemsByUnit = group((db.levy_items || []).filter((li) => liveLevies.has(li.levy_id)), 'unit_id');
    ix.payments = (db.payments || []).filter(live);
    ix.paymentsByUnit = group(ix.payments, 'unit_id');
    const livePay = new Set(ix.payments.map((p) => p.id));
    ix.allocs = (db.allocations || []).filter((a) => livePay.has(a.payment_id));
    ix.allocsByPayment = group(ix.allocs, 'payment_id');
    ix.entries = (db.entries || []).filter(live);
    ix.transfers = (db.transfers || []).filter(live);
    ix.catsById = new Map((db.categories || []).map((c) => [c.id, c]));
    ix.start = (db.settings && db.settings.start_month) || '2027-01';
    return ix;
  }
  function group(arr, key) { const m = new Map(); for (const x of arr) { if (!m.has(x[key])) m.set(x[key], []); m.get(x[key]).push(x); } return m; }
  function cmp(k) { return (a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0); }

  // ------------------------------------------------------------------ what a unit owes each month
  function statusFor(ix, unit, month) {
    const list = ix.statusByUnit.get(unit.id) || [];
    let s = list.length ? list[0].status : 'resident';
    for (const x of list) if (x.from_month <= month) s = x.status;
    return s;
  }
  function rateKey(ix, unit, month) {
    return unit.kind === 'apartment' ? statusFor(ix, unit, month) : unit.kind;
  }
  /** Monthly maintenance for a unit in a month: its exceptional amount if any, else the amount for its type. */
  function monthlyDue(ix, unit, month) {
    const ov = (ix.overridesByUnit.get(unit.id) || [])
      .filter((o) => o.from_month <= month && (!o.to_month || o.to_month >= month))
      .sort((a, b) => (a.from_month < b.from_month ? -1 : a.from_month > b.from_month ? 1 : (a.id || 0) - (b.id || 0)));
    if (ov.length) return r2(ov[ov.length - 1].amount);
    const key = rateKey(ix, unit, month);
    let amt = 0;
    for (const r of ix.rates) if (r.key === key && r.from_month <= month) amt = r.amount;
    return r2(amt);
  }

  /**
   * Everything a unit is asked to pay up to a month, with what is already paid on each:
   * opening balance, every month from the start, and extra amounts (levies).
   */
  function charges(ix, unit, uptoMonth) {
    const paid = paidMap(ix, unit);
    const out = [];
    const ob = r2(unit.opening_balance);
    if (ob > 0) out.push({ kind: 'opening', key: 'opening', month: addMonths(ix.start, -1), label: 'رصيد سابق', due: ob, paid: r2(paid.opening) });
    for (const m of monthsBetween(ix.start, uptoMonth)) {
      const due = monthlyDue(ix, unit, m);
      out.push({ kind: 'month', key: 'm:' + m, month: m, label: 'صيانة ' + monthName(m), due, paid: r2(paid.months.get(m) || 0) });
    }
    for (const li of ix.levyItemsByUnit.get(unit.id) || []) {
      const lv = ix.leviesById.get(li.levy_id);
      if (lv.month > uptoMonth) continue;
      out.push({ kind: 'levy', key: 'l:' + li.id, levy_item_id: li.id, month: lv.month, label: lv.title, due: r2(li.amount), paid: r2(paid.levies.get(li.id) || 0) });
    }
    out.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : (a.kind === 'month' ? -1 : 1)));
    for (const c of out) c.remaining = r2(Math.max(0, c.due - c.paid));
    return out;
  }

  /** What the unit's payments cover: per month, per levy item, the opening balance, and money not assigned yet (credit). */
  function paidMap(ix, unit) {
    const months = new Map(), levies = new Map();
    let opening = 0, credit = 0;
    for (const p of ix.paymentsByUnit.get(unit.id) || []) {
      const al = ix.allocsByPayment.get(p.id) || [];
      for (const a of al) {
        if (a.opening) opening += +a.amount;
        else if (a.levy_item_id) levies.set(a.levy_item_id, (levies.get(a.levy_item_id) || 0) + +a.amount);
        else if (a.month) months.set(a.month, (months.get(a.month) || 0) + +a.amount);
      }
      credit += +p.amount - sum(al, (a) => a.amount);
    }
    return { months, levies, opening: r2(opening), credit: r2(credit) };
  }

  /** A unit's position at a month: arrears (owed until that month), months paid ahead, unassigned credit. */
  function unitSummary(ix, unit, month) {
    const ch = charges(ix, unit, month);
    const arrears = sum(ch, (c) => c.remaining);
    // overdue: what should have been paid before this month (opening balance, past months, past extra amounts)
    const overdue = sum(ch.filter((c) => c.month < month), (c) => c.remaining);
    const lateMonths = ch.filter((c) => c.kind === 'month' && c.remaining > 0 && c.month < month).map((c) => c.month);
    const pm = paidMap(ix, unit);
    const ahead = [...pm.months.entries()].filter(([m, v]) => m > month && v > 0).map(([m]) => m).sort();
    const thisMonth = ch.find((c) => c.month === month && c.kind === 'month') || { due: monthlyDue(ix, unit, month), paid: 0, remaining: monthlyDue(ix, unit, month) };
    const status = arrears <= 0.001 ? (ahead.length ? 'ahead' : 'paid')
      : ch.some((c) => c.month < month && c.remaining > 0) ? 'late'
      : (thisMonth.paid > 0 && thisMonth.paid < thisMonth.due ? 'partial' : 'due');
    return { unit, arrears, overdue, lateMonths, ahead, credit: pm.credit, thisMonth, status, charges: ch };
  }

  /**
   * Suggested split of a new payment: opening balance and oldest unpaid months first, then extra amounts,
   * then the coming months ahead. The user can change it before saving.
   */
  function suggestAllocation(ix, unit, amount, month) {
    let left = r2(amount);
    const out = [];
    const take = (c, label) => {
      if (left <= 0 || c.remaining <= 0) return;
      const a = r2(Math.min(left, c.remaining));
      left = r2(left - a);
      out.push({ key: c.key, month: c.kind === 'month' ? c.month : null, levy_item_id: c.levy_item_id || null,
                 opening: c.kind === 'opening', amount: a, label: label || c.label, due: c.due, remaining: c.remaining });
    };
    const ch = charges(ix, unit, month);
    ch.filter((c) => c.kind !== 'levy').forEach((c) => take(c));
    ch.filter((c) => c.kind === 'levy').forEach((c) => take(c));
    // ahead: next months (up to 3 years)
    const pm = paidMap(ix, unit);
    for (let m = addMonths(month, 1), i = 0; left > 0 && i < 36; m = addMonths(m, 1), i++) {
      const due = monthlyDue(ix, unit, m);
      if (due <= 0) continue;
      const rem = r2(due - (pm.months.get(m) || 0));
      take({ key: 'm:' + m, kind: 'month', month: m, label: 'صيانة ' + monthName(m) + ' (مقدّم)', due, remaining: rem });
    }
    return { items: out, unassigned: left };
  }

  /** Months a user may tick when recording a payment: unpaid ones up to now, plus the next 12. */
  function allocationChoices(ix, unit, month) {
    const pm = paidMap(ix, unit);
    const list = charges(ix, unit, month).filter((c) => c.remaining > 0)
      .map((c) => ({ key: c.key, month: c.kind === 'month' ? c.month : null, levy_item_id: c.levy_item_id || null, opening: c.kind === 'opening', label: c.label, due: c.due, remaining: c.remaining }));
    for (let m = addMonths(month, 1), i = 0; i < 12; m = addMonths(m, 1), i++) {
      const due = monthlyDue(ix, unit, m);
      const rem = r2(due - (pm.months.get(m) || 0));
      if (rem > 0) list.push({ key: 'm:' + m, month: m, levy_item_id: null, opening: false, label: 'صيانة ' + monthName(m) + ' (مقدّم)', due, remaining: rem });
    }
    return list;
  }

  // ------------------------------------------------------------------ statements
  /** كشف حساب شقة: charges and payments in date order with a running balance (positive = owes). */
  function unitStatement(ix, unit, uptoMonth) {
    const rows = [];
    for (const c of charges(ix, unit, uptoMonth)) {
      rows.push({ date: c.kind === 'opening' ? ix.start + '-01' : c.month + '-01', label: c.label, debit: c.due, credit: 0, kind: c.kind });
    }
    for (const p of ix.paymentsByUnit.get(unit.id) || []) {
      const al = ix.allocsByPayment.get(p.id) || [];
      const covers = al.map((a) => (a.opening ? 'رصيد سابق' : a.levy_item_id ? (levyTitle(ix, a.levy_item_id)) : monthName(a.month))).join('، ');
      rows.push({ date: String(p.paid_on).slice(0, 10), label: 'دفعة' + (p.receipt_no ? ' — إيصال ' + p.receipt_no : '') + (covers ? ' (' + covers + ')' : ''),
                  debit: 0, credit: r2(p.amount), kind: 'payment', payment: p });
    }
    rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.credit - b.credit));
    let bal = 0;
    for (const r of rows) { bal = r2(bal + r.debit - r.credit); r.balance = bal; }
    return { rows, totalDue: sum(rows, (r) => r.debit), totalPaid: sum(rows, (r) => r.credit), balance: bal };
  }
  function levyTitle(ix, levyItemId) {
    for (const items of ix.levyItemsByUnit.values()) {
      const li = items.find((x) => x.id === levyItemId);
      if (li) return ix.leviesById.get(li.levy_id).title;
    }
    return 'مبلغ إضافي';
  }

  /** Who paid this month, who is late, who paid ahead. */
  function monthReport(ix, month) {
    const rows = activeUnits(ix).map((u) => {
      const s = unitSummary(ix, u, month);
      return { unit: u, floor: floorName(ix, u), due: s.thisMonth.due, paid: s.thisMonth.paid, arrears: s.arrears, overdue: s.overdue,
               lateMonths: s.lateMonths, ahead: s.ahead, status: s.status };
    });
    const expected = sum(rows, (r) => r.due);
    const collected = sum(rows, (r) => Math.min(r.paid, r.due));
    return {
      month, rows, expected, collected,
      paid: rows.filter((r) => r.due > 0 && r.paid >= r.due),
      unpaid: rows.filter((r) => r.due > 0 && r.paid < r.due),
      late: rows.filter((r) => r.status === 'late'),
      ahead: rows.filter((r) => r.ahead.length > 0),
    };
  }

  function arrearsList(ix, month) {
    return activeUnits(ix).map((u) => ({ unit: u, floor: floorName(ix, u), ...unitSummary(ix, u, month) }))
      .filter((r) => r.overdue > 0.001)
      .sort((a, b) => b.overdue - a.overdue);
  }

  function activeUnits(ix) { return (ix.db.units || []).filter((u) => u.active !== false).sort((a, b) => sortKey(ix, a) - sortKey(ix, b)); }
  function sortKey(ix, u) { const f = ix.floorsById.get(u.floor_id); return (f ? f.sort : 0) * 10000 + (u.sort || 0); }
  function floorName(ix, u) { const f = ix.floorsById.get(u.floor_id); return f ? f.name : ''; }
  /** The unit's name without its floor ("الدور الأول نموذج 1" → "نموذج 1"), for places where the floor is already shown. */
  function shortName(ix, u) {
    const f = floorName(ix, u);
    return f && u.name.startsWith(f + ' ') ? u.name.slice(f.length + 1) : u.name;
  }
  const ORD = ['', 'الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر',
    'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون'];
  function floorOrdinal(n) { return 'الدور ' + (ORD[n] || n); }

  // ------------------------------------------------------------------ the building's money
  /** Money with each holder: payments received + income − expenses ± transfers. */
  function holderBalances(ix, uptoDate) {
    const upto = uptoDate || '9999-12-31';
    const bal = new Map();
    const add = (id, v) => bal.set(id || 0, r2((bal.get(id || 0) || 0) + v));
    for (const p of ix.payments) if (String(p.paid_on).slice(0, 10) <= upto) add(p.holder_id, +p.amount);
    for (const e of ix.entries) if (String(e.entry_date).slice(0, 10) <= upto) add(e.holder_id, e.type === 'income' ? +e.amount : -e.amount);
    for (const t of ix.transfers) if (String(t.transfer_date).slice(0, 10) <= upto) { add(t.from_holder, -t.amount); add(t.to_holder, +t.amount); }
    const holders = (ix.db.holders || []).map((h) => ({ holder: h, balance: bal.get(h.id) || 0 }));
    if (bal.get(0)) holders.push({ holder: { id: 0, name: 'غير محدد' }, balance: bal.get(0) });
    return { holders, total: sum([...bal.values()]) };
  }

  /** كشف حساب العمارة for a period: income (maintenance, extras, other) and expenses by category and item. */
  function buildingStatement(ix, fromDate, toDate) {
    const inRange = (d) => { d = String(d).slice(0, 10); return d >= fromDate && d <= toDate; };
    const before = (d) => String(d).slice(0, 10) < fromDate;
    const opening = r2(sum(ix.payments.filter((p) => before(p.paid_on)), (p) => p.amount)
      + sum(ix.entries.filter((e) => before(e.entry_date)), (e) => (e.type === 'income' ? +e.amount : -e.amount)));
    const pays = ix.payments.filter((p) => inRange(p.paid_on));
    let maint = 0, extras = 0, openingPaid = 0, unassigned = 0;
    for (const p of pays) {
      const al = ix.allocsByPayment.get(p.id) || [];
      for (const a of al) { if (a.opening) openingPaid += +a.amount; else if (a.levy_item_id) extras += +a.amount; else maint += +a.amount; }
      unassigned += +p.amount - sum(al, (a) => a.amount);
    }
    const ents = ix.entries.filter((e) => inRange(e.entry_date));
    const byCat = (type) => {
      const m = new Map();
      for (const e of ents.filter((x) => x.type === type)) {
        const cat = ix.catsById.get(e.category_id), item = ix.catsById.get(e.item_id);
        const ck = cat ? cat.name : 'أخرى';
        if (!m.has(ck)) m.set(ck, { name: ck, total: 0, items: new Map() });
        const g = m.get(ck); g.total = r2(g.total + +e.amount);
        const ik = item ? item.name : '—';
        g.items.set(ik, r2((g.items.get(ik) || 0) + +e.amount));
      }
      return [...m.values()].map((g) => ({ name: g.name, total: g.total, items: [...g.items.entries()].map(([name, total]) => ({ name, total })) }))
        .sort((a, b) => b.total - a.total);
    };
    const income = byCat('income'), expense = byCat('expense');
    const unitsIncome = r2(maint + extras + openingPaid + unassigned);
    const totalIncome = r2(unitsIncome + sum(income, (g) => g.total));
    const totalExpense = sum(expense, (g) => g.total);
    return { from: fromDate, to: toDate, opening,
      units: { maintenance: r2(maint), extras: r2(extras), opening: r2(openingPaid), ahead: r2(unassigned), total: unitsIncome },
      income, expense, totalIncome, totalExpense, net: r2(totalIncome - totalExpense), closing: r2(opening + totalIncome - totalExpense),
      entries: ents, payments: pays };
  }

  /** The three numbers on the home screen, each with what to do about it. */
  function dashboard(ix, month) {
    const rep = monthReport(ix, month);
    const late = arrearsList(ix, month);
    const fund = holderBalances(ix);
    return {
      collected: rep.collected, expected: rep.expected,
      percent: rep.expected > 0 ? Math.round((rep.collected / rep.expected) * 100) : 0,
      unpaidCount: rep.unpaid.length,
      arrears: sum(late, (r) => r.overdue), lateCount: late.length,
      fund: fund.total, holders: fund.holders,
    };
  }

  // ------------------------------------------------------------------ extra amounts and recurring
  /** Split a total over units: equally, or the same amount per unit. */
  function splitLevy(total, unitIds, mode) {
    if (!unitIds.length) return [];
    if (mode === 'each') return unitIds.map((id) => ({ unit_id: id, amount: r2(total) }));
    const each = Math.floor((total / unitIds.length) * 100) / 100;
    const out = unitIds.map((id) => ({ unit_id: id, amount: each }));
    let rest = r2(total - each * unitIds.length);
    for (let i = 0; rest > 0.001 && i < out.length; i++) { out[i].amount = r2(out[i].amount + 0.01); rest = r2(rest - 0.01); }
    return out;
  }

  /** Fixed monthly expenses that are due this month and not recorded yet. */
  function recurringDue(ix, month, dayOfMonth) {
    return (ix.db.recurring || []).filter((r) => r.active && (dayOfMonth == null || r.day <= dayOfMonth))
      .filter((r) => !ix.entries.some((e) => e.recurring_id === r.id && e.recurring_month === month));
  }

  function nextReceiptNo(db) {
    let max = 0;
    for (const p of db.payments || []) { const n = parseInt(String(p.receipt_no || '').replace(/\D/g, ''), 10); if (n > max) max = n; }
    return String(max + 1);
  }

  /** Receipts waiting to be sent on WhatsApp or handed over. */
  function receiptsPending(ix) {
    return ix.payments.filter((p) => !p.sent_at || !p.handed_at).sort((a, b) => (a.id || 0) - (b.id || 0));
  }

  function unitContact(u) {
    const tenant = u.contact === 'tenant';
    return { name: (tenant ? u.tenant_name : u.owner_name) || '', phone: (tenant ? u.tenant_phone : u.owner_phone) || '' };
  }
  /** Egyptian numbers to international form for WhatsApp: 01xxxxxxxxx → 201xxxxxxxxx */
  function waPhone(phone) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('01') && d.length === 11) d = '2' + d;
    return d;
  }
  function money(x, cur) { return (r2(x)).toLocaleString('en-US', { maximumFractionDigits: 2 }) + (cur ? ' ' + cur : ''); }

  const Logic = { r2, sum, monthOf, addMonths, monthsBetween, todayMonth, monthName, index, statusFor, monthlyDue, charges, paidMap,
    unitSummary, suggestAllocation, allocationChoices, unitStatement, monthReport, arrearsList, holderBalances, buildingStatement,
    dashboard, splitLevy, recurringDue, nextReceiptNo, receiptsPending, unitContact, waPhone, money, activeUnits, floorName, shortName, floorOrdinal, levyTitle, AR_MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logic; else root.Logic = Logic;
})(typeof self !== 'undefined' ? self : this);

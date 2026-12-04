/*
 * اتحاد العمارة — التصدير والمشاركة: إكسيل، PDF، صورة الإيصال، واتساب.
 * In the APK, files and WhatsApp go through the Android bridge (window.AndroidBridge);
 * in a normal browser they fall back to downloads and wa.me links.
 */
(function (root) {
  'use strict';
  const B = () => root.AndroidBridge;

  function b64FromBytes(bytes) {
    let s = ''; const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  function blobToB64(blob) {
    return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  }
  function safeName(s) { return String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim(); }

  /** Save a file (and offer to share it). */
  async function saveFile(name, mime, b64, share) {
    name = safeName(name);
    if (B() && B().saveFile) { B().saveFile(name, mime, b64, !!share); return true; }
    const a = document.createElement('a');
    a.href = 'data:' + mime + ';base64,' + b64; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    return true;
  }

  // ------------------------------------------------------------------ Excel
  /**
   * spec = { title, subtitle, sections: [{ title, columns: [...], rows: [[...]], totals: [...] }] }
   * Each section becomes a block on one sheet (or its own sheet when `sheetPerSection`).
   */
  function specToWorkbook(spec, sheetPerSection) {
    const X = root.XLSX;
    const wb = X.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    const blocks = sheetPerSection ? spec.sections.map((s) => [s]) : [spec.sections];
    blocks.forEach((secs, bi) => {
      const aoa = [[spec.title], spec.subtitle ? [spec.subtitle] : [], []];
      let widths = [];
      for (const s of secs) {
        if (s.title) aoa.push([s.title]);
        aoa.push(s.columns);
        for (const r of s.rows) aoa.push(r.map(cellValue));
        if (s.totals) aoa.push(s.totals.map(cellValue));
        aoa.push([]);
        s.columns.forEach((c, i) => { widths[i] = Math.max(widths[i] || 8, String(c).length + 2); });
        s.rows.forEach((r) => r.forEach((v, i) => { widths[i] = Math.min(60, Math.max(widths[i] || 8, String(cellValue(v)).length + 2)); }));
      }
      const ws = X.utils.aoa_to_sheet(aoa);
      ws['!cols'] = widths.map((w) => ({ wch: w }));
      const name = sheetPerSection ? (secs[0].title || 'ورقة ' + (bi + 1)) : 'التقرير';
      X.utils.book_append_sheet(wb, ws, safeName(name).slice(0, 31) || 'Sheet' + (bi + 1));
    });
    return wb;
  }
  function cellValue(v) { return v && typeof v === 'object' && 'v' in v ? v.v : v == null ? '' : v; }

  async function exportExcel(spec, fileName, share) {
    const wb = specToWorkbook(spec, spec.sheetPerSection);
    const b64 = root.XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
    return saveFile((fileName || spec.title) + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', b64, share);
  }

  // ------------------------------------------------------------------ PDF (rendered from the same report, keeps Arabic shaping)
  function specToHtml(spec) {
    const esc = root.App ? root.App.esc : (s) => String(s);
    let h = '<h1>' + esc(spec.title) + '</h1><div class="meta">' + esc(spec.subtitle || '') + '</div>';
    for (const s of spec.sections) {
      if (s.title) h += '<h2>' + esc(s.title) + '</h2>';
      h += '<table><thead><tr>' + s.columns.map((c, i) => '<th' + (isNumCol(s, i) ? ' class="n"' : '') + '>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>';
      for (const r of s.rows) h += '<tr>' + r.map((v, i) => '<td' + (isNumCol(s, i) ? ' class="n"' : '') + '>' + esc(fmtCell(v)) + '</td>').join('') + '</tr>';
      if (s.totals) h += '<tr class="total">' + s.totals.map((v, i) => '<td' + (isNumCol(s, i) ? ' class="n"' : '') + '>' + esc(fmtCell(v)) + '</td>').join('') + '</tr>';
      h += '</tbody></table>';
    }
    h += '<div class="meta" style="margin-top:16px">تم الإنشاء ' + new Date().toLocaleString('ar-EG') + '</div>';
    return h;
  }
  function isNumCol(s, i) { return (s.numeric || []).includes(i); }
  function fmtCell(v) { v = cellValue(v); return typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v; }

  async function exportPdf(spec, fileName, share) {
    let area = document.getElementById('pdf-area');
    if (!area) { area = document.createElement('div'); area.id = 'pdf-area'; document.body.appendChild(area); }
    area.innerHTML = specToHtml(spec);
    try {
      const worker = root.html2pdf().set({
        margin: [10, 8, 12, 8], filename: (fileName || spec.title) + '.pdf',
        image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }, pagebreak: { mode: ['css', 'legacy'], avoid: 'tr' },
      }).from(area);
      const blob = await worker.outputPdf('blob');
      const b64 = await blobToB64(blob);
      return saveFile((fileName || spec.title) + '.pdf', 'application/pdf', b64, share);
    } finally {
      area.innerHTML = '';
    }
  }

  // ------------------------------------------------------------------ receipt image
  /**
   * r = { building, receiptNo, date, unit, floor, person, amount, currency, covers: [..], method, holder, by, footer, cancelled }
   * Returns a PNG data URL (1080 px wide), drawn right-to-left.
   */
  function receiptPng(r) {
    const W = 1080, pad = 64;
    const lines = r.covers.length;
    const H = 1000 + Math.max(0, lines - 3) * 52;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1f4e79'; g.fillRect(0, 0, W, 190);
    g.direction = 'rtl'; g.textAlign = 'right';
    const font = (px, bold) => (bold ? 'bold ' : '') + px + 'px "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif';
    g.fillStyle = '#ffffff'; g.font = font(54, true); g.fillText(r.building, W - pad, 92);
    g.font = font(34); g.fillStyle = '#dbe7f3'; g.fillText('إيصال استلام صيانة', W - pad, 150);
    g.textAlign = 'left'; g.direction = 'ltr'; g.font = font(34, true); g.fillStyle = '#ffd666';
    g.fillText('No. ' + (r.receiptNo || '-'), pad, 92);
    g.font = font(30); g.fillStyle = '#dbe7f3'; g.fillText(r.date, pad, 150);
    g.direction = 'rtl'; g.textAlign = 'right';

    let y = 270;
    const row = (label, value, big) => {
      g.font = font(32); g.fillStyle = '#5b6b82'; g.fillText(label, W - pad, y);
      g.font = font(big ? 52 : 38, true); g.fillStyle = big ? '#1f8a4c' : '#14213d';
      g.fillText(value, W - pad - 250, y);
      y += big ? 86 : 70;
    };
    row('الوحدة', r.unit + (r.floor ? ' — ' + r.floor : ''));
    if (r.person) row('الاسم', r.person);
    row('المبلغ', r.amount + ' ' + r.currency, true);
    if (r.method) row('طريقة الدفع', r.method);
    g.font = font(32); g.fillStyle = '#5b6b82'; g.fillText('عن', W - pad, y);
    g.font = font(34, true); g.fillStyle = '#14213d';
    const covers = r.covers.length ? r.covers : ['رصيد مقدّم'];
    covers.forEach((t, i) => { g.fillText('• ' + t, W - pad - 250, y + i * 52); });
    y += covers.length * 52 + 30;
    g.strokeStyle = '#e3e8ef'; g.lineWidth = 3; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke();
    y += 60;
    g.font = font(28); g.fillStyle = '#5b6b82';
    g.fillText('استلمها: ' + (r.by || '-') + (r.holder ? '   •   الفلوس مع: ' + r.holder : ''), W - pad, y);
    y += 56;
    g.fillStyle = '#2f7d6d'; g.font = font(30, true); g.fillText(r.footer || '', W - pad, y);
    if (r.cancelled) {
      g.save(); g.translate(W / 2, H / 2); g.rotate(-0.4); g.textAlign = 'center'; g.direction = 'rtl';
      g.font = font(150, true); g.fillStyle = 'rgba(192,57,43,.35)'; g.fillText('ملغي', 0, 0); g.restore();
    }
    return c.toDataURL('image/png');
  }

  // ------------------------------------------------------------------ WhatsApp
  /** Opens WhatsApp on the person's chat with the text ready (and the receipt image attached in the APK). */
  function whatsapp(phone, text, pngDataUrl) {
    const p = root.Logic.waPhone(phone);
    if (B() && B().shareWhatsApp) { B().shareWhatsApp(p, text, pngDataUrl ? pngDataUrl.split(',')[1] : ''); return; }
    if (pngDataUrl) saveFile('إيصال.png', 'image/png', pngDataUrl.split(',')[1], false);
    const url = 'https://wa.me/' + (p || '') + '?text=' + encodeURIComponent(text);
    if (B() && B().openUrl) B().openUrl(url); else root.open(url, '_blank');
  }
  function openUrl(url) { if (B() && B().openUrl) B().openUrl(url); else root.open(url, '_blank'); }
  function copy(text) {
    if (B() && B().copy) { B().copy(text); return Promise.resolve(); }
    return navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
  }

  /** Shrink a photo before upload (max 1600 px, JPEG). */
  function compressImage(file) {
    return new Promise((res, rej) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? res(b) : rej(new Error('image'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('صورة غير صالحة')); };
      img.src = url;
    });
  }

  root.Export = { saveFile, exportExcel, exportPdf, specToHtml, specToWorkbook, receiptPng, whatsapp, openUrl, copy, compressImage, b64FromBytes };
})(typeof self !== 'undefined' ? self : this);

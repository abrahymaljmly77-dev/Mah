/* Al-Munir Executive Arabic Print & PDF Template Engine (Offline-First) */
(function (global) {
  'use strict';

  const MONTHS_AR = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function numFmt(n, maxFrac = 2) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '0';
    return v.toLocaleString('en-US', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxFrac,
    });
  }

  function moneyFmt(n) {
    return numFmt(n, 2) + ' ريال';
  }

  function cents(n) {
    const v = Number(n);
    return Number.isFinite(v) ? Math.round((v + Number.EPSILON) * 100) : 0;
  }

  function fromCents(c) {
    return Number(c || 0) / 100;
  }

  function cycleLabelAr(cycle) {
    const str = String(cycle || '');
    const parts = str.split('-');
    if (parts.length >= 2) {
      const m = Number(parts[1]);
      if (m >= 1 && m <= 12) return `${MONTHS_AR[m - 1]} ${parts[0]}`;
    }
    return str || '—';
  }

  function nowStamp() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}  ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  // Arabic amount in words (Tafqeet) for official receipts and invoices
  function tafqeetInt(n) {
    n = Math.floor(Math.abs(Number(n) || 0));
    if (n === 0) return 'صفر';
    const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
    const teens = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
    const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
    const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

    function under1000(x) {
      const h = Math.floor(x / 100);
      const r = x % 100;
      const parts = [];
      if (h) parts.push(hundreds[h]);
      if (r >= 10 && r <= 19) {
        parts.push(teens[r - 10]);
      } else {
        const o = r % 10;
        const t = Math.floor(r / 10);
        if (o && t) parts.push(`${ones[o]} و${tens[t]}`);
        else if (o) parts.push(ones[o]);
        else if (t) parts.push(tens[t]);
      }
      return parts.join(' و');
    }

    const scales = [
      { v: 1e9, s: 'مليار', d: 'ملياران', p: 'مليارات' },
      { v: 1e6, s: 'مليون', d: 'مليونان', p: 'ملايين' },
      { v: 1e3, s: 'ألف', d: 'ألفان', p: 'آلاف' },
    ];
    const out = [];
    let rem = n;
    for (const sc of scales) {
      if (rem >= sc.v) {
        const q = Math.floor(rem / sc.v);
        rem %= sc.v;
        if (q === 1) out.push(sc.s);
        else if (q === 2) out.push(sc.d);
        else if (q >= 3 && q <= 10) out.push(`${under1000(q)} ${sc.p}`);
        else out.push(`${under1000(q)} ${sc.s}`);
      }
    }
    if (rem > 0) out.push(under1000(rem));
    return out.join(' و');
  }

  function tafqeetMoney(amount) {
    const abs = Math.abs(Number(amount) || 0);
    const whole = Math.floor(abs + 1e-9);
    const frac = Math.round((abs - whole) * 100);
    const main = `${tafqeetInt(whole)} ريال`;
    const sub = frac > 0 ? ` و${tafqeetInt(frac)} فلساً` : '';
    return `فقط ${main}${sub} لا غير`;
  }

  function stationDisplay(settings) {
    const raw = String(settings?.name || 'المنير').trim() || 'المنير';
    return raw.startsWith('محطة') ? raw : `محطة ${raw}`;
  }

  const EMBLEM_SVG =
    '<svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">' +
    '<rect width="44" height="44" rx="10" fill="#0f2c44"/>' +
    '<path d="M24.6 8.5L13 24h8.2l-1.8 11.5L31 20h-8.2l1.8-11.5z" fill="#e6b655"/>' +
    '</svg>';

  const BASE_PRINT_CSS = `
    *{box-sizing:border-box}
    :root{
      --p-navy:#0f2c44;--p-teal:#156589;--p-gold:#b8892d;--p-ink:#14222f;
      --p-muted:#5a6b7b;--p-line:#d4dde6;--p-soft:#f4f7fa;
      --p-green:#0f7653;--p-green-bg:#edf8f3;--p-red:#b42318;--p-red-bg:#fdf1f0;
    }
    html,body{margin:0;padding:0;background:#e9eef3;color:var(--p-ink);font:13px/1.6 'IBM Plex Sans Arabic','Cairo','Noto Sans Arabic',Tahoma,Arial,sans-serif;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .num{font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:embed;display:inline-block}
    .toolbar{position:sticky;top:0;z-index:20;background:#0f2c44;color:#fff;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;box-shadow:0 2px 10px rgba(15,44,68,.2)}
    .toolbar-title{font-weight:700;font-size:13px;opacity:.95}
    .toolbar-group{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
    .tbtn{border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.1);color:#fff;border-radius:8px;padding:7px 12px;font:700 12px/1 inherit;cursor:pointer;white-space:nowrap}
    .tbtn:hover{background:rgba(255,255,255,.2)}
    .tbtn.primary{background:#0f7653;border-color:#0f7653}
    .tbtn.active{background:#fff;color:#0f2c44;border-color:#fff}
    .sheet{width:100%;max-width:820px;margin:18px auto;background:#fff;border:2px solid #0f2c44;outline:1px solid #b8892d;outline-offset:-6px;border-radius:10px;padding:24px 28px;box-shadow:0 8px 28px rgba(15,44,68,.10);position:relative}
    .sheet-break{page-break-after:always;break-after:page}
    .sheet-break:last-child{page-break-after:auto;break-after:auto}
    .doc-top-bar{height:5px;background:linear-gradient(90deg,#b8892d 0%,#0f2c44 28%,#156589 100%);border-radius:3px;margin-bottom:14px}
    .doc-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:10px 12px 13px;border:1.5px solid #b8c7d6;border-radius:8px;background:#fbfdff;margin-bottom:14px}
    .brand{display:flex;align-items:center;gap:12px}
    .brand-logo{flex:0 0 44px;display:flex}
    .brand h1{margin:0;font-size:19px;font-weight:800;color:var(--p-navy);line-height:1.25}
    .brand-meta{margin-top:3px;font-size:11.5px;color:var(--p-muted);line-height:1.55}
    .doc-tag{text-align:left;min-width:170px;border:1.5px solid #0f2c44;background:var(--p-soft);border-radius:8px;padding:9px 13px}
    .doc-tag .kind{font-size:14px;font-weight:800;color:var(--p-navy);margin-bottom:3px}
    .doc-tag .sub{font-size:11px;color:var(--p-muted);line-height:1.55}
    .doc-tag b{color:var(--p-ink)}
    .kpi-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:0 0 14px}
    .kpi-grid.cols-3{grid-template-columns:repeat(3,minmax(0,1fr))}
    .kpi-grid.cols-2{grid-template-columns:repeat(2,minmax(0,1fr))}
    .kpi{border:1.5px solid #b8c7d6;border-radius:8px;padding:10px 12px;background:#fafcfe}
    .kpi small{display:block;font-size:10.5px;color:var(--p-muted);margin-bottom:3px;font-weight:600}
    .kpi strong{display:block;font-size:15px;font-weight:800;color:var(--p-navy);font-variant-numeric:tabular-nums}
    .kpi.green{background:var(--p-green-bg);border-color:#56a884}.kpi.green strong{color:var(--p-green)}
    .kpi.red{background:var(--p-red-bg);border-color:#d88780}.kpi.red strong{color:var(--p-red)}
    .kpi.navy{background:#0f2c44;border-color:#0f2c44;color:#fff}.kpi.navy small{color:#c9d8e5}.kpi.navy strong{color:#fff}
    .info-split{display:grid;grid-template-columns:1.15fr 1fr;gap:12px;margin-bottom:14px}
    .info-box{border:1.5px solid #b8c7d6;border-radius:8px;padding:11px 14px;background:#fff}
    .info-box h4{margin:0 0 8px;font-size:12px;font-weight:800;color:var(--p-navy);padding-bottom:5px;border-bottom:1.5px solid #cfdbe6}
    .kv{display:flex;justify-content:space-between;gap:10px;padding:3.5px 0;font-size:12px;border-bottom:1px dotted #d7e1eb}
    .kv:last-child{border-bottom:0}
    .kv span{color:var(--p-muted)}
    .kv b{color:var(--p-ink);font-weight:700;text-align:left}
    table.ledger{width:100%;border-collapse:collapse;font-size:11.5px;margin-top:6px;border:1.5px solid #0f2c44}
    table.ledger th{background:#0f2c44;color:#fff;font-weight:700;padding:8px 8px;text-align:right;border:1px solid #0f2c44;font-size:11px;white-space:nowrap}
    table.ledger td{padding:7px 8px;border:1px solid #b8c7d6;text-align:right;vertical-align:middle;font-variant-numeric:tabular-nums}
    table.ledger tbody tr:nth-child(even){background:#f8fafc}
    table.ledger tfoot td{background:#edf2f7;font-weight:800;color:var(--p-navy);border:1px solid #0f2c44;border-top:2px solid #0f2c44}
    .num-cell{text-align:left;direction:ltr;white-space:nowrap;font-variant-numeric:tabular-nums}
    .green{color:var(--p-green);font-weight:700}.red{color:var(--p-red);font-weight:700}.navy{color:var(--p-navy);font-weight:700}.muted{color:var(--p-muted)}
    .total-band{display:flex;align-items:center;justify-content:space-between;gap:16px;background:#0f2c44;color:#fff;border-radius:8px;padding:13px 16px;margin-top:12px}
    .total-band.green-band{background:#0f7653}
    .total-band .lbl{font-size:13px;font-weight:700}
    .total-band .words{font-size:11px;opacity:.88;margin-top:2px}
    .total-band .val{font-size:21px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums}
    .note-box{margin-top:12px;border:1px solid #e6d6ae;background:#fffaf0;border-radius:8px;padding:9px 13px;font-size:11.5px;color:#624712}
    .meta-line{font-size:11px;color:var(--p-muted);margin:0 0 10px}
    .sigs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px;margin-top:26px;padding-top:6px}
    .sigs.two{grid-template-columns:repeat(2,minmax(0,1fr));gap:48px}
    .sig{border-top:1px solid #8a9bab;padding-top:6px;text-align:center;font-size:11px;color:var(--p-muted)}
    .doc-foot{margin-top:18px;padding-top:8px;border-top:1px solid var(--p-line);display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:10.5px;color:var(--p-muted);flex-wrap:wrap}
    .sec-title{margin:16px 0 6px;font-size:13px;font-weight:800;color:var(--p-navy)}
    .copy-cut{border-top:1px dashed #9fb0bf;margin:18px 0;text-align:center;position:relative;height:1px}
    .copy-cut span{position:relative;top:-9px;background:#fff;padding:0 10px;font-size:10px;color:var(--p-muted)}
    /* Format modes for invoices & receipts */
    body.mode-a5 .sheet{max-width:560px;padding:16px 18px}
    body.mode-a5 .brand h1{font-size:16px}
    body.mode-a5 .total-band .val{font-size:17px}
    /* Pure Black & White Monochrome Thermal Mode (zero colors, crisp thermal borders) */
    body.mode-thermal{background:#fff!important;color:#000!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    body.mode-thermal *,body.mode-thermal *::before,body.mode-thermal *::after{color:#000!important;background:#fff!important;background-image:none!important;border-color:#000!important;box-shadow:none!important;text-shadow:none!important}
    body.mode-thermal .sheet{max-width:302px;margin:10px auto;padding:10px 9px;border:1.5px solid #000!important;outline:none!important;border-radius:0!important;font-family:'IBM Plex Sans Arabic',Tahoma,'Noto Sans Arabic',Arial,sans-serif;font-size:13px;line-height:1.5}
    body.mode-thermal .doc-top-bar{height:3px;background:#000!important;border-radius:0;margin-bottom:8px}
    body.mode-thermal .doc-head{flex-direction:column;align-items:center;text-align:center;gap:6px;padding:0 0 8px!important;margin-bottom:8px;border:0!important;border-bottom:2px solid #000!important;border-radius:0!important}
    body.mode-thermal .brand{justify-content:center;text-align:center;gap:0}
    body.mode-thermal .brand h1{font-size:18px;font-weight:800;line-height:1.28}
    body.mode-thermal .brand-meta{font-size:11.5px;line-height:1.45}
    body.mode-thermal .brand-logo,body.mode-thermal svg{display:none!important}
    body.mode-thermal .doc-tag{width:100%;min-width:0;text-align:right;padding:6px 8px;border:1px dashed #000!important;border-radius:0!important}
    body.mode-thermal .doc-tag .kind{font-size:14px;text-align:center;border-bottom:1px solid #000!important;padding-bottom:3px;margin-bottom:5px}
    body.mode-thermal .doc-tag .sub{font-size:11.5px;line-height:1.55}
    body.mode-thermal .info-split{grid-template-columns:1fr;gap:5px;margin-bottom:7px}
    body.mode-thermal .info-box{border:0!important;border-bottom:1px dashed #000!important;border-radius:0!important;padding:5px 0!important;margin-bottom:4px!important}
    body.mode-thermal .info-box h4{font-size:13px;font-weight:800;border-bottom:1px solid #000!important;padding-bottom:3px;margin:0 0 5px}
    body.mode-thermal .kv{font-size:12.5px;padding:3px 0;border-bottom:1px dotted #000!important;gap:8px;align-items:baseline}
    body.mode-thermal .kv b{font-size:13px!important;font-weight:800;unicode-bidi:isolate}
    body.mode-thermal .kpi-grid,body.mode-thermal .kpi-grid.cols-3,body.mode-thermal .kpi-grid.cols-2{grid-template-columns:1fr;gap:5px;margin:7px 0!important}
    body.mode-thermal .kpi{border:1px solid #000!important;border-radius:0!important;padding:5px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px}
    body.mode-thermal .kpi small{margin:0;font-size:11.5px;font-weight:700}
    body.mode-thermal .kpi strong{font-size:13.5px;font-weight:800;unicode-bidi:isolate}
    body.mode-thermal table.ledger{border:1.5px solid #000!important;font-size:11.5px;margin-top:5px}
    body.mode-thermal table.ledger th{border:1px solid #000!important;border-bottom:2px solid #000!important;padding:5px 4px;font-size:11.5px;font-weight:800}
    body.mode-thermal table.ledger td{border:1px solid #000!important;padding:5px 4px}
    body.mode-thermal .total-band{flex-direction:column;align-items:center;text-align:center;gap:4px;padding:9px 8px;margin-top:8px!important;border:2.5px solid #000!important;outline:1px solid #000!important;outline-offset:-4px;border-radius:0!important}
    body.mode-thermal .total-band .lbl{font-size:13px;font-weight:800}
    body.mode-thermal .total-band .val{font-size:19px;font-weight:900;unicode-bidi:isolate}
    body.mode-thermal .total-band .words{font-size:11px;opacity:1!important;font-weight:600}
    body.mode-thermal .note-box{border:1px dashed #000!important;border-radius:0!important;padding:6px 8px;font-size:11.5px;margin-top:7px}
    body.mode-thermal .sigs,body.mode-thermal .sigs.two{grid-template-columns:1fr;gap:14px;margin-top:14px!important;padding-top:4px}
    body.mode-thermal .sig{border-top:1px dashed #000!important;padding-top:4px;font-size:11.5px}
    body.mode-thermal .doc-foot{flex-direction:column;align-items:center;text-align:center;gap:3px;margin-top:10px;padding-top:6px;border-top:1px solid #000!important;font-size:11px}
    body.mode-thermal .copy-cut{border-top:1px dashed #000!important;margin:12px 0}
    body.clean-card{background:#fff}
    @page{size:A4 portrait;margin:6mm}
    @media print{
      html,body{background:#fff!important;margin:0;padding:0}
      .toolbar,.no-print,button,script{display:none!important;visibility:hidden!important;height:0!important;overflow:hidden!important}
      .sheet{max-width:none;margin:0;border:2px solid #0f2c44;outline:1px solid #b8892d;outline-offset:-5px;border-radius:6px;box-shadow:none;padding:10mm 10mm}
      body.mode-a5 .sheet{max-width:142mm;margin:0 auto;padding:7mm 8mm}
      body.mode-thermal .sheet{max-width:74mm;margin:0 auto;border:0!important;outline:none!important;padding:2mm 1.5mm!important}
      tr{page-break-inside:avoid;break-inside:avoid}
      thead{display:table-header-group}
    }
    @media(max-width:640px){
      .sheet{margin:8px;padding:14px}
      .doc-head{flex-direction:column}
      .doc-tag{width:100%;text-align:right}
      .info-split,.kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
      .kpi-grid.cols-3{grid-template-columns:1fr}
      .info-split{grid-template-columns:1fr}
      .sigs,.sigs.two{grid-template-columns:1fr;gap:18px}
    }
  `;

  function pdfHeader(settings, kind, metaLines) {
    const stName = stationDisplay(settings);
    const contact = [
      settings?.address ? `العنوان: ${esc(settings.address)}` : '',
      settings?.phone ? `هاتف: ${esc(settings.phone)}` : '',
      settings?.emergencyPhone ? `طوارئ: ${esc(settings.emergencyPhone)}` : '',
    ].filter(Boolean).join(' · ');
    const delegate = [
      settings?.delegateName ? `المندوب: ${esc(settings.delegateName)}` : '',
      settings?.delegatePhone ? `جوال المندوب: ${esc(settings.delegatePhone)}` : '',
    ].filter(Boolean).join(' · ');

    return `
      <div class="doc-top-bar"></div>
      <header class="doc-head">
        <div class="brand">
          <div class="brand-logo">${EMBLEM_SVG}</div>
          <div>
            <h1>${esc(stName)}</h1>
            ${contact ? `<div class="brand-meta">${contact}</div>` : '<div class="brand-meta">إدارة محطة الكهرباء والحسابات</div>'}
            ${delegate ? `<div class="brand-meta">${delegate}</div>` : ''}
          </div>
        </div>
        <div class="doc-tag">
          <div class="kind">${esc(kind)}</div>
          <div class="sub">${metaLines.join('<br>')}</div>
        </div>
      </header>
    `;
  }

  function wrapDocument({ title, bodyHtml, extraToolbar = '', extraScript = '', initialBodyClass = '', cleanCard = true }) {
    const cls = [initialBodyClass, cleanCard ? 'clean-card' : ''].filter(Boolean).join(' ');
    const toolbarHtml = cleanCard
      ? ''
      : `\n  <div class="toolbar no-print">
    <div class="toolbar-title">${esc(title)}</div>
    <div class="toolbar-group">
      ${extraToolbar}
      <button type="button" class="tbtn primary" onclick="window.print()">طباعة / حفظ PDF</button>
    </div>
  </div>`;
    const scriptHtml = cleanCard || !extraScript ? '' : `\n  <script>${extraScript}<\/script>`;
    const thermalPageCss = String(initialBodyClass || '').includes('mode-thermal')
      ? '\n@page{size:80mm auto;margin:2mm}'
      : (String(initialBodyClass || '').includes('mode-a5') ? '\n@page{size:A5 portrait;margin:5mm}' : '');
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>${BASE_PRINT_CSS}${thermalPageCss}</style>
</head>
<body class="${esc(cls)}">${toolbarHtml}
  ${bodyHtml}${scriptHtml}
</body>
</html>`;
  }

  function stripToolbarHTML(html) {
    let s = String(html || '');
    s = s.replace(/<div\s+class="toolbar[^"]*"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/gi, '');
    s = s.replace(/<div\s+class="bar[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
    s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    return s;
  }

  function invoiceSheetFragment(b, c, settings, printedAt) {
    const name = c?.name || b.customerName || '—';
    const phone = c?.phone || '—';
    const address = b.address || c?.address || '—';
    const meterNo = b.meterNo || c?.meterNo || '—';
    const accountNo = c?.accountNo || c?.legacyCode || b.accountNo || '—';
    const invNo = b.invoiceNumber || String(b.id || '').slice(-5) || '—';
    const cycleAr = cycleLabelAr(b.cycle);
    const prev = Number(b.previous) || 0;
    const curr = Number(b.current) || 0;
    const units = Number(b.units) || Math.max(0, curr - prev);
    const billAmt = Number(b.amount) || 0;
    const arrears = b.arrears !== undefined
      ? Math.max(0, Number(b.arrears) || 0)
      : Math.max(0, (Number(c?.balance) || 0) - billAmt);
    const totalDue = fromCents(cents(arrears) + cents(billAmt));
    const currentBalance = Number(c?.balance);
    const isPaid = Number.isFinite(currentBalance) && currentBalance <= 0;

    return `
      <main class="sheet sheet-break">
        ${pdfHeader(settings, 'فاتورة كهرباء', [
          `رقم الفاتورة: <b>${esc(invNo)}</b>`,
          `الدورة: <b>${esc(cycleAr)}</b>`,
          `التاريخ: <b>${esc(b.date || printedAt.slice(0, 10))}</b>`,
          `الحالة: <b class="${isPaid ? 'green' : 'red'}">${isPaid ? 'مسددة بالكامل' : 'مستحقة السداد'}</b>`,
        ])}

        <section class="info-split">
          <div class="info-box">
            <h4>بيانات المشترك</h4>
            <div class="kv"><span>اسم المشترك</span><b>${esc(name)}</b></div>
            <div class="kv"><span>رقم الحساب</span><b class="num">${esc(accountNo)}</b></div>
            <div class="kv"><span>رقم العداد</span><b class="num">${esc(meterNo)}</b></div>
            <div class="kv"><span>رقم الهاتف</span><b class="num">${esc(phone)}</b></div>
            <div class="kv"><span>العنوان</span><b>${esc(address)}</b></div>
          </div>
          <div class="info-box">
            <h4>ملخص قراءة العداد</h4>
            <div class="kv"><span>القراءة السابقة</span><b class="num">${numFmt(prev)}</b></div>
            <div class="kv"><span>القراءة الحالية</span><b class="num">${numFmt(curr)}</b></div>
            <div class="kv"><span>كمية الاستهلاك</span><b class="num navy">${numFmt(units)} K</b></div>
            <div class="kv"><span>دورة الفوترة</span><b>${esc(cycleAr)}</b></div>
          </div>
        </section>

        <table class="ledger">
          <thead>
            <tr>
              <th style="width:52%">البند</th>
              <th style="width:26%">الكمية / البيان</th>
              <th style="width:22%">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><b>فاتورة استهلاك دورة ${esc(cycleAr)}</b></td>
              <td class="num-cell">${numFmt(units)} K</td>
              <td class="num-cell navy">${moneyFmt(billAmt)}</td>
            </tr>
            <tr>
              <td>متأخرات ورصيد سابق مرحّل</td>
              <td class="muted">قبل إصدار هذه الفاتورة</td>
              <td class="num-cell ${arrears > 0 ? 'red' : 'muted'}">${moneyFmt(arrears)}</td>
            </tr>
          </tbody>
        </table>

        <div class="total-band">
          <div>
            <div class="lbl">إجمالي المبلغ المستحق للسداد</div>
            <div class="words">${esc(tafqeetMoney(totalDue))}</div>
          </div>
          <div class="val">${moneyFmt(totalDue)}</div>
        </div>

        ${settings?.note ? `<div class="note-box"><b>ملاحظة:</b> ${esc(settings.note)}</div>` : ''}

        <div class="sigs two">
          <div class="sig">توقيع المحصّل / المندوب${settings?.delegateName ? ` (${esc(settings.delegateName)})` : ''}</div>
          <div class="sig">اعتماد وختم ${esc(stationDisplay(settings))}</div>
        </div>

        <footer class="doc-foot">
          <span>رقم مرجعي: ${esc(invNo)} · دورة ${esc(b.cycle || '')}</span>
          <span>وقت الطباعة: <span class="num">${esc(printedAt)}</span></span>
        </footer>
      </main>
    `;
  }

  function buildInvoiceHTML(b, c, settings, opts = {}) {
    const printedAt = nowStamp();
    const title = String(c?.name || b.customerName || 'المشترك').trim() || 'المشترك';
    const mode = opts?.mode === 'mode-a5' || opts?.mode === 'mode-thermal' ? opts.mode : '';
    return wrapDocument({
      title,
      bodyHtml: invoiceSheetFragment(b, c, settings, printedAt),
      initialBodyClass: mode,
      cleanCard: true,
    });
  }

  function buildBatchInvoicesHTML(bills, customers, settings, cycle, opts = {}) {
    const printedAt = nowStamp();
    const map = new Map((customers || []).map((x) => [String(x.id), x]));
    const bodyHtml = (bills || [])
      .map((b) => invoiceSheetFragment(b, map.get(String(b.customerId)) || { name: b.customerName, balance: 0 }, settings, printedAt))
      .join('');
    const cycleAr = cycleLabelAr(cycle);
    const mode = opts?.mode === 'mode-a5' || opts?.mode === 'mode-thermal' ? opts.mode : '';
    return wrapDocument({
      title: `فواتير دورة ${cycleAr} (${bills.length} فاتورة)`,
      bodyHtml,
      initialBodyClass: mode,
      cleanCard: true,
    });
  }

  function receiptCardFragment(p, settings, copyLabel, printedAt) {
    const before = Number(p.balanceBefore);
    const after = Number(p.balanceAfter);
    const hasBalances = Number.isFinite(before) && Number.isFinite(after);
    const cCode = String(p.collectorCode || '').trim();
    const cName = String(p.collectorName || '').trim();
    const cGroup = ['1', '2', '3', '4'].includes(String(p.collectorGroup || '').trim())
      ? String(p.collectorGroup).trim()
      : '';
    const collectorLabel = [cCode ? `[${cCode}]` : '', cName].filter(Boolean).join(' ');
    const isDisc = String(p?.method || '').trim() === 'خصم';

    return `
      <div class="receipt-copy">
        ${pdfHeader(settings, isDisc ? 'إشعار خصم مالي' : 'سند قبض مالي', [
          `رقم ${isDisc ? 'الإشعار' : 'السند'}: <b>${esc(p.receipt || '—')}</b>`,
          cCode ? `رمز ${isDisc ? 'المسؤول' : 'المحصّل'}: <b class="num">${esc(cCode)}</b>` : '',
          `تاريخ ${isDisc ? 'الخصم' : 'التحصيل'}: <b>${esc(p.date || '—')}</b>`,
          isDisc ? `النوع: <b>خصم إداري</b>` : '',
          cGroup ? `المجموعة: <b>مجموعة ${esc(cGroup)}</b>` : '',
          copyLabel ? `النسخة: <b>${esc(copyLabel)}</b>` : '',
        ].filter(Boolean))}

        <div class="info-box" style="margin-bottom:12px">
          <div class="kv"><span>${isDisc ? 'المشترك المستفيد من الخصم' : 'استلمنا من الأخ / المشترك'}</span><b style="font-size:15px;color:#0f2c44">${esc(p.customerName || '—')}</b></div>
          ${collectorLabel ? `<div class="kv"><span>${isDisc ? 'اعتمد بواسطة' : 'المحصّل / المستلم'}</span><b>${esc(collectorLabel)}</b></div>` : ''}
          ${isDisc && p.note ? `<div class="kv"><span>سبب الخصم</span><b>${esc(p.note)}</b></div>` : ''}
        </div>

        <div class="total-band green-band" style="margin-top:0">
          <div>
            <div class="lbl">${isDisc ? 'قيمة الخصم' : 'المبلغ المستلم'}</div>
            <div class="words">${esc(tafqeetMoney(p.amount))}</div>
          </div>
          <div class="val">${moneyFmt(p.amount)}</div>
        </div>

        ${hasBalances ? `
          <div class="kpi-grid cols-3" style="margin-top:12px;margin-bottom:8px">
            <div class="kpi"><small>${isDisc ? 'الرصيد قبل الخصم' : 'الرصيد قبل السداد'}</small><strong>${moneyFmt(before)}</strong></div>
            <div class="kpi green"><small>${isDisc ? 'قيمة الخصم' : 'المبلغ المسدد'}</small><strong>${moneyFmt(p.amount)}</strong></div>
            <div class="kpi ${after > 0 ? 'red' : 'green'}"><small>الرصيد المتبقي</small><strong>${moneyFmt(after)}</strong></div>
          </div>
        ` : ''}

        <div class="sigs two" style="margin-top:22px">
          <div class="sig">توقيع المحصّل${collectorLabel ? ` (${esc(collectorLabel)})` : (settings?.delegateName ? ` (${esc(settings.delegateName)})` : '')}</div>
          <div class="sig">توقيع المشترك / المستلم</div>
        </div>

        <footer class="doc-foot">
          <span>${esc(settings?.note || 'شكراً لتعاونكم وسرعة سدادكم')}</span>
          <span>طُبع في: <span class="num">${esc(printedAt)}</span></span>
        </footer>
      </div>
    `;
  }

  function buildReceiptHTML(p, settings, opts = {}) {
    const printedAt = nowStamp();
    const isDual = Boolean(opts?.dual) && opts?.mode !== 'mode-thermal';
    const mode = opts?.mode === 'mode-thermal' ? 'mode-thermal' : '';
    const custTitle = String(p.customerName || 'المشترك').trim() || 'المشترك';
    const bodyHtml = isDual
      ? `<main class="sheet">${receiptCardFragment(p, settings, 'نسخة المشترك', printedAt)}<div class="copy-cut"><span>قص من هنا</span></div>${receiptCardFragment(p, settings, 'نسخة المحطة (الأرشيف)', printedAt)}</main>`
      : `<main class="sheet">${receiptCardFragment(p, settings, 'نسخة رسمية', printedAt)}</main>`;
    return wrapDocument({
      title: custTitle,
      bodyHtml,
      initialBodyClass: mode,
      cleanCard: true,
    });
  }

  function buildCustomerTimeline(customer, bills, payments) {
    const events = [];
    for (const b of bills || []) {
      events.push({
        date: String(b.date || (b.cycle ? b.cycle + '-01' : '')),
        id: Number(b.id) || 0,
        kind: 'bill',
        ref: 'فاتورة #' + (b.invoiceNumber || String(b.id || '').slice(-5)),
        desc: `دورة ${cycleLabelAr(b.cycle)} · قراءة ${numFmt(b.previous)} ← ${numFmt(b.current)} (${numFmt(b.units)} K)`,
        debit: Number(b.amount) || 0,
        credit: 0,
      });
    }
    for (const p of payments || []) {
      const isDisc = String(p?.method || '').trim() === 'خصم';
      events.push({
        date: String(p.date || ''),
        id: Number(p.id) || 0,
        kind: isDisc ? 'discount' : 'payment',
        ref: p.receipt || (isDisc ? 'إشعار خصم' : 'سند قبض'),
        desc: isDisc ? (p.note ? `خصم إداري — ${p.note}` : 'خصم إداري') : 'سداد نقدي',
        debit: 0,
        credit: Number(p.amount) || 0,
      });
    }
    events.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'bill' ? -1 : 1) || a.id - b.id);

    const totalBilledC = events.reduce((s, e) => s + cents(e.debit), 0);
    const totalPaidC = events.reduce((s, e) => s + cents(e.credit), 0);
    const totalCashC = events.filter((e) => e.kind !== 'discount').reduce((s, e) => s + cents(e.credit), 0);
    const totalDiscountC = events.filter((e) => e.kind === 'discount').reduce((s, e) => s + cents(e.credit), 0);
    const currentBalC = cents(customer?.balance || 0);
    const openingC = currentBalC - (totalBilledC - totalPaidC);

    let run = openingC;
    const rows = events.map((e) => {
      run += cents(e.debit) - cents(e.credit);
      return { ...e, balance: fromCents(run) };
    });

    const totalUnits = (bills || []).reduce((s, b) => s + (Number(b.units) || 0), 0);
    return {
      opening: fromCents(openingC),
      totalBilled: fromCents(totalBilledC),
      totalPaid: fromCents(totalPaidC),
      totalCash: fromCents(totalCashC),
      totalDiscount: fromCents(totalDiscountC),
      currentBalance: fromCents(currentBalC),
      totalUnits,
      rows,
    };
  }

  function buildCustomerStatementHTML(customer, bills, payments, settings) {
    const printedAt = nowStamp();
    const tl = buildCustomerTimeline(customer, bills, payments);
    const bodyRows = [];
    if (Math.abs(cents(tl.opening)) > 0) {
      bodyRows.push(`
        <tr style="background:#f5f8fb">
          <td class="muted">—</td>
          <td><b>رصيد افتتاحي</b></td>
          <td class="muted">رصيد مرحّل قبل الحركات المسجلة</td>
          <td class="num-cell">${tl.opening > 0 ? moneyFmt(tl.opening) : '—'}</td>
          <td class="num-cell">${tl.opening < 0 ? moneyFmt(Math.abs(tl.opening)) : '—'}</td>
          <td class="num-cell ${tl.opening > 0 ? 'red' : 'green'}">${moneyFmt(tl.opening)}</td>
        </tr>
      `);
    }
    for (const r of tl.rows) {
      bodyRows.push(`
        <tr>
          <td class="num-cell">${esc(r.date || '—')}</td>
          <td><b>${esc(r.ref)}</b></td>
          <td>${esc(r.desc)}</td>
          <td class="num-cell ${r.debit ? 'red' : 'muted'}">${r.debit ? moneyFmt(r.debit) : '—'}</td>
          <td class="num-cell ${r.credit ? 'green' : 'muted'}">${r.credit ? moneyFmt(r.credit) : '—'}</td>
          <td class="num-cell ${r.balance > 0 ? 'red' : 'green'}">${moneyFmt(r.balance)}</td>
        </tr>
      `);
    }

    const html = `
      <main class="sheet">
        ${pdfHeader(settings, 'كشف حساب مشترك', [
          `المشترك: <b>${esc(customer.name || '—')}</b>`,
          `رقم الحساب: <b>${esc(customer.accountNo || customer.legacyCode || '—')}</b>`,
          `رقم العداد: <b>${esc(customer.meterNo || '—')}</b>`,
          `تاريخ الكشف: <b>${esc(printedAt.slice(0, 10))}</b>`,
        ])}

        <div class="meta-line">
          العنوان: <b>${esc(customer.address || '—')}</b> ·
          الهاتف: <b class="num">${esc(customer.phone || '—')}</b> ·
          إجمالي الاستهلاك المسجل: <b class="num">${numFmt(tl.totalUnits)} K</b>
        </div>

        <div class="kpi-grid">
          <div class="kpi"><small>رصيد افتتاحي / سابق</small><strong>${moneyFmt(tl.opening)}</strong></div>
          <div class="kpi red"><small>إجمالي الفواتير (${bills.length})</small><strong>${moneyFmt(tl.totalBilled)}</strong></div>
          <div class="kpi green"><small>السداد النقدي${tl.totalDiscount > 0 ? ` · خصم ${moneyFmt(tl.totalDiscount)}` : ` (${payments.length})`}</small><strong>${moneyFmt(tl.totalCash)}</strong></div>
          <div class="kpi navy"><small>الرصيد الحالي المستحق</small><strong>${moneyFmt(tl.currentBalance)}</strong></div>
        </div>

        <div class="sec-title">سجل الحركات التفصيلي (فواتير ودفعات)</div>
        <table class="ledger">
          <thead>
            <tr>
              <th style="width:12%">التاريخ</th>
              <th style="width:15%">المرجع</th>
              <th style="width:34%">البيان والتفاصيل</th>
              <th style="width:13%">عليه (فاتورة)</th>
              <th style="width:13%">له (سداد)</th>
              <th style="width:13%">الرصيد الجاري</th>
            </tr>
          </thead>
          <tbody>
            ${bodyRows.join('') || '<tr><td colspan="6" style="text-align:center;padding:18px" class="muted">لا توجد فواتير أو دفعات مسجلة لهذا المشترك</td></tr>'}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="3">الإجمالي والرصيد النهائي المستحق</td>
              <td class="num-cell">${moneyFmt(tl.totalBilled)}</td>
              <td class="num-cell">${moneyFmt(tl.totalPaid)}</td>
              <td class="num-cell">${moneyFmt(tl.currentBalance)}</td>
            </tr>
          </tfoot>
        </table>

        <div class="sigs two">
          <div class="sig">إعداد المحاسب / المندوب</div>
          <div class="sig">ختم واعتماد ${esc(stationDisplay(settings))}</div>
        </div>

        <footer class="doc-foot">
          <span>${esc(settings?.note || 'كشف حساب رسمي صادر من نظام المنير')}</span>
          <span>طُبع في: <span class="num">${esc(printedAt)}</span></span>
        </footer>
      </main>
    `;
    return wrapDocument({
      title: String(customer?.name || 'المشترك').trim() || 'المشترك',
      bodyHtml: html,
    });
  }

  function buildLedgerStatementHTML(opts) {
    const {
      title,
      subtitleLines,
      rows,
      runningMap,
      settings,
      showAccountCol = true,
      finalBalance = null,
    } = opts;
    const printedAt = nowStamp();
    const creditC = (rows || []).filter((x) => x.type === 'credit').reduce((s, x) => s + cents(x.amount), 0);
    const debitC = (rows || []).filter((x) => x.type === 'debit').reduce((s, x) => s + cents(x.amount), 0);
    const netC = finalBalance !== null ? cents(finalBalance) : creditC - debitC;

    const creditRows = (rows || []).filter((x) => x.type === 'credit');
    const debitRows = (rows || []).filter((x) => x.type === 'debit');
    const maxLen = Math.max(creditRows.length, debitRows.length, 1);

    const renderSideTable = (list, isCr) => {
      const sideTitle = isCr ? 'الدائن «له»' : 'المدين «عليه»';
      const tone = isCr ? 'green' : 'red';
      const bg = isCr ? '#eef6f2' : '#fef2f2';
      const bd = isCr ? '#0f7653' : '#b42318';
      const totC = isCr ? creditC : debitC;
      const body = list.length
        ? list.map((x) => `
            <tr>
              <td class="num-cell" style="white-space:nowrap">${esc(x.date || '—')}</td>
              ${showAccountCol ? `<td><b>${esc(x.accountName || '—')}</b>${x.note ? `<div class="muted" style="font-size:10px">${esc(x.note)}</div>` : ''}</td>` : `<td>${esc(x.note || '—')}</td>`}
              <td class="num-cell ${tone}" style="font-weight:700;white-space:nowrap">${moneyFmt(x.amount)}</td>
            </tr>`).join('')
        : `<tr><td colspan="3" style="text-align:center;padding:14px" class="muted">لا توجد حركات ${isCr ? 'دائنة' : 'مدينة'}</td></tr>`;
      return `
        <div style="border:1.5px solid ${bd};border-radius:8px;overflow:hidden;background:#fff;display:flex;flex-direction:column">
          <div style="background:${bg};color:${bd};padding:7px 10px;border-bottom:1.5px solid ${bd};display:flex;align-items:center;justify-content:space-between;font-weight:800;font-size:12.5px">
            <span>${sideTitle}</span>
            <span class="num-cell" style="font-size:11px">(${list.length} حركة)</span>
          </div>
          <table class="ledger" style="margin:0;border:0;width:100%;font-size:11px">
            <thead>
              <tr>
                <th style="width:24%">التاريخ</th>
                <th>${showAccountCol ? 'الحساب / البيان' : 'البيان'}</th>
                <th style="width:26%">المبلغ</th>
              </tr>
            </thead>
            <tbody>${body}</tbody>
            <tfoot>
              <tr style="background:${bg}">
                <td colspan="2" style="color:${bd};font-weight:800">إجمالي ${sideTitle}</td>
                <td class="num-cell ${tone}" style="font-weight:800">${moneyFmt(fromCents(totC))}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    };

    const html = `
      <main class="sheet">
        ${pdfHeader(settings, title, [
          ...subtitleLines,
          `عدد الحركات: <b>${rows.length}</b> (${creditRows.length} دائن · ${debitRows.length} مدين)`,
          `تاريخ الإصدار: <b>${esc(printedAt.slice(0, 10))}</b>`,
        ])}

        <div class="kpi-grid">
          <div class="kpi green"><small>إجمالي الدائن «له» (يمين)</small><strong>${moneyFmt(fromCents(creditC))}</strong></div>
          <div class="kpi red"><small>إجمالي المدين «عليه» (شمال)</small><strong>${moneyFmt(fromCents(debitC))}</strong></div>
          <div class="kpi"><small>عدد الحركات</small><strong>${rows.length}</strong></div>
          <div class="kpi navy"><small>الصافي «له − عليه»</small><strong>${moneyFmt(Math.abs(fromCents(netC)))} ${netC >= 0 ? 'له' : 'عليه'}</strong></div>
        </div>

        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px;align-items:start" data-split-rows="${maxLen}">
          ${renderSideTable(creditRows, true)}
          ${renderSideTable(debitRows, false)}
        </div>

        <div style="margin-top:10px;padding:9px 12px;background:#0f2c44;color:#fff;border-radius:8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px">
          <span><b>الرصيد الصافي (الدائن − المدين):</b> ${esc(tafqeetMoney(Math.abs(fromCents(netC))))}</span>
          <b class="num-cell" style="font-size:14px">${moneyFmt(Math.abs(fromCents(netC)))} ${netC >= 0 ? 'له (دائن)' : 'عليه (مدين)'}</b>
        </div>

        <div class="sigs two">
          <div class="sig">توقيع المحاسب</div>
          <div class="sig">اعتماد الإدارة / الختم</div>
        </div>

        <footer class="doc-foot">
          <span>دفتر الحسابات — ${esc(stationDisplay(settings))}</span>
          <span>طُبع في: <span class="num">${esc(printedAt)}</span></span>
        </footer>
      </main>
    `;
    return wrapDocument({ title, bodyHtml: html });
  }

  function buildTableReportHTML({ title, subtitleLines, kpis, columns, rows, footerCells, note, settings }) {
    const printedAt = nowStamp();
    const kpiHtml = kpis && kpis.length
      ? `<div class="kpi-grid ${kpis.length === 3 ? 'cols-3' : kpis.length === 2 ? 'cols-2' : ''}">${kpis.map((k) => `<div class="kpi ${k.tone || ''}"><small>${esc(k.label)}</small><strong>${esc(k.value)}</strong></div>`).join('')}</div>`
      : '';
    const html = `
      <main class="sheet">
        ${pdfHeader(settings, title, [
          ...(subtitleLines || []),
          `تاريخ الإصدار: <b>${esc(printedAt.slice(0, 10))}</b>`,
        ])}
        ${kpiHtml}
        <table class="ledger">
          <thead><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>
            ${rows.length ? rows.map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${columns.length}" style="text-align:center;padding:18px" class="muted">لا توجد بيانات للعرض</td></tr>`}
          </tbody>
          ${footerCells ? `<tfoot><tr>${footerCells}</tr></tfoot>` : ''}
        </table>
        ${note ? `<div class="note-box">${esc(note)}</div>` : ''}
        <div class="sigs two">
          <div class="sig">الموظف المسؤول</div>
          <div class="sig">اعتماد وختم ${esc(stationDisplay(settings))}</div>
        </div>
        <footer class="doc-foot">
          <span>${esc(stationDisplay(settings))}</span>
          <span>طُبع في: <span class="num">${esc(printedAt)}</span></span>
        </footer>
      </main>
    `;
    return wrapDocument({ title, bodyHtml: html });
  }

  // ── Clean High-Resolution Voucher Card Canvas Renderer (PNG card, zero command text) ──
  function wrapCanvasAr(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const cand = `${cur} ${words[i]}`;
      if (ctx.measureText(cand).width <= maxWidth) cur = cand;
      else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
    return lines;
  }

  function renderCleanVoucherCardCanvas({ kindTitle, refLine, accent, rows, totalLabel, totalValue, totalWords, balances, note, settings, printedAt, monochrome = false }) {
    const W = 760;
    const pad = 34;
    const innerW = W - pad * 2;
    const font = "'IBM Plex Sans Arabic','Cairo','Noto Sans Arabic',Tahoma,Arial,sans-serif";
    const cInk = monochrome ? '#000000' : '#14222f';
    const cHead = monochrome ? '#000000' : (accent || '#0f2c44');
    const cMuted = monochrome ? '#000000' : '#536577';
    const cLine = monochrome ? '#000000' : '#cfd9e3';
    const cGold = monochrome ? '#000000' : '#b8892d';
    const cSoft = monochrome ? '#ffffff' : '#f4f7fa';

    const probe = document.createElement('canvas');
    probe.width = W;
    probe.height = 100;
    const pctx = probe.getContext('2d');
    pctx.direction = 'rtl';

    const stName = stationDisplay(settings);
    const contact = [
      settings?.address ? `العنوان: ${settings.address}` : '',
      settings?.phone ? `هاتف: ${settings.phone}` : '',
    ].filter(Boolean).join(' · ');

    pctx.font = `600 18px ${font}`;
    const wordLines = totalWords ? wrapCanvasAr(pctx, totalWords, innerW - 44) : [];
    const noteLines = note ? wrapCanvasAr(pctx, note, innerW - 36) : [];

    // Estimate exact height
    let H = pad + 18 + 38 + (contact ? 26 : 0) + 18 + 56 + 18;
    H += rows.length * 44 + 16;
    H += 22 + 28 + 48 + (wordLines.length * 25) + 22 + 16;
    if (balances && balances.length) H += 86 + 14;
    if (noteLines.length) H += 22 + noteLines.length * 24 + 14;
    H += 56 + pad;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.ceil(H);
    const ctx = canvas.getContext('2d');

    // Pure white card background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, canvas.height);

    // Outer & inner official card border
    ctx.strokeStyle = cHead;
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, W - 28, canvas.height - 28);
    ctx.strokeStyle = cGold;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(21, 21, W - 42, canvas.height - 42);

    let y = pad + 8;
    // Top bar
    ctx.fillStyle = cHead;
    ctx.fillRect(pad, y, innerW, monochrome ? 4 : 7);
    y += 18;

    // Station title
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = cHead;
    ctx.font = `800 30px ${font}`;
    ctx.fillText(stName, W / 2, y + 26, innerW);
    y += 36;

    if (contact) {
      ctx.fillStyle = cMuted;
      ctx.font = `500 17px ${font}`;
      ctx.fillText(contact, W / 2, y + 18, innerW);
      y += 26;
    }

    y += 10;
    // Kind & ref band
    ctx.fillStyle = cSoft;
    ctx.fillRect(pad, y, innerW, 54);
    ctx.strokeStyle = cHead;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(pad, y, innerW, 54);
    ctx.fillStyle = cHead;
    ctx.font = `800 24px ${font}`;
    ctx.textAlign = 'right';
    ctx.fillText(kindTitle, W - pad - 18, y + 35, innerW * 0.54);
    ctx.fillStyle = cInk;
    ctx.font = `700 18px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(refLine, pad + 18, y + 34, innerW * 0.44);
    y += 72;

    // Key-value rows
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!monochrome && i % 2 === 1) {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(pad, y, innerW, 44);
      }
      ctx.strokeStyle = cLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, y + 44);
      ctx.lineTo(W - pad, y + 44);
      ctx.stroke();

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = cMuted;
      ctx.font = `600 19px ${font}`;
      ctx.fillText(String(r.label || ''), W - pad - 14, y + 29, innerW * 0.46);

      ctx.direction = r.ltr ? 'ltr' : 'rtl';
      ctx.textAlign = 'left';
      ctx.fillStyle = monochrome ? '#000000' : (r.color || cInk);
      ctx.font = `${r.bold ? '800' : '700'} ${r.large ? 22 : 19}px ${font}`;
      ctx.fillText(String(r.value ?? '—'), pad + 14, y + 29, innerW * 0.52);
      y += 44;
    }

    y += 18;
    // Total band
    const totalH = 22 + 28 + 48 + wordLines.length * 25 + 16;
    if (monochrome) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pad, y, innerW, totalH);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(pad, y, innerW, totalH);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pad + 6, y + 6, innerW - 12, totalH - 12);
      ctx.fillStyle = '#000000';
    } else {
      ctx.fillStyle = cHead;
      ctx.fillRect(pad, y, innerW, totalH);
      ctx.fillStyle = '#ffffff';
    }
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    let ty = y + 34;
    ctx.font = `700 20px ${font}`;
    ctx.fillText(totalLabel, W / 2, ty, innerW - 36);
    ty += 46;
    ctx.font = `900 36px ${font}`;
    ctx.fillText(totalValue, W / 2, ty, innerW - 36);
    if (wordLines.length) {
      ctx.font = `600 17px ${font}`;
      ty += 12;
      for (const wl of wordLines) {
        ty += 24;
        ctx.fillText(wl, W / 2, ty, innerW - 40);
      }
    }
    y += totalH + 16;

    // Optional balance strip (3 boxes)
    if (balances && balances.length) {
      const gap = 12;
      const bw = (innerW - gap * (balances.length - 1)) / balances.length;
      balances.forEach((bx, idx) => {
        const x = W - pad - bw - idx * (bw + gap);
        ctx.fillStyle = monochrome ? '#ffffff' : (bx.bg || '#f4f7fa');
        ctx.fillRect(x, y, bw, 76);
        ctx.strokeStyle = monochrome ? '#000000' : (bx.border || '#b8c7d6');
        ctx.lineWidth = 1.6;
        ctx.strokeRect(x, y, bw, 76);
        ctx.textAlign = 'center';
        ctx.direction = 'rtl';
        ctx.fillStyle = cMuted;
        ctx.font = `600 15px ${font}`;
        ctx.fillText(bx.label, x + bw / 2, y + 28, bw - 14);
        ctx.fillStyle = monochrome ? '#000000' : (bx.color || cInk);
        ctx.font = `800 20px ${font}`;
        ctx.fillText(bx.value, x + bw / 2, y + 58, bw - 14);
      });
      y += 90;
    }

    if (noteLines.length) {
      const nh = 18 + noteLines.length * 24 + 8;
      ctx.fillStyle = monochrome ? '#ffffff' : '#fffaf0';
      ctx.fillRect(pad, y, innerW, nh);
      ctx.strokeStyle = monochrome ? '#000000' : '#e0cc9b';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(pad, y, innerW, nh);
      ctx.fillStyle = monochrome ? '#000000' : '#5e4410';
      ctx.font = `600 16px ${font}`;
      ctx.textAlign = 'center';
      let ny = y + 26;
      for (const nl of noteLines) {
        ctx.fillText(nl, W / 2, ny, innerW - 28);
        ny += 24;
      }
      y += nh + 12;
    }

    // Footer
    ctx.strokeStyle = cLine;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(pad, y + 10);
    ctx.lineTo(W - pad, y + 10);
    ctx.stroke();
    ctx.fillStyle = cMuted;
    ctx.font = `500 14px ${font}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText(stName, W - pad, y + 36, innerW * 0.55);
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(printedAt || nowStamp(), pad, y + 36, innerW * 0.42);

    return canvas;
  }

  function renderInvoiceCardCanvas(b, c, settings, opts = {}) {
    const printedAt = nowStamp();
    const name = c?.name || b.customerName || '—';
    const meterNo = b.meterNo || c?.meterNo || '—';
    const accountNo = c?.accountNo || c?.legacyCode || b.accountNo || '—';
    const invNo = b.invoiceNumber || String(b.id || '').slice(-5) || '—';
    const cycleAr = cycleLabelAr(b.cycle);
    const prev = Number(b.previous) || 0;
    const curr = Number(b.current) || 0;
    const units = Number(b.units) || Math.max(0, curr - prev);
    const billAmt = Number(b.amount) || 0;
    const arrears = b.arrears !== undefined
      ? Math.max(0, Number(b.arrears) || 0)
      : Math.max(0, (Number(c?.balance) || 0) - billAmt);
    const totalDue = fromCents(cents(arrears) + cents(billAmt));

    const rows = [
      { label: 'المشترك', value: name, bold: true, large: true, color: '#0f2c44' },
      { label: 'دورة الفوترة', value: cycleAr, bold: true },
      { label: 'التاريخ', value: b.date || printedAt.slice(0, 10), ltr: true },
      { label: 'رقم العداد', value: meterNo, ltr: true },
      accountNo !== '—' ? { label: 'رقم الحساب', value: accountNo, ltr: true } : null,
      { label: 'القراءة السابقة', value: numFmt(prev), ltr: true },
      { label: 'القراءة الحالية', value: numFmt(curr), ltr: true },
      { label: 'كمية الاستهلاك', value: `${numFmt(units)} K`, bold: true, ltr: true, color: '#0f2c44' },
      { label: 'فاتورة الدورة', value: moneyFmt(billAmt), bold: true, color: '#0f2c44' },
      { label: 'متأخرات سابقة', value: moneyFmt(arrears), color: arrears > 0 ? '#b42318' : '#536577' },
    ].filter(Boolean);

    return renderCleanVoucherCardCanvas({
      kindTitle: 'فاتورة استهلاك كهرباء',
      refLine: `رقم #${invNo}`,
      accent: '#0f2c44',
      rows,
      totalLabel: 'إجمالي المبلغ المستحق للسداد',
      totalValue: moneyFmt(totalDue),
      totalWords: tafqeetMoney(totalDue),
      note: settings?.note || '',
      settings,
      printedAt,
      monochrome: Boolean(opts?.monochrome),
    });
  }

  function renderReceiptCardCanvas(p, settings, opts = {}) {
    const printedAt = nowStamp();
    const isDisc = String(p?.method || '').trim() === 'خصم';
    const before = Number(p.balanceBefore);
    const after = Number(p.balanceAfter);
    const hasBalances = Number.isFinite(before) && Number.isFinite(after);
    const cCode = String(p.collectorCode || '').trim();
    const cName = String(p.collectorName || '').trim();
    const cGroup = ['1', '2', '3', '4'].includes(String(p.collectorGroup || '').trim())
      ? String(p.collectorGroup).trim()
      : '';
    const collectorLabel = [cCode ? `[${cCode}]` : '', cName].filter(Boolean).join(' ');

    const rows = [
      { label: isDisc ? 'المشترك المستفيد' : 'استلمنا من المشترك', value: p.customerName || '—', bold: true, large: true, color: '#0f2c44' },
      { label: isDisc ? 'تاريخ الخصم' : 'تاريخ التحصيل', value: p.date || printedAt.slice(0, 10), ltr: true },
      isDisc ? { label: 'النوع', value: 'خصم إداري', bold: true } : null,
      cGroup ? { label: 'المجموعة', value: `مجموعة ${cGroup}` } : null,
      collectorLabel ? { label: isDisc ? 'اعتمد بواسطة' : 'المحصّل', value: collectorLabel } : null,
      isDisc && p.note ? { label: 'سبب الخصم', value: p.note } : null,
    ].filter(Boolean);

    const balances = hasBalances
      ? [
          { label: isDisc ? 'الرصيد قبل الخصم' : 'الرصيد قبل السداد', value: moneyFmt(before), bg: '#fafcfe', border: '#b8c7d6', color: '#0f2c44' },
          { label: isDisc ? 'قيمة الخصم' : 'المبلغ المسدد', value: moneyFmt(p.amount), bg: '#edf8f3', border: '#56a884', color: '#0f7653' },
          { label: 'الرصيد المتبقي', value: moneyFmt(after), bg: after > 0 ? '#fdf1f0' : '#edf8f3', border: after > 0 ? '#d88780' : '#56a884', color: after > 0 ? '#b42318' : '#0f7653' },
        ]
      : null;

    return renderCleanVoucherCardCanvas({
      kindTitle: isDisc ? 'إشعار خصم مالي' : 'سند قبض مالي',
      refLine: `رقم ${p.receipt || p.id || '—'}`,
      accent: isDisc ? '#0f2c44' : '#0f7653',
      rows,
      totalLabel: isDisc ? 'قيمة الخصم' : 'المبلغ المستلم',
      totalValue: moneyFmt(p.amount),
      totalWords: tafqeetMoney(p.amount),
      balances,
      note: settings?.note || 'شكراً لتعاونكم وسرعة سدادكم',
      settings,
      printedAt,
      monochrome: Boolean(opts?.monochrome),
    });
  }

  function renderTableReportCanvas({ title = 'كشف التحصيل اليومي', subtitleLines = [], kpis = [], columns = [], rows = [], footerText = '', footerTotal = '', settings, printedAt }) {
    const plain = (v) => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const W = 1080;
    const pad = 38;
    const innerW = W - pad * 2;
    const font = "'IBM Plex Sans Arabic','Cairo','Noto Sans Arabic',Tahoma,Arial,sans-serif";
    const cHead = '#0f2c44';
    const cInk = '#14222f';
    const cMuted = '#4d6175';
    const cLine = '#cbd7e3';
    const cGold = '#b8892d';
    const cSoft = '#f5f8fb';

    const cleanCols = (Array.isArray(columns) ? columns : []).map((c) => plain(c));
    const cleanRows = (Array.isArray(rows) ? rows : []).map((r) => (Array.isArray(r) ? r.map((v) => plain(v)) : []));
    const cleanSubs = (Array.isArray(subtitleLines) ? subtitleLines : []).map((s) => plain(s)).filter(Boolean);
    const cleanKpis = (Array.isArray(kpis) ? kpis : []).slice(0, 4);
    const stamp = printedAt || nowStamp();
    const stName = stationDisplay(settings);

    const rowH = 42;
    const tblHeadH = 44;
    const maxCanvasRows = 85;
    const shownRows = cleanRows.slice(0, maxCanvasRows);
    const truncatedCount = Math.max(0, cleanRows.length - shownRows.length);

    let H = pad + 18 + 38 + 34 + cleanSubs.length * 24 + 18;
    if (cleanKpis.length) H += 88;
    H += tblHeadH + Math.max(1, shownRows.length) * rowH;
    if (footerText || footerTotal) H += 48;
    if (truncatedCount > 0) H += 30;
    H += 64 + pad;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = Math.ceil(H);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, canvas.height);

    ctx.strokeStyle = cHead;
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, W - 28, canvas.height - 28);
    ctx.strokeStyle = cGold;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(21, 21, W - 42, canvas.height - 42);

    let y = pad + 8;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = cHead;
    ctx.font = `800 28px ${font}`;
    ctx.fillText(stName, W / 2, y + 26, innerW);
    y += 40;

    ctx.fillStyle = '#0f7653';
    ctx.font = `800 23px ${font}`;
    ctx.fillText(plain(title), W / 2, y + 22, innerW);
    y += 34;

    if (cleanSubs.length) {
      ctx.fillStyle = cMuted;
      ctx.font = `600 15px ${font}`;
      for (const sLine of cleanSubs) {
        ctx.fillText(sLine, W / 2, y + 18, innerW);
        y += 24;
      }
    }

    y += 8;
    ctx.strokeStyle = cHead;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(W - pad, y);
    ctx.stroke();
    y += 14;

    if (cleanKpis.length) {
      const gap = 12;
      const bw = (innerW - gap * (cleanKpis.length - 1)) / cleanKpis.length;
      cleanKpis.forEach((kx, idx) => {
        const bx = W - pad - bw - idx * (bw + gap);
        ctx.fillStyle = kx.tone === 'green' ? '#f0fbf6' : cSoft;
        ctx.fillRect(bx, y, bw, 72);
        ctx.strokeStyle = kx.tone === 'green' ? '#7ac7a6' : cLine;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx, y, bw, 72);
        ctx.textAlign = 'center';
        ctx.direction = 'rtl';
        ctx.fillStyle = cMuted;
        ctx.font = `600 14px ${font}`;
        ctx.fillText(plain(kx.label), bx + bw / 2, y + 25, bw - 14);
        ctx.fillStyle = kx.tone === 'green' ? '#0f7653' : cHead;
        ctx.font = `800 20px ${font}`;
        ctx.fillText(plain(kx.value), bx + bw / 2, y + 55, bw - 14);
      });
      y += 88;
    }

    const colCount = Math.max(1, cleanCols.length);
    const weights = cleanCols.map((c) => {
      if (c === '#' || c === 'م') return 0.45;
      if (c.includes('مجموعة')) return 0.7;
      if (c.includes('المشترك') || c.includes('الاسم')) return 2.1;
      if (c.includes('رقم السند') || c.includes('المحص')) return 1.15;
      if (c.includes('التاريخ')) return 1.05;
      return 1.25;
    });
    const wSum = weights.reduce((s, w) => s + w, 0) || colCount;
    const colWidths = weights.map((w) => (w / wSum) * innerW);

    const tableTop = y;
    ctx.fillStyle = cHead;
    ctx.fillRect(pad, y, innerW, tblHeadH);
    let cx = W - pad;
    ctx.textAlign = 'right';
    ctx.direction = 'rtl';
    ctx.font = `700 15px ${font}`;
    for (let i = 0; i < colCount; i++) {
      const cw = colWidths[i];
      ctx.fillStyle = '#ffffff';
      ctx.fillText(cleanCols[i] || '', cx - 10, y + 27, cw - 16);
      cx -= cw;
      if (i < colCount - 1) {
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, y);
        ctx.lineTo(cx, y + tblHeadH);
        ctx.stroke();
      }
    }
    y += tblHeadH;

    if (!shownRows.length) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(pad, y, innerW, rowH);
      ctx.strokeStyle = cLine;
      ctx.lineWidth = 1;
      ctx.strokeRect(pad, y, innerW, rowH);
      ctx.textAlign = 'center';
      ctx.fillStyle = cMuted;
      ctx.font = `600 16px ${font}`;
      ctx.fillText('لا توجد عمليات تحصيل مسجّلة في هذا التقرير.', W / 2, y + 27, innerW - 24);
      y += rowH;
    } else {
      shownRows.forEach((row, rIdx) => {
        ctx.fillStyle = rIdx % 2 === 1 ? '#f6f9fc' : '#ffffff';
        ctx.fillRect(pad, y, innerW, rowH);
        let rx = W - pad;
        for (let i = 0; i < colCount; i++) {
          const cw = colWidths[i];
          const val = row[i] ?? '—';
          const isNumericCol = val.includes('ريال') || /^[\d.,+\-—]+$/.test(val);
          ctx.fillStyle = val.includes('ريال') && cleanCols[i]?.includes('المدفوع') ? '#0f7653' : cInk;
          ctx.font = `${i === 0 ? '700' : (isNumericCol ? '700' : '600')} 14.5px ${font}`;
          ctx.textAlign = i === 0 ? 'center' : 'right';
          const tx = i === 0 ? rx - cw / 2 : rx - 10;
          ctx.fillText(val, tx, y + 27, cw - 16);
          rx -= cw;
          if (i < colCount - 1) {
            ctx.strokeStyle = '#e0e8f0';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(rx, y);
            ctx.lineTo(rx, y + rowH);
            ctx.stroke();
          }
        }
        ctx.strokeStyle = cLine;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad, y + rowH);
        ctx.lineTo(W - pad, y + rowH);
        ctx.stroke();
        y += rowH;
      });
    }

    ctx.strokeStyle = cHead;
    ctx.lineWidth = 1.8;
    ctx.strokeRect(pad, tableTop, innerW, y - tableTop);

    if (footerText || footerTotal) {
      ctx.fillStyle = '#eaf2f8';
      ctx.fillRect(pad, y, innerW, 46);
      ctx.strokeStyle = cHead;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(pad, y, innerW, 46);
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = cHead;
      ctx.font = `800 16px ${font}`;
      ctx.fillText(plain(footerText), W - pad - 14, y + 29, innerW * 0.65);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0f7653';
      ctx.font = `900 18px ${font}`;
      ctx.fillText(plain(footerTotal), pad + 14, y + 29, innerW * 0.32);
      y += 46;
    }

    if (truncatedCount > 0) {
      y += 24;
      ctx.textAlign = 'center';
      ctx.fillStyle = cMuted;
      ctx.font = `600 13.5px ${font}`;
      ctx.fillText(`ملاحظة: يظهر أول ${shownRows.length} سنداً في المعاينة السريعة (متبقي ${truncatedCount} سند).`, W / 2, y, innerW);
    }

    y += 24;
    ctx.strokeStyle = cLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(W - pad, y);
    ctx.stroke();
    y += 24;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = cMuted;
    ctx.font = `600 13.5px ${font}`;
    ctx.fillText(stName, W - pad, y, innerW * 0.55);
    ctx.textAlign = 'left';
    ctx.fillText(`طُبع في: ${stamp}`, pad, y, innerW * 0.4);

    return canvas;
  }

  function asciiBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  function decodeBase64Bytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
    return out;
  }

  function buildJpegPdfBytes(jpegBytes, imgW, imgH) {
    const w = Math.max(1, Math.round(Number(imgW) || 760));
    const h = Math.max(1, Math.round(Number(imgH) || 900));
    const margin = 16;
    const drawW = 420;
    const drawH = Math.round(((h / w) * drawW) * 100) / 100;
    const pageW = Math.round((drawW + margin * 2) * 100) / 100;
    const pageH = Math.round((drawH + margin * 2) * 100) / 100;

    const streamStr = `q\n${drawW} 0 0 ${drawH} ${margin} ${margin} cm\n/Im0 Do\nQ\n`;
    const streamBytes = asciiBytes(streamStr);

    const chunks = [];
    let offset = 0;
    const pushBytes = (u8) => {
      chunks.push(u8);
      offset += u8.length;
    };
    const pushStr = (s) => pushBytes(asciiBytes(s));

    // PDF header with binary comment marker
    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const offsets = [0];
    offsets[1] = offset;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets[2] = offset;
    pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

    offsets[3] = offset;
    pushStr(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`);

    offsets[4] = offset;
    pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
    pushBytes(jpegBytes);
    pushStr('\nendstream\nendobj\n');

    offsets[5] = offset;
    pushStr(`5 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('endstream\nendobj\n');

    const xrefOffset = offset;
    let xref = 'xref\n0 6\n0000000000 65535 f \n';
    for (let i = 1; i <= 5; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pushStr(xref);
    pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    const totalLen = chunks.reduce((n, c) => n + c.length, 0);
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  function uint8ToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function canvasToPdfPackage(canvas, fileName = 'document.pdf') {
    if (!canvas) return null;
    const rawName = String(fileName || 'document.pdf').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim() || 'document.pdf';
    const safeName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const b64 = String(dataUrl || '').split(',')[1] || '';
    if (!b64) return null;
    const jpegBytes = decodeBase64Bytes(b64);
    const pdfBytes = buildJpegPdfBytes(jpegBytes, canvas.width, canvas.height);
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const base64 = uint8ToBase64(pdfBytes);
    return { safeName, pdfBytes, blob, base64 };
  }

  async function canvasToPdfBlob(canvas) {
    const pkg = canvasToPdfPackage(canvas, 'document.pdf');
    return pkg ? pkg.blob : null;
  }

  function triggerBlobDownload(blob, safeName) {
    const a = document.createElement('a');
    const u = URL.createObjectURL(blob);
    a.href = u;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 2500);
  }

  async function shareOrDownloadCanvas(canvas, fileName, title, captionText = '') {
    if (!canvas) return false;
    const safeName = String(fileName || 'voucher.png').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    try {
      if (typeof File === 'function' && navigator.share && navigator.canShare) {
        const file = new File([blob], safeName, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: title || safeName, text: captionText || undefined, files: [file] });
          return true;
        }
      }
    } catch (err) {
      if (String(err?.name || '') === 'AbortError') return false;
    }
    if (global.AndroidApp && typeof global.AndroidApp.saveFile === 'function') {
      const dataUrl = canvas.toDataURL('image/png');
      global.AndroidApp.saveFile(safeName, 'image/png', dataUrl.split(',')[1] || '');
      global.showToast?.('تم حفظ صورة البطاقة بنجاح');
      return true;
    }
    triggerBlobDownload(blob, safeName);
    global.showToast?.('تم حفظ صورة البطاقة (PNG) — يمكنك إرسالها مباشرةً في واتساب');
    return true;
  }

  async function shareOrDownloadPdf({ canvas, html, fileName, title, captionText = '', downloadFallback = true }) {
    const rawName = String(fileName || 'document.pdf').replace(/[\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
    const safeName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;

    if (global.AndroidApp && typeof global.AndroidApp.sharePdf === 'function' && html) {
      try {
        global.AndroidApp.sharePdf(stripToolbarHTML(html), safeName, title || safeName.replace(/\.pdf$/i, ''));
        return 'shared';
      } catch {}
    }

    const pkg = canvasToPdfPackage(canvas, safeName);
    const pdfBlob = pkg?.blob || null;
    if (!pdfBlob) return false;

    try {
      if (typeof File === 'function' && navigator.share && navigator.canShare) {
        const file = new File([pdfBlob], safeName, { type: 'application/pdf' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: title || safeName,
            text: captionText || undefined,
            files: [file],
          });
          return 'shared';
        }
      }
    } catch (err) {
      if (String(err?.name || '') === 'AbortError') return 'aborted';
    }

    if (global.AndroidApp && typeof global.AndroidApp.saveFile === 'function') {
      try {
        const b64 = pkg?.base64 || '';
        global.AndroidApp.saveFile(safeName, 'application/pdf', b64);
        global.showToast?.('تم حفظ ملف PDF الرسمي — يمكنك إرساله في واتساب');
        return 'downloaded';
      } catch {}
    }

    if (!downloadFallback) return 'unsupported';
    triggerBlobDownload(pdfBlob, safeName);
    global.showToast?.('تم تنزيل السند الرسمي بصيغة PDF — أرفقه في محادثة واتساب');
    return 'downloaded';
  }

  global.AlmunirPDF = {
    esc,
    numFmt,
    moneyFmt,
    cycleLabelAr,
    tafqeetMoney,
    stripToolbarHTML,
    buildCustomerTimeline,
    buildInvoiceHTML,
    buildBatchInvoicesHTML,
    buildReceiptHTML,
    buildCustomerStatementHTML,
    buildLedgerStatementHTML,
    buildTableReportHTML,
    renderInvoiceCardCanvas,
    renderReceiptCardCanvas,
    renderTableReportCanvas,
    buildJpegPdfBytes,
    canvasToPdfPackage,
    canvasToPdfBlob,
    triggerBlobDownload,
    shareOrDownloadCanvas,
    shareOrDownloadPdf,
  };
})(window);

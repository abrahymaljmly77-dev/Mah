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
    /* Format modes for invoices */
    body.mode-a5 .sheet{max-width:560px;padding:16px 18px}
    body.mode-a5 .brand h1{font-size:16px}
    body.mode-a5 .total-band .val{font-size:17px}
    body.mode-thermal .sheet{max-width:310px;padding:12px 11px;border-radius:4px;font-size:11px}
    body.mode-thermal .doc-head{flex-direction:column;gap:8px;padding-bottom:8px;margin-bottom:8px}
    body.mode-thermal .doc-tag{width:100%;text-align:right;padding:6px 8px}
    body.mode-thermal .brand-logo{display:none}
    body.mode-thermal .info-split{grid-template-columns:1fr;gap:8px;margin-bottom:8px}
    body.mode-thermal .kpi-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:8px}
    body.mode-thermal .total-band{flex-direction:column;align-items:flex-start;gap:4px;padding:9px 11px}
    body.mode-thermal .total-band .val{font-size:16px}
    body.mode-thermal .sigs{grid-template-columns:1fr;gap:14px;margin-top:14px}
    body.mode-thermal .doc-foot{flex-direction:column;align-items:flex-start;gap:2px}
    @page{size:A4 portrait;margin:8mm}
    @media print{
      html,body{background:#fff}
      .toolbar{display:none!important}
      .sheet{max-width:none;margin:0;border:2px solid #0f2c44;outline:1px solid #b8892d;outline-offset:-5px;border-radius:6px;box-shadow:none;padding:12mm 11mm}
      body.mode-thermal .sheet{max-width:74mm;margin:0 auto;border:1.5px solid #0f2c44;outline:none;padding:3mm}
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

  function wrapDocument({ title, bodyHtml, extraToolbar = '', extraScript = '', initialBodyClass = '' }) {
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>${BASE_PRINT_CSS}</style>
</head>
<body class="${esc(initialBodyClass)}">
  <div class="toolbar">
    <div class="toolbar-title">${esc(title)}</div>
    <div class="toolbar-group">
      ${extraToolbar}
      <button type="button" class="tbtn primary" onclick="(window.AndroidApp&&AndroidApp.printDocument?AndroidApp.printDocument(document.documentElement.outerHTML,document.title):window.print())">طباعة / حفظ PDF</button>
    </div>
  </div>
  ${bodyHtml}
  ${extraScript ? `<script>${extraScript}<\/script>` : ''}
</body>
</html>`;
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
            <div class="kv"><span>كمية الاستهلاك</span><b class="num navy">${numFmt(units)} kWh</b></div>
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
              <td class="num-cell">${numFmt(units)} kWh</td>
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

  function buildInvoiceHTML(b, c, settings) {
    const printedAt = nowStamp();
    const cycleAr = cycleLabelAr(b.cycle);
    const title = `فاتورة كهرباء ${cycleAr} — ${c?.name || b.customerName || ''}`;
    const extraToolbar = `
      <button type="button" class="tbtn active" id="btnModeA4" onclick="setInvMode('')">A4 رسمي</button>
      <button type="button" class="tbtn" id="btnModeA5" onclick="setInvMode('mode-a5')">A5 مدمج</button>
      <button type="button" class="tbtn" id="btnModeTh" onclick="setInvMode('mode-thermal')">حراري 80mm</button>
    `;
    const extraScript = `
      function setInvMode(cls){
        document.body.className=cls;
        ['btnModeA4','btnModeA5','btnModeTh'].forEach(function(id){
          var el=document.getElementById(id);
          if(el)el.classList.remove('active');
        });
        var active=cls==='mode-a5'?'btnModeA5':(cls==='mode-thermal'?'btnModeTh':'btnModeA4');
        var aEl=document.getElementById(active);
        if(aEl)aEl.classList.add('active');
      }
    `;
    return wrapDocument({
      title,
      bodyHtml: invoiceSheetFragment(b, c, settings, printedAt),
      extraToolbar,
      extraScript,
    });
  }

  function buildBatchInvoicesHTML(bills, customers, settings, cycle) {
    const printedAt = nowStamp();
    const map = new Map((customers || []).map((x) => [String(x.id), x]));
    const bodyHtml = (bills || [])
      .map((b) => invoiceSheetFragment(b, map.get(String(b.customerId)) || { name: b.customerName, balance: 0 }, settings, printedAt))
      .join('');
    const cycleAr = cycleLabelAr(cycle);
    const extraToolbar = `
      <button type="button" class="tbtn active" id="btnModeA4" onclick="setInvMode('')">A4 (فاتورة/صفحة)</button>
      <button type="button" class="tbtn" id="btnModeA5" onclick="setInvMode('mode-a5')">A5 مدمج</button>
      <button type="button" class="tbtn" id="btnModeTh" onclick="setInvMode('mode-thermal')">حراري 80mm</button>
    `;
    const extraScript = `
      function setInvMode(cls){
        document.body.className=cls;
        ['btnModeA4','btnModeA5','btnModeTh'].forEach(function(id){
          var el=document.getElementById(id);
          if(el)el.classList.remove('active');
        });
        var active=cls==='mode-a5'?'btnModeA5':(cls==='mode-thermal'?'btnModeTh':'btnModeA4');
        var aEl=document.getElementById(active);
        if(aEl)aEl.classList.add('active');
      }
    `;
    return wrapDocument({
      title: `فواتير دورة ${cycleAr} (${bills.length} فاتورة)`,
      bodyHtml,
      extraToolbar,
      extraScript,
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
          isDisc ? `النوع: <b>خصم إداري</b>` : `طريقة الدفع: <b>نقداً</b>`,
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

  function buildReceiptHTML(p, settings) {
    const printedAt = nowStamp();
    const single = `<main class="sheet" id="singleCopy">${receiptCardFragment(p, settings, 'نسخة رسمية', printedAt)}</main>`;
    const dual = `<main class="sheet" id="dualCopy" style="display:none">${receiptCardFragment(p, settings, 'نسخة المشترك', printedAt)}<div class="copy-cut"><span>قص من هنا</span></div>${receiptCardFragment(p, settings, 'نسخة المحطة (الأرشيف)', printedAt)}</main>`;
    const extraToolbar = `
      <button type="button" class="tbtn active" id="btnRcSingle" onclick="setRcCopy(false)">نسخة واحدة</button>
      <button type="button" class="tbtn" id="btnRcDual" onclick="setRcCopy(true)">نسختان (A4)</button>
    `;
    const extraScript = `
      function setRcCopy(dual){
        document.getElementById('singleCopy').style.display=dual?'none':'block';
        document.getElementById('dualCopy').style.display=dual?'block':'none';
        document.getElementById('btnRcSingle').classList.toggle('active',!dual);
        document.getElementById('btnRcDual').classList.toggle('active',dual);
      }
    `;
    return wrapDocument({
      title: `سند قبض ${p.receipt || p.id || ''}`,
      bodyHtml: single + dual,
      extraToolbar,
      extraScript,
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
        desc: `دورة ${cycleLabelAr(b.cycle)} · قراءة ${numFmt(b.previous)} ← ${numFmt(b.current)} (${numFmt(b.units)} kWh)`,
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
          إجمالي الاستهلاك المسجل: <b class="num">${numFmt(tl.totalUnits)} kWh</b>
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
      title: `كشف حساب — ${customer.name || 'مشترك'}`,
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

    const headCols = showAccountCol
      ? '<th style="width:11%">التاريخ</th><th style="width:18%">الحساب</th><th style="width:11%">مدين (عليه)</th><th style="width:11%">دائن (له)</th><th style="width:13%">الرصيد الجاري</th><th style="width:36%">البيان</th>'
      : '<th style="width:13%">التاريخ</th><th style="width:14%">مدين (عليه)</th><th style="width:14%">دائن (له)</th><th style="width:15%">الرصيد الجاري</th><th style="width:44%">البيان</th>';

    const bodyRows = (rows || []).map((x) => {
      const rb = runningMap ? fromCents(runningMap.get(String(x.id)) || 0) : Number(x._run || 0);
      const isCr = x.type === 'credit';
      return `
        <tr>
          <td class="num-cell">${esc(x.date || '—')}</td>
          ${showAccountCol ? `<td><b>${esc(x.accountName || '—')}</b></td>` : ''}
          <td class="num-cell ${!isCr ? 'red' : 'muted'}">${!isCr ? moneyFmt(x.amount) : '—'}</td>
          <td class="num-cell ${isCr ? 'green' : 'muted'}">${isCr ? moneyFmt(x.amount) : '—'}</td>
          <td class="num-cell ${rb >= 0 ? 'green' : 'red'}">${moneyFmt(Math.abs(rb))} ${rb >= 0 ? 'له' : 'عليه'}</td>
          <td>${esc(x.note || '—')}</td>
        </tr>
      `;
    }).join('');

    const html = `
      <main class="sheet">
        ${pdfHeader(settings, title, [
          ...subtitleLines,
          `عدد الحركات: <b>${rows.length}</b>`,
          `تاريخ الإصدار: <b>${esc(printedAt.slice(0, 10))}</b>`,
        ])}

        <div class="kpi-grid">
          <div class="kpi"><small>عدد الحركات</small><strong>${rows.length}</strong></div>
          <div class="kpi green"><small>إجمالي الدائن «له»</small><strong>${moneyFmt(fromCents(creditC))}</strong></div>
          <div class="kpi red"><small>إجمالي المدين «عليه»</small><strong>${moneyFmt(fromCents(debitC))}</strong></div>
          <div class="kpi navy"><small>الصافي «له − عليه»</small><strong>${moneyFmt(Math.abs(fromCents(netC)))} ${netC >= 0 ? 'له' : 'عليه'}</strong></div>
        </div>

        <table class="ledger">
          <thead><tr>${headCols}</tr></thead>
          <tbody>
            ${bodyRows || `<tr><td colspan="${showAccountCol ? 6 : 5}" style="text-align:center;padding:18px" class="muted">لا توجد حركات مطابقة</td></tr>`}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="${showAccountCol ? 2 : 1}">الإجمالي</td>
              <td class="num-cell">${moneyFmt(fromCents(debitC))}</td>
              <td class="num-cell">${moneyFmt(fromCents(creditC))}</td>
              <td class="num-cell">${moneyFmt(Math.abs(fromCents(creditC - debitC)))} ${creditC - debitC >= 0 ? 'له' : 'عليه'}</td>
              <td class="muted">${esc(tafqeetMoney(Math.abs(fromCents(netC))))}</td>
            </tr>
          </tfoot>
        </table>

        <div class="meta-line" style="margin-top:8px">ملاحظة محاسبية: الرصيد الجاري في كل سطر يشمل جميع الحركات التاريخية السابقة للحساب حتى تاريخ الحركة.</div>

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

  global.AlmunirPDF = {
    esc,
    numFmt,
    moneyFmt,
    cycleLabelAr,
    tafqeetMoney,
    buildCustomerTimeline,
    buildInvoiceHTML,
    buildBatchInvoicesHTML,
    buildReceiptHTML,
    buildCustomerStatementHTML,
    buildLedgerStatementHTML,
    buildTableReportHTML,
  };
})(window);

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
const serverJs = fs.readFileSync(path.join(rootDir, 'server.js'), 'utf8');
const swJs = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');
const versionJson = JSON.parse(fs.readFileSync(path.join(publicDir, 'version.json'), 'utf8'));

function extractCoreHelpers() {
  const start = indexHtml.indexOf('const amountCents=');
  const end = indexHtml.indexOf("Object.defineProperty(window,'D'");
  assert.ok(start !== -1 && end > start, 'Core money/search helpers must exist in index.html');

  const moreStart = indexHtml.indexOf('function renderTableMoreBar(');
  const moreEnd = indexHtml.indexOf('function setCustomerView(', moreStart);
  assert.ok(moreStart !== -1 && moreEnd > moreStart, 'renderTableMoreBar helper must exist in index.html');

  const discStart = indexHtml.indexOf('function isDiscountEntry(');
  const discEnd = indexHtml.indexOf('function paymentDateAndSearchBase(', discStart);
  assert.ok(discStart !== -1 && discEnd > discStart, 'isDiscountEntry helper must exist in index.html');

  const snippet = [
    indexHtml.slice(start, end),
    indexHtml.slice(moreStart, moreEnd),
    indexHtml.slice(discStart, discEnd),
    'globalThis.__exported = { amountCents, fromCents, sumCents, normSearch, matchesQuery, renderTableMoreBar, isDiscountEntry };',
  ].join('\n');

  const sandbox = { globalThis: {} };
  vm.runInNewContext(snippet, sandbox);
  return sandbox.globalThis.__exported;
}

const helpers = extractCoreHelpers();

test('All inline classic <script> blocks in public/index.html parse cleanly', () => {
  const scriptRe = /<script(?![^>]*\bsrc\b)(?![^>]*type\s*=\s*["']module["'])[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let count = 0;
  while ((match = scriptRe.exec(indexHtml)) !== null) {
    count++;
    const code = match[1];
    assert.doesNotThrow(
      () => new vm.Script(code, { filename: `public/index.html#script-${count}` }),
      `Inline script #${count} must have valid JavaScript syntax`
    );
  }
  assert.ok(count >= 2, 'Expected multiple inline classic scripts in index.html');
});

test('Integer-cent arithmetic avoids IEEE-754 floating-point drift', () => {
  const { amountCents, fromCents, sumCents } = helpers;

  assert.equal(amountCents(0.1) + amountCents(0.2), 30);
  assert.equal(fromCents(amountCents(0.1) + amountCents(0.2)), 0.3);
  assert.equal(fromCents(sumCents([{ a: 19.99 }, { a: 0.01 }, { a: 1250.35 }], (x) => x.a)), 1270.35);
  assert.equal(amountCents('not-a-number'), 0);
});

test('Billing calculation and edit/delete reversal preserve customer balance invariant', () => {
  const { amountCents, fromCents } = helpers;
  const prev = 1200;
  const curr = 1245;
  const rate = 300.5;
  const startingBalance = 1500.25;

  const units = curr - prev;
  const billAmount = fromCents(Math.round(units * amountCents(rate)));
  assert.equal(units, 45);
  assert.equal(billAmount, 13522.5);

  const afterBillBalance = fromCents(amountCents(startingBalance) + amountCents(billAmount));
  assert.equal(afterBillBalance, 15022.75);

  // Edit bill current reading down to 1240 (40 units)
  const editedAmount = fromCents(Math.round((1240 - prev) * amountCents(rate)));
  const editDeltaC = amountCents(editedAmount) - amountCents(billAmount);
  const afterEditBalance = fromCents(amountCents(afterBillBalance) + editDeltaC);
  assert.equal(afterEditBalance, fromCents(amountCents(startingBalance) + amountCents(editedAmount)));

  // Delete edited bill: balance must return cleanly to startingBalance
  const afterDeleteBalance = fromCents(amountCents(afterEditBalance) - amountCents(editedAmount));
  assert.equal(afterDeleteBalance, startingBalance);
});

test('Arabic normalization and multi-token search matching', () => {
  const { normSearch, matchesQuery } = helpers;

  assert.equal(normSearch('أَحْمَدُ محطة الكهرباء ١٢٬٥٠٠'), 'احمد محطه الكهرباء 12500');
  assert.ok(matchesQuery('أحمد علي محمد — عداد ١٠٤٥ — مجموعة ٢', 'احمد 1045 مجم'));
  assert.ok(matchesQuery('فاطمة إبراهيم — رصيد 12,500', 'فاطمه 12500'));
  assert.equal(matchesQuery('سالم سعيد', 'خالد'), false);
});

test('renderTableMoreBar builds valid pagination onclick handlers and hides when complete', () => {
  const { renderTableMoreBar } = helpers;

  assert.equal(renderTableMoreBar(100, 100, 'showMoreCustomerTable'), '');
  assert.equal(renderTableMoreBar(120, 80, 'showMorePaymentTable'), '');

  const html = renderTableMoreBar(100, 245, 'showMorePaymentTable');
  assert.ok(html.includes('onclick="showMorePaymentTable(false)"'));
  assert.ok(html.includes('onclick="showMorePaymentTable(true)"'));
  assert.ok(!html.includes('All()') && !html.includes('=>'));
});

test('Shift cash closing reconciliation separates cash vs discounts and classifies variance', () => {
  const { amountCents, fromCents, sumCents, isDiscountEntry } = helpers;

  const payments = [
    { id: 1, date: '2026-12-14', amount: 5000.1, method: 'نقداً' },
    { id: 2, date: '2026-12-14', amount: 2500.2, method: 'نقداً' },
    { id: 3, date: '2026-12-14', amount: 400, method: 'خصم' },
    { id: 4, date: '2026-12-13', amount: 9999, method: 'نقداً' },
  ];

  const today = '2026-12-14';
  const dayRows = payments.filter((p) => p.date === today);
  const cashRows = dayRows.filter((p) => !isDiscountEntry(p));
  const discRows = dayRows.filter((p) => isDiscountEntry(p));

  const expectedC = sumCents(cashRows, (p) => p.amount);
  const discC = sumCents(discRows, (p) => p.amount);

  assert.equal(expectedC, 750030);
  assert.equal(fromCents(expectedC), 7500.3);
  assert.equal(fromCents(discC), 400);

  const classify = (counted) => {
    const diffC = amountCents(counted) - expectedC;
    return { diffC, status: diffC === 0 ? 'ok' : diffC < 0 ? 'short' : 'over' };
  };

  assert.deepEqual(classify(7500.3), { diffC: 0, status: 'ok' });
  assert.deepEqual(classify(7400.3), { diffC: -10000, status: 'short' });
  assert.deepEqual(classify(7600.3), { diffC: 10000, status: 'over' });
});

test('Version manifest, deferred loading, gzip compression, and field features are wired consistently', () => {
  assert.equal(versionJson.version, '2.15.35');
  assert.equal(versionJson.build, 72);
  assert.ok(swJs.includes("const CACHE_NAME = 'almunir-pwa-v72'"));
  assert.ok(indexHtml.includes("window.ALMUNIR_APP_VERSION='2.15.35'"));
  assert.ok(indexHtml.includes('window.ALMUNIR_APP_BUILD=72'));
  assert.ok(cloudSyncJs.includes("window.ALMUNIR_APP_VERSION || '2.15.35'"));

  // Heavy scripts must be deferred/lazy-loaded on live page
  assert.equal(indexHtml.includes('<script src="xlsx.full.min.js"></script>'), false);
  assert.equal(indexHtml.includes('<script src="owner_reports.js"></script>'), false);
  assert.equal(indexHtml.includes('<script src="solar_systems.js"></script>'), false);
  assert.ok(indexHtml.includes('<!--ALMUNIR_DEFERRED_BUNDLE_SLOT-->'));
  assert.ok(indexHtml.includes('window.ensureXlsxLoaded'));
  assert.ok(indexHtml.includes('window.ensureOwnerModulesLoaded'));

  // Sunlight high-contrast & daily cash closing controls
  assert.ok(indexHtml.includes('high-contrast-field'));
  assert.ok(indexHtml.includes('openCashClosingModal'));

  // Global state & helpers exposed on window for external classic/module scripts
  assert.ok(indexHtml.includes("Object.defineProperty(window,'D'"));
  assert.ok(indexHtml.includes('window.normSearch=normSearch'));
  assert.ok(indexHtml.includes('window.matchesQuery=matchesQuery'));

  // Server enables gzip compression and handles deferred slot in standalone HTML export
  assert.ok(serverJs.includes('zlib.createGzip'));
  assert.ok(serverJs.includes('<!--ALMUNIR_DEFERRED_BUNDLE_SLOT-->'));
});

test('AlmunirTools.sharePaymentOperation and shareReadingOperation resolve live D and immediately share PDF via WhatsApp to registered subscriber phone', async () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  let D = {
    settings: { name: 'محطة المنير' },
    customers: [{ id: 101, name: 'أحمد صالح', phone: '777111222', meterNo: 'M-1', balance: 500 }],
    payments: [{ id: 9001, receipt: 'MN-9001', customerId: 101, customerName: 'أحمد صالح', amount: 1000, date: '2026-12-14', method: 'نقداً' }],
    bills: [{ id: 8001, invoiceNumber: '8001', customerId: 101, customerName: 'أحمد صالح', cycle: '2026-12', previous: 10, current: 30, units: 20, amount: 500, date: '2026-12-14' }],
  };
  const clickedUrls = [];
  const savedFiles = [];
  let toastMsg = '';
  const sandbox = {
    addEventListener: () => {},
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: {},
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => {
        const el = { style: {}, addEventListener: () => {}, setAttribute: () => {} };
        el.click = () => { if (el.href) clickedUrls.push(el.href); };
        return el;
      },
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
    },
    AndroidApp: {
      saveFile: (name, mime, b64) => savedFiles.push({ name, mime, b64 }),
    },
    AlmunirPDF: {
      renderReceiptCardCanvas: (p) => ({ kind: 'receipt', id: p.id }),
      renderInvoiceCardCanvas: (b) => ({ kind: 'invoice', id: b.id }),
      canvasToPdfPackage: (_canvas, fileName) => ({
        safeName: fileName,
        blob: { size: 10 },
        base64: 'JVBERi0xLjQ=',
      }),
    },
    showToast: (m) => { toastMsg = m; },
    openModal: () => {},
    money: helpers.money || ((n) => `${n} ريال`),
    localDay: () => '2026-12-14',
    esc: (s) => String(s ?? ''),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  Object.defineProperty(sandbox, 'D', {
    get: () => D,
    set: (v) => { D = v; },
    configurable: true,
  });

  vm.runInNewContext(smartToolsJs, sandbox);

  // Payment Share -> prepares PDF named after subscriber & opens WhatsApp straight to registered phone
  await sandbox.AlmunirTools.sharePaymentOperation(9001);
  assert.equal(savedFiles.length, 1);
  assert.equal(savedFiles[0].name, 'أحمد صالح.pdf');
  assert.equal(savedFiles[0].mime, 'application/pdf');
  assert.ok(clickedUrls[0].startsWith('https://wa.me/967777111222?text='));
  assert.ok(toastMsg.includes('777111222'));

  // Reading Share -> prepares PDF named after subscriber & opens WhatsApp straight to registered phone
  await sandbox.AlmunirTools.shareReadingOperation(8001);
  assert.equal(savedFiles.length, 2);
  assert.equal(savedFiles[1].name, 'أحمد صالح.pdf');
  assert.equal(savedFiles[1].mime, 'application/pdf');
  assert.ok(clickedUrls[1].startsWith('https://wa.me/967777111222?text='));

  // Reassigning D (e.g. cloud snapshot) still resolves dynamically
  D = {
    settings: { name: 'محطة المنير' },
    customers: [{ id: 102, name: 'خالد علي', phone: '777333444', balance: 0 }],
    payments: [{ id: 9002, receipt: 'MN-9002', customerId: 102, customerName: 'خالد علي', amount: 2500, date: '2026-12-14', method: 'نقداً' }],
    bills: [],
  };
  await sandbox.AlmunirTools.sharePaymentOperation('MN-9002');
  assert.equal(savedFiles.length, 3);
  assert.equal(savedFiles[2].name, 'خالد علي.pdf');
  assert.ok(clickedUrls[2].startsWith('https://wa.me/967777333444?text='));
});

test('Collector mode completely hides update buttons, bars, and update overlays', () => {
  assert.match(indexHtml, /id="csCheckUpdateBtn"[^>]*data-col-hide="1"/);
  assert.match(indexHtml, /id="csActiveUpdateBar"[^>]*data-col-hide="1"/);
  assert.match(indexHtml, /id="sysCheckUpdateBtn"[^>]*data-col-hide="1"/);
  assert.match(indexHtml, /body\.is-collector-mode\s+#csCheckUpdateBtn[^}]*display\s*:\s*none\s*!important/);
  assert.match(indexHtml, /body\.is-collector-mode\s+#appUpdateOverlay/);
  assert.ok(indexHtml.includes('isCollectorMode'));
  assert.ok(indexHtml.includes('if(isCol())return'));
  assert.ok(cloudSyncJs.includes('if (isCollector()) return;'));
  assert.ok(cloudSyncJs.includes('!isCollector()'));
});

test('Dark mode theme tokens, header/settings toggles, persistence, and high-contrast mutual exclusion are configured', () => {
  assert.ok(indexHtml.includes('id="appThemeColor"'));
  assert.ok(indexHtml.includes('html.dark{'));
  assert.ok(indexHtml.includes("localStorage.getItem('almunir_dark_mode_v1')"));
  assert.ok(indexHtml.includes('id="headerDarkBtn"'));
  assert.ok(indexHtml.includes('data-dark-btn="1"'));
  assert.ok(indexHtml.includes('function toggleDarkMode('));
  assert.ok(indexHtml.includes('function applyDarkMode('));
  assert.ok(indexHtml.includes('window.toggleDarkMode=toggleDarkMode'));
  assert.equal(/body\.is-collector-mode[^}]*#headerDarkBtn/.test(indexHtml), false);
});

test('Accountant (editor) receives accounting reports and activity log access while Station Settings and wipe remain admin-locked', () => {
  const firestoreRules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');

  // Index HTML role helpers & guards
  assert.ok(indexHtml.includes('function isAccountantMode('));
  assert.ok(indexHtml.includes('function canViewAccountingReports('));
  assert.ok(indexHtml.includes('function canEditStationSettings('));
  assert.ok(indexHtml.includes('function denyStationAdmin('));
  assert.ok(indexHtml.includes('id="setStationReadonlyNotice"'));
  assert.ok(indexHtml.includes('id="csAccountantPermsNotice"'));
  assert.ok(indexHtml.includes('id="sysDangerWipeBox"'));
  assert.ok(indexHtml.includes("if(denyStationAdmin('تعديل إعدادات المحطة"));
  assert.ok(indexHtml.includes("if(denyStationAdmin('حذف كل بيانات البرنامج"));
  assert.ok(indexHtml.includes("if(denyStationAdmin('استبدال كافة بيانات النظام بالنسخة الكاملة"));

  // Cloud sync permission helpers & UI support
  assert.ok(cloudSyncJs.includes('function isAccountant()'));
  assert.ok(cloudSyncJs.includes('function canViewActivityLog()'));
  assert.ok(cloudSyncJs.includes('function canAssignRole('));
  assert.ok(cloudSyncJs.includes("role === 'editor') return 'محاسب (الحسابات والتقارير والسجل)'"));
  assert.ok(cloudSyncJs.includes("$('csAccountantPermsNotice')"));

  // Firestore rules allow full members (including editor) read-only access to activity log
  assert.match(firestoreRules, /match \/activity\/\{logId\}[\s\S]*?allow get:\s*if isValidId\(stationId\)\s*&&\s*isValidId\(logId\)\s*&&\s*isStationFullMember\(stationId\)/);
  assert.match(firestoreRules, /match \/activity\/\{logId\}[\s\S]*?allow list:\s*if isValidId\(stationId\)\s*&&\s*isStationFullMember\(stationId\)\s*&&\s*resource\.data\.stationId == stationId/);
  assert.match(firestoreRules, /Action 1c: Station co-admin/);
});

test('Shared and exported files and document titles match exact subscriber name', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');
  const thermalPrinterJs = fs.readFileSync(path.join(publicDir, 'thermal_printer.js'), 'utf8');

  // WhatsApp & Operation PDF shares name after subscriber and use subscriber name as share title
  assert.ok(smartToolsJs.includes('const fileName = `${safeCust}.pdf`;'));
  assert.ok(smartToolsJs.includes('`${safeCust}.png`'));
  assert.ok(smartToolsJs.includes('const title = custName;'));
  assert.ok(smartToolsJs.includes('function safeSubscriberPdfName(name)'));

  // PDF HTML templates, thermal previews, and customer statements use exact subscriber name as <title> / filename
  assert.ok(pdfTemplatesJs.includes("const title = String(c?.name || b.customerName || 'المشترك').trim() || 'المشترك';"));
  assert.ok(pdfTemplatesJs.includes("const custTitle = String(p.customerName || 'المشترك').trim() || 'المشترك';"));
  assert.ok(pdfTemplatesJs.includes("title: String(customer?.name || 'المشترك').trim() || 'المشترك',"));
  assert.ok(thermalPrinterJs.includes("const safeDocTitle = String(title || 'ايصال').split(' — ')[0].replace(/[\\/:*?\"<>|]/g, '_').replace(/\\s+/g, ' ').trim() || 'ايصال';"));
  assert.ok(thermalPrinterJs.includes('AndroidApp.printDocument(currentHtml, safeDocTitle)'));
  assert.ok(indexHtml.includes('function safeSubscriberFileBase(name)'));
  assert.ok(indexHtml.includes("name=safe+'.pdf'"));
  assert.ok(indexHtml.includes("AndroidApp.sharePdf(html,name,custName)"));
  assert.ok(ownerReportsJs.includes('window.AndroidApp.sharePdf(html, `${safe}.pdf`, custName)'));
});

test('Thermal printer uses Arabic RTL Canvas rendering, BLE ACK, and 20-byte MTU auto-split fallback', () => {
  const thermalPrinterJs = fs.readFileSync(path.join(publicDir, 'thermal_printer.js'), 'utf8');

  assert.ok(thermalPrinterJs.includes('const CURRENT_CFG_VERSION = 5;'));
  assert.ok(thermalPrinterJs.includes('chunkSize: 60'));
  assert.ok(thermalPrinterJs.includes('chunkDelayMs: 5'));
  assert.ok(thermalPrinterJs.includes("bleAckMode: 'ack'"));
  assert.ok(thermalPrinterJs.includes('const bandHeight = 64;'));
  assert.ok(thermalPrinterJs.includes("probe.dir = 'rtl';"));
  assert.ok(thermalPrinterJs.includes("canvas.dir = 'rtl';"));
  assert.ok(thermalPrinterJs.includes('async function writeBleSinglePacket(slice, useAck)'));
  assert.ok(thermalPrinterJs.includes('if (slice.length > 20)'));
  assert.ok(thermalPrinterJs.includes('آمن ومتوافق مع العربية — موصى به (60 بايت مع تأكيد)'));
});

test('Reading & Cash screens remove specified buttons and move collector daily report into Settings', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // Reading view bar (#meterViewBar) and sunlight button removed from Reading screen
  assert.equal(indexHtml.includes('id="meterViewBar"'), false);
  assert.ok(indexHtml.includes("_meterViewMode='cards'"));
  const meterSectionMatch = indexHtml.match(/<section id="meter" class="page">[\s\S]*?<\/section>/);
  assert.ok(meterSectionMatch);
  assert.equal(meterSectionMatch[0].includes('data-hc-btn'), false);

  // Cash heading removes the 5 specified buttons (Bluetooth printer, thermal print, sunlight mode, cash closing, collection PDF report)
  const cashActionsMatch = indexHtml.match(/<section id="cash" class="page">[\s\S]*?<div class="actions">([\s\S]*?)<\/div><\/div>/);
  assert.ok(cashActionsMatch);
  const cashActionsHtml = cashActionsMatch[1];
  assert.equal(cashActionsHtml.includes('openPrinterModal'), false);
  assert.equal(cashActionsHtml.includes('printThermalDailyReport'), false);
  assert.equal(cashActionsHtml.includes('data-hc-btn'), false);
  assert.equal(cashActionsHtml.includes('openCashClosingModal'), false);
  assert.equal(cashActionsHtml.includes('printPaymentsReport'), false);

  // Collector daily collection report sits inside Settings without cash-closing button, and cash-closing functions block collectors
  assert.ok(indexHtml.includes('data-settab="daily"'));
  assert.ok(indexHtml.includes('id="collectorDailyReportSection"'));
  const colDailyMatch = indexHtml.match(/<div class="settings-section" id="collectorDailyReportSection"[\s\S]*?<\/div>\s*<div class="settings-section first-sec"/);
  assert.ok(colDailyMatch);
  assert.equal(colDailyMatch[0].includes('openCashClosingModal'), false);
  assert.ok(indexHtml.includes("function openCashClosingModal(customDay=''){if(denyCollector())return;"));
  assert.ok(indexHtml.includes('function submitCashClosingModal(dayStr,collectorKey,actorLabel){if(denyCollector())return;'));
  assert.ok(indexHtml.includes('function printCashClosingRecord(id){if(denyCollector())return;'));

  // Collector mode hides #collectorTodayBanner and #paymentKpis ("تحصيل اليوم" boxes) in Cash screen
  assert.ok(indexHtml.includes('body.is-collector-mode #collectorTodayBanner,body.is-collector-mode #paymentKpis,body.is-collector-mode [onclick*="openCashClosingModal"]{display:none!important}'));
  assert.ok(indexHtml.includes("if(cBanner){cBanner.style.display='none';cBanner.textContent=''}"));
  assert.ok(indexHtml.includes("if(pk){pk.style.display='none';pk.innerHTML=''}"));

  // Collector daily report function & allowed tabs
  assert.ok(indexHtml.includes('function renderCollectorSettingsDailyReport()'));
  assert.ok(indexHtml.includes("const allowedSetTabs=new Set(['daily','sync','printer'])"));

  // Sunlight mode & printer remain available in post-operation modals and Settings
  assert.ok(smartToolsJs.includes('printThermalInvoice(${jsStr(b.id)})'));
  assert.ok(smartToolsJs.includes('printThermalReceipt(${jsStr(p.id)})'));
  assert.ok(smartToolsJs.includes('data-hc-btn="1" onclick="toggleHighContrastField()"'));
  assert.ok(smartToolsJs.includes('global.syncHighContrastButtons?.()'));
});

test('Card/payment details modals are compact, hide search bars while open, and restore on close', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  assert.ok(smartToolsJs.includes('recentActivityHtml'));
  assert.ok(smartToolsJs.includes('latestBill'));
  assert.ok(smartToolsJs.includes('latestPay'));
  assert.equal(smartToolsJs.includes('allBills.slice(0, 8).map'), false);
  assert.equal(smartToolsJs.includes('pays.slice(0, 10).map'), false);
  assert.ok(smartToolsJs.includes('`${s.name || \'المشترك\'} — ملخص البطاقة`, bodyHtml, false'));
  assert.ok(smartToolsJs.includes('`${p.customerName || s?.name || \'المشترك\'} — سند ${p.receipt || \'\'}`, bodyHtml, false'));

  // Hides & closes page search bars when clicking any card or opening card details, and clears body class on openModal/closeModal
  assert.ok(smartToolsJs.includes('function closePageSearchOnCardSelect(opts)'));
  assert.ok(smartToolsJs.includes('closePageSearchOnCardSelect({ clear: true'));
  assert.ok(smartToolsJs.includes('.cash-search-cust-row[data-card-cid]'));
  assert.ok(smartToolsJs.includes("document.body?.classList?.add('card-details-open')"));
  assert.ok(indexHtml.includes("document.body?.classList?.remove('card-details-open')"));
  assert.ok(indexHtml.includes('body.card-details-open .sr-outline-box,body.card-details-open #meterSearchBox,body.card-details-open #paymentSearchBox'));
  assert.ok(indexHtml.includes('body.card-details-open #modernAccountFilters'));

  // Receipt print preview removes "نسخة واحدة" and "نسختان (A4)" buttons
  assert.equal(indexHtml.includes("label:'نسخة واحدة'"), false);
  assert.equal(indexHtml.includes("label:'نسختان (A4)'"), false);
  assert.ok(indexHtml.includes('if(modes.length===1&&activeModeIdx===i)'));

  // Share titles pass exact subscriber name cleanly without multi-line captions
  assert.ok(pdfTemplatesJs.includes("global.AndroidApp.sharePdf(stripToolbarHTML(html), safeName, title || safeName.replace(/\\.pdf$/i, ''));"));
  assert.ok(indexHtml.includes('AndroidApp.sharePdf(cleanHtml,invoiceFileName(b,c),custName)'));

  // Appropriate spacing between every card and sharper UI font clarity
  assert.ok(indexHtml.includes('.modern-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:20px;'));
  assert.ok(indexHtml.includes('.sc-list{display:flex;flex-direction:column;gap:22px;row-gap:22px}'));
  assert.ok(indexHtml.includes('.sc-list-grid{display:grid;grid-template-columns:1fr;gap:22px;row-gap:22px;column-gap:20px}'));
  assert.ok(indexHtml.includes('.sc-list,.sc-list-grid{gap:18px;row-gap:18px}'));
  assert.ok(indexHtml.includes('font-size:14.5px;font-weight:500'));
  assert.ok(indexHtml.includes('text-rendering:optimizeLegibility'));
});

test('Collector daily collection report supports direct PDF sharing and cards use ruled layout', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  // Collector daily collection PDF share button & handler
  const colDailyMatch = indexHtml.match(/<div class="settings-section" id="collectorDailyReportSection"[\s\S]*?<\/div>\s*<div class="settings-section first-sec"/);
  assert.ok(colDailyMatch);
  assert.ok(colDailyMatch[0].includes('onclick="sharePaymentsReportPdf()"'));
  assert.ok(indexHtml.includes('function buildDailyCollectionReportData(opts={}){'));
  assert.ok(indexHtml.includes('async function sharePaymentsReportPdf(){'));
  assert.ok(indexHtml.includes('window.sharePaymentsReportPdf=sharePaymentsReportPdf;'));
  assert.ok(pdfTemplatesJs.includes('function renderTableReportCanvas('));
  assert.ok(pdfTemplatesJs.includes('    renderTableReportCanvas,'));

  // Simplified & condensed subscriber, payment, and account cards with clean horizontal ruling
  assert.ok(indexHtml.includes('.sc-line{display:block;padding:9px 4px;border-bottom:1.5px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.sc-line.sc-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0;padding:0 2px 10px;border-bottom:2px solid var(--title);'));
  assert.ok(indexHtml.includes('.sc-line.sc-metrics{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 2px 8px;border-bottom:0}'));
  assert.ok(indexHtml.includes('.sc-foot{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px;margin-top:4px;padding-top:8px;border-top:1px solid var(--line)}'));
  assert.ok(indexHtml.includes('.modern-card .mc-name{font-size:15.5px;font-weight:800;color:var(--title);margin:0;padding:0 0 8px;border-bottom:1.5px solid var(--line-strong);line-height:1.35;display:flex;align-items:baseline;justify-content:space-between;gap:8px}'));
  assert.ok(indexHtml.includes('.modern-card .mc-balance{font-size:17px;font-weight:800;color:var(--green);font-variant-numeric:tabular-nums;padding:8px 0;border-bottom:1px solid var(--line)}'));
  assert.ok(smartToolsJs.includes('<div class="sc-line sc-subline">${infoLine}</div>'));
  assert.ok(smartToolsJs.includes('<div class="sc-line sc-metrics">'));
  assert.ok(indexHtml.includes('<p class="mc-name"><span>${esc(a.name)}</span><span class="sc-grp-muted">${allCount} حركة</span></p><div class="mc-balance">'));
});

test('Direct PDF + WhatsApp server endpoint and client PDF package helper are wired', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  assert.ok(serverJs.includes("app.post('/api/whatsapp/send-pdf'"));
  assert.ok(serverJs.includes("mimetype: 'application/pdf'"));
  assert.ok(pdfTemplatesJs.includes('function canvasToPdfPackage('));
  assert.ok(pdfTemplatesJs.includes('    canvasToPdfPackage,'));
  assert.ok(pdfTemplatesJs.includes('    triggerBlobDownload,'));
  assert.ok(indexHtml.includes('window.isLinkedWhatsAppReady=()=>Boolean(whatsappApiStatus&&whatsappApiStatus.qrConnected)'));
  assert.ok(smartToolsJs.includes("fetch('/api/whatsapp/send-pdf'"));
  assert.ok(smartToolsJs.includes('async function shareWhatsAppPdfDocument('));
});

test('Subscriber suspend/activate permission is restricted to owner, admin, and editor (accountant) and enforced across rules, sync, and UI', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(path.join(rootDir, 'firebase-blueprint.json'), 'utf8'));

  // 1. Blueprint & Firestore rules schema + RBAC
  assert.deepEqual(blueprint.entities.Customer.properties.status.enum, ['active', 'suspended']);
  assert.ok(rulesText.includes("(!('status' in data) || data.status in ['active', 'suspended'])"));
  assert.match(
    rulesText,
    /isStationFullMember\(stationId\)[\s\S]*?'group', 'status'[\s\S]*?isStationCollector\(stationId\)[\s\S]*?hasOnly\(\[\s*'previousRead', 'currentRead', 'meter', 'balance', 'phone', 'updatedAt', 'updatedBy'\s*\]\)/
  );

  // 2. Cloud sync normalizes and exposes permission helper
  assert.ok(cloudSyncJs.includes("function normalizeCustomerStatus(v)"));
  assert.ok(cloudSyncJs.includes("status: normalizeCustomerStatus(raw.status),"));
  assert.ok(cloudSyncJs.includes("status: normalizeCustomerStatus(d.status),"));
  assert.ok(cloudSyncJs.includes("function canToggleCustomerStatus() {\n  return isFullMember() || isBootstrappedAdmin();\n}"));
  assert.ok(cloudSyncJs.includes("canToggleCustomerStatus,"));

  // 3. Evaluate canToggleCustomerStatus across all 4 roles
  const sandbox = {
    window: { AlmunirCloudSync: null },
    localStorage: { getItem: () => '' },
    _currentRole: '',
  };
  const roleStart = indexHtml.indexOf('let _currentRole=\'\';');
  const roleEnd = indexHtml.indexOf('function getMyAssignedGroup(', roleStart);
  assert.ok(roleStart !== -1 && roleEnd > roleStart);
  vm.runInNewContext(
    indexHtml.slice(roleStart, roleEnd) + '\nglobalThis.__r = { canToggleCustomerStatus, isCustomerSuspended, setRole: (r) => { _currentRole = r; } };',
    sandbox
  );
  const { canToggleCustomerStatus, isCustomerSuspended, setRole } = sandbox.__r;

  setRole('owner');
  assert.equal(canToggleCustomerStatus(), true);
  setRole('admin');
  assert.equal(canToggleCustomerStatus(), true);
  setRole('editor');
  assert.equal(canToggleCustomerStatus(), true);
  setRole('collector');
  assert.equal(canToggleCustomerStatus(), false);

  assert.equal(isCustomerSuspended({ status: 'suspended' }), true);
  assert.equal(isCustomerSuspended({ status: 'active' }), false);
  assert.equal(isCustomerSuspended({}), false);

  // 4. UI guards, filter tabs, card controls, and unread exclusion
  assert.ok(indexHtml.includes('data-cf="active"'));
  assert.ok(indexHtml.includes('data-cf="suspended"'));
  assert.ok(indexHtml.includes('function toggleCustomerStatus(id,nextStatus){'));
  assert.ok(indexHtml.includes('if(isCustomerSuspended(s))return appNotice(\'هذا المشترك موقوف حالياً.'));
  assert.ok(smartToolsJs.includes("${suspended ? 'تفعيل المشترك' : 'توقيف المشترك'}"));
  assert.ok(smartToolsJs.includes("const canToggleStatus = typeof global.canToggleCustomerStatus === 'function' ? global.canToggleCustomerStatus() : !col;"));
  assert.ok(ownerReportsJs.includes("String(s.status || '').trim() !== 'suspended'"));
});

test('Request #10: Direct WhatsApp PDF share, payment method box removal, K symbol, collector password box hide, and streamlined owner settings', async () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');
  const thermalPrinterJs = fs.readFileSync(path.join(publicDir, 'thermal_printer.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');
  const solarSystemsJs = fs.readFileSync(path.join(publicDir, 'solar_systems.js'), 'utf8');

  // 1. Direct PDF Share to WhatsApp (Registered Phone) in Cash & Readings
  assert.ok(indexHtml.includes('if(window.AlmunirTools?.sharePaymentOperation){window.AlmunirTools.sharePaymentOperation(p);return}'));
  assert.equal(/function refreshWhatsappApiStatus\(\)\{[^}]*isCollectorMode\(\)/.test(indexHtml), false);
  assert.ok(indexHtml.includes("if(typeof refreshWhatsappApiStatus==='function'&&navigator.onLine!==false&&!window.__ALMUNIR_SINGLE_FILE__)setTimeout(()=>refreshWhatsappApiStatus(),1200)"));

  let lazyRefreshCalled = 0;
  let apiPosted = null;
  let D = {
    settings: { name: 'محطة المنير' },
    customers: [{ id: 201, name: 'سعيد محمد', phone: '٠٧٧٧٥٥٥٤٤٤', meterNo: 'M-9', balance: 300 }],
    payments: [{ id: 9101, receipt: 'MN-9101', customerName: 'سعيد محمد', amount: 300, date: '2026-12-17', method: 'نقداً' }],
    bills: [{ id: 8101, invoiceNumber: '8101', customerName: 'سعيد محمد', cycle: '2026-12', previous: 50, current: 80, units: 30, amount: 9000, date: '2026-12-17' }],
  };
  const waSandbox = {
    addEventListener: () => {},
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: { onLine: true },
    whatsappApiStatus: { checked: false, qrConnected: false },
    isLinkedWhatsAppReady: () => Boolean(waSandbox.whatsappApiStatus.qrConnected),
    refreshWhatsappApiStatus: async () => {
      lazyRefreshCalled++;
      waSandbox.whatsappApiStatus = { checked: true, qrConnected: true };
    },
    fetch: async (url, opts) => {
      apiPosted = { url, body: JSON.parse(opts.body) };
      return { ok: true, json: async () => ({ ok: true }) };
    },
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, addEventListener: () => {}, setAttribute: () => {}, click: () => {} }),
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
    },
    AlmunirPDF: {
      renderReceiptCardCanvas: (p) => ({ kind: 'receipt', id: p.id }),
      renderInvoiceCardCanvas: (b) => ({ kind: 'invoice', id: b.id }),
      canvasToPdfPackage: (_c, fileName) => ({ safeName: fileName, blob: { size: 12 }, base64: 'JVBERi0xLjQ=' }),
    },
    showToast: () => {},
    openModal: () => {},
    money: (n) => `${n} ريال`,
    localDay: () => '2026-12-17',
    esc: (s) => String(s ?? ''),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
  };
  waSandbox.window = waSandbox;
  waSandbox.globalThis = waSandbox;
  Object.defineProperty(waSandbox, 'D', { get: () => D, set: (v) => { D = v; }, configurable: true });
  vm.runInNewContext(smartToolsJs, waSandbox);

  assert.equal(waSandbox.AlmunirTools.formatWaDigits('٠٧٧٧٥٥٥٤٤٤'), '967777555444');
  // Fallback by subscriber name when customerId is absent + lazy refresh -> /api/whatsapp/send-pdf
  await waSandbox.AlmunirTools.shareReadingOperation(8101);
  assert.equal(lazyRefreshCalled, 1);
  assert.equal(apiPosted.url, '/api/whatsapp/send-pdf');
  assert.equal(apiPosted.body.to, '967777555444');
  assert.equal(apiPosted.body.fileName, 'سعيد محمد.pdf');

  // 2. Payment Method Box Removal
  assert.equal(indexHtml.includes('.cash-only-box'), false);
  assert.equal(indexHtml.includes('طريقة الدفع'), false);
  assert.equal(indexHtml.includes('نقداً فقط'), false);
  assert.ok(indexHtml.includes("method:'نقداً'"));
  assert.equal(pdfTemplatesJs.includes('طريقة الدفع'), false);
  assert.equal(thermalPrinterJs.includes('طريقة الدفع'), false);
  assert.ok(pdfTemplatesJs.includes("isDisc ? `النوع: <b>خصم إداري</b>` : ''"));
  assert.ok(thermalPrinterJs.includes("if (isDisc) blocks.push({ type: 'kv', label: 'النوع', value: 'خصم إداري' });"));

  // 3. Consumption Symbol K across invoices, receipts, readings, and reports (solar telemetry keeps kWh)
  for (const [label, content] of [
    ['index.html', indexHtml],
    ['pdf_templates.js', pdfTemplatesJs],
    ['thermal_printer.js', thermalPrinterJs],
    ['smart_tools.js', smartToolsJs],
    ['owner_reports.js', ownerReportsJs],
  ]) {
    assert.equal(/\bkWh\b/i.test(content), false, `${label} must use K instead of kWh`);
  }
  assert.ok(pdfTemplatesJs.includes('${numFmt(units)} K'));
  assert.ok(thermalPrinterJs.includes('${numFmt(units)} K'));
  assert.ok(smartToolsJs.includes('(${compactNum(units)} K)'));
  assert.ok(ownerReportsJs.includes('K`'));
  assert.ok(solarSystemsJs.includes('kWh'));

  // 4. Collector Password Box & Labels Removal
  assert.ok(indexHtml.includes('body.is-collector-mode #csOwnerPassBox'));
  assert.equal(cloudSyncJs.includes('دخول بكلمة سر'), false);
  assert.equal(cloudSyncJs.includes('حساب بكلمة سر'), false);
  assert.ok(cloudSyncJs.includes('Boolean(!colModeNow && currentUser && activeStationId && isBootstrappedAdmin(currentUser))'));
  assert.ok(cloudSyncJs.includes("'حساب موظف'"));

  const fmtStart = cloudSyncJs.indexOf('function formatUserIdentity(');
  const fmtEnd = cloudSyncJs.indexOf('function getFixedStationLink(', fmtStart);
  assert.ok(fmtStart !== -1 && fmtEnd > fmtStart);
  const idSandbox = { isStaffEmail: (e) => String(e || '').endsWith('@almunir-staff.app') };
  vm.runInNewContext(
    cloudSyncJs.slice(fmtStart, fmtEnd) + '\nglobalThis.__fmt = formatUserIdentity;',
    idSandbox
  );
  assert.equal(idSandbox.__fmt('ahmed@almunir-staff.app', 'أحمد'), 'أحمد');
  assert.equal(idSandbox.__fmt('x@almunir-staff.app', ''), 'موظف');

  // 5. Streamlined Owner Settings (unnecessary blocks removed, essential controls kept)
  assert.equal(indexHtml.includes('id="csAppUpdateBox"'), false);
  assert.equal(indexHtml.includes('id="sysUpdateLinkInput"'), false);
  assert.equal(indexHtml.includes('onclick="importAttachedAccountsCsv()"'), false);
  assert.equal(indexHtml.includes('data-app-download-box'), false);
  assert.equal(indexHtml.includes('id="csInvitesWrap"'), false);

  assert.ok(indexHtml.includes('id="csCheckUpdateBtn"'));
  assert.ok(indexHtml.includes('id="csActiveUpdateBar"'));
  assert.ok(indexHtml.includes('id="sysCheckUpdateBtn"'));
  assert.ok(indexHtml.includes('id="sysDangerWipeBox"'));
  assert.ok(indexHtml.includes('id="csTeamManageBox"'));
  assert.ok(indexHtml.includes('id="csMembersWrap"'));
});

test('Meter cards are dedicated to reading entry and cash cards are dedicated to collection receipts with smart search in both windows', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // Structural checks in index.html
  assert.ok(indexHtml.includes('id="meterBillsCard"'));
  assert.ok(indexHtml.includes('body.is-collector-mode #meterBillsCard{display:none!important}'));
  assert.ok(indexHtml.includes('function drawBills(){if(isCollectorMode()){'));
  assert.ok(indexHtml.includes("if((_meterFilter==='pending'||_meterFilter==='noread')&&(hasBill||susp))continue;"));
  assert.ok(indexHtml.includes("mode:'cash',prefix:'csh'"));
  assert.ok(indexHtml.includes("mode:'meter',prefix:'mtr'"));
  assert.ok(indexHtml.includes('aria-label="بحث ذكي في القراءات"'));
  assert.ok(indexHtml.includes('aria-label="بحث ذكي في التحصيل"'));

  // Runtime VM test of smart_tools.js
  let D = {
    settings: { name: 'محطة المنير', rate: 300 },
    customers: [
      { id: 1, name: 'أحمد صالح', meterNo: '101', phone: '777111222', address: 'الحي الغربي', previousRead: 100, currentRead: 120, balance: 6000 },
      { id: 2, name: 'خالد علي', meterNo: '102', phone: '777333444', address: 'الحي الشرقي', previousRead: 200, currentRead: 200, balance: 0 },
      { id: 3, name: 'سالم محمد', meterNo: '103', phone: '777555666', address: 'المركز', previousRead: 50, currentRead: 50, balance: 2500, status: 'suspended' },
    ],
    bills: [
      { id: 901, invoiceNumber: '99001', customerId: 1, customerName: 'أحمد صالح', cycle: '2026-12', previous: 100, current: 120, units: 20, amount: 6000, date: '2026-12-18' },
    ],
    payments: [
      { id: 801, receipt: 'C1-88801', customerId: 2, customerName: 'خالد علي', amount: 1500, date: '2026-12-18', method: 'نقداً' },
    ],
  };
  let colMode = true;
  const sandbox = {
    addEventListener: () => {},
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: {},
    document: {
      addEventListener: () => {},
      getElementById: (id) => (id === 'meterCycle' ? { value: '2026-12' } : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { add: () => {}, remove: () => {} } },
    },
    isCollectorMode: () => colMode,
    canToggleCustomerStatus: () => !colMode,
    localDay: () => '2026-12-18',
    money: (n) => `${Number(n || 0).toLocaleString('en-US')} ريال`,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    jsStr: (v) => JSON.stringify(v),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
    amountCents: helpers.amountCents,
    fromCents: helpers.fromCents,
    sumCents: helpers.sumCents,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  Object.defineProperty(sandbox, 'D', { get: () => D, set: (v) => { D = v; }, configurable: true });
  vm.runInNewContext(smartToolsJs, sandbox);

  const tools = sandbox.AlmunirTools;

  // 1. Smart search parser & scorer
  const pUnread = tools.parseSmartMeterQuery('بدون قراءة');
  assert.deepEqual(Array.from(pUnread.statusFilters), ['unread']);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[0], pUnread, { hasBill: true, collector: true }), 0);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[1], pUnread, { hasBill: false, collector: true }) > 0);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[2], pUnread, { hasBill: false, collector: true }), 0);

  const pDebtRange = tools.parseSmartMeterQuery('مديونين >1000');
  assert.ok(pDebtRange.statusFilters.includes('debt'));
  assert.equal(pDebtRange.amountFilters.length, 1);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[0], pDebtRange, { hasBill: true }) > 0);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[1], pDebtRange, { hasBill: false }), 0);

  const pPaidToday = tools.parseSmartMeterQuery('دفع اليوم');
  assert.deepEqual(Array.from(pPaidToday.statusFilters), ['paid_today']);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[0], pPaidToday, { paidToday: 0 }), 0);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[1], pPaidToday, { paidToday: 1500 }) > 0);

  // 2. Meter cards dedicated to readings only (no + سند قبض, no المتبقي, no invoice # numbering in collector mode)
  const meterHtml = tools.renderSubscriberCards([D.customers[0], D.customers[1]], '', { mode: 'meter', prefix: 'mtr', cycle: '2026-12', grid: true });
  assert.ok(meterHtml.includes('إدخال قراءة'));
  assert.ok(meterHtml.includes('تمت القراءة'));
  assert.ok(meterHtml.includes('تفاصيل القراءة'));
  assert.equal(meterHtml.includes('+ سند قبض'), false);
  assert.equal(meterHtml.includes('المتبقي'), false);
  assert.equal(meterHtml.includes('تحصيل اليوم'), false);
  assert.equal(meterHtml.includes('#99001'), false);

  // 3. Cash cards dedicated to collection receipts only (no إدخال قراءة)
  const cashHtml = tools.renderSubscriberCards([D.customers[0], D.customers[1]], '', { mode: 'cash', prefix: 'csh', cycle: '2026-12', grid: true });
  assert.ok(cashHtml.includes('+ سند قبض'));
  assert.ok(cashHtml.includes('المتبقي'));
  assert.ok(cashHtml.includes('تحصيل اليوم'));
  assert.ok(cashHtml.includes('السندات (1)'));
  assert.equal(cashHtml.includes('إدخال قراءة'), false);
});

test('Cash view renders all subscribers equally, searches accurately by amount, and displays receipt count for single subscriber when present', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // 1. index.html drawPayments removes 60-card cutoff (limit:0), excludes raw amount substring from recMap, passes payAmts & collected, and shows عدد السندات in cashSearchCustomersBox
  assert.ok(indexHtml.includes("renderSubscriberCards(cashCusts,hlCashQ,{mode:'cash',prefix:'csh',grid:true,cycle:cyCash,limit:0})"));
  assert.equal(indexHtml.includes("renderSubscriberCards(cashCusts,hlCashQ,{mode:'cash',prefix:'csh',grid:true,cycle:cyCash,limit:qRaw?0:_payCardLimit"), false);
  assert.ok(indexHtml.includes('collected:collectedSum,payAmts,invStr,recStr'));
  assert.ok(indexHtml.includes('عدد السندات: <b class="num">${recCnt}</b>'));
  assert.equal(indexHtml.includes("recMap.set(cid,(recMap.get(cid)||'')+' '+(x.receipt||'')+' '+(x.note||'')+' '+(x.amount||'')+infoTxt)"), false);

  // 2. Runtime VM test with >60 customers, varied amounts (1200, 12000, 500+700, 10500), and single/multi/zero receipts
  const today = '2026-12-18';
  const customers = [
    { id: 1, name: 'مشترك أول', meterNo: '101', phone: '777111222', address: 'الحي الأول', previousRead: 10, currentRead: 20, balance: 1200 },
    { id: 2, name: 'مشترك ثاني', meterNo: '102', phone: '777222333', address: 'الحي الثاني', previousRead: 20, currentRead: 30, balance: 12000 },
    { id: 3, name: 'مشترك ثالث', meterNo: '103', phone: '777333444', address: 'الحي الثالث', previousRead: 30, currentRead: 40, balance: 2500 },
    { id: 4, name: 'مشترك رابع', meterNo: '104', phone: '777444555', address: 'الحي الرابع', previousRead: 40, currentRead: 50, balance: 0 },
  ];
  for (let i = 5; i <= 65; i++) {
    customers.push({ id: i, name: `مشترك ${i}`, meterNo: `${100 + i}`, previousRead: 0, currentRead: 0, balance: i * 100 });
  }
  const D = {
    settings: { name: 'محطة المنير', rate: 300 },
    customers,
    bills: [],
    payments: [
      { id: 501, receipt: 'C1-001', customerId: 3, customerName: 'مشترك ثالث', amount: 500, date: today, method: 'نقداً' },
      { id: 502, receipt: 'C1-002', customerId: 3, customerName: 'مشترك ثالث', amount: 700, date: today, method: 'نقداً' },
      { id: 503, receipt: 'C1-003', customerId: 4, customerName: 'مشترك رابع', amount: 3000, date: today, method: 'نقداً' },
      { id: 504, receipt: 'C1-004', customerId: 2, customerName: 'مشترك ثاني', amount: 12000, date: today, method: 'نقداً' },
    ],
  };

  let modalTitle = '';
  let modalBody = '';
  let colMode = true;
  const sandbox = {
    addEventListener: () => {},
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: {},
    document: {
      addEventListener: () => {},
      getElementById: (id) => (id === 'meterCycle' ? { value: '2026-12' } : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { add: () => {}, remove: () => {} } },
    },
    isCollectorMode: () => colMode,
    canToggleCustomerStatus: () => !colMode,
    openModal: (t, b) => { modalTitle = t; modalBody = b; },
    localDay: () => today,
    money: (n) => `${Number(n || 0).toLocaleString('en-US')} ريال`,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    jsStr: (v) => JSON.stringify(v),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
    amountCents: helpers.amountCents,
    fromCents: helpers.fromCents,
    sumCents: helpers.sumCents,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  Object.defineProperty(sandbox, 'D', { get: () => D, configurable: true });
  vm.runInNewContext(smartToolsJs, sandbox);

  const tools = sandbox.AlmunirTools;

  // All 65 subscribers render with limit:0 (no truncation, no عرض المزيد)
  const allCashHtml = tools.renderSubscriberCards(D.customers, '', { mode: 'cash', prefix: 'csh', cycle: '2026-12', grid: true, limit: 0 });
  assert.equal((allCashHtml.match(/class="sc-card\b/g) || []).length, 65);
  assert.equal(allCashHtml.includes('عرض المزيد'), false);

  // Single-receipt subscriber (id=4 has 1 receipt of 3000) shows عدد السندات 1 & السندات (1)
  const singleReceiptCard = tools.renderSubscriberCards([D.customers[3]], '', { mode: 'cash', prefix: 'csh', cycle: '2026-12', grid: true, limit: 0 });
  assert.ok(singleReceiptCard.includes('<span class="sc-m-lbl">عدد السندات</span> <b class="num">1</b>'));
  assert.ok(singleReceiptCard.includes('السندات (1)'));

  // Zero-receipt subscriber (id=1 has 0 receipts) omits عدد السندات
  const zeroReceiptCard = tools.renderSubscriberCards([D.customers[0]], '', { mode: 'cash', prefix: 'csh', cycle: '2026-12', grid: true, limit: 0 });
  assert.equal(zeroReceiptCard.includes('عدد السندات'), false);

  // Card info modal in cash mode displays عدد السندات for single-receipt subscriber and omits for 0-receipt subscriber
  tools.openCardInfoModal(4, 'cash');
  assert.ok(modalTitle.includes('مشترك رابع'));
  assert.ok(modalBody.includes('<span>عدد السندات</span><b class="num">1</b>'));
  tools.openCardInfoModal(1, 'cash');
  assert.equal(modalBody.includes('عدد السندات'), false);

  // Amount search accuracy across balance, collected (500+700=1200), individual receipts (500, 3000), and Arabic/comma numbers without 1200 matching 12000
  const ctx1 = { paidToday: 0, collected: 0, payAmts: [], recStr: '', collector: true };
  const ctx2 = { paidToday: 12000, collected: 12000, payAmts: [12000], recStr: 'C1-004', collector: true };
  const ctx3 = { paidToday: 1200, collected: 1200, payAmts: [500, 700], recStr: 'C1-001 C1-002', collector: true };
  const ctx4 = { paidToday: 3000, collected: 3000, payAmts: [3000], recStr: 'C1-003', collector: true };

  for (const q of ['1200', '1,200', '١٢٠٠', '=1200', '1200 ريال']) {
    assert.ok(tools.scoreCustomerSmartMatch(D.customers[0], q, ctx1) > 0, `query ${q} should match balance 1200`);
    assert.ok(tools.scoreCustomerSmartMatch(D.customers[2], q, ctx3) > 0, `query ${q} should match collected 1200 (500+700)`);
    assert.equal(tools.scoreCustomerSmartMatch(D.customers[1], q, ctx2), 0, `query ${q} must NOT falsely match 12000`);
  }
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[2], '500', ctx3) > 0);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[3], '3000', ctx4) > 0);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[1], '>5000', ctx2) > 0);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[0], '>5000', ctx1), 0);
  assert.ok(tools.scoreCustomerSmartMatch(D.customers[2], '1000..2000', ctx3) > 0);
  assert.equal(tools.scoreCustomerSmartMatch(D.customers[3], '1000..2000', ctx4), 0);
});

test('Overdue reminders modal removes phone/reminded checkboxes, hides template in collector mode, and shows target kashf table with per-subscriber checkboxes after tier selection', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // Removed filter controls & state flags
  assert.equal(smartToolsJs.includes('الذين لديهم رقم هاتف فقط'), false);
  assert.equal(smartToolsJs.includes('إخفاء من تم تذكيرهم اليوم'), false);
  assert.equal(smartToolsJs.includes('onlyWithPhone'), false);
  assert.equal(smartToolsJs.includes('hideReminded'), false);
  assert.equal(indexHtml.includes('.rem-checks'), false);

  const today = '2026-12-18';
  const D = {
    settings: { name: 'محطة المنير' },
    customers: [
      { id: 11, name: 'أحمد يحيى', meterNo: '201', phone: '777111000', group: '1', balance: 5000 },
      { id: 12, name: 'سالم ناجي', meterNo: '202', phone: '', group: '1', balance: 2500 },
      { id: 13, name: 'علي قائد', meterNo: '203', phone: '777333000', group: '1', balance: 600 },
    ],
    bills: [],
    payments: [],
  };

  let colMode = true;
  let modalTitle = '';
  let modalHtml = '';
  let lastToast = '';
  const domEls = new Map();
  const storage = new Map();
  storage.set('almunir_reminded_today_v1', JSON.stringify({
    date: today,
    items: { '11': { at: '09:00', channel: 'wa' } },
  }));

  function mkEl(id) {
    if (!domEls.has(id)) {
      domEls.set(id, { id, innerHTML: '', style: {}, value: '', scrollTop: 0, indeterminate: false, focus: () => {}, addEventListener: () => {}, classList: { toggle: () => {} } });
    }
    return domEls.get(id);
  }

  const sandbox = {
    addEventListener: () => {},
    setTimeout: () => 0,
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: {},
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    document: {
      addEventListener: () => {},
      getElementById: (id) => mkEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { add: () => {}, remove: () => {} } },
    },
    isCollectorMode: () => colMode,
    getMyAssignedGroup: () => '1',
    visibleCustomersForRole: () => D.customers,
    openModal: (t, html) => { modalTitle = t; modalHtml = html; },
    showToast: (m) => { lastToast = m; },
    localDay: () => today,
    money: (n) => `${Number(n || 0).toLocaleString('en-US')} ريال`,
    esc: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    jsStr: (v) => JSON.stringify(v),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
    amountCents: helpers.amountCents,
    fromCents: helpers.fromCents,
    sumCents: helpers.sumCents,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  Object.defineProperty(sandbox, 'D', { get: () => D, configurable: true });
  vm.runInNewContext(smartToolsJs, sandbox);

  const tools = sandbox.AlmunirTools;

  // 1. Collector mode: template editor is absent, target tier starts empty, no kashf table shown yet
  colMode = true;
  tools.openOverdueRemindersModal(null, { channel: 'wa' });
  assert.ok(modalTitle.includes('تذكير المتخلفين'));
  assert.ok(modalHtml.includes('الفئة المستهدفة'));
  assert.ok(modalHtml.includes('— اختر الفئة المستهدفة —'));
  assert.equal(modalHtml.includes('قالب رسالة التذكير'), false);
  assert.equal(modalHtml.includes('id="remTemplateTa"'), false);
  assert.equal(mkEl('remHeadBar').style.display, 'none');
  assert.ok(mkEl('remListWrap').innerHTML.includes('اختر الفئة المستهدفة أعلاه لعرض الكشف وتحديد المستهدفين'));
  assert.equal(mkEl('remListWrap').innerHTML.includes('<table class="rem-kashf-tbl"'), false);

  // Sequential send refuses cleanly before tier selection
  lastToast = '';
  tools.startSequentialReminders('wa');
  assert.ok(lastToast.includes('اختر الفئة المستهدفة'));

  // 2. Select target tier '1000' -> kashf table renders both >= 1000 subscribers (including reminded today & phone-less) with .rem-pick-cb checkboxes
  tools._setRemFilter('minDebt', '1000');
  assert.equal(mkEl('remHeadBar').style.display, '');
  const listHtml1000 = mkEl('remListWrap').innerHTML;
  assert.ok(listHtml1000.includes('<table class="rem-kashf-tbl"'));
  assert.ok(listHtml1000.includes('id="remSelectAllCb"'));
  assert.equal((listHtml1000.match(/class="rem-pick-cb"/g) || []).length, 3); // 1 header + 2 rows (5000, 2500)
  assert.ok(listHtml1000.includes('أحمد يحيى')); // reminded today still included
  assert.ok(listHtml1000.includes('سالم ناجي')); // no phone still included
  assert.equal(listHtml1000.includes('علي قائد'), false); // 600 < 1000 excluded
  assert.ok(mkEl('remSummaryLine').innerHTML.includes('المستهدفون: <b class="num">2</b> من <b class="num">2</b>'));
  assert.ok(mkEl('remSummaryLine').innerHTML.includes('5,000') === false && mkEl('remSummaryLine').innerHTML.includes('7,500'));

  // 3. Select '0' (all > 0) -> all 3 overdue subscribers appear; uncheck one subscriber -> count, debt, and sequential send exclude them
  tools._setRemFilter('minDebt', '0');
  assert.equal((mkEl('remListWrap').innerHTML.match(/class="rem-pick-cb"/g) || []).length, 4); // 1 header + 3 rows
  tools._toggleRemTarget(11, false); // exclude أحمد يحيى (5000)
  assert.ok(mkEl('remSummaryLine').innerHTML.includes('المستهدفون: <b class="num">2</b> من <b class="num">3</b>'));
  assert.ok(mkEl('remSummaryLine').innerHTML.includes('3,100')); // 2500 + 600
  assert.ok(mkEl('remListWrap').innerHTML.includes('class="is-excluded"'));
  assert.equal(mkEl('remSelectAllCb').indeterminate, true);

  // Sequential WhatsApp only queues checked subscriber with phone (id 13 علي قائد; 11 excluded, 12 no phone)
  modalTitle = '';
  tools.startSequentialReminders('wa');
  assert.ok(modalTitle.includes('(1 من 1)'));
  assert.ok(modalHtml.includes('علي قائد'));
  assert.equal(modalHtml.includes('أحمد يحيى'), false);

  // Returning to list with preserveSelection keeps tier and excluded checkboxes
  tools.openOverdueRemindersModal(null, { channel: 'wa', preserveSelection: true });
  assert.ok(mkEl('remSummaryLine').innerHTML.includes('المستهدفون: <b class="num">2</b> من <b class="num">3</b>'));

  // 4. Owner mode: template block IS present
  colMode = false;
  tools.openOverdueRemindersModal(null, { channel: 'wa' });
  assert.ok(modalHtml.includes('قالب رسالة التذكير'));
  assert.ok(modalHtml.includes('id="remTemplateTa"'));
});

test('UI cards have clean relaxed borders', () => {
  assert.ok(indexHtml.includes('.card{background:var(--surface);border:1px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.kpi-card{position:relative;overflow:hidden;background:var(--surface);border:1px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.modern-card{background:var(--surface);border:1px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.solar-card{background:var(--surface);border:1px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.col-sum-card{background:var(--surface-soft);border:1px solid var(--line-strong);'));
  assert.ok(indexHtml.includes('.sc-card,.sc-pay-card{background:var(--surface);border:1px solid var(--line-strong);'));
});






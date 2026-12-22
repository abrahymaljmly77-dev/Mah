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
  assert.equal(versionJson.version, '2.15.37');
  assert.equal(versionJson.build, 74);
  assert.ok(swJs.includes("const CACHE_NAME = 'almunir-pwa-v81'"));
  assert.ok(swJs.includes("'/accounting_pro.js'"));
  assert.ok(indexHtml.includes("window.ALMUNIR_APP_VERSION='2.15.37'"));
  assert.ok(indexHtml.includes('window.ALMUNIR_APP_BUILD=74'));
  assert.ok(cloudSyncJs.includes("window.ALMUNIR_APP_VERSION || '2.15.37'"));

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
      renderReceiptCardCanvas: (p) => ({ kind: 'receipt', id: p.id, toDataURL: () => 'data:image/png;base64,abc' }),
      renderInvoiceCardCanvas: (b) => ({ kind: 'invoice', id: b.id, toDataURL: () => 'data:image/png;base64,abc' }),
      canvasToPngPackage: (_canvas, fileName) => ({
        safeName: fileName,
        blob: { size: 10 },
        base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        dataUrl: 'data:image/png;base64,abc',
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

  // Payment Share -> prepares PNG image named after subscriber & opens WhatsApp straight to registered phone
  await sandbox.AlmunirTools.sharePaymentOperation(9001);
  assert.equal(savedFiles.length, 1);
  sandbox.AlmunirTools.openPendingWaChatWithDownload();
  assert.equal(savedFiles.length, 1, 'openPendingWaChatWithDownload is idempotent after direct dispatch');
  assert.equal(savedFiles[0].name, 'أحمد صالح.png');
  assert.equal(savedFiles[0].mime, 'image/png');
  assert.ok(clickedUrls[0].startsWith('https://wa.me/967777111222?text='));
  assert.ok(toastMsg.includes('777111222'));

  // Reading Share -> prepares PNG image named after subscriber & opens WhatsApp straight to registered phone
  await sandbox.AlmunirTools.shareReadingOperation(8001);
  assert.equal(savedFiles.length, 2);
  sandbox.AlmunirTools.openPendingWaChatWithDownload();
  assert.equal(savedFiles.length, 2);
  assert.equal(savedFiles[1].name, 'أحمد صالح.png');
  assert.equal(savedFiles[1].mime, 'image/png');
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
  sandbox.AlmunirTools.openPendingWaChatWithDownload();
  assert.equal(savedFiles.length, 3);
  assert.equal(savedFiles[2].name, 'خالد علي.png');
  assert.equal(savedFiles[2].mime, 'image/png');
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
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  // WhatsApp image helper names files after exact subscriber name
  assert.ok(smartToolsJs.includes('pngName'));
  assert.ok(smartToolsJs.includes('shareWhatsAppImageSlip'));

  // PDF HTML templates and customer statements use exact subscriber name as <title> / filename
  assert.ok(pdfTemplatesJs.includes("const title = String(c?.name || b.customerName || 'المشترك').trim() || 'المشترك';"));
  assert.ok(pdfTemplatesJs.includes("const custTitle = String(p.customerName || 'المشترك').trim() || 'المشترك';"));
  assert.ok(pdfTemplatesJs.includes("title: String(customer?.name || 'المشترك').trim() || 'المشترك',"));
  assert.ok(indexHtml.includes('function safeSubscriberFileBase(name)'));
  assert.ok(indexHtml.includes('AndroidApp.sharePdf(cleanHtml,invoiceFileName(b,c),custName)'));
});

test('Post-reading and post-receipt Print & Share boxes, Bluetooth thermal printer, and clean search inputs are wired properly', () => {
  assert.equal(fs.existsSync(path.join(publicDir, 'thermal_printer.js')), true);
  const swJs = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
  const pkgJson = fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8');
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');

  assert.ok(swJs.includes("'/thermal_printer.js'"));
  assert.ok(serverJs.includes("'thermal_printer.js'"));
  assert.ok(pkgJson.includes('public/thermal_printer.js'));
  assert.ok(indexHtml.includes('<script src="thermal_printer.js"></script>'));
  assert.equal(indexHtml.includes('AlmunirPrinter.openSettingsModal()'), false);

  // Both post-reading and post-receipt modals include ONLY Print box + Share box (no extra printer bar or footer boxes)
  assert.ok(smartToolsJs.includes('function buildPostSlipBoxesHtml('));
  assert.equal(smartToolsJs.includes('buildBtPrinterBarHtml'), false);
  assert.equal(smartToolsJs.includes('pr-foot-actions'), false);
  assert.ok(smartToolsJs.includes('id="psPrintBoxBtn"'));
  assert.ok(smartToolsJs.includes('id="psShareBoxBtn"'));
  assert.ok(smartToolsJs.includes('صورة للواتساب · SMS'));
  assert.ok(smartToolsJs.includes("'prWaImgBtn'") && smartToolsJs.includes('data-ps-role="wa-img"'));
  assert.ok(smartToolsJs.includes("'prSmsBtn'") && smartToolsJs.includes('data-ps-role="sms"'));
  assert.equal(smartToolsJs.includes('id="prWaPdfBtn"'), false);
  assert.equal(smartToolsJs.includes('id="prSysShareBtn"'), false);
  assert.equal(smartToolsJs.includes('id="prCopyBtn"'), false);
  assert.equal(serverJs.includes("'/api/whatsapp/send-image'"), false);
  assert.ok(smartToolsJs.includes('global.AlmunirPrinter?.printBill?.('));
  assert.ok(smartToolsJs.includes('global.AlmunirPrinter?.printReceipt?.('));
  assert.ok(indexHtml.includes('window.AlmunirTools.openPostReadingModal(savedBill'));
  assert.ok(indexHtml.includes('window.AlmunirTools.openPostReceiptModal(savedPay'));

  // Search boxes keep aria-label without faint placeholder text
  for (const searchId of [
    'orQuickSearch',
    'orSearch',
    'meterSearch',
    'paymentSearch',
    'invoiceSearch',
    'accountSearch',
    'solarSearch',
    'csMembersSearch',
    'csActSearch',
    'pCustSearch',
    'uCustSearch',
  ]) {
    const m = indexHtml.match(new RegExp(`<input[^>]*id="${searchId}"[^>]*>`));
    assert.ok(m, `Search input #${searchId} must exist in index.html`);
    assert.equal(/\bplaceholder=/i.test(m[0]), false, `Search input #${searchId} must not have faint placeholder text`);
  }
  for (const [label, src] of [
    ['owner_reports.js', ownerReportsJs],
    ['smart_tools.js', smartToolsJs],
  ]) {
    for (const sid of ['orStmtSearch', 'orDiscSearch', 'remSearchIn']) {
      const m = src.match(new RegExp(`<input[^>]*id="${sid}"[^>]*>`));
      if (m) {
        assert.equal(/\bplaceholder=/i.test(m[0]), false, `${label} search input #${sid} must not have faint placeholder text`);
      }
    }
  }
});

test('Reading & Cash screens keep streamlined actions, move collector daily report into Settings, and remove printer controls', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');

  // Reading view bar (#meterViewBar) and sunlight button removed from Reading screen
  assert.equal(indexHtml.includes('id="meterViewBar"'), false);
  assert.ok(indexHtml.includes("_meterViewMode='cards'"));
  const meterSectionMatch = indexHtml.match(/<section id="meter" class="page">[\s\S]*?<\/section>/);
  assert.ok(meterSectionMatch);
  assert.equal(meterSectionMatch[0].includes('data-hc-btn'), false);

  // Cash heading removes the specified buttons (Bluetooth printer, thermal print, sunlight mode, cash closing, collection PDF report)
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
  assert.equal(indexHtml.includes('printCashClosingRecord'), false);

  // Collector mode hides #collectorTodayBanner and #paymentKpis ("تحصيل اليوم" boxes) in Cash screen
  assert.ok(indexHtml.includes('body.is-collector-mode #collectorTodayBanner,body.is-collector-mode #paymentKpis,body.is-collector-mode [onclick*="openCashClosingModal"]{display:none!important}'));
  assert.ok(indexHtml.includes("if(cBanner){cBanner.style.display='none';cBanner.textContent=''}"));
  assert.ok(indexHtml.includes("if(pk){pk.style.display='none';pk.innerHTML=''}"));

  // Collector daily report function & allowed tabs
  assert.ok(indexHtml.includes('function renderCollectorSettingsDailyReport()'));
  assert.ok(indexHtml.includes("const allowedSetTabs=new Set(['daily','sync'])"));

  // Sunlight mode remains available while share & print buttons are removed
  assert.ok(!smartToolsJs.includes('id="prmMsgText"'));
  assert.ok(!smartToolsJs.includes('id="prmSmsBtn"'));
  assert.ok(!smartToolsJs.includes('id="prmCopyBtn"'));
  assert.ok(!smartToolsJs.includes('id="prmShareCardBtn"'));
  assert.equal(smartToolsJs.includes('id="rsPrintBtn"'), false);
  assert.equal(smartToolsJs.includes('id="rsShareBtn"'), false);
  assert.equal(smartToolsJs.includes('id="prShareCardBtn"'), false);
  assert.equal(smartToolsJs.includes('printActiveReadingModal'), false);
  assert.equal(smartToolsJs.includes('shareActiveReadingModal'), false);
  assert.equal(smartToolsJs.includes('printThermalReceipt'), false);
  assert.ok(indexHtml.includes('data-hc-btn="1" onclick="toggleHighContrastField()"'));
  assert.ok(indexHtml.includes('function syncHighContrastButtons()'));
  assert.equal(ownerReportsJs.includes('printThermal'), false);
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
  assert.ok(smartToolsJs.includes('function openCustomerReceiptsModal('));
  assert.ok(smartToolsJs.includes('openPostReceiptModal(p, false);'));

  // Hides & closes page search bars when clicking any card or opening card details, and clears body class on openModal/closeModal
  assert.ok(smartToolsJs.includes('function closePageSearchOnCardSelect(opts)'));
  assert.ok(smartToolsJs.includes('closePageSearchOnCardSelect({ clear: true'));
  assert.ok(smartToolsJs.includes('.cash-search-cust-row[data-card-cid]'));
  assert.ok(smartToolsJs.includes("document.body?.classList?.add('card-details-open')"));
  assert.ok(indexHtml.includes("document.body?.classList?.remove('card-details-open')"));
  assert.ok(indexHtml.includes('body.card-details-open .sr-outline-box,body.card-details-open #meterSearchBox,body.card-details-open #paymentSearchBox'));
  assert.ok(indexHtml.includes('body.card-details-open #modernAccountFilters'));

  // Print preview modal & legacy share modes are completely removed
  assert.equal(indexHtml.includes("label:'نسخة واحدة'"), false);
  assert.equal(indexHtml.includes("label:'نسختان (A4)'"), false);
  assert.equal(indexHtml.includes('function openPrintPreviewModal('), false);
  assert.equal(indexHtml.includes('function openPdfOutput('), false);

  // Invoice share title still uses exact subscriber name cleanly
  assert.ok(indexHtml.includes('AndroidApp.sharePdf(cleanHtml,invoiceFileName(b,c),custName)'));

  // Appropriate spacing between every card and sharper UI font clarity
  assert.ok(indexHtml.includes('.modern-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(235px,1fr));gap:20px;'));
  assert.ok(indexHtml.includes('.sc-list{display:flex;flex-direction:column;gap:22px;row-gap:22px}'));
  assert.ok(indexHtml.includes('.sc-list-grid{display:grid;grid-template-columns:1fr;gap:22px;row-gap:22px;column-gap:20px}'));
  assert.ok(indexHtml.includes('.sc-list,.sc-list-grid{gap:18px;row-gap:18px}'));
  assert.ok(indexHtml.includes('font-size:14.5px;font-weight:500'));
  assert.ok(indexHtml.includes('text-rendering:optimizeLegibility'));
});

test('Collector daily collection report displays on-screen without share/print buttons and cards use ruled layout', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  // Collector daily collection report remains viewable in Settings without share/print buttons
  const colDailyMatch = indexHtml.match(/<div class="settings-section" id="collectorDailyReportSection"[\s\S]*?<\/div>\s*<div class="settings-section first-sec"/);
  assert.ok(colDailyMatch);
  assert.equal(colDailyMatch[0].includes('sharePaymentsReportPdf'), false);
  assert.equal(colDailyMatch[0].includes('printPaymentsReport'), false);
  assert.equal(indexHtml.includes('function sharePaymentsReportPdf'), false);
  assert.equal(indexHtml.includes('function printPaymentsReport'), false);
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
  assert.ok(indexHtml.includes('<p class="mc-name"><span class="mc-name-wrap"><input type="checkbox" class="mc-check"'));
  assert.ok(indexHtml.includes('<span class="sc-grp-muted">${allCount} حركة</span></p><div class="mc-balance">'));
});

test('Direct PDF + WhatsApp sharing works without server linking', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');

  assert.equal(serverJs.includes('/api/whatsapp/send-pdf'), false);
  assert.equal(serverJs.includes('/api/whatsapp/send-image'), false);
  assert.equal(serverJs.includes('/api/whatsapp/qr/connect'), false);
  assert.ok(pdfTemplatesJs.includes('function canvasToPdfPackage('));
  assert.ok(pdfTemplatesJs.includes('    canvasToPdfPackage,'));
  assert.ok(pdfTemplatesJs.includes('    triggerBlobDownload,'));
  assert.equal(indexHtml.includes('openWhatsAppQrModal'), false);
  assert.equal(smartToolsJs.includes('/api/whatsapp/send-pdf'), false);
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

  // 4. UI guards, card controls, and unread exclusion
  assert.ok(indexHtml.includes('function toggleCustomerStatus(id,nextStatus){'));
  assert.ok(indexHtml.includes('if(isCustomerSuspended(s))return appNotice(\'هذا المشترك موقوف حالياً.'));
  assert.ok(smartToolsJs.includes("${suspended ? 'تفعيل المشترك' : 'توقيف المشترك'}"));
  assert.ok(smartToolsJs.includes("const canToggleStatus = typeof global.canToggleCustomerStatus === 'function' ? global.canToggleCustomerStatus() : !col;"));
  assert.ok(ownerReportsJs.includes("String(s.status || '').trim() !== 'suspended'"));
});

test('Request #10: Direct WhatsApp PDF share, payment method box removal, K symbol, collector password box hide, and streamlined owner settings', async () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const pdfTemplatesJs = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');
  const ownerReportsJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');
  const solarSystemsJs = fs.readFileSync(path.join(publicDir, 'solar_systems.js'), 'utf8');

  // 1. Direct WhatsApp PDF sharing works without any linking / QR status polling
  assert.equal(indexHtml.includes('function shareReceipt('), false);
  assert.equal(indexHtml.includes('refreshWhatsappApiStatus'), false);

  const openedLinks = [];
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
    setTimeout,
    URL: { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} },
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, addEventListener: () => {}, setAttribute: () => {}, click: () => { }, remove: () => {}, set href(v) { openedLinks.push(v); } }),
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
    },
    AlmunirPDF: {
      renderReceiptCardCanvas: (p) => ({ kind: 'receipt', id: p.id, toDataURL: () => 'data:image/png;base64,abc' }),
      renderInvoiceCardCanvas: (b) => ({ kind: 'invoice', id: b.id, toDataURL: () => 'data:image/png;base64,abc' }),
      canvasToPngPackage: (_c, fileName) => ({ safeName: fileName, blob: { size: 12 }, base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' }),
      canvasToPdfPackage: (_c, fileName) => ({ safeName: fileName, blob: { size: 12 }, base64: 'JVBERi0xLjQ=' }),
    },
    showToast: () => {},
    openModal: (_t, h) => { openedLinks.push(String(h || '')); },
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
  // Fallback by subscriber name when customerId is absent -> direct wa.me without linking
  const pdfOk = await waSandbox.AlmunirTools.shareReadingOperation(8101);
  assert.equal(pdfOk, true);
  assert.ok(openedLinks.some((u) => u.includes('https://wa.me/967777555444') || u.includes('مشاركة الصورة')));

  // 2. Payment Method Box Removal
  assert.equal(indexHtml.includes('.cash-only-box'), false);
  assert.equal(indexHtml.includes('طريقة الدفع'), false);
  assert.equal(indexHtml.includes('نقداً فقط'), false);
  assert.ok(indexHtml.includes("method:'نقداً'"));
  assert.equal(pdfTemplatesJs.includes('طريقة الدفع'), false);
  assert.ok(pdfTemplatesJs.includes("isDisc ? `النوع: <b>خصم إداري</b>` : ''"));

  // 3. Consumption Symbol K across invoices, receipts, readings, and reports (solar telemetry keeps kWh)
  for (const [label, content] of [
    ['index.html', indexHtml],
    ['pdf_templates.js', pdfTemplatesJs],
    ['smart_tools.js', smartToolsJs],
    ['owner_reports.js', ownerReportsJs],
  ]) {
    assert.equal(/\bkWh\b/i.test(content), false, `${label} must use K instead of kWh`);
  }
  assert.ok(pdfTemplatesJs.includes('${numFmt(units)} K'));
  assert.ok(smartToolsJs.includes('(${compactNum(units)} K)'));
  assert.ok(ownerReportsJs.includes('${numFmt(b.units)} K'));
  assert.ok(solarSystemsJs.includes('kWh'));

  // 4. Collector Password Box & Labels Removal
  assert.ok(indexHtml.includes('body.is-collector-mode #csOwnerPassBox'));
  assert.equal(cloudSyncJs.includes('دخول بكلمة سر'), false);
  assert.equal(cloudSyncJs.includes('حساب بكلمة سر'), false);
  assert.ok(cloudSyncJs.includes("ownerPassBox.style.display = 'none';"));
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

test('Pages, sticky bars, navigation, and modals prevent overlap and isolate active views cleanly', () => {
  assert.ok(indexHtml.includes('html.no-scroll,body.no-scroll{overflow:hidden!important;overscroll-behavior:none}'));
  assert.ok(indexHtml.includes('header{position:sticky;top:0;z-index:40;'));
  assert.ok(indexHtml.includes('nav{position:fixed;z-index:45;'));
  assert.ok(indexHtml.includes('nav{position:sticky;top:56px;z-index:35;'));
  assert.ok(indexHtml.includes('.page{display:none!important}.page.active{display:block!important;position:relative;isolation:isolate;animation:pageIn .16s ease-out}'));
  assert.ok(indexHtml.includes('.sc-page-top{position:sticky;top:56px;z-index:15;'));
  assert.ok(indexHtml.includes('.modal{display:none;position:fixed;inset:0;background:rgba(4,12,20,.72);z-index:950;align-items:center;justify-content:center;padding:12px;overflow-y:auto;overscroll-behavior:contain}'));
  assert.ok(indexHtml.includes('max-height:calc(100dvh - 24px);margin:auto;overflow:auto;overscroll-behavior:contain;touch-action:pan-y;'));
  assert.ok(indexHtml.includes('.modalhead{display:flex;justify-content:space-between;align-items:center;gap:10px;'));
  assert.ok(indexHtml.includes('min-width:0;flex:1;overflow-wrap:anywhere}'));
  assert.ok(indexHtml.includes('height:min(90dvh,calc(100dvh - 24px));max-height:calc(100dvh - 24px);'));
  assert.ok(indexHtml.includes('.or-sheet-footer{position:static;bottom:auto}'));

  // Navigation & modals cleanly dismiss lingering dropdowns/search/modals and lock scroll on html+body
  assert.ok(indexHtml.includes("function show(id){document.querySelectorAll('.or-report-menu.open').forEach(m=>m.classList.remove('open'));document.getElementById('globalSearchOverlay')?.classList?.remove('open');if(typeof modal!=='undefined'&&modal?.classList?.contains('open'))closeModal();"));
  assert.ok(indexHtml.includes("function openModal(t,h,wide=false){document.querySelectorAll('.or-report-menu.open').forEach(m=>m.classList.remove('open'));"));
  assert.ok(indexHtml.includes("modalBody.scrollTop=0;let mb=document.getElementById('modalBox');if(mb){mb.classList.toggle('modal-wide',!!wide);mb.scrollTop=0}"));
  assert.ok(indexHtml.includes("document.documentElement?.classList?.add('no-scroll');document.body.classList.add('no-scroll')"));
  assert.ok(indexHtml.includes("document.documentElement?.classList?.remove('no-scroll');document.body.classList.remove('no-scroll')"));
});

test('Cloud sync header button unifies REST and SDK auth to display synced status when online', () => {
  const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');

  assert.ok(cloudSyncJs.includes('hasValidAuth = Boolean((currentUser && activeStationId) || (pinnedSession && pinnedSession.stationId))'));
  assert.ok(cloudSyncJs.includes("isConnected: () => Boolean((currentUser && activeStationId) || (pinnedSession && pinnedSession.stationId))"));
  assert.ok(cloudSyncJs.includes('Promise.all'));
  assert.ok(cloudSyncJs.includes('syncViaRestFallbackIfNeeded(false)'));
});

test('closeModal and closeAllCardDrawers cannot mutually recurse or freeze after saving payment/reading', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  const fnMatch = smartToolsJs.match(/function closeAllCardDrawers\(\) \{[\s\S]*?\n  \}/);
  assert.ok(fnMatch, 'closeAllCardDrawers must exist');
  assert.equal(fnMatch[0].includes('closeModal'), false, 'closeAllCardDrawers must never call closeModal');
  assert.ok(fnMatch[0].includes('if (_closingCardDrawers) return;'));
  assert.ok(indexHtml.includes('let _closingModal=false;function closeModal(){if(_closingModal)return;_closingModal=true;try{'));
  assert.ok(indexHtml.includes("document.body.classList.remove('no-scroll')}}finally{_closingModal=false}}"));
  const meterLine = indexHtml.split(/\r?\n/).find((l) => l.startsWith('function saveMeter('));
  assert.ok(meterLine);
  assert.equal(meterLine.includes('closeAllCardDrawers()'), false);
});

test('Cash window keeps standalone search box without owner reports or extra KPI/filter boxes', () => {
  const cashMatch = indexHtml.match(/<section id="cash" class="page">([\s\S]*?)<\/section>/);
  assert.ok(cashMatch, 'cash section must exist');
  const cashHtml = cashMatch[1];
  for (const removedId of [
    'collectorTodayBanner',
    'paymentKpis',
    'collectorSummaryCard',
    'collectorSummaryGrid',
    'cashSearchCard',
    'paymentCollectorFilter',
    'paymentGroupFilter',
    'paymentFrom',
    'paymentTo',
    'payQuickBar',
    'payViewBar',
    'ownerReports',
  ]) {
    assert.equal(cashHtml.includes(`id="${removedId}"`), false, `#${removedId} must be removed from Cash window`);
  }
  assert.ok(cashHtml.includes('id="paymentSearchBox"'));
  assert.ok(cashHtml.includes('id="paymentSearch"'));
  assert.ok(cashHtml.includes('id="paymentList"'));
  assert.equal(indexHtml.includes('+ سند قبض جديد'), false, 'App must not contain standalone + سند قبض جديد buttons in Cash window');
  assert.ok(indexHtml.includes('onclick="event.stopPropagation();openPayment(${jsStr(s.id)})">تحصيل</button>'), 'Matched subscriber search row should still provide تحصيل action');
});

test('Customers window serves as البيانات والتقارير hub with unified subscriber actions and inline reports', () => {
  const custMatch = indexHtml.match(/<section id="customers" class="page">([\s\S]*?)<\/section>/);
  assert.ok(custMatch, 'customers section must exist');
  const custHtml = custMatch[1];
  for (const removedId of [
    'customerKpis',
    'customerSort',
    'customerAlertThreshold',
    'custViewBar',
    'customerFilterBar',
    'customerGroupBar',
    'customerAlertSummary',
    'customerSearchBox',
    'customerList',
  ]) {
    assert.equal(custHtml.includes(`id="${removedId}"`), false, `#${removedId} must not exist in البيانات والتقارير`);
  }
  assert.ok(custHtml.includes('بيانات وتقارير'));
  assert.ok(custHtml.includes('id="orMainMenuScreen"'));
  assert.ok(custHtml.includes('openCustomer()'));
  assert.ok(custHtml.includes('openUnifiedSubscriberModal()'));
  assert.ok(custHtml.includes('openMonthlyClosingModal()'));
  assert.ok(custHtml.includes('AlmunirOwnerReports.openStatementPicker()'));
  assert.ok(custHtml.includes('AlmunirOwnerReports.openDiscountModal()'));
  assert.ok(custHtml.includes('id="ownerReports"'));
  const unifiedModalHtml = indexHtml.slice(indexHtml.indexOf('id="unifiedSubscriberModal"') >= 0 ? indexHtml.indexOf('unifiedSubscriberModal') : indexHtml.indexOf('function openUnifiedSubscriberModal'));
  assert.ok(unifiedModalHtml.includes('ملف وعمليات المشترك'));
});

test('New collection receipt modal shows only brief subscriber details and amount input', () => {
  const openPayLine = indexHtml.split(/\r?\n/).find((l) => l.startsWith('function openPayment('));
  assert.ok(openPayLine, 'openPayment must exist');
  assert.ok(openPayLine.includes('id="pCustBriefCard"'), 'Preset subscriber should render compact read-only brief details');
  assert.ok(openPayLine.includes('id="pAmount"'), 'Amount input must remain');
  assert.ok(openPayLine.includes('<input type="hidden" id="pDate"'), 'Date must be hidden so saving continues cleanly');
  assert.equal(openPayLine.includes('بداية رقم السند'), false, 'Receipt prefix meta line must be removed');
  assert.equal(openPayLine.includes('id="paymentCalcPreview"'), false, 'Balance preview box must be removed');
  assert.equal(openPayLine.includes('id="pOptSendMsg"'), false, 'Optional message checkbox must be removed');
  assert.equal(openPayLine.includes('تاريخ التحصيل'), false, 'Visible date label/field must be removed');
});

test('Post-receipt modal replaces green hero card with exact bordered collection receipt table', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  assert.ok(smartToolsJs.includes('function renderExactCollectionSlipHtml('));
  assert.ok(smartToolsJs.includes('rs-card rs-receipt-card'));
  assert.ok(smartToolsJs.includes('سند تحصيل'));
  assert.ok(smartToolsJs.includes('رقم السند:'));
  assert.ok(smartToolsJs.includes('تاريخ السند:'));
  assert.ok(smartToolsJs.includes('رقم الحساب:'));
  assert.ok(smartToolsJs.includes('اسم العميل:'));
  assert.ok(smartToolsJs.includes('المبلغ المستلم:'));
  assert.ok(smartToolsJs.includes('ريال يمني'));
  assert.ok(smartToolsJs.includes('الرصيد السابق:'));
  assert.ok(smartToolsJs.includes('الرصيد المتبقي:'));
  assert.ok(smartToolsJs.includes('المحصّل:'));
  assert.equal(smartToolsJs.includes('<div class="pr-hero">'), false, 'Old green .pr-hero card must be removed');
  assert.equal(smartToolsJs.includes('وقت الطباعة'), false, 'Must use تاريخ الطباعة instead of وقت الطباعة');
});

test('Cloud sync queue never gets stuck on syncing and Settings heading stays unclipped under sticky header', () => {
  const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');

  // flushOfflineQueue isolates errors, tracks hadOffline/hadError, avoids masking getDoc failures, and exits syncing in finally
  assert.ok(cloudSyncJs.includes('let hadOffline = false;'));
  assert.ok(cloudSyncJs.includes('let hadError = false;'));
  assert.ok(cloudSyncJs.includes('if (!alreadyExists && item.activity)'));
  assert.equal(cloudSyncJs.includes("getDoc(billRef), 5000).catch(() => null)"), false);
  assert.equal(cloudSyncJs.includes("getDoc(payRef), 5000).catch(() => null)"), false);
  assert.ok(cloudSyncJs.includes("else if (hadError) {\n      syncState = 'error';"));

  // REST fallback isolates per-item errors and persists completed IDs in finally
  assert.ok(cloudSyncJs.includes('const doneQueueIds = new Set();'));
  assert.ok(cloudSyncJs.includes('if (!alreadyUploaded && item.activity)'));
  assert.ok(cloudSyncJs.includes('writeOfflineQueue(readOfflineQueue().filter((it) => !doneQueueIds.has(it.queueId)));'));
  assert.ok(cloudSyncJs.includes('if (hadQueueError && remainingAfterRest > 0)'));

  // Queue badge and header button distinguish online vs offline and only show syncing when actually in flight
  assert.ok(cloudSyncJs.includes("const activelySyncing = Boolean(flushInFlight || pushInFlight || restFallbackSyncInFlight || syncState === 'syncing' || syncState === 'connecting');"));
  assert.ok(cloudSyncJs.includes('بانتظار المزامنة'));
  assert.ok(cloudSyncJs.includes('تعذرت مزامنتها — اضغط «مزامنة الآن»'));
  assert.ok(cloudSyncJs.includes('مزامنة (${pending})'));
  assert.ok(cloudSyncJs.includes('إعادة المزامنة (${pending})'));

  // pushLocalDiff does not overwrite error/offline back to synced and always refreshes UI in finally
  assert.ok(cloudSyncJs.includes("if (syncState !== 'error' && syncState !== 'offline' && pendingCountForStation(sid) === 0)"));
  assert.ok(cloudSyncJs.includes("if (!flushInFlight && !restFallbackSyncInFlight && syncState === 'syncing')"));

  // Settings panel scrolls to top and CSS reserves sticky header offset
  assert.ok(cloudSyncJs.includes("window.scrollTo({ top: 0, behavior: 'smooth' });"));
  assert.ok(indexHtml.includes('html{scroll-padding-top:68px}'));
  assert.ok(indexHtml.includes('.settings-section,#settings .heading{scroll-margin-top:68px}'));
  assert.ok(indexHtml.includes('html{scroll-padding-top:118px}'));
});

test('Collection receipt and reading invoice slips have dedicated dark mode overrides while PDFs stay white', () => {
  for (const rule of [
    'html.dark .rs-card{',
    'html.dark .rs-head{',
    'html.dark .rs-head .rs-station,html.dark .rs-head .rs-hline{',
    'html.dark .rs-title{',
    'html.dark .rs-tbl td{',
    'html.dark .rs-tbl td.rs-lbl,html.dark .rs-tbl td.rs-cur{',
    'html.dark .rs-tbl tr.rs-row-total td{',
    'html.dark .rs-tbl tr.rs-row-total td.rs-lbl{',
    'html.dark .rs-foot{',
  ]) {
    assert.ok(indexHtml.includes(rule), `Missing dark mode rule: ${rule}`);
  }
  const pdfTemplates = fs.readFileSync(path.join(publicDir, 'pdf_templates.js'), 'utf8');
  assert.equal(pdfTemplates.includes('html.dark .rs-card'), false, 'PDF templates must stay white for paper/PDF output');
});

test('Single subscriber with multiple collection receipts renders ALL receipts at full original size with only Print and Share boxes', () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // Verify CSS preserves 420px full original receipt size & removes 12-item drawer cap
  assert.ok(indexHtml.includes('.rs-multi-list{display:flex;flex-direction:column;align-items:center;gap:18px;width:100%}'));
  assert.ok(indexHtml.includes('.rs-multi-item{width:100%;max-width:420px;margin:0 auto;display:flex;flex-direction:column;gap:12px}'));
  assert.ok(indexHtml.includes('@media(min-width:960px){.sc-list-grid>.sc-card.is-open{grid-column:1 / -1}}'));
  assert.equal(smartToolsJs.includes('pays.slice(0, 12)'), false);
  assert.equal(smartToolsJs.includes('يتم عرض أحدث 12 سنداً'), false);

  const today = '2026-12-20';
  const payments = [];
  for (let i = 1; i <= 15; i++) {
    payments.push({
      id: 7000 + i,
      receipt: `IB-${String(i).padStart(4, '0')}`,
      customerId: 501,
      customerName: 'أحمد بن أحمد',
      amount: 1000 + i * 100,
      date: today,
      method: 'نقداً',
    });
  }
  const D = {
    settings: { name: 'محطة المنير', address: 'الصلبة' },
    customers: [{ id: 501, name: 'أحمد بن أحمد', meterNo: '1101054', phone: '777111222', balance: 2500 }],
    bills: [],
    payments,
  };

  let modalTitle = '';
  let modalBody = '';
  const domById = new Map();
  const makeEl = (id) => {
    if (!domById.has(id)) {
      domById.set(id, {
        id,
        innerHTML: '',
        style: { display: 'none' },
        classList: { add: () => {}, remove: () => {}, toggle: () => {} },
        closest: () => null,
        setAttribute: () => {},
        addEventListener: () => {},
      });
    }
    return domById.get(id);
  };

  const sandbox = {
    addEventListener: () => {},
    location: { protocol: 'https:', href: 'https://example.test/' },
    navigator: {},
    document: {
      addEventListener: () => {},
      getElementById: (id) => makeEl(id),
      querySelector: () => null,
      querySelectorAll: () => [],
      body: { classList: { add: () => {}, remove: () => {} } },
    },
    isCollectorMode: () => false,
    canToggleCustomerStatus: () => true,
    openModal: (t, b) => { modalTitle = t; modalBody = b; },
    showToast: () => {},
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

  // 1. Opening subscriber's receipts via modal renders ALL 15 receipts at full original .rs-card size
  tools.openCustomerReceiptsModal(501);
  assert.ok(modalTitle.includes('أحمد بن أحمد'));
  assert.ok(modalTitle.includes('(15)'));
  assert.equal((modalBody.match(/class="rs-card rs-receipt-card"/g) || []).length, 15);
  assert.equal((modalBody.match(/data-ps-role="print"/g) || []).length, 15);
  assert.equal((modalBody.match(/data-ps-role="share"/g) || []).length, 15);
  for (let i = 1; i <= 15; i++) {
    assert.ok(modalBody.includes(`IB-${String(i).padStart(4, '0')}`), `Receipt #${i} must be present`);
  }
  assert.equal(modalBody.includes('bt-printer-bar'), false);
  assert.equal(modalBody.includes('pr-foot-actions'), false);
  assert.equal(modalBody.includes('card-info-kv'), false);
  assert.equal(modalBody.includes('id="prWaPdfBtn"'), false);

  // 2. Clicking a specific receipt via openPaymentInfoModal also shows clean full receipt + all subscriber receipts (no card-info-kv / edit / delete boxes)
  modalBody = '';
  tools.openPaymentInfoModal(7005);
  assert.equal((modalBody.match(/class="rs-card rs-receipt-card"/g) || []).length, 15);
  assert.equal(modalBody.includes('card-info-kv'), false);
  assert.equal(modalBody.includes('bt-printer-bar'), false);
  assert.equal(modalBody.includes('pr-foot-actions'), false);

  // 3. Expanding السندات drawer in cash mode renders ALL 15 full-size .rs-card receipts with zero extra action boxes
  const drawerEl = makeEl('sc-drw-csh-501');
  tools.toggleCardReceipts('sc-drw-csh-501', 'csh:501', 501, null, 'cash');
  assert.equal((drawerEl.innerHTML.match(/class="rs-card rs-receipt-card"/g) || []).length, 15);
  assert.equal(drawerEl.innerHTML.includes('sc-rc-item'), false);
  assert.equal(drawerEl.innerHTML.includes('sc-drw-actions'), false);
  assert.equal(drawerEl.innerHTML.includes('sc-bill-mini'), false);
  assert.equal((drawerEl.innerHTML.match(/data-ps-role="print"/g) || []).length, 15);
  assert.equal((drawerEl.innerHTML.match(/data-ps-role="share"/g) || []).length, 15);

  // 4. Share panels in BOTH Reading Details and Collection Receipts exclude SMS textarea and phone edit/save box
  assert.equal(modalBody.includes('prPhoneInput'), false);
  assert.equal(modalBody.includes('prSavePhoneBtn'), false);
  assert.equal(modalBody.includes('prMsgText'), false);
  assert.equal(modalBody.includes('رقم هاتف المشترك'), false);
  assert.equal(modalBody.includes('حفظ الرقم'), false);
  assert.equal(modalBody.includes('نص رسالة SMS'), false);
  assert.ok(modalBody.includes('صورة إلى الواتساب'));
  assert.ok(modalBody.includes('إرسال SMS'));

  modalBody = '';
  tools.openPostReadingModal({
    id: 8801,
    customerId: 501,
    customerName: 'أحمد بن أحمد',
    meterNo: '1101054',
    previous: 100,
    current: 120,
    units: 20,
    amount: 4000,
    arrears: 2500,
    cycle: '2026-12',
    date: today,
  }, false);
  assert.equal(modalBody.includes('prPhoneInput'), false);
  assert.equal(modalBody.includes('prSavePhoneBtn'), false);
  assert.equal(modalBody.includes('prMsgText'), false);
  assert.equal(modalBody.includes('رقم هاتف المشترك'), false);
  assert.equal(modalBody.includes('حفظ الرقم'), false);
  assert.equal(modalBody.includes('نص رسالة SMS'), false);
  assert.ok(modalBody.includes('صورة إلى الواتساب'));
  assert.ok(modalBody.includes('إرسال SMS'));
});

test('Solar Systems (#solar) is ultra-simple: no analytics, lock/unlock, or monthly archive bureaucracy', () => {
  const solarJs = fs.readFileSync(path.join(publicDir, 'solar_systems.js'), 'utf8');
  const solarSection = indexHtml.match(/<section id="solar" class="page">[\s\S]*?<\/section>/);
  assert.ok(solarSection);
  assert.equal(solarSection[0].includes('openAnalyticsModal'), false);
  assert.equal(solarSection[0].includes('exportExcel'), false);
  assert.equal(solarSection[0].includes('solarMonthlyList'), false);
  assert.equal(solarSection[0].includes('الأرشيف الشهري'), false);

  assert.equal(solarJs.includes('openAnalyticsModal'), false);
  assert.equal(solarJs.includes('openUnlockModal'), false);
  assert.equal(solarJs.includes('pinMonthly'), false);
  assert.equal(solarJs.includes('فك التثبيت'), false);
  assert.ok(solarJs.includes('kWh'));

  const D = {
    solarSystems: [{ id: 'ss_1', name: 'منظومة السطح', note: '' }],
    solarReadings: [
      { id: 'sr_1', systemId: 'ss_1', kind: 'daily', cycle: '2026-11', date: '2026-11-30', reading: 1000 },
      { id: 'sr_2', systemId: 'ss_1', kind: 'daily', cycle: '2026-12', date: '2026-12-01', reading: 1250 },
      { id: 'sr_3', systemId: 'ss_1', kind: 'daily', cycle: '2026-12', date: '2026-12-05', reading: 1600 },
    ],
  };

  const domById = new Map();
  const makeEl = (id) => {
    if (!domById.has(id)) {
      domById.set(id, {
        id,
        innerHTML: '',
        textContent: '',
        value: id === 'solarCycle' ? '2026-12' : (id === 'solarSystemFilter' ? 'all' : ''),
        classList: { contains: () => true },
      });
    }
    return domById.get(id);
  };

  const sandbox = {
    almunirBackup: { getRawData: () => D },
    D,
    document: { getElementById: (id) => makeEl(id) },
    localDay: () => '2026-12-20',
    esc: (s) => String(s ?? ''),
    table: (cols, rows) => `<table><thead>${cols.join(',')}</thead><tbody>${rows.map((r) => r.join('|')).join('\n')}</tbody></table>`,
    isCollectorMode: () => false,
    matchesQuery: (h, q) => !q || String(h).includes(q),
  };
  sandbox.window = sandbox;
  vm.runInNewContext(solarJs, sandbox);

  const rows = sandbox.AlmunirSolar._computeDailyRows(D.solarReadings, D.solarSystems, '2026-12', 'all');
  assert.equal(rows.length, 2);
  // Newest first: Dec 5 (1600 - 1250 = +350), Dec 1 (1250 - 1000 = +250)
  assert.equal(rows[0].diffFromPrev, 350);
  assert.equal(rows[1].diffFromPrev, 250);

  sandbox.AlmunirSolar.render();
  const kpiHtml = makeEl('solarKpis').innerHTML;
  const gridHtml = makeEl('solarSystemsGrid').innerHTML;
  const dailyHtml = makeEl('solarDailyList').innerHTML;
  assert.ok(kpiHtml.includes('600'));
  assert.ok(gridHtml.includes('منظومة السطح'));
  assert.ok(gridHtml.includes('+600'));
  assert.ok(gridHtml.includes('المرجع الشهري'));
  assert.ok(gridHtml.includes('تثبيت المرجع'));
  assert.ok(gridHtml.includes('الفارق التلقائي'));
  assert.ok(dailyHtml.includes('+350'));
  assert.ok(dailyHtml.includes('+250'));
});

test('WhatsApp image sharing in readings and collection targets subscriber phone directly via QR/Cloud API, Android bridge, or guided QR auto-send modal', async () => {
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');

  // Server has NO WhatsApp linking routes or Baileys imports
  assert.equal(serverJs.includes("app.post('/api/whatsapp/send-image'"), false);
  assert.equal(serverJs.includes("app.post('/api/whatsapp/send-pdf'"), false);
  assert.equal(serverJs.includes('@whiskeysockets/baileys'), false);

  // index.html has NO WhatsApp QR linking UI/logic
  assert.equal(indexHtml.includes('openWhatsAppQrModal'), false);
  assert.equal(indexHtml.includes('isLinkedWhatsAppReady'), false);

  // Build sandbox for smart_tools.js
  const toasts = [];
  const modals = [];
  const history = [];

  const D = {
    settings: { name: 'المنير' },
    customers: [{ id: 1, name: 'خالد علي', phone: '٠٧٧٧١٢٣٤٥٦', balance: 5000, meterNo: 'M-11' }],
    bills: [{ id: 201, customerId: 1, customerName: 'خالد علي', cycle: '2026-12', previous: 100, current: 120, units: 20, amount: 5000, arrears: 0, invoiceNumber: '77' }],
    payments: [{ id: 301, receipt: 'RC-301', customerId: 1, customerName: 'خالد علي', amount: 2000, date: '2026-12-20', balanceBefore: 5000, balanceAfter: 3000 }],
  };

  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    Blob: class FakeBlob { constructor(parts, opts) { this.parts = parts; this.type = opts?.type; } },
    File: class FakeFile { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts?.type; } },
    URL: { createObjectURL: () => 'blob:mock-png', revokeObjectURL: () => {} },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    navigator: {
      onLine: true,
      share: async () => {},
      canShare: () => true,
    },
    recordWaHistory: (items) => { history.push(...items); },
    showToast: (m) => { toasts.push(String(m)); },
    openModal: (t, h) => { modals.push({ t, h }); },
    closeModal: () => {},
    isCollectorMode: () => false,
    document: {
      getElementById: () => null,
      addEventListener: () => {},
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, addEventListener: () => {}, setAttribute: () => {}, click: () => {}, remove: () => {} }),
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
    },
    AlmunirPDF: {
      renderInvoiceCardCanvas: () => ({ toDataURL: () => 'data:image/png;base64,aGVsbG8=' }),
      renderReceiptCardCanvas: () => ({ toDataURL: () => 'data:image/png;base64,d29ybGQ=' }),
    },
    money: (n) => `${n} ريال`,
    localDay: () => '2026-12-20',
    esc: (s) => String(s ?? ''),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.D = D;
  vm.runInNewContext(smartToolsJs, sandbox);

  // 1. Reading & payment image share directly downloads subscriber-named PNG & launches wa.me without any blocking confirmation modal
  const clickedUrls = [];
  const savedFiles = [];
  sandbox.document.createElement = () => {
    const el = { style: {}, download: '', href: '', addEventListener: () => {}, setAttribute: () => {}, remove: () => {} };
    el.click = () => {
      if (el.download) savedFiles.push({ download: el.download, href: el.href });
      if (el.href && el.href.startsWith('https://wa.me/')) clickedUrls.push(el.href);
    };
    return el;
  };
  const rOk = await sandbox.AlmunirTools.shareReadingWhatsAppImage(201);
  assert.equal(rOk, true);
  assert.equal(modals.length, 0, 'Direct WhatsApp share must not open a blocking confirmation modal');
  assert.equal(savedFiles.some((f) => f.download === 'خالد علي.png'), true);
  assert.equal(clickedUrls.some((u) => u.startsWith('https://wa.me/967777123456?text=')), true);

  // 2. Android bridge receives subscriber digits directly without linking
  const androidCalls = [];
  sandbox.AndroidApp = { shareImageToWhatsApp: (...args) => androidCalls.push(args) };
  await sandbox.AlmunirTools.sharePaymentWhatsAppImage(301);
  assert.equal(androidCalls.length, 1);
  assert.equal(androidCalls[0][2], '967777123456');
  assert.equal(androidCalls[0][1], 'خالد علي.png');
});

test('Compact backup strips redundant fields, gzip-compresses significantly smaller than pretty JSON, and restores both .json.gz and legacy .json', async () => {
  const autoBackupJs = fs.readFileSync(path.join(publicDir, 'auto_backup.js'), 'utf8');
  const driveBackupJs = fs.readFileSync(path.join(publicDir, 'drive_backup.js'), 'utf8');

  assert.ok(indexHtml.includes('function compactBackupValue('));
  assert.ok(indexHtml.includes('async function buildCompressedBackupArtifact('));
  assert.ok(indexHtml.includes('async function parseBackupBlobOrFile('));
  assert.equal(indexHtml.includes('id="accountBackupFile"'), false, 'Accounts book backup input must be removed from settings UI');
  assert.equal(indexHtml.includes('النسخ الاحتياطي والاستعادة (دفتر الحسابات والحساب الختامي فقط)'), false);
  assert.ok(autoBackupJs.includes('snap.gz = bytesToBase64(artifact.bytes)'));
  assert.ok(autoBackupJs.includes('readSnapshotObject(snap)'));
  assert.ok(driveBackupJs.includes('new Blob('));
  assert.ok(driveBackupJs.includes('parseBackupBytes'));

  // Extract compactBackupValue, stringifyCompactBackup, gzipCompressBytes, buildCompressedBackupArtifact, decompressBackupBytes, parseBackupBytes from index.html
  const fnMatch = indexHtml.match(/function compactBackupValue[\s\S]*?function downloadBinary\([^\n]+\}/);
  assert.ok(fnMatch, 'backup helpers block should exist in index.html');
  const sandbox = {
    TextEncoder,
    TextDecoder,
    Blob,
    Response,
    CompressionStream,
    DecompressionStream,
    Uint8Array,
    JSON,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    window: {},
  };
  vm.runInNewContext(fnMatch[0], sandbox);

  const samplePayload = {
    format: 'almunir-full-backup',
    version: 1,
    createdAt: '2026-12-21T00:00:00.000Z',
    station: 'محطة المنير',
    data: {
      settings: { name: 'محطة المنير', rate: 300, note: '' },
      customers: Array.from({ length: 80 }, (_, i) => ({
        id: i + 1,
        name: `مشترك رقم ${i + 1}`,
        accountNo: `11010${i}`,
        meterNo: `M-${i + 1}`,
        phone: '777123456',
        address: 'الحي الرئيسي',
        notes: '',
        group: '1',
        status: 'active',
        balance: 0,
        previousRead: 100,
        currentRead: 120,
      })),
      bills: Array.from({ length: 80 }, (_, i) => ({
        id: 1000 + i,
        customerId: i + 1,
        customerName: `مشترك رقم ${i + 1}`,
        cycle: '2026-12',
        previous: 100,
        current: 120,
        units: 20,
        rate: 300,
        amount: 6000,
        date: '2026-12-20',
      })),
      payments: Array.from({ length: 80 }, (_, i) => ({
        id: 2000 + i,
        receipt: `CL-000${i}`,
        customerId: i + 1,
        customerName: `مشترك رقم ${i + 1}`,
        amount: 6000,
        date: '2026-12-20',
        method: 'نقداً',
        note: '',
        refNo: '',
      })),
      expenses: [],
      incomes: [],
      operations: [],
      fuel: [],
      maintenance: [],
      waHistory: [],
      accounts: [{ id: 1, name: 'الصندوق الرئيسي', note: '' }],
      ledger: [{ id: 1, accountId: 1, type: 'credit', amount: 6000, date: '2026-12-20', note: '' }],
    },
  };

  const prettySize = new TextEncoder().encode(JSON.stringify(samplePayload, null, 2)).length;
  const artifact = await sandbox.buildCompressedBackupArtifact(samplePayload, 'نسخة-المنير-الكاملة-2026-12-21');
  assert.equal(artifact.gzipped, true);
  assert.equal(artifact.fileName, 'نسخة-المنير-الكاملة-2026-12-21.json.gz');
  assert.equal(artifact.mimeType, 'application/gzip');
  assert.ok(artifact.size < prettySize * 0.25, `expected compressed (${artifact.size}) to be <25% of pretty JSON (${prettySize})`);

  // Round-trip gzip restore preserves real zero values and drops empty arrays/strings
  const restoredGz = await sandbox.parseBackupBytes(artifact.bytes);
  assert.equal(restoredGz.format, 'almunir-full-backup');
  assert.equal(restoredGz.data.customers.length, 80);
  assert.equal(restoredGz.data.customers[0].balance, 0);
  assert.equal(restoredGz.data.customers[0].notes, undefined);
  assert.equal(restoredGz.data.expenses, undefined);
  assert.equal(restoredGz.data.waHistory, undefined);

  // Legacy uncompressed JSON still restores cleanly
  const legacyBytes = new TextEncoder().encode(JSON.stringify(samplePayload, null, 2));
  const restoredLegacy = await sandbox.parseBackupBytes(legacyBytes);
  assert.equal(restoredLegacy.data.payments.length, 80);
});

test('Full reset wipe() clears local queues/backups and triggers cloud wipe so old receipts and readings cannot resurrect', () => {
  const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');

  // index.html wipe() resets D, removes legacy & offline queue keys, and invokes AlmunirCloudSync.wipeStationCloudData()
  assert.ok(indexHtml.includes("['mnr','almunir_auto_backups_v1','almunir_offline_queue_v1','almunir_offline_dirty_v1','almunir_synced_hashes_v1'].forEach(k=>localStorage.removeItem(k))"));
  assert.ok(indexHtml.includes('window.AlmunirCloudSync.wipeStationCloudData()'));
  assert.ok(indexHtml.includes("cloudRes.reason==='offline'"));

  // cloud_sync.js defines and exports wipeStationCloudData covering all 8 station data subcollections and guarding push/pull during wipe
  assert.ok(cloudSyncJs.includes('let wipeInProgress = false;'));
  assert.ok(cloudSyncJs.includes('if (wipeInProgress) return;'));
  assert.ok(cloudSyncJs.includes('if (isApplyingRemote || wipeInProgress) return;'));
  assert.ok(cloudSyncJs.includes('async function wipeStationCloudData()'));
  for (const col of ['customers', 'bills', 'payments', 'accounts', 'ledger', 'energy', 'solarSystems', 'solarReadings']) {
    assert.ok(cloudSyncJs.includes(`'${col}'`), `cloud wipe must include ${col}`);
  }
  assert.ok(cloudSyncJs.includes("const allCloudCols = [...dataCols, 'activity'];"));
  assert.ok(cloudSyncJs.includes('async function clearActivityLogNow()'));
  assert.ok(cloudSyncJs.includes("getDocs(query(collection(db, 'stations', sid, colName), where('stationId', '==', sid)))"));
  assert.ok(cloudSyncJs.includes("getDocs(query(collection(db, 'stations', sid, 'activity'), where('stationId', '==', sid)))"));
  assert.ok(cloudSyncJs.includes('clearActivityLog,'));
  assert.ok(indexHtml.includes('id="csActClearAllBtn"'));
  assert.ok(indexHtml.includes('id="csActClearQuickBtn"'));
  assert.ok(cloudSyncJs.includes('locked: false'));
  assert.ok(cloudSyncJs.includes('wipeStationCloudData,'));
  const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('allow delete: if isValidId(stationId) && isValidId(logId) && (isStationAdmin(stationId) || isBootstrappedAdmin());'));
});

test('Employee code auto-generates immediately and stays unique even with colliding Arabic names', () => {
  const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');

  assert.ok(indexHtml.includes('id="csAddStaffDetails" ontoggle="if(this.open)window.AlmunirCloudSync?.refreshStaffCodeSuggestion?.(false)"'));
  assert.ok(indexHtml.includes('window.AlmunirCloudSync.refreshStaffCodeSuggestion(false)'));
  assert.ok(indexHtml.includes('رمز السند (تلقائي)'));
  assert.ok(cloudSyncJs.includes('function getUsedCollectorCodes('));
  assert.ok(cloudSyncJs.includes('function ensureStaffCodeInputFilled('));
  assert.ok(cloudSyncJs.includes('suggestUniqueCollectorCode: suggestCollectorCode'));
  assert.ok(cloudSyncJs.includes('refreshStaffCodeSuggestion: ensureStaffCodeInputFilled'));
  assert.ok(cloudSyncJs.includes('ensureStaffCodeInputFilled(true);'));

  // Extract getUsedCollectorCodes + suggestCollectorCode + normalize helpers from cloud_sync.js and test uniqueness
  const fnMatch = cloudSyncJs.match(/function getUsedCollectorCodes[\s\S]*?function ensureStaffCodeInputFilled/);
  assert.ok(fnMatch, 'suggestCollectorCode block should exist in cloud_sync.js');
  const codeBody = fnMatch[0].replace(/function ensureStaffCodeInputFilled$/, '');

  const membersList = [
    { uid: 'u1', status: 'active', collectorCode: 'AH' },
    { uid: 'u2', status: 'active', collectorCode: 'CL' },
    { uid: 'u3', status: 'active', collectorCode: 'CA' },
  ];
  const invitesList = [
    { status: 'pending', collectorCode: 'AB' },
  ];
  const sandbox = {
    membersList,
    invitesList,
    normalizeGroupCode: (v) => (['1', '2', '3', '4'].includes(String(v ?? '').trim()) ? String(v).trim() : ''),
    normalizeCollectorCode: (v) => String(v ?? '').replace(/\s+/g, '').trim().slice(0, 24).toUpperCase(),
    window: {
      deriveCollectorInitials: (name, _e, fb) => (String(name || '').includes('أحمد') ? 'AH' : (fb || 'CL')),
    },
  };
  vm.runInNewContext(codeBody, sandbox);

  // Empty name for collector immediately skips taken CL & CA -> CB
  const c1 = sandbox.suggestCollectorCode('collector', '', '');
  assert.equal(c1, 'CB');
  assert.equal(membersList.some((m) => m.collectorCode === c1), false);

  // Colliding Arabic name أحمد skips taken AH and AB -> AA
  const c2 = sandbox.suggestCollectorCode('collector', '', 'أحمد');
  assert.equal(c2, 'AA');
  assert.notEqual(c2, 'AH');
  assert.notEqual(c2, 'AB');

  // Role-specific default for editor (accountant)
  const c3 = sandbox.suggestCollectorCode('editor', '', '');
  assert.equal(c3, 'AC');
});

test('flushOfflineQueue normalizes bootstrapped owner actorRole, refreshes stale token, isolates failed batch ops, and reports exact path', () => {
  const cloudSyncJs = fs.readFileSync(path.join(publicDir, 'cloud_sync.js'), 'utf8');

  assert.ok(cloudSyncJs.includes("const effectiveActorRole = isBootstrappedAdmin(currentUser) ? 'owner' : (myRole || 'editor');"));
  assert.ok(cloudSyncJs.includes('const cleanAct = sanitizeActivityLog(item.activity, sid, currentUser, effectiveActorRole);'));
  assert.ok(cloudSyncJs.includes('currentUser.getIdToken(true)'));
  assert.ok(cloudSyncJs.includes('handleFirestoreError(err, errOpType, errPath);'));
  assert.ok(cloudSyncJs.includes('const billPath = `stations/${sid}/bills/${cleanBill.id}`;'));
  assert.ok(cloudSyncJs.includes('const custPath = `stations/${sid}/customers/${cid}`;'));
  assert.ok(cloudSyncJs.includes('const actPath = `stations/${sid}/activity/${cleanAct.id}`;'));
  assert.ok(cloudSyncJs.includes("const pinnedRole = isBootstrappedAdmin(user) ? 'owner' : pinnedSession.role;"));
  assert.ok(cloudSyncJs.includes("const effectiveRestRole = isOwnerEmail ? 'owner' : role;"));
  assert.ok(cloudSyncJs.includes('async function flushOfflineQueue() {\n  if (wipeInProgress) return;'));
});

test('Data & Reports (#customers) integrates with app theme/layout and preserves 7-action menu, 3-column Readings/Collections sheets, and Debt filter form', () => {
  const custMatch = indexHtml.match(/<section id="customers" class="page">([\s\S]*?)<\/section>/);
  assert.ok(custMatch, 'customers section must exist');
  const custHtml = custMatch[1];

  assert.ok(custHtml.includes('id="orMainMenuScreen"'), 'Main menu screen must exist');
  assert.ok(custHtml.includes('class="or-menu-grid"'), 'Main menu must use responsive grid matching app cards');
  const menuBtns = Array.from(custHtml.matchAll(/class="or-menu-title">([^<]+)</g)).map((m) => m[1].trim());
  assert.deepEqual(menuBtns, [
    'القراءات',
    'التحصيل',
    'المديونية',
    'اضافة خصم',
    'إضافة مشترك',
    'تعديل مشترك',
    'كشف حساب',
  ]);
  assert.ok(custHtml.includes('id="orTopFilterRow"'), 'Compact date filter row must exist');
  assert.ok(custHtml.includes('id="orDebtFilterPanel"'), 'Debt filter form must exist');
  assert.ok(custHtml.includes('AlmunirOwnerReports.openDebtGroupsModal()'), 'Debt groups picker button must be wired');
  assert.ok(custHtml.includes('AlmunirOwnerReports.openDebtCycleModal()'), 'Debt cycle picker button must be wired');
  assert.ok(custHtml.includes('AlmunirOwnerReports.openDebtCustomerModal()'), 'Debt customer picker button must be wired');
  assert.ok(custHtml.includes('id="orDebtStatusActive"') && custHtml.includes('id="orDebtStatusClosed"'), 'Active and closed checkboxes must exist');
  assert.ok(custHtml.includes('id="orShowDebtBtn"') && custHtml.includes('عرض المديونية'), 'Show Debt CTA button must exist');
  assert.ok(custHtml.includes('AlmunirOwnerReports.printCurrentReport()'), 'PDF export button must be wired');
  for (const emoji of ['➕', '👤', '📅', '📄']) {
    assert.equal(custHtml.includes(emoji), false, `Raw emoji ${emoji} must not appear in action buttons`);
  }
});

test('Collector reports flow: Menu -> Readings (kWh), Collections (riyal), and Debt filters with drill-down', () => {
  const orJs = fs.readFileSync(path.join(publicDir, 'owner_reports.js'), 'utf8');
  const makeEl = (id, value = '', checked = false) => ({
    id,
    value,
    innerHTML: '',
    textContent: '',
    checked,
    dataset: {},
    style: { display: '' },
    classList: {
      _set: new Set(['active']),
      toggle(c, f) { if (f === undefined) { if (this._set.has(c)) this._set.delete(c); else this._set.add(c); } else if (f) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); },
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
    },
    closest() { return { id: 'customers', classList: { contains: () => true } }; },
  });

  const els = new Map([
    ['orMainMenuScreen', makeEl('orMainMenuScreen')],
    ['ownerReports', makeEl('ownerReports')],
    ['orScreenTitle', makeEl('orScreenTitle')],
    ['orPdfBarBtn', makeEl('orPdfBarBtn')],
    ['orRefreshBarBtn', makeEl('orRefreshBarBtn')],
    ['orTopFilterRow', makeEl('orTopFilterRow')],
    ['orDebtFilterPanel', makeEl('orDebtFilterPanel')],
    ['orDebtResultsBar', makeEl('orDebtResultsBar')],
    ['orDebtResultsSummary', makeEl('orDebtResultsSummary')],
    ['orFrom', makeEl('orFrom', '2026-12-01')],
    ['orTo', makeEl('orTo', '2026-12-10')],
    ['orDebtFrom', makeEl('orDebtFrom', '2026-12-01')],
    ['orDebtTo', makeEl('orDebtTo', '2026-12-10')],
    ['orDebtGroupsText', makeEl('orDebtGroupsText')],
    ['orDebtCycleText', makeEl('orDebtCycleText')],
    ['orDebtCustomerText', makeEl('orDebtCustomerText')],
    ['orDebtStatusActive', makeEl('orDebtStatusActive', '', true)],
    ['orDebtStatusClosed', makeEl('orDebtStatusClosed', '', false)],
    ['orCollector', makeEl('orCollector', 'all')],
    ['orGroup', makeEl('orGroup', 'all')],
    ['orPayKind', makeEl('orPayKind', 'all')],
    ['orDateMode', makeEl('orDateMode', 'date')],
    ['orSearch', makeEl('orSearch', '')],
    ['orBody', makeEl('orBody')],
    ['orFooterBar', makeEl('orFooterBar')],
  ]);

  const localStore = new Map();
  const win = {
    D: {
      customers: [
        { id: 'c1', name: 'مشترك 1', group: '1', meterNo: 'M1', balance: 4000, status: 'active' },
        { id: 'c2', name: 'مشترك 2', group: '2', meterNo: 'M2', balance: 1500, status: 'active' },
        { id: 'c3', name: 'مشترك مغلق', group: '2', meterNo: 'M3', balance: 900, status: 'suspended' },
      ],
      bills: [
        { id: 'b1', customerId: 'c1', customerName: 'مشترك 1', date: '2026-12-05', cycle: '2026-12', units: 20, amount: 5000, _updatedBy: 'u1' },
        { id: 'b_old', customerId: 'c1', customerName: 'مشترك 1', date: '2026-11-20', cycle: '2026-11', units: 10, amount: 2500, _updatedBy: 'u1' },
        { id: 'b2', customerId: 'c2', customerName: 'مشترك 2', date: '2026-12-06', cycle: '2026-12', units: 10, amount: 2500, _updatedBy: 'u2' },
      ],
      payments: [
        { id: 'p1', customerId: 'c1', customerName: 'مشترك 1', date: '2026-12-07', amount: 1000, method: 'نقد', receipt: '101', _updatedBy: 'u1' },
        { id: 'p_old', customerId: 'c1', customerName: 'مشترك 1', date: '2026-11-25', amount: 500, method: 'نقد', receipt: '099', _updatedBy: 'u1' },
        { id: 'p2', customerId: 'c2', customerName: 'مشترك 2', date: '2026-12-08', amount: 1000, method: 'نقد', receipt: '102', _updatedBy: 'u2' },
      ],
      settings: {},
    },
    AlmunirCloudSync: {
      getMembersList: () => [
        { uid: 'u1', displayName: 'أحمد المحصل', role: 'collector', assignedGroup: '1', collectorCode: 'AH' },
        { uid: 'u2', displayName: 'خالد المحصل', role: 'collector', assignedGroup: '2', collectorCode: 'KH' },
      ],
    },
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => localStore.set(k, String(v)),
    },
    closeModal: () => {},
    openModal: () => {},
    document: {
      getElementById: (id) => els.get(id) || null,
      querySelectorAll: () => [],
    },
    isCollectorMode: () => false,
  };
  win.window = win;

  vm.runInNewContext(orJs, win);

  // Initial state renders 7-button main menu
  win.AlmunirOwnerReports.render({ force: true });
  assert.equal(els.get('orMainMenuScreen').style.display, 'block');
  assert.equal(els.get('ownerReports').style.display, 'none');

  // 1. Open Readings screen (القراءات) -> 3 columns with kWh units + كيلو footer
  win.AlmunirOwnerReports.openReportScreen('readings_summary');
  win.AlmunirOwnerReports.onCustomDate();
  assert.equal(els.get('orMainMenuScreen').style.display, 'none');
  assert.equal(els.get('ownerReports').style.display, 'block');
  assert.equal(els.get('orScreenTitle').textContent, 'القراءات');
  assert.ok(els.get('orBody').innerHTML.includes('أحمد المحصل') && els.get('orBody').innerHTML.includes('>20<'));
  assert.equal(els.get('orBody').innerHTML.includes('>30<'), false, 'Out-of-range reading units must not be included');
  assert.ok(els.get('orFooterBar').innerHTML.includes('إجمالي القراءات') && els.get('orFooterBar').innerHTML.includes('30') && els.get('orFooterBar').innerHTML.includes('كيلو'));

  // 2. Open Collections screen (المحصلين) -> 3 columns with collected amounts + ريال footer
  win.AlmunirOwnerReports.openReportScreen('summary');
  assert.equal(els.get('orScreenTitle').textContent, 'المحصلين');
  assert.ok(els.get('orBody').innerHTML.includes('أحمد المحصل') && els.get('orBody').innerHTML.includes('1,000'));
  assert.ok(els.get('orFooterBar').innerHTML.includes('إجمالي التحصيل') && els.get('orFooterBar').innerHTML.includes('2,000'));

  // 3. Open Debt screen -> starts on Debt filter form, then "عرض المديونية" shows results
  win.AlmunirOwnerReports.openReportScreen('overdue');
  assert.equal(els.get('orScreenTitle').textContent, 'تقارير المديونية');
  assert.equal(els.get('orDebtFilterPanel').style.display, 'flex');
  assert.equal(els.get('orRefreshBarBtn').style.display, 'inline-flex');
  assert.equal(els.get('orBody').style.display, 'none');

  win.AlmunirOwnerReports.showDebtReport();
  assert.equal(els.get('orDebtFilterPanel').style.display, 'none');
  assert.equal(els.get('orBody').style.display, 'block');
  assert.ok(els.get('orBody').innerHTML.includes('+4,000'), 'Collector u1 period debt (+4,000) must appear');
  assert.ok(els.get('orBody').innerHTML.includes('+1,500'), 'Collector u2 period debt (+1,500) must appear');
  assert.ok(els.get('orFooterBar').innerHTML.includes('5,500'), 'Suspended subscriber c3 (900) excluded when only شغال is checked');

  // Drill into collector u1 inside Debt tab
  win.AlmunirOwnerReports.drillIntoCollector('u:u1');
  assert.ok(els.get('orBody').innerHTML.includes('مشترك 1') && els.get('orBody').innerHTML.includes('فوترة الفترة'));
  assert.equal(els.get('orBody').innerHTML.includes('مشترك 2'), false);

  // Back from drilldown -> Collector debt summary -> Back -> Debt Filter Form -> Back -> Main Menu
  win.AlmunirOwnerReports.handleBackBtn();
  assert.ok(els.get('orBody').innerHTML.includes('أحمد المحصل'));
  win.AlmunirOwnerReports.handleBackBtn();
  assert.equal(els.get('orDebtFilterPanel').style.display, 'flex');
  win.AlmunirOwnerReports.handleBackBtn();
  assert.equal(els.get('orMainMenuScreen').style.display, 'block');

  // Filter Debt by single customer and closed status
  win.AlmunirOwnerReports.openReportScreen('overdue');
  els.get('orDebtStatusClosed').checked = true;
  win.AlmunirOwnerReports.onDebtStatusChange();
  win.AlmunirOwnerReports._pickDebtCustomer('c3');
  assert.equal(els.get('orDebtCustomerText').textContent, 'مشترك مغلق');
  win.AlmunirOwnerReports.showDebtReport();
  assert.ok(els.get('orBody').innerHTML.includes('مشترك مغلق') && els.get('orFooterBar').innerHTML.includes('900'));
});

test('Double-entry multi-currency accounting engine, reports, RBAC audit, and Arabic ESC/POS thermal specs work accurately', () => {
  const accountingProJs = fs.readFileSync(path.join(publicDir, 'accounting_pro.js'), 'utf8');
  const thermalPrinterJs = fs.readFileSync(path.join(publicDir, 'thermal_printer.js'), 'utf8');

  const D = {
    settings: { name: 'المنير', accountPolicy: { restrictAccountantDelete: false } },
    accounts: [
      { id: 1, code: '11101', name: 'الصندوق الرئيسي', category: 'cash', nature: 'debit', phone: '', archived: false },
      { id: 2, code: '11201', name: 'البنك السعودي', category: 'bank', nature: 'debit', phone: '', archived: false },
      { id: 3, code: '41101', name: 'إيرادات مبيعات الطاقة', category: 'revenue', nature: 'credit', phone: '', archived: false },
      { id: 4, code: '51101', name: 'مصروفات تشغيل', category: 'expense', nature: 'debit', phone: '', archived: false },
    ],
    currencies: [
      { id: 'cur_YER', code: 'YER', name: 'ريال يمني', symbol: 'ر.ي', rate: 1, isBase: true, isActive: true },
      { id: 'cur_SAR', code: 'SAR', name: 'ريال سعودي', symbol: 'ر.س', rate: 140, isBase: false, isActive: true },
    ],
    ledger: [
      {
        id: 101,
        voucherNo: 'REC-0001',
        voucherType: 'receipt',
        accountId: 1,
        type: 'debit',
        currency: 'YER',
        foreignAmount: 50000,
        exchangeRate: 1,
        amount: 50000,
        date: '2026-12-01',
        note: 'تحصيل كهرباء',
        actorName: 'المدير',
        actorRole: 'owner',
        archived: false,
      },
      {
        id: 102,
        voucherNo: 'REC-0001',
        voucherType: 'receipt',
        accountId: 3,
        type: 'credit',
        currency: 'YER',
        foreignAmount: 50000,
        exchangeRate: 1,
        amount: 50000,
        date: '2026-12-01',
        note: 'تحصيل كهرباء',
        actorName: 'المدير',
        actorRole: 'owner',
        archived: false,
      },
      {
        id: 103,
        voucherNo: 'JRN-0001',
        voucherType: 'journal',
        accountId: 2,
        type: 'debit',
        currency: 'SAR',
        foreignAmount: 100,
        exchangeRate: 140,
        amount: 14000,
        date: '2026-12-05',
        note: 'إيداع بنكي',
        actorName: 'المدير',
        actorRole: 'owner',
        archived: false,
      },
      {
        id: 104,
        voucherNo: 'JRN-0001',
        voucherType: 'journal',
        accountId: 1,
        type: 'credit',
        currency: 'SAR',
        foreignAmount: 100,
        exchangeRate: 140,
        amount: 14000,
        date: '2026-12-05',
        note: 'إيداع بنكي',
        actorName: 'المدير',
        actorRole: 'owner',
        archived: false,
      },
    ],
    accountAudit: [],
  };

  const accSandbox = {
    document: { getElementById: () => null },
    navigator: { onLine: true },
    D,
    AlmunirCloudSync: {
      isConnected: () => false,
      getRole: () => 'owner',
      getUserDisplayName: () => 'المدير العام',
      getMembersList: () => [],
    },
    money: (n) => `${n} ر.ي`,
    localDay: () => '2026-12-20',
    esc: (s) => String(s ?? ''),
    normSearch: helpers.normSearch,
    matchesQuery: helpers.matchesQuery,
  };
  accSandbox.window = accSandbox;
  accSandbox.globalThis = accSandbox;
  vm.runInNewContext(accountingProJs, accSandbox);

  const pro = accSandbox.AlmunirAccountingPro;
  assert.ok(pro, 'AlmunirAccountingPro must initialize');

  // Double-entry balance validation in base currency across multi-currency lines
  const balancedCheck = pro.validateBalancedVoucherLines([
    { accountId: 2, type: 'debit', foreignAmount: 100, currency: 'SAR', exchangeRate: 140 },
    { accountId: 1, type: 'credit', foreignAmount: 14000, currency: 'YER', exchangeRate: 1 },
  ], D);
  assert.equal(balancedCheck.ok, true);
  assert.equal(balancedCheck.debitBaseC, balancedCheck.creditBaseC);

  const unbalancedCheck = pro.validateBalancedVoucherLines([
    { accountId: 2, type: 'debit', foreignAmount: 100, currency: 'SAR', exchangeRate: 140 },
    { accountId: 1, type: 'credit', foreignAmount: 10000, currency: 'YER', exchangeRate: 1 },
  ], D);
  assert.equal(unbalancedCheck.ok, false);

  // Per-currency tracking + Trial Balance + Income Statement + Balance Sheet
  const cashStats = pro.computeAccountStats(1, {}, D);
  assert.ok(cashStats);
  assert.equal(cashStats.currencies.find((c) => c.currency === 'YER').debitForeignC, 5000000);
  assert.equal(cashStats.currencies.find((c) => c.currency === 'SAR').creditForeignC, 10000);

  const reports = pro.computeFinancialReports('', '', {}, D);
  assert.equal(reports.trialBalance.isBalanced, true);
  assert.equal(reports.trialBalance.balDebitC, reports.trialBalance.balCreditC);
  assert.equal(reports.incomeStatement.totalRevenueC, 5000000);
  assert.equal(reports.incomeStatement.netProfitC, 5000000);
  assert.equal(reports.balanceSheet.isBalanced, true);

  // Accounts-book backup UI buttons must NOT be present in governance pane
  assert.equal(accountingProJs.includes('onclick="backup()"'), false);
  assert.equal(accountingProJs.includes('accountImportFile'), false);

  // Arabic ESC/POS thermal specs for voucher & account statement
  const tpSandbox = {
    document: { addEventListener: () => {}, getElementById: () => null },
    localStorage: { getItem: () => null, setItem: () => {} },
    navigator: {},
    D,
    money: (n) => `${n} ر.ي`,
    showToast: () => {},
  };
  tpSandbox.window = tpSandbox;
  tpSandbox.globalThis = tpSandbox;
  vm.runInNewContext(thermalPrinterJs, tpSandbox);

  assert.ok(tpSandbox.AlmunirThermal, 'AlmunirThermal global alias must be exposed');
  const vouchers = pro.groupVouchers(D);
  const vSpec = tpSandbox.AlmunirThermal.buildVoucherSpec(vouchers[0], D.settings);
  assert.ok(vSpec.bannerTitle.includes('سند') || vSpec.bannerTitle.includes('قيد'));
  assert.ok(vSpec.rows.some((r) => String(r.value).includes('14,000') || String(r.value).includes('50,000')));

  const stmtData = pro.buildStatementData(D.accounts[0], D, {});
  const sSpec = tpSandbox.AlmunirThermal.buildAccountStatementSpec(D.accounts[0], stmtData, D.settings);
  assert.equal(sSpec.bannerTitle, 'كشف حساب مختصر');
  assert.ok(sSpec.rows.some((r) => r.value === 'الصندوق الرئيسي'));
});

test('Collector sequential receipts, subscriber monthly subscription, direct WhatsApp/SMS normalization, collector lockout hooks, and modal anti-overlap CSS work end to end', () => {
  // 1. Per-collector independent sequential receipt numbering (ignores 7-digit timestamp legacy receipts)
  const seqBlock = indexHtml.match(/function _receiptSeqStoreKey[\s\S]*?function commitCollectorReceiptSeq\([\s\S]*?\}\s*(?=function |let |const )/);
  assert.ok(seqBlock, 'Receipt sequence helpers must exist in index.html');
  const store = new Map();
  const seqSandbox = {
    D: {
      payments: [
        { id: 1, receipt: 'AH-0001', collectorCode: 'AH', _updatedBy: 'u_ah' },
        { id: 2, receipt: 'AH-0002', collectorCode: 'AH', _updatedBy: 'u_ah' },
        { id: 3, receipt: 'AH-1765999999', collectorCode: 'AH', _updatedBy: 'u_ah' },
        { id: 4, receipt: 'IB-0005', collectorCode: 'IB', _updatedBy: 'u_ib' },
      ],
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    AlmunirCloudSync: {
      getStationId: () => 'st1',
      getUserUid: () => 'u_ah',
      getCollectorCode: () => 'AH',
    },
    getMyCollectorCode: () => 'AH',
  };
  seqSandbox.window = seqSandbox;
  vm.runInNewContext(seqBlock[0], seqSandbox);

  const nextAh = seqSandbox.nextCollectorReceiptNo('AH', 'u_ah');
  assert.equal(nextAh, 'AH-0003');
  seqSandbox.commitCollectorReceiptSeq(nextAh, 'u_ah');
  assert.equal(seqSandbox.nextCollectorReceiptNo('AH', 'u_ah'), 'AH-0004');
  assert.equal(seqSandbox.nextCollectorReceiptNo('KM', 'u_km'), 'KM-0001');
  assert.equal(seqSandbox.nextCollectorReceiptNo('IB', 'u_ib'), 'IB-0006');

  // 2. Subscriber monthly subscription fields and bill calculation wiring
  assert.ok(indexHtml.includes('id="cSubscription"'));
  assert.ok(indexHtml.includes('id="uCustSubscription"'));
  assert.ok(indexHtml.includes('id="uReadSub"'));
  assert.ok(indexHtml.includes('id="ebSub"'));
  assert.ok(indexHtml.includes('subscription:subFee'));
  assert.ok(indexHtml.includes('fromCents(amountCents(energyAmt)+amountCents(subFee))'));

  // 3. Arabic-Indic numeral normalization in phoneDigits / SMS helpers & subscriber name display in SMS picker
  assert.ok(indexHtml.includes('0x0660'));
  assert.ok(indexHtml.includes("esc(x.name||'مشترك')"));
  const smartToolsJs = fs.readFileSync(path.join(publicDir, 'smart_tools.js'), 'utf8');
  assert.ok(smartToolsJs.includes('cleanSmsPhone'));
  assert.ok(smartToolsJs.includes('normalizeLatinDigits'));

  // 4. Immediate collector termination on delete/suspend in cloud_sync.js
  assert.ok(cloudSyncJs.includes("err?.code === 'permission-denied'"));
  assert.ok(cloudSyncJs.includes('async function checkCollectorMembershipNow('));
  assert.ok(cloudSyncJs.includes("window.addEventListener('online'"));
  assert.ok(cloudSyncJs.includes("document.addEventListener('visibilitychange'"));
  assert.ok(cloudSyncJs.includes('window.closeModal?.()'));
  assert.ok(cloudSyncJs.includes("window.applyRoleUI?.('')"));

  // 5. Modal / picker anti-overlap CSS fixes
  assert.match(indexHtml, /\.pay-pinned-head\{position:static;z-index:auto/);
  assert.ok(indexHtml.includes('max-height:min(190px,28dvh)'));
  assert.ok(indexHtml.includes('.modalbox .formgrid'));
});




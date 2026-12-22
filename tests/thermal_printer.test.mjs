import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const printerCode = fs.readFileSync(path.join(rootDir, 'public', 'thermal_printer.js'), 'utf8');

function loadPrinterModule() {
  const sandbox = {
    window: undefined,
    globalThis: {},
    navigator: {},
    localStorage: {
      getItem: () => null,
      setItem: () => {},
    },
    Uint8Array,
    Uint8ClampedArray,
    Array,
    Math,
    Number,
    String,
    Boolean,
    Set,
    Date,
    JSON,
    Promise,
    Error,
    setTimeout,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(printerCode, sandbox, { filename: 'public/thermal_printer.js' });
  return sandbox.AlmunirPrinter;
}

const printer = loadPrinterModule();

test('getPaperDots returns accurate widths for 58mm and 80mm thermal paper', () => {
  const p58 = printer.getPaperDots(58);
  assert.equal(p58.paperMm, 58);
  assert.equal(p58.widthPx, 384);
  assert.equal(p58.widthBytes, 48);

  const p80 = printer.getPaperDots(80);
  assert.equal(p80.paperMm, 80);
  assert.equal(p80.widthPx, 576);
  assert.equal(p80.widthBytes, 72);

  // Unknown size safely defaults to 58mm
  const pDef = printer.getPaperDots(99);
  assert.equal(pDef.paperMm, 58);
  assert.equal(pDef.widthPx, 384);
});

test('rgbaToMonochromeBytes packs dark pixels MSB-first and keeps white pixels zero', () => {
  // 8x2 RGBA grid: row 0 = [black, white, black, white, white, white, white, black] -> 0b10100001 = 0xA1
  // row 1 = all white -> 0x00
  const rgba = new Uint8ClampedArray(8 * 2 * 4);
  const setPx = (x, y, r, g, b, a = 255) => {
    const idx = (y * 8 + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 8; x++) setPx(x, y, 255, 255, 255, 255);
  }
  setPx(0, 0, 0, 0, 0, 255);
  setPx(2, 0, 10, 10, 10, 255);
  setPx(7, 0, 30, 30, 30, 255);

  const mono = printer.rgbaToMonochromeBytes(rgba, 8, 2, 148);
  assert.equal(mono.widthBytes, 1);
  assert.equal(mono.height, 2);
  assert.deepEqual(Array.from(mono.bytes), [0b10100001, 0x00]);
});

test('buildEscPosRasterPayload prepends ESC @, GS v 0 header, feed, and optional cut', () => {
  const mono = new Uint8Array([0xff, 0x00, 0xaa, 0x55]); // 2 bytes/row * 2 rows
  const withCut = printer.buildEscPosRasterPayload(mono, 48, 300, { feedLines: 4, autoCut: true });

  // ESC @
  assert.equal(withCut[0], 0x1b);
  assert.equal(withCut[1], 0x40);
  // GS v 0 m=0 xL=48 xH=0 yL=(300&0xff=44) yH=(300>>8=1)
  assert.deepEqual(Array.from(withCut.slice(2, 10)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 44, 1]);
  // Raster payload
  assert.deepEqual(Array.from(withCut.slice(10, 14)), [0xff, 0x00, 0xaa, 0x55]);
  // Feed + Cut
  assert.deepEqual(Array.from(withCut.slice(14)), [0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0x00]);

  const noCut = printer.buildEscPosRasterPayload(mono, 48, 10, { feedLines: 2, autoCut: false });
  assert.deepEqual(Array.from(noCut.slice(-3)), [0x1b, 0x64, 2]);
});

test('chunkBytes splits ESC/POS buffer cleanly into MTU chunks', () => {
  const buf = new Uint8Array(300).fill(7);
  const chunks = printer.chunkBytes(buf, 128);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 128);
  assert.equal(chunks[1].length, 128);
  assert.equal(chunks[2].length, 44);
});

test('buildReadingSpec and buildReceiptSpec produce clear, accurate Arabic thermal receipt specs', () => {
  const bill = {
    id: 10025,
    invoiceNumber: '0025',
    cycle: '2026-12',
    date: '2026-12-20',
    previous: 120,
    current: 150,
    units: 30,
    amount: 9000,
    arrears: 2000,
    meterNo: 'M-44',
    customerName: 'سالم علي',
  };
  const cust = { id: 1, name: 'سالم علي', phone: '770001122', accountNo: 'A-12', meterNo: 'M-44', balance: 11000 };
  const rSpec = printer.buildReadingSpec(bill, cust, { name: 'المنير', delegateName: 'أحمد' });
  assert.ok(rSpec.bannerTitle.includes('فاتورة استهلاك الكهرباء'));
  assert.equal(rSpec.rows.find((r) => r.label === 'الاستهلاك:')?.value, '30 kWh');
  assert.equal(rSpec.rows.find((r) => r.label === 'قيمة الاستهلاك:')?.value, '9,000 ريال');
  assert.equal(rSpec.rows.find((r) => r.label === 'المديونية السابقة:')?.value, '2,000 ريال');
  assert.equal(rSpec.rows.find((r) => r.isTotal)?.value, '11,000 ريال');
  assert.equal(rSpec.rows.find((r) => r.label === 'تاريخ الفاتورة:')?.value, '20-12-2026');
  assert.equal(rSpec.rows.find((r) => r.label === 'تاريخ الفاتورة:')?.ltr, true);

  const pay = {
    id: 901,
    receipt: 'AH-123456',
    amount: 5000,
    date: '2026-12-20',
    customerName: 'سالم علي',
    balanceBefore: 11000,
    balanceAfter: 6000,
    collectorName: 'أحمد',
  };
  const pSpec = printer.buildReceiptSpec(pay, cust, { name: 'المنير' });
  assert.ok(pSpec.bannerTitle.includes('سند قبض نقدي'));
  assert.equal(pSpec.rows.find((r) => r.label === 'رقم السند:')?.value, 'AH-123456');
  assert.equal(pSpec.rows.find((r) => r.label === 'الرصيد السابق:')?.value, '11,000 ريال');
  assert.equal(pSpec.rows.find((r) => r.label === 'المتبقي بعد السند:')?.value, '6,000 ريال');
  assert.equal(pSpec.rows.find((r) => r.isTotal)?.value, '5,000 ريال');
  assert.equal(printer.openSettingsModal(), false);

  const rSpecPrev = printer.buildReadingSpec(
    { id: 10026, cycle: '2026-12', date: '2026-12-20', previous: 120, current: 145, units: 25, amount: 13500, previousBalance: 5000, totalDue: 18500 },
    { id: 2, name: 'احمد', balance: 15000 },
    { name: 'المنير' }
  );
  assert.equal(rSpecPrev.rows.find((r) => r.label === 'المديونية السابقة:')?.value, '5,000 ريال');
  assert.equal(rSpecPrev.rows.find((r) => r.isTotal)?.value, '18,500 ريال');

  const tSpec = printer.buildTestSpec({ name: 'المنير' });
  assert.ok(tSpec.bannerTitle.includes('58mm'));
});

test('buildEscPosSlice and buildEscPosSlicedBands slice bitmaps into paced bands preventing BLE buffer overflow', () => {
  // 48 bytes per row * 50 rows = 2400 bytes
  const mono = new Uint8Array(48 * 50);
  for (let i = 0; i < mono.length; i++) mono[i] = i & 0xff;

  const slice = printer.buildEscPosSlice(mono, 48, 0, 24);
  assert.equal(slice.length, 8 + 48 * 24);
  // GS v 0 0 xL=48 xH=0 yL=24 yH=0
  assert.deepEqual(Array.from(slice.slice(0, 8)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 24, 0]);
  assert.equal(slice[8], 0);
  assert.equal(slice[8 + 48 * 24 - 1], (48 * 24 - 1) & 0xff);

  const bands = printer.buildEscPosSlicedBands(mono, 48, 50, 24);
  assert.equal(bands.length, 3); // 24 + 24 + 2
  assert.equal(bands[0].length, 8 + 48 * 24);
  assert.equal(bands[1].length, 8 + 48 * 24);
  assert.equal(bands[2].length, 8 + 48 * 2);
  // Third band height should be 2
  assert.deepEqual(Array.from(bands[2].slice(0, 8)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 2, 0]);
});


test('printBill and printReceipt automatically stream 20-byte ESC/POS raster chunks via Web Bluetooth preferring acknowledged write', async () => {
  const sentChunks = [];
  let writeAckCalls = 0;
  let writeNoRespCalls = 0;
  const mockChar = {
    properties: { write: true, writeWithoutResponse: true },
    writeValueWithResponse: async (chunk) => {
      writeAckCalls++;
      assert.ok(chunk.length <= 20, `BLE chunk ${chunk.length} exceeds 20 bytes`);
      sentChunks.push(Uint8Array.from(chunk));
    },
    writeValueWithoutResponse: async (chunk) => {
      writeNoRespCalls++;
      assert.ok(chunk.length <= 20);
      sentChunks.push(Uint8Array.from(chunk));
    },
  };
  const mockNoRespChar = {
    properties: { write: false, writeWithoutResponse: true },
    writeValueWithoutResponse: async () => {
      throw new Error('Should not select writeWithoutResponse characteristic when ack write exists');
    },
  };
  const mockDevice = {
    id: 'bt-58mm-1',
    name: 'MTP-II',
    gatt: {
      connected: true,
      connect: async () => mockDevice.gatt,
      getPrimaryService: async () => ({
        getCharacteristic: async (uuid) => (uuid === '00002af1-0000-1000-8000-00805f9b34fb' ? mockChar : mockNoRespChar),
        getCharacteristics: async () => [mockNoRespChar, mockChar],
      }),
    },
    addEventListener: () => {},
  };

  // Fake 384x16 canvas
  const rgba = new Uint8ClampedArray(384 * 16 * 4).fill(255);
  rgba[0] = 0; rgba[1] = 0; rgba[2] = 0; // 1 black dot at top-left
  const fakeCtx = {
    fillStyle: '#fff',
    strokeStyle: '#000',
    font: '',
    textAlign: 'right',
    direction: 'rtl',
    textBaseline: 'middle',
    lineWidth: 1,
    fillRect: () => {},
    strokeRect: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    fillText: () => {},
    measureText: (txt) => ({ width: String(txt || '').length * 7 }),
    getImageData: () => ({ data: rgba }),
  };
  const fakeDoc = {
    createElement: () => ({ width: 384, height: 16, getContext: () => fakeCtx }),
    querySelectorAll: () => [],
    head: { appendChild: () => {} },
    body: { classList: { add: () => {}, remove: () => {} }, appendChild: () => {} },
    getElementById: () => null,
  };

  const sandbox = {
    window: undefined,
    globalThis: {},
    document: fakeDoc,
    navigator: {
      bluetooth: {
        getAvailability: async () => true,
        requestDevice: async () => mockDevice,
      },
    },
    localStorage: { getItem: () => JSON.stringify({ chunkSize: 128 }), setItem: () => {} },
    D: {
      settings: { name: 'المنير' },
      customers: [{ id: 10, name: 'صالح محمد', accountNo: '101', balance: 5000 }],
      bills: [{ id: 201, customerId: 10, previous: 10, current: 25, units: 15, amount: 4500, arrears: 500, date: '2026-12-20', cycle: '2026-12' }],
      payments: [{ id: 301, customerId: 10, receipt: 'R-301', amount: 3000, date: '2026-12-20', balanceBefore: 5000, balanceAfter: 2000 }],
    },
    Uint8Array, Uint8ClampedArray, Array, Math, Number, String, Boolean, Set, Date, JSON, Promise, Error,
    setTimeout: (fn) => { fn(); return 0; },
    btoa,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(printerCode, sandbox, { filename: 'public/thermal_printer.js' });

  const okReceipt = await sandbox.AlmunirPrinter.printReceipt(301);
  assert.equal(okReceipt, true);
  assert.ok(writeAckCalls > 0);
  assert.equal(writeNoRespCalls, 0);
  assert.deepEqual(Array.from(sentChunks[0]), [0x1b, 0x40]); // ESC @ reset sent first cleanly
  // First raster band chunk starts with GS v 0 header
  assert.deepEqual(Array.from(sentChunks[1].slice(0, 4)), [0x1d, 0x76, 0x30, 0x00]);

  const beforeBillCount = sentChunks.length;
  const okBill = await sandbox.AlmunirPrinter.printBill(201);
  assert.equal(okBill, true);
  assert.ok(sentChunks.length > beforeBillCount);

  // Verify writeWithoutResponse-only thermal printer works smoothly with <=20-byte chunks and 8-row bands
  const nrChunks = [];
  const nrChar = {
    properties: { write: false, writeWithoutResponse: true },
    writeValueWithoutResponse: async (chunk) => {
      assert.ok(chunk.length <= 20, `NoResp chunk ${chunk.length} exceeds 20 bytes`);
      nrChunks.push(Uint8Array.from(chunk));
    },
  };
  const nrDevice = {
    id: 'bt-nr-1',
    name: 'PT-210',
    gatt: {
      connected: true,
      connect: async () => nrDevice.gatt,
      getPrimaryService: async () => ({
        getCharacteristic: async (uuid) => (uuid === '00002af1-0000-1000-8000-00805f9b34fb' ? nrChar : null),
        getCharacteristics: async () => [nrChar],
      }),
    },
    addEventListener: () => {},
  };
  sandbox.navigator.bluetooth.requestDevice = async () => nrDevice;
  await sandbox.AlmunirPrinter.disconnect();
  const okNoResp = await sandbox.AlmunirPrinter.printReceipt(301);
  assert.equal(okNoResp, true);
  assert.ok(nrChunks.length > 0);
  assert.deepEqual(Array.from(nrChunks[0]), [0x1b, 0x40]);
  assert.deepEqual(Array.from(nrChunks[1].slice(0, 8)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 8, 0]);
});

test('AndroidApp.printBluetooth receives ESC/POS binary raster Base64 and falls back to top-level print when returning false', async () => {
  const b64Payloads = [];
  let windowPrinted = false;
  let rootMounted = null;
  const bodyClasses = new Set();

  const rgba = new Uint8ClampedArray(384 * 8 * 4).fill(255);
  rgba[0] = 0; rgba[1] = 0; rgba[2] = 0;
  const fakeCtx = {
    fillRect: () => {}, strokeRect: () => {}, beginPath: () => {}, moveTo: () => {}, lineTo: () => {}, stroke: () => {}, fillText: () => {},
    measureText: (t) => ({ width: String(t || '').length * 6 }),
    getImageData: () => ({ data: rgba }),
  };
  const fakeStyle = { id: '', textContent: '' };
  const fakeRoot = {
    id: '', innerHTML: '', attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
  };
  const fakeDoc = {
    createElement: (tag) => {
      if (tag === 'canvas') return { width: 384, height: 8, getContext: () => fakeCtx };
      if (tag === 'style') return fakeStyle;
      return fakeRoot;
    },
    getElementById: (id) => (id === 'almunirThermalPrintRoot' ? rootMounted : null),
    querySelectorAll: () => [],
    head: { appendChild: () => {} },
    body: {
      classList: { add: (c) => bodyClasses.add(c), remove: (c) => bodyClasses.delete(c) },
      appendChild: (el) => { rootMounted = el; },
    },
  };

  let bridgeReturn = true;
  const sandbox = {
    window: undefined,
    globalThis: {},
    document: fakeDoc,
    navigator: {},
    localStorage: { getItem: () => null, setItem: () => {} },
    print: () => { windowPrinted = true; },
    AndroidApp: {
      printBluetooth: (b64) => {
        b64Payloads.push(b64);
        return bridgeReturn;
      },
    },
    D: {
      settings: { name: 'المنير' },
      customers: [{ id: 1, name: 'محمد علي' }],
      payments: [{ id: 77, customerId: 1, receipt: 'S-77', amount: 1500, date: '2026-12-20' }],
    },
    Uint8Array, Uint8ClampedArray, Array, Math, Number, String, Boolean, Set, Date, JSON, Promise, Error, setTimeout, btoa,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(printerCode, sandbox, { filename: 'public/thermal_printer.js' });

  const sentAndroid = await sandbox.AlmunirPrinter.printReceipt(77);
  assert.equal(sentAndroid, true);
  assert.equal(b64Payloads.length, 1);
  const decoded = Buffer.from(b64Payloads[0], 'base64');
  assert.equal(decoded[0], 0x1b);
  assert.equal(decoded[1], 0x40);
  assert.deepEqual(Array.from(decoded.slice(2, 6)), [0x1d, 0x76, 0x30, 0x00]);
  assert.equal(windowPrinted, false);

  // When Android bridge returns false, fallback opens top-level thermal print synchronously
  bridgeReturn = false;
  const fallbackOk = await sandbox.AlmunirPrinter.printReceipt(77);
  assert.equal(fallbackOk, true);
  assert.equal(windowPrinted, true);
  assert.ok(bodyClasses.has('almunir-thermal-print'));
  assert.ok(fakeRoot.innerHTML.includes('سند قبض نقدي'));
  assert.ok(fakeStyle.textContent.includes('@media print'));
});


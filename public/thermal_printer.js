/* ============================================================================
   Almunir Ledger - Bluetooth Thermal Printer Engine (ESC/POS + Canvas + Fallback)
   Supports 58mm (384px) & 80mm (576px) Arabic Thermal Receipts via Web Bluetooth,
   Android WebView Bridge, and Thermal Browser Print Fallback.
   ============================================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.AlmunirThermal = root.AlmunirPrinter = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  const STORAGE_KEY = 'almunir_bt_printer_v1';

  const KNOWN_BLE_PAIRS = [
    { service: '000018f0-0000-1000-8000-00805f9b34fb', chars: ['00002af1-0000-1000-8000-00805f9b34fb'] },
    { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', chars: ['bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'] },
    { service: '49535343-fe7d-4ae5-8fa9-9fafd205e455', chars: ['49535343-8841-43f4-a8d4-ecbe34729bb3', '49535343-1e4d-4bd9-ba61-23c647249616'] },
    { service: '0000ffe0-0000-1000-8000-00805f9b34fb', chars: ['0000ffe1-0000-1000-8000-00805f9b34fb'] },
    { service: '0000ff00-0000-1000-8000-00805f9b34fb', chars: ['0000ff02-0000-1000-8000-00805f9b34fb', '0000ff01-0000-1000-8000-00805f9b34fb'] },
    { service: '0000fff0-0000-1000-8000-00805f9b34fb', chars: ['0000fff2-0000-1000-8000-00805f9b34fb', '0000fff1-0000-1000-8000-00805f9b34fb'] },
    { service: '0000ae30-0000-1000-8000-00805f9b34fb', chars: ['0000ae01-0000-1000-8000-00805f9b34fb', '0000ae03-0000-1000-8000-00805f9b34fb'] },
    { service: '0000af30-0000-1000-8000-00805f9b34fb', chars: ['0000af01-0000-1000-8000-00805f9b34fb'] },
    { service: '0000fee7-0000-1000-8000-00805f9b34fb', chars: ['0000fec7-0000-1000-8000-00805f9b34fb'] },
  ];
  const OPTIONAL_SERVICES = KNOWN_BLE_PAIRS.map((p) => p.service);

  const DEFAULT_CONFIG = {
    deviceId: '',
    deviceName: '',
    paperMm: 58,
    autoCut: true,
    threshold: 148,
    feedLines: 4,
    chunkSize: 20,
  };

  // ── Pure ESC/POS & Bitmap Conversion Functions (Unit Tested) ──

  function getPaperDots(paperMm) {
    const mm = Number(paperMm) === 80 ? 80 : 58;
    const widthPx = mm === 80 ? 576 : 384;
    return {
      paperMm: mm,
      widthPx,
      widthBytes: widthPx / 8,
    };
  }

  function rgbaToMonochromeBytes(rgba, width, height, threshold = 148) {
    const w = Math.max(1, Math.floor(Number(width) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const widthBytes = Math.ceil(w / 8);
    const out = new Uint8Array(widthBytes * h);
    const cut = Number.isFinite(Number(threshold)) ? Number(threshold) : 148;
    const len = rgba ? rgba.length : 0;

    for (let y = 0; y < h; y++) {
      const rowOffset = y * widthBytes;
      for (let x = 0; x < w; x++) {
        const pxIdx = (y * w + x) * 4;
        if (pxIdx + 3 >= len) continue;
        const a = rgba[pxIdx + 3];
        if (a < 32) continue; // transparent background -> paper white (0 bit)
        const r = rgba[pxIdx];
        const g = rgba[pxIdx + 1];
        const b = rgba[pxIdx + 2];
        // Luminance weighted
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        if (lum < cut) {
          const byteIdx = rowOffset + (x >> 3);
          const bitMask = 1 << (7 - (x & 7));
          out[byteIdx] |= bitMask;
        }
      }
    }
    return { bytes: out, widthBytes, height: h };
  }

  function buildEscPosRasterPayload(monoBytes, widthBytes, height, opts = {}) {
    const wb = Math.max(1, Math.floor(Number(widthBytes) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const feedLines = Math.max(0, Math.min(20, Math.floor(Number(opts.feedLines ?? 4))));
    const autoCut = opts.autoCut !== false;

    const initCmd = [0x1b, 0x40]; // ESC @
    const rasterCmd = [
      0x1d, 0x76, 0x30, 0x00, // GS v 0 (normal density m=0)
      wb & 0xff, (wb >> 8) & 0xff,
      h & 0xff, (h >> 8) & 0xff,
    ];
    const feedCmd = feedLines > 0 ? [0x1b, 0x64, feedLines] : []; // ESC d n
    const cutCmd = autoCut ? [0x1d, 0x56, 0x42, 0x00] : []; // GS V B 0 (partial cut)

    const bodyLen = monoBytes ? monoBytes.length : 0;
    const totalLen = initCmd.length + rasterCmd.length + bodyLen + feedCmd.length + cutCmd.length;
    const payload = new Uint8Array(totalLen);

    let offset = 0;
    payload.set(initCmd, offset);
    offset += initCmd.length;
    payload.set(rasterCmd, offset);
    offset += rasterCmd.length;
    if (bodyLen > 0) {
      payload.set(monoBytes, offset);
      offset += bodyLen;
    }
    if (feedCmd.length) {
      payload.set(feedCmd, offset);
      offset += feedCmd.length;
    }
    if (cutCmd.length) {
      payload.set(cutCmd, offset);
    }
    return payload;
  }

  function buildEscPosSlice(monoBytes, widthBytes, startY, sliceHeight) {
    const wb = Math.max(1, Math.floor(Number(widthBytes) || 0));
    const sh = Math.max(1, Math.floor(Number(sliceHeight) || 0));
    const sliceLen = wb * sh;
    const startOffset = startY * wb;
    const cmd = new Uint8Array(8 + sliceLen);
    // GS v 0 0 xL xH yL yH
    cmd[0] = 0x1d;
    cmd[1] = 0x76;
    cmd[2] = 0x30;
    cmd[3] = 0x00;
    cmd[4] = wb & 0xff;
    cmd[5] = (wb >> 8) & 0xff;
    cmd[6] = sh & 0xff;
    cmd[7] = (sh >> 8) & 0xff;
    if (monoBytes && startOffset < monoBytes.length) {
      const srcSub = monoBytes.subarray(startOffset, Math.min(monoBytes.length, startOffset + sliceLen));
      cmd.set(srcSub, 8);
    }
    return cmd;
  }

  function buildEscPosSlicedBands(monoBytes, widthBytes, height, bandHeight = 16) {
    const wb = Math.max(1, Math.floor(Number(widthBytes) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const bh = Math.max(8, Math.min(48, Math.floor(Number(bandHeight) || 16)));
    const bands = [];
    for (let y = 0; y < h; y += bh) {
      const sliceH = Math.min(bh, h - y);
      bands.push(buildEscPosSlice(monoBytes, wb, y, sliceH));
    }
    return bands;
  }

  function chunkBytes(bytes, chunkSize = 128) {
    const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const size = Math.max(20, Math.min(512, Math.floor(Number(chunkSize) || 128)));
    const chunks = [];
    for (let i = 0; i < src.length; i += size) {
      chunks.push(src.subarray(i, Math.min(src.length, i + size)));
    }
    return chunks;
  }

  function uint8ToBase64(bytes) {
    let bin = '';
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const step = 0x8000;
    for (let i = 0; i < arr.length; i += step) {
      bin += String.fromCharCode.apply(null, arr.subarray(i, i + step));
    }
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(arr).toString('base64');
    return '';
  }

  // ── Runtime State & Config Persistence ──

  let _config = loadConfig();
  let _bleDevice = null;
  let _bleServer = null;
  let _bleWriteChar = null;
  let _busy = false;
  const _listeners = new Set();

  function loadConfig() {
    try {
      const ls = global.localStorage;
      if (!ls) return { ...DEFAULT_CONFIG };
      const raw = JSON.parse(ls.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return { ...DEFAULT_CONFIG };
      return {
        ...DEFAULT_CONFIG,
        ...raw,
        paperMm: Number(raw.paperMm) === 80 ? 80 : 58,
        threshold: Math.max(90, Math.min(210, Number(raw.threshold) || 148)),
        autoCut: raw.autoCut !== false,
        chunkSize: Math.max(20, Math.min(20, Number(raw.chunkSize) || 20)),
      };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(patch) {
    _config = {
      ..._config,
      ...(patch || {}),
    };
    _config.paperMm = Number(_config.paperMm) === 80 ? 80 : 58;
    _config.threshold = Math.max(90, Math.min(210, Number(_config.threshold) || 148));
    _config.autoCut = _config.autoCut !== false;
    _config.chunkSize = 20;
    try {
      global.localStorage?.setItem(STORAGE_KEY, JSON.stringify(_config));
    } catch {}
    emitChange();
    return { ..._config };
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  }

  function emitChange() {
    const state = getState();
    for (const fn of _listeners) {
      try { fn(state); } catch {}
    }
    try {
      if (typeof document !== 'undefined') {
        document.querySelectorAll('[data-bt-status-label]').forEach((el) => {
          el.textContent = getStatusLabel();
        });
        document.querySelectorAll('[data-bt-status-dot]').forEach((el) => {
          el.classList.toggle('is-connected', state.connected || state.hasAndroidBridge);
        });
      }
    } catch {}
  }

  function hasWebBluetooth() {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === 'function');
  }

  function hasAndroidThermalBridge() {
    const a = global.AndroidApp;
    return Boolean(
      a && (
        typeof a.printThermalEscPos === 'function' ||
        typeof a.printEscPosBase64 === 'function' ||
        typeof a.printBluetoothEscPos === 'function' ||
        typeof a.printBluetooth === 'function'
      )
    );
  }

  function isConnected() {
    return Boolean(_bleDevice?.gatt?.connected && _bleWriteChar);
  }

  function getState() {
    return {
      connected: isConnected(),
      deviceName: _bleDevice?.name || _config.deviceName || '',
      deviceId: _bleDevice?.id || _config.deviceId || '',
      paperMm: _config.paperMm,
      autoCut: _config.autoCut,
      threshold: _config.threshold,
      hasWebBluetooth: hasWebBluetooth(),
      hasAndroidBridge: hasAndroidThermalBridge(),
      busy: _busy,
    };
  }

  function getStatusLabel() {
    const s = getState();
    if (s.connected) {
      return `متصلة: ${s.deviceName || 'طابعة بلوتوث'} (${s.paperMm}mm)`;
    }
    if (s.hasAndroidBridge) {
      return `طابعة البلوتوث (تطبيق الهاتف) · ${s.paperMm}mm`;
    }
    if (s.deviceName) {
      return `محفوظة: ${s.deviceName} (${s.paperMm}mm)`;
    }
    return `طابعة حرارية بلوتوث (${s.paperMm}mm)`;
  }

  // ── Web Bluetooth GATT Discovery & Streaming ──

  async function resolveWritableCharacteristic(server) {
    for (const pair of KNOWN_BLE_PAIRS) {
      try {
        const svc = await server.getPrimaryService(pair.service);
        let fallbackNoResp = null;
        for (const chUuid of pair.chars) {
          try {
            const ch = await svc.getCharacteristic(chUuid);
            if (ch?.properties?.write) return ch;
            if (!fallbackNoResp && ch?.properties?.writeWithoutResponse) fallbackNoResp = ch;
          } catch {}
        }
        try {
          const allChars = await svc.getCharacteristics();
          const withAck = allChars.find((c) => c.properties?.write);
          if (withAck) return withAck;
          const noResp = allChars.find((c) => c.properties?.writeWithoutResponse);
          if (noResp) return noResp;
        } catch {}
        if (fallbackNoResp) return fallbackNoResp;
      } catch {}
    }

    if (typeof server.getPrimaryServices === 'function') {
      const svcs = await server.getPrimaryServices();
      let fallbackNoResp = null;
      for (const svc of svcs) {
        try {
          const chars = await svc.getCharacteristics();
          const writable = chars.find((c) => c.properties?.write);
          if (writable) return writable;
          if (!fallbackNoResp) {
            const nr = chars.find((c) => c.properties?.writeWithoutResponse);
            if (nr) fallbackNoResp = nr;
          }
        } catch {}
      }
      if (fallbackNoResp) return fallbackNoResp;
    }
    return null;
  }

  async function attachDevice(device) {
    if (!device || !device.gatt) throw new Error('الجهاز لا يدعم اتصال GATT');
    _bleDevice = device;
    if (!device.__almunirBoundDisconnect) {
      device.__almunirBoundDisconnect = true;
      device.addEventListener?.('gattserverdisconnected', () => {
        _bleWriteChar = null;
        _bleServer = null;
        emitChange();
      });
    }
    const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
    _bleServer = server;
    const ch = await resolveWritableCharacteristic(server);
    if (!ch) {
      try { device.gatt.disconnect(); } catch {}
      throw new Error('لم يتم العثور على قناة طباعة ESC/POS في هذا الجهاز');
    }
    _bleWriteChar = ch;
    saveConfig({
      deviceId: device.id || _config.deviceId,
      deviceName: device.name || _config.deviceName || 'طابعة بلوتوث',
    });
    return getState();
  }

  async function tryReconnectSavedDevice() {
    if (isConnected()) return true;
    if (!hasWebBluetooth() || typeof navigator.bluetooth.getDevices !== 'function') return false;
    try {
      const devices = await navigator.bluetooth.getDevices();
      if (!Array.isArray(devices) || !devices.length) return false;
      const target = (_config.deviceId && devices.find((d) => d.id === _config.deviceId)) || devices[0];
      if (!target) return false;
      await attachDevice(target);
      return isConnected();
    } catch {
      return false;
    }
  }

  async function connect() {
    if (!hasWebBluetooth()) {
      throw new Error('متصفحك الحالي لا يدعم Web Bluetooth مباشرة — سيتم استخدام طباعة النظام الحرارية.');
    }
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: OPTIONAL_SERVICES,
    });
    await attachDevice(device);
    global.showToast?.(`تم ربط الطابعة الحرارية: ${device.name || 'Bluetooth'}`);
    return getState();
  }

  async function disconnect() {
    try {
      if (_bleDevice?.gatt?.connected) {
        _bleDevice.gatt.disconnect();
      }
    } catch {}
    _bleWriteChar = null;
    _bleServer = null;
    emitChange();
    return getState();
  }

  async function sendRawChunks(data, chunkSize = 20, delayMs = 28) {
    if (!_bleWriteChar) throw new Error('الطابعة غير متصلة');
    let useAck = Boolean(_bleWriteChar.properties?.write);
    const canNoResp = Boolean(
      _bleWriteChar.properties?.writeWithoutResponse &&
      typeof _bleWriteChar.writeValueWithoutResponse === 'function'
    );
    const safeChunk = 20;
    const chunks = chunkBytes(data, safeChunk);
    for (let i = 0; i < chunks.length; i++) {
      const part = chunks[i];
      if (useAck) {
        try {
          if (typeof _bleWriteChar.writeValueWithResponse === 'function') {
            await _bleWriteChar.writeValueWithResponse(part);
          } else {
            await _bleWriteChar.writeValue(part);
          }
        } catch (err) {
          if (canNoResp && (err?.name === 'NotSupportedError' || /not supported|without response/i.test(String(err?.message || '')))) {
            useAck = false;
            await _bleWriteChar.writeValueWithoutResponse(part);
          } else {
            throw err;
          }
        }
      } else if (canNoResp) {
        await _bleWriteChar.writeValueWithoutResponse(part);
      } else {
        await _bleWriteChar.writeValue(part);
      }
      const pauseMs = useAck ? Math.max(6, Math.min(18, delayMs)) : Math.max(28, delayMs);
      if (pauseMs > 0) {
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }
  }

  async function writeEscPosBytes(escPosBytes) {
    if (!_bleWriteChar || !_bleDevice?.gatt?.connected) {
      const reconnected = await tryReconnectSavedDevice();
      if (!reconnected) {
        await connect();
      }
    }
    if (!_bleWriteChar) throw new Error('الطابعة غير متصلة');
    const useAck = Boolean(_bleWriteChar.properties?.write);
    await sendRawChunks(escPosBytes, 20, useAck ? 8 : 28);
    return true;
  }

  async function writeEscPosRaster(monoBytes, widthBytes, height, opts = {}) {
    if (!_bleWriteChar || !_bleDevice?.gatt?.connected) {
      const reconnected = await tryReconnectSavedDevice();
      if (!reconnected) {
        await connect();
      }
    }
    if (!_bleWriteChar) throw new Error('الطابعة غير متصلة');

    const wb = Math.max(1, Math.floor(Number(widthBytes) || 0));
    const h = Math.max(1, Math.floor(Number(height) || 0));
    const useAck = Boolean(_bleWriteChar.properties?.write);
    const defaultBand = useAck ? 16 : 8;
    const bandH = Math.max(8, Math.min(24, Math.floor(Number(opts.bandHeight || defaultBand))));
    const feedLines = Math.max(0, Math.min(20, Math.floor(Number(opts.feedLines ?? _config.feedLines ?? 4))));
    const autoCut = opts.autoCut !== undefined ? opts.autoCut : _config.autoCut;
    const chunkDelay = useAck ? 8 : 28;
    const bandPauseMs = useAck ? 45 : 60;

    // 1. Send ESC @ reset alone and wait 100ms so thermal MCU flushes UART RX completely
    await sendRawChunks(new Uint8Array([0x1b, 0x40]), 20, chunkDelay);
    await new Promise((r) => setTimeout(r, 100));

    // 2. Stream compact GS v 0 raster bands with UART-safe pacing (never drops packets or dumps ASCII symbols)
    for (let y = 0; y < h; y += bandH) {
      const sliceH = Math.min(bandH, h - y);
      const sliceCmd = buildEscPosSlice(monoBytes, wb, y, sliceH);
      await sendRawChunks(sliceCmd, 20, chunkDelay);
      await new Promise((r) => setTimeout(r, bandPauseMs));
    }

    // 3. Feed and optional cut
    const tail = [];
    if (feedLines > 0) {
      tail.push(0x1b, 0x64, feedLines);
    }
    if (autoCut) {
      tail.push(0x1d, 0x56, 0x42, 0x00);
    }
    if (tail.length) {
      await sendRawChunks(new Uint8Array(tail), 20, chunkDelay);
    }
    return true;
  }

  // ── High-Contrast Monochrome Thermal Canvas Rendering ──

  const FONT_STACK = "'IBM Plex Sans Arabic', 'Cairo', 'Noto Sans Arabic', Tahoma, Arial, sans-serif";

  function wrapCanvasText(ctx, text, maxWidth, isLtr = false) {
    const raw = String(text ?? '—').trim() || '—';
    const words = raw.split(/\s+/);
    const lines = [];
    ctx.direction = isLtr ? 'ltr' : 'rtl';
    let current = '';

    const pushBroken = (token) => {
      let chunk = '';
      for (const ch of Array.from(token)) {
        const probe = chunk + ch;
        if (chunk && ctx.measureText(probe).width > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = probe;
        }
      }
      return chunk;
    };

    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(w).width > maxWidth) {
          current = pushBroken(w);
        } else {
          current = w;
        }
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : ['—'];
  }

  function renderThermalSlipCanvas(spec, paperMm) {
    if (typeof document === 'undefined') return null;
    const { widthPx } = getPaperDots(paperMm);
    const padX = widthPx >= 500 ? 18 : 10;
    const contentW = widthPx - padX * 2;
    const scale = widthPx >= 500 ? 1.28 : 1.0;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const titleSz = Math.round(23 * scale);
    const bannerSz = Math.round(18 * scale);
    const headSz = Math.round(14 * scale);
    const rowSz = Math.round(15.5 * scale);
    const lblSz = Math.round(14.5 * scale);
    const totalSz = Math.round(17 * scale);
    const footSz = Math.round(13.5 * scale);
    const headLineH = Math.round(21 * scale);
    const cellPadX = Math.round(7 * scale);
    const rowLineStep = Math.round(20 * scale);
    const rowMinH = Math.round(30 * scale);

    // Right column (labels): 44%, Left column (values): 56%
    const labelColW = Math.round(contentW * 0.44);
    const valColW = contentW - labelColW;
    const dividerX = padX + valColW;
    const maxValTextW = Math.max(60, valColW - cellPadX * 2);
    const maxLblTextW = Math.max(60, labelColW - cellPadX * 2);

    const preparedRows = (spec.rows || []).map((r) => {
      const sz = r.isTotal ? totalSz : rowSz;
      const weight = r.isTotal ? 800 : 700;
      ctx.font = `${weight} ${sz}px ${FONT_STACK}`;
      const vLines = wrapCanvasText(ctx, r.value, maxValTextW, Boolean(r.ltr));
      ctx.font = `${r.isTotal ? 800 : 700} ${r.isTotal ? totalSz - 1 : lblSz}px ${FONT_STACK}`;
      const lLines = wrapCanvasText(ctx, r.label, maxLblTextW, false);
      const lineCount = Math.max(vLines.length, lLines.length);
      const rH = Math.max(rowMinH, lineCount * rowLineStep + Math.round(12 * scale));
      return { ...r, vLines, lLines, rH, sz, weight };
    });

    const headLinesArr = (spec.headLines || []).filter(Boolean);
    const topPad = Math.round(12 * scale);
    const stationStep = Math.round(26 * scale);
    const afterHeadGap = Math.round(8 * scale);
    const bannerH = Math.round(36 * scale);
    const rowsH = preparedRows.reduce((s, r) => s + r.rH, 0);
    const noteLines = spec.note
      ? (() => {
          ctx.font = `700 ${footSz}px ${FONT_STACK}`;
          return wrapCanvasText(ctx, spec.note, contentW - 8, false);
        })()
      : [];
    const footPadTop = Math.round(12 * scale);
    const footNoteH = noteLines.length * Math.round(19 * scale);
    const footStampH = Math.round(24 * scale);
    const footPadBot = Math.round(12 * scale);

    const totalH =
      topPad +
      Math.round(18 * scale) +
      stationStep +
      headLinesArr.length * headLineH +
      afterHeadGap +
      bannerH +
      rowsH +
      footPadTop +
      footNoteH +
      footStampH +
      footPadBot;

    canvas.width = widthPx;
    canvas.height = totalH;

    // Crisp white thermal paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthPx, totalH);
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.textBaseline = 'middle';

    let y = topPad;

    // Top rule
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(widthPx - padX, y);
    ctx.stroke();
    y += Math.round(18 * scale);

    // Station name (centered RTL)
    ctx.font = `800 ${titleSz}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillText(String(spec.stationName || 'محطة المنير'), widthPx / 2, y, contentW);
    y += stationStep;

    // Header detail lines (address, phones with LTR isolation)
    ctx.font = `700 ${headSz}px ${FONT_STACK}`;
    for (const hl of headLinesArr) {
      const m = String(hl).match(/^([^:]+:)\s*(.+)$/);
      if (m && /[0-9+]/.test(m[2]) && !/[\u0600-\u06FF]/.test(m[2])) {
        const lbl = m[1].trim();
        const val = m[2].trim();
        const gap = Math.round(5 * scale);
        ctx.direction = 'rtl';
        const lblW = ctx.measureText(lbl).width;
        ctx.direction = 'ltr';
        const valW = ctx.measureText(val).width;
        const groupW = lblW + gap + valW;
        const rightEdge = widthPx / 2 + groupW / 2;
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.fillText(lbl, rightEdge, y);
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        ctx.fillText(val, rightEdge - groupW, y);
      } else {
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.fillText(String(hl), widthPx / 2, y, contentW);
      }
      y += headLineH;
    }
    y += afterHeadGap;

    // Record EXACT table top right before banner so outer frame aligns pixel-perfectly
    const tableTopY = y;

    // Clean, framed banner title (NO heavy solid black fills to protect thermal heads from burning/smudging)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(padX, y, contentW, bannerH);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(padX, y, contentW, bannerH);
    // Double inner frame line for crisp emphasis
    ctx.lineWidth = 1;
    ctx.strokeRect(padX + 2.5, y + 2.5, contentW - 5, bannerH - 5);

    ctx.fillStyle = '#000000';
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.font = `800 ${bannerSz}px ${FONT_STACK}`;
    ctx.fillText(String(spec.bannerTitle || ''), widthPx / 2, y + bannerH / 2, contentW - 16);
    y += bannerH;

    // Table rows
    for (let i = 0; i < preparedRows.length; i++) {
      const r = preparedRows[i];

      // Clean white background for all rows (no heavy solid black fills)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX, y, contentW, r.rH);
      ctx.fillStyle = '#000000';

      // Label column (right side, right-aligned RTL)
      ctx.font = `${r.isTotal ? 900 : 700} ${r.isTotal ? totalSz - 1 : lblSz}px ${FONT_STACK}`;
      ctx.textAlign = 'right';
      ctx.direction = 'rtl';
      const lStartY = y + (r.rH - (r.lLines.length - 1) * rowLineStep) / 2;
      for (let li = 0; li < r.lLines.length; li++) {
        ctx.fillText(r.lLines[li], widthPx - padX - cellPadX, lStartY + li * rowLineStep, maxLblTextW);
      }

      // Value column (left side, clean left-aligned or right-aligned Arabic)
      ctx.font = `${r.isTotal ? 900 : r.weight} ${r.sz}px ${FONT_STACK}`;
      const vStartY = y + (r.rH - (r.vLines.length - 1) * rowLineStep) / 2;
      if (r.ltr) {
        ctx.direction = 'ltr';
        ctx.textAlign = 'left';
        for (let li = 0; li < r.vLines.length; li++) {
          ctx.fillText(r.vLines[li], padX + cellPadX, vStartY + li * rowLineStep, maxValTextW);
        }
      } else {
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        for (let li = 0; li < r.vLines.length; li++) {
          ctx.fillText(r.vLines[li], dividerX - cellPadX, vStartY + li * rowLineStep, maxValTextW);
        }
      }

      // Vertical column divider inside all rows
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = r.isTotal ? 1.75 : 1.25;
      ctx.beginPath();
      ctx.moveTo(dividerX, y);
      ctx.lineTo(dividerX, y + r.rH);
      ctx.stroke();

      // Prominent double top/bottom rule for total row
      if (r.isTotal) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(widthPx - padX, y);
        ctx.moveTo(padX, y + r.rH);
        ctx.lineTo(widthPx - padX, y + r.rH);
        ctx.stroke();
      }

      y += r.rH;

      // Horizontal row divider between normal rows
      if (i < preparedRows.length - 1 && !r.isTotal && !preparedRows[i + 1]?.isTotal) {
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(widthPx - padX, y);
        ctx.stroke();
      }
    }

    const tableBottomY = y;

    // Outer frame strictly aligned to banner + table
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(padX, tableTopY, contentW, tableBottomY - tableTopY);

    // Footer note & LTR-isolated timestamp
    y += footPadTop;
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${footSz}px ${FONT_STACK}`;
    if (noteLines.length) {
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      for (const nl of noteLines) {
        ctx.fillText(nl, widthPx / 2, y + Math.round(9 * scale), contentW - 8);
        y += Math.round(19 * scale);
      }
    }
    const stampTxt = String(spec.stamp || '').trim();
    const stampLbl = 'تاريخ الطباعة:';
    const stampGap = Math.round(6 * scale);
    const stampY = y + Math.round(10 * scale);
    ctx.direction = 'rtl';
    const sLblW = ctx.measureText(stampLbl).width;
    ctx.direction = 'ltr';
    const sValW = ctx.measureText(stampTxt).width;
    const sTotalW = sLblW + stampGap + sValW;
    const sRight = widthPx / 2 + sTotalW / 2;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText(stampLbl, sRight, stampY);
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(stampTxt, sRight - sTotalW, stampY);

    return canvas;
  }

  function nowStampStr() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function fmtDateDisplay(raw) {
    const s = String(raw || '').trim().slice(0, 10);
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
  }

  function fmtAmt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '0';
    const rounded = Math.round((v + Number.EPSILON) * 100) / 100;
    return rounded.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function buildHeadLines(st) {
    return [
      st.address ? `العنوان: ${String(st.address).trim()}` : '',
      st.phone ? `الهاتف: ${String(st.phone).trim()}` : '',
      st.emergencyPhone ? `الطوارئ: ${String(st.emergencyPhone).trim()}` : '',
      st.delegatePhone ? `هاتف المندوب: ${String(st.delegatePhone).trim()}` : '',
    ].filter(Boolean);
  }

  function buildReadingSpec(bill, cust, settings) {
    const st = settings || global.D?.settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const cycleAr = global.AlmunirPDF?.cycleLabelAr ? global.AlmunirPDF.cycleLabelAr(bill?.cycle) : (bill?.cycle || '—');
    const prev = Number(bill?.previous) || 0;
    const curr = Number(bill?.current) || 0;
    const units = bill?.units !== undefined ? (Number(bill.units) || 0) : Math.max(0, curr - prev);
    const billAmt = Number(bill?.amount) || 0;
    const subscription = Number(bill?.subscription) || 0;
    const arrears = bill?.arrears !== undefined
      ? Math.max(0, Number(bill.arrears) || 0)
      : bill?.previousBalance !== undefined
        ? Math.max(0, Number(bill.previousBalance) || 0)
        : bill?.totalDue !== undefined && !bill?.isPreview
          ? Math.max(0, Math.round(((Number(bill.totalDue) || 0) - billAmt) * 100) / 100)
          : Math.max(0, (Number(cust?.balance) || 0) - billAmt);
    const totalDue = bill?.isPreview
      ? Math.max(0, Number(bill?.totalDue !== undefined ? bill.totalDue : (cust?.balance ?? arrears)) || 0)
      : (bill?.totalDue !== undefined
        ? Math.max(0, Number(bill.totalDue) || 0)
        : Math.round((arrears + billAmt) * 100) / 100);

    const accountNo = String(cust?.accountNo || cust?.legacyCode || bill?.accountNo || '').trim();
    const invNo = String(bill?.invoiceNumber || (bill?.id ? String(bill.id).slice(-5) : '')).trim();
    const meterNo = String(bill?.meterNo || cust?.meterNo || '').trim();
    const phone = String(cust?.phone || bill?.phone || '').trim();
    const address = String(bill?.address || cust?.address || '').trim();
    const repName = String(bill?.collectorName || bill?.readerName || st.delegateName || '').trim();
    const readDate = fmtDateDisplay(bill?.date || '');

    const rows = [];
    if (invNo) rows.push({ label: 'رقم الفاتورة:', value: `#${invNo}`, ltr: true });
    if (readDate) rows.push({ label: 'تاريخ الفاتورة:', value: readDate, ltr: true });
    if (accountNo) rows.push({ label: 'رقم الحساب:', value: accountNo, ltr: true });
    if (meterNo) rows.push({ label: 'رقم العداد:', value: meterNo, ltr: true });
    rows.push({ label: 'اسم المشترك:', value: String(cust?.name || bill?.customerName || '—').trim(), ltr: false });
    if (phone) rows.push({ label: 'رقم الهاتف:', value: phone, ltr: true });
    if (address) rows.push({ label: 'عنوان المشترك:', value: address, ltr: false });
    rows.push({ label: 'القراءة السابقة:', value: fmtAmt(prev), ltr: true });
    rows.push({ label: 'القراءة الحالية:', value: fmtAmt(curr), ltr: true });
    rows.push({ label: 'الاستهلاك:', value: `${fmtAmt(units)} kWh`, ltr: true });
    if (!bill?.isPreview) {
      rows.push({ label: 'قيمة الاستهلاك:', value: `${fmtAmt(billAmt)} ريال`, ltr: false });
    }
    if (subscription > 0) {
      rows.push({ label: 'رسوم الاشتراك:', value: `${fmtAmt(subscription)} ريال`, ltr: false });
    }
    rows.push({ label: 'المديونية السابقة:', value: `${fmtAmt(arrears)} ريال`, ltr: false });
    rows.push({ label: 'إجمالي المستحق:', value: `${fmtAmt(totalDue)} ريال`, ltr: false, isTotal: true });
    if (repName) rows.push({ label: 'المحصل / المندوب:', value: repName, ltr: false });

    return {
      stationName: stName,
      headLines: buildHeadLines(st),
      bannerTitle: `فاتورة استهلاك الكهرباء — ${cycleAr}`,
      rows,
      note: String(st.note || 'يرجى التكرم بالسداد في الموعد المحدد').trim(),
      stamp: nowStampStr(),
    };
  }

  function buildReceiptSpec(payment, cust, settings) {
    const st = settings || global.D?.settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const rawDate = String(payment?.date || '').trim().slice(0, 10) || nowStampStr().slice(0, 10);
    const dParts = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const displayDate = dParts ? `${dParts[3]}-${dParts[2]}-${dParts[1]}` : rawDate;
    const cycleKey = dParts ? `${dParts[1]}-${dParts[2]}` : rawDate.slice(0, 7);
    const cycleAr = global.AlmunirPDF?.cycleLabelAr ? global.AlmunirPDF.cycleLabelAr(cycleKey) : cycleKey;
    const isDisc = String(payment?.method || '').trim() === 'خصم';

    const receiptNo = String(payment?.receipt || payment?.receiptNo || '').trim();
    const accountNo = String(cust?.accountNo || cust?.legacyCode || cust?.meterNo || payment?.meterNo || '').trim();
    const repName = String(payment?.collectorName || st.delegateName || '').trim();

    const rows = [];
    if (receiptNo) rows.push({ label: 'رقم السند:', value: receiptNo, ltr: true });
    rows.push({ label: 'تاريخ السند:', value: displayDate, ltr: true });
    if (accountNo) rows.push({ label: 'رقم الحساب:', value: accountNo, ltr: true });
    rows.push({ label: 'اسم المشترك:', value: String(payment?.customerName || cust?.name || '—').trim(), ltr: false });
    rows.push({
      label: isDisc ? 'قيمة الخصم:' : 'المبلغ المدفوع:',
      value: `${fmtAmt(payment?.amount)} ريال`,
      ltr: false,
      isTotal: true,
    });
    if (payment?.balanceBefore !== undefined) {
      rows.push({ label: 'الرصيد السابق:', value: `${fmtAmt(payment.balanceBefore)} ريال`, ltr: false });
    }
    if (payment?.balanceAfter !== undefined) {
      rows.push({ label: 'المتبقي بعد السند:', value: `${fmtAmt(payment.balanceAfter)} ريال`, ltr: false });
    }
    if (repName) rows.push({ label: 'المحصّل:', value: repName, ltr: false });

    return {
      stationName: stName,
      headLines: buildHeadLines(st),
      bannerTitle: isDisc ? `إشعار خصم — ${cycleAr}` : `سند قبض نقدي — ${cycleAr}`,
      rows,
      note: String(st.note || 'شكراً لتعاونكم والتزامكم بالسداد').trim(),
      stamp: nowStampStr(),
    };
  }

  function buildTestSpec(settings) {
    const st = settings || global.D?.settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    return {
      stationName: stName,
      headLines: ['اختبار الطابعة الحرارية'],
      bannerTitle: `ورقة اختبار (${_config.paperMm}mm)`,
      rows: [
        { label: 'حالة الاتصال:', value: isConnected() ? 'متصل بالبلوتوث' : 'طباعة تلقائية', ltr: false },
        { label: 'عرض الورق:', value: `${_config.paperMm} مم (${getPaperDots(_config.paperMm).widthPx} نقطة)`, ltr: false },
        { label: 'النتيجة:', value: 'الطباعة العربية جاهزة', ltr: false, isTotal: true },
      ],
      note: 'شكراً لاستخدامكم نظام المنير',
      stamp: nowStampStr(),
    };
  }

  // ── Thermal Browser Print Fallback (58mm / 80mm @page top-level print root) ──

  function escHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function formatHeadLineHtml(hl) {
    const m = String(hl).match(/^([^:]+:)\s*(.+)$/);
    if (m && /[0-9+]/.test(m[2]) && !/[\u0600-\u06FF]/.test(m[2])) {
      return `${escHtml(m[1])} <span dir="ltr">${escHtml(m[2].trim())}</span>`;
    }
    return escHtml(hl);
  }

  function printThermalHtmlFallback(spec) {
    if (typeof document === 'undefined') return false;
    const mm = _config.paperMm === 80 ? 80 : 58;
    const rowsHtml = (spec.rows || [])
      .map((r) => `<tr${r.isTotal ? ' class="tot"' : ''}><td class="lbl">${escHtml(r.label)}</td><td class="val${r.ltr ? ' is-ltr' : ''}">${r.ltr ? `<span dir="ltr">${escHtml(r.value)}</span>` : escHtml(r.value)}</td></tr>`)
      .join('');

    let styleEl = document.getElementById('almunirThermalPrintStyle');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'almunirThermalPrintStyle';
      document.head?.appendChild(styleEl);
    }
    styleEl.textContent = `
      #almunirThermalPrintRoot{display:none;direction:rtl;font-family:'Cairo','IBM Plex Sans Arabic','Noto Sans Arabic',Tahoma,Arial,sans-serif;color:#000;background:#fff}
      #almunirThermalPrintRoot *{box-sizing:border-box;color:#000}
      #almunirThermalPrintRoot .tp-wrap{width:${mm - 4}mm;margin:0 auto;padding:2mm;background:#fff;font-size:${mm === 80 ? 11.5 : 10}px;line-height:1.35}
      #almunirThermalPrintRoot .tp-hd{text-align:center;border-top:2.5px solid #000;padding-top:4px;margin-bottom:5px}
      #almunirThermalPrintRoot .tp-st{font-size:${mm === 80 ? 15 : 13}px;font-weight:800;margin-bottom:2px}
      #almunirThermalPrintRoot .tp-hl{font-size:${mm === 80 ? 10.5 : 9.5}px;font-weight:700}
      #almunirThermalPrintRoot .tp-bn{background:#fff;color:#000;text-align:center;font-weight:800;padding:5px 4px;font-size:${mm === 80 ? 13 : 11.5}px;border:2.5px solid #000;border-bottom:1.5px solid #000}
      #almunirThermalPrintRoot table{width:100%;border-collapse:collapse;border:2.5px solid #000;border-top:0}
      #almunirThermalPrintRoot td{border-top:1px solid #000;padding:3.5px 5px;font-weight:700;vertical-align:middle;color:#000;background:#fff}
      #almunirThermalPrintRoot td.lbl{width:44%;text-align:right;border-left:1px solid #000}
      #almunirThermalPrintRoot td.val{width:56%;text-align:right}
      #almunirThermalPrintRoot td.val.is-ltr{text-align:left;direction:ltr}
      #almunirThermalPrintRoot tr.tot td{font-size:${mm === 80 ? 12 : 11}px;font-weight:900;border-top:2px double #000;border-bottom:2px double #000;border-left:1px solid #000}
      #almunirThermalPrintRoot .tp-ft{text-align:center;margin-top:6px;font-size:${mm === 80 ? 10 : 9}px;font-weight:700}
      #almunirThermalPrintRoot .tp-ft-note{margin-bottom:2px}
      @media print{
        @page{size:${mm}mm auto;margin:2mm}
        body.almunir-thermal-print > *:not(#almunirThermalPrintRoot){display:none!important}
        body.almunir-thermal-print #almunirThermalPrintRoot{display:block!important;width:${mm - 4}mm!important;margin:0 auto!important;background:#fff!important}
      }
    `;

    let rootEl = document.getElementById('almunirThermalPrintRoot');
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = 'almunirThermalPrintRoot';
      document.body.appendChild(rootEl);
    }
    rootEl.setAttribute('lang', 'ar');
    rootEl.setAttribute('dir', 'rtl');
    rootEl.innerHTML = `<div class="tp-wrap">
      <div class="tp-hd"><div class="tp-st">${escHtml(spec.stationName)}</div>${(spec.headLines || []).map((l) => `<div class="tp-hl">${formatHeadLineHtml(l)}</div>`).join('')}</div>
      <div class="tp-bn">${escHtml(spec.bannerTitle)}</div>
      <table><tbody>${rowsHtml}</tbody></table>
      <div class="tp-ft">${spec.note ? `<div class="tp-ft-note">${escHtml(spec.note)}</div>` : ''}<div>تاريخ الطباعة: <span dir="ltr">${escHtml(spec.stamp)}</span></div></div>
    </div>`;

    document.body.classList.add('almunir-thermal-print');
    const cleanup = () => {
      document.body.classList.remove('almunir-thermal-print');
      if (rootEl) rootEl.innerHTML = '';
    };
    const onAfterPrint = () => {
      cleanup();
      global.removeEventListener?.('afterprint', onAfterPrint);
    };
    global.addEventListener?.('afterprint', onAfterPrint);
    setTimeout(cleanup, 30000);

    try {
      global.focus?.();
      if (typeof global.print === 'function') {
        global.print();
        return true;
      }
    } catch {}
    return false;
  }

  function renderMonoSpec(spec) {
    const canvas = renderThermalSlipCanvas(spec, _config.paperMm);
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const mono = rgbaToMonochromeBytes(imgData.data, canvas.width, canvas.height, _config.threshold);
    return { canvas, mono };
  }

  async function printSpec(spec, opts = {}) {
    if (_busy) return false;
    _busy = true;
    emitChange();
    try {
      const canBt = hasWebBluetooth();
      const canAndroid = hasAndroidThermalBridge();

      // Synchronous system print fallback immediately if neither Bluetooth nor Android bridge exists
      if ((!canBt && !canAndroid) || opts.forceBrowserPrint === true) {
        global.showToast?.(`تم تجهيز الإيصال للطباعة الحرارية (${_config.paperMm}mm)`);
        return printThermalHtmlFallback(spec);
      }

      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 200))]).catch(() => {});
      }

      const rendered = renderMonoSpec(spec);
      if (!rendered) {
        return printThermalHtmlFallback(spec);
      }
      const { mono } = rendered;

      // 1. Android Native Thermal Bridge if available (strictly ESC/POS raster bitmap, never raw UTF-8 text)
      if (canAndroid && opts.forceBrowserPrint !== true) {
        try {
          const a = global.AndroidApp;
          const payload = buildEscPosRasterPayload(mono.bytes, mono.widthBytes, mono.height, {
            feedLines: _config.feedLines,
            autoCut: _config.autoCut,
          });
          const b64 = uint8ToBase64(payload);
          let sent = false;
          if (typeof a.printThermalEscPos === 'function') {
            sent = a.printThermalEscPos(b64) !== false;
          } else if (typeof a.printEscPosBase64 === 'function') {
            sent = a.printEscPosBase64(b64) !== false;
          } else if (typeof a.printBluetoothEscPos === 'function') {
            sent = a.printBluetoothEscPos(b64) !== false;
          } else if (typeof a.printBluetooth === 'function') {
            sent = a.printBluetooth(b64) !== false;
          }
          if (sent) {
            global.showToast?.(`تم إرسال الإيصال للطابعة عبر تطبيق الهاتف (${_config.paperMm}mm)`);
            return true;
          }
        } catch (err) {
          console.warn('Android thermal bridge error:', err);
        }
      }

      // 2. Web Bluetooth Direct (automatically connects or reconnects & streams Arabic raster bitmap)
      if (canBt && opts.forceBrowserPrint !== true) {
        let btAvailable = true;
        if (typeof navigator.bluetooth?.getAvailability === 'function') {
          try {
            btAvailable = await navigator.bluetooth.getAvailability();
          } catch {
            btAvailable = true;
          }
        }
        if (btAvailable) {
          try {
            if (!isConnected()) {
              const reconnected = await tryReconnectSavedDevice();
              if (!reconnected) {
                await connect();
              }
            }
            await writeEscPosRaster(mono.bytes, mono.widthBytes, mono.height, {
              feedLines: _config.feedLines,
              autoCut: _config.autoCut,
            });
            global.showToast?.(`تمت الطباعة الحرارية بنجاح (${_config.deviceName || _config.paperMm + 'mm'})`);
            return true;
          } catch (err) {
            const msg = String(err?.message || err || '');
            const isCancel = err?.name === 'NotFoundError' || /cancel/i.test(msg);
            global.showToast?.(
              isCancel
                ? 'لم يتم اختيار طابعة BLE — جارٍ فتح طباعة النظام'
                : 'تعذر الإرسال عبر البلوتوث — جارٍ فتح طباعة النظام'
            );
          }
        }
      }

      // 3. Top-level Thermal Print Fallback (works on Android WebView, Mobile Chrome & Desktop)
      return printThermalHtmlFallback(spec);
    } finally {
      _busy = false;
      emitChange();
    }
  }

  async function printBill(billOrId, custOverride) {
    const D = global.D || global.almunirBackup?.getRawData?.() || { bills: [], customers: [], settings: {} };
    let b = billOrId && typeof billOrId === 'object' ? billOrId : null;
    if (!b && billOrId !== undefined && billOrId !== null) {
      b = (D.bills || []).find((x) => String(x.id) === String(billOrId)) || null;
    }
    if (!b) {
      global.showToast?.('تعذر العثور على بيانات القراءة للطباعة');
      return false;
    }
    const cust = custOverride || (D.customers || []).find((x) => String(x.id) === String(b.customerId)) || null;
    const spec = buildReadingSpec(b, cust, D.settings || {});
    return printSpec(spec);
  }

  async function printReceipt(paymentOrId, custOverride) {
    const D = global.D || global.almunirBackup?.getRawData?.() || { payments: [], customers: [], settings: {} };
    let p = paymentOrId && typeof paymentOrId === 'object' ? paymentOrId : null;
    if (!p && paymentOrId !== undefined && paymentOrId !== null) {
      p = (D.payments || []).find((x) => String(x.id) === String(paymentOrId) || String(x.receipt) === String(paymentOrId)) || null;
    }
    if (!p) {
      global.showToast?.('تعذر العثور على بيانات السند للطباعة');
      return false;
    }
    const cust = custOverride || (D.customers || []).find((x) => String(x.id) === String(p.customerId)) || null;
    const spec = buildReceiptSpec(p, cust, D.settings || {});
    return printSpec(spec);
  }

  async function printTest() {
    const spec = buildTestSpec(global.D?.settings || {});
    return printSpec(spec);
  }

  function printFallbackTest() {
    const spec = buildTestSpec(global.D?.settings || {});
    return printThermalHtmlFallback(spec);
  }

  function numAr(n, maxFrac = 2) {
    const v = Number(n) || 0;
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxFrac });
  }

  function buildVoucherSpec(voucher, settings = {}) {
    const v = voucher || {};
    const st = settings || global.D?.settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const typeLabels = {
      receipt: 'سند قبض مالي',
      payment: 'سند صرف مالي',
      transfer: 'سند تحويل مالي',
      journal: 'قيد يومية مزدوج',
      single: 'سند حركة دفتر',
    };
    const headLines = [];
    if (st.address) headLines.push(String(st.address).trim());
    if (st.phone) headLines.push(`هاتف: ${String(st.phone).trim()}`);

    const rows = [
      { label: 'رقم السند:', value: String(v.voucherNo || v.refNo || '—'), ltr: true },
      { label: 'التاريخ:', value: String(v.date || ''), ltr: true },
    ];
    if (v.reference) rows.push({ label: 'المرجع:', value: String(v.reference), ltr: false });
    if (v.actorName) rows.push({ label: 'المستخدم:', value: String(v.actorName), ltr: false });

    const lines = Array.isArray(v.lines) ? v.lines : [];
    for (const l of lines) {
      const side = l.type === 'debit' ? 'مدين' : 'دائن';
      const cur = String(l.currency || 'YER');
      const fAmt = Number(l.foreignAmount ?? l.amount) || 0;
      const bAmt = Number(l.baseAmount ?? l.amount) || 0;
      const rateStr = l.exchangeRate && Number(l.exchangeRate) !== 1 ? ` × ${numAr(l.exchangeRate, 4)} = ${numAr(bAmt)}` : '';
      rows.push({
        label: `${side}: ${String(l.accountName || 'حساب')}`,
        value: `${numAr(fAmt)} ${cur}${rateStr}`,
        ltr: false,
      });
    }
    rows.push({
      label: 'إجمالي المدين / الدائن:',
      value: `${numAr(v.totalDebit || 0)} / ${numAr(v.totalCredit || 0)} ${String(v.baseCurrency || '')}`,
      ltr: false,
      isTotal: true,
    });
    if (v.isBalanced !== undefined) {
      rows.push({
        label: 'التوازن المحاسبي:',
        value: v.isBalanced ? 'قيد متوازن' : 'غير متوازن',
        ltr: false,
      });
    }

    return {
      stationName: stName,
      headLines,
      bannerTitle: typeLabels[v.voucherType] || 'سند محاسبي',
      rows,
      note: v.note ? `البيان: ${v.note}` : String(st.note || 'نظام المنير المحاسبي'),
      stamp: nowStampStr(),
    };
  }

  async function printVoucher(voucher, settings = {}) {
    const spec = buildVoucherSpec(voucher, settings);
    return printSpec(spec);
  }

  function buildAccountStatementSpec(account, statementData, settings = {}) {
    const acc = account || {};
    const stData = statementData || {};
    const st = settings || global.D?.settings || {};
    const rawName = String(st.name || 'المنير').trim() || 'المنير';
    const stName = rawName.startsWith('محطة') ? rawName : `محطة ${rawName}`;
    const curLabel = stData.displayCurrency && stData.displayCurrency !== 'ALL' ? stData.displayCurrency : (acc.defaultCurrency || 'YER');
    const headLines = [];
    if (acc.code) headLines.push(`رمز الحساب: ${acc.code}`);
    if (acc.phone) headLines.push(`هاتف: ${acc.phone}`);

    const rows = [
      { label: 'الحساب:', value: String(acc.name || '—'), ltr: false },
      { label: 'الطبيعة / العملة:', value: `${acc.nature === 'credit' ? 'دائن' : 'مدين'} (${curLabel})`, ltr: false },
      { label: 'رصيد افتتاحي:', value: numAr(stData.openingBalance || 0), ltr: true },
      { label: 'إجمالي مدين:', value: numAr(stData.totalDebit || 0), ltr: true },
      { label: 'إجمالي دائن:', value: numAr(stData.totalCredit || 0), ltr: true },
      {
        label: 'الرصيد النهائي:',
        value: `${numAr(Math.abs(Number(stData.closingBalance) || 0))} ${Number(stData.closingBalance) >= 0 ? 'له/دائن' : 'عليه/مدين'}`,
        ltr: false,
        isTotal: true,
      },
    ];
    const recent = Array.isArray(stData.rows) ? stData.rows.slice(-6) : [];
    for (const r of recent) {
      const amt = Number(r.foreignAmount ?? r.baseAmount ?? 0) || 0;
      const side = r.type === 'credit' ? 'دائن' : 'مدين';
      rows.push({
        label: `${String(r.date || '')} (${side})`,
        value: `${numAr(amt)} ${r.currency || ''} ${r.note ? '· ' + String(r.note).slice(0, 18) : ''}`.trim(),
        ltr: false,
      });
    }

    return {
      stationName: stName,
      headLines,
      bannerTitle: 'كشف حساب مختصر',
      rows,
      note: 'شكراً لتعاملكم معنا',
      stamp: nowStampStr(),
    };
  }

  async function printAccountStatement(account, statementData, settings = {}) {
    const spec = buildAccountStatementSpec(account, statementData, settings);
    return printSpec(spec);
  }

  // Bluetooth thermal printing works automatically on Print without a settings modal.
  function openSettingsModal() {
    global.showToast?.('الطابعة الحرارية تعمل تلقائياً عند الضغط على زر الطباعة');
    return false;
  }

  return {
    getPaperDots,
    rgbaToMonochromeBytes,
    buildEscPosRasterPayload,
    buildEscPosSlice,
    buildEscPosSlicedBands,
    chunkBytes,
    getState,
    getStatusLabel,
    saveConfig,
    subscribe,
    isConnected,
    hasWebBluetooth,
    hasAndroidThermalBridge,
    connect,
    disconnect,
    writeEscPosBytes,
    writeEscPosRaster,
    printBill,
    printReceipt,
    printVoucher,
    printAccountStatement,
    printTest,
    printFallbackTest,
    openSettingsModal,
    renderThermalSlipCanvas,
    buildReadingSpec,
    buildReceiptSpec,
    buildVoucherSpec,
    buildAccountStatementSpec,
    buildTestSpec,
    printThermalHtmlFallback,
  };
});


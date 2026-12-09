/* Al-Munir Bluetooth ESC/POS Thermal Printer Engine (Arabic Raster Bitmap + 58mm/80mm Slip Fallback) */
(function (global) {
  'use strict';

  const CFG_KEY = 'almunir_thermal_cfg_v1';
  const DEFAULT_CFG = {
    paperWidth: 58, // 58 (384 dots) or 80 (576 dots)
    threshold: 165, // 1-bit monochrome darkness threshold (100..220)
    chunkSize: 100, // safe BLE write chunk bytes
    chunkDelayMs: 16,
    autoCut: true,
    autoPrintReceipt: false,
    autoPrintInvoice: false,
    lastPrinterName: '',
  };

  // Standard GATT services advertised by 58mm/80mm BLE ESC/POS thermal printers
  const THERMAL_SERVICE_UUIDS = [
    '000018f0-0000-1000-8000-00805f9b34fb',
    '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
    '0000ffe0-0000-1000-8000-00805f9b34fb',
    '0000ff00-0000-1000-8000-00805f9b34fb',
    '0000ae30-0000-1000-8000-00805f9b34fb',
    '0000fff0-0000-1000-8000-00805f9b34fb',
    'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
    '0000af30-0000-1000-8000-00805f9b34fb',
  ];

  let btDevice = null;
  let btServer = null;
  let btChar = null;
  let isBusy = false;
  let cfg = loadCfg();

  function loadCfg() {
    try {
      const saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      return {
        ...DEFAULT_CFG,
        ...saved,
        paperWidth: Number(saved.paperWidth) === 80 ? 80 : 58,
        threshold: Math.min(220, Math.max(100, Number(saved.threshold) || 165)),
        chunkSize: Math.min(240, Math.max(20, Number(saved.chunkSize) || 100)),
      };
    } catch {
      return { ...DEFAULT_CFG };
    }
  }

  function saveCfg(patch) {
    cfg = {
      ...cfg,
      ...(patch || {}),
    };
    cfg.paperWidth = Number(cfg.paperWidth) === 80 ? 80 : 58;
    cfg.threshold = Math.min(220, Math.max(100, Number(cfg.threshold) || 165));
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
    } catch {
      // ignore storage errors
    }
    renderStatusUI();
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function numFmt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '0';
    return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  function moneyFmt(n) {
    return `${numFmt(n)} ريال`;
  }

  function stationNameOf(settings) {
    const raw = String(settings?.name || 'المنير').trim() || 'المنير';
    return raw.startsWith('محطة') ? raw : `محطة ${raw}`;
  }

  function nowStamp() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function isSupported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth && navigator.bluetooth.requestDevice);
  }

  function isConnected() {
    return Boolean(btDevice && btDevice.gatt && btDevice.gatt.connected && btChar);
  }

  function notify(msg) {
    if (typeof global.showToast === 'function') global.showToast(msg);
  }

  function renderStatusUI() {
    const connected = isConnected();
    const name = btDevice?.name || cfg.lastPrinterName || '';
    const label = connected
      ? `الطابعة: ${name || 'متصلة'} (${cfg.paperWidth}mm)`
      : (name ? `الطابعة: غير متصلة (${name})` : 'الطابعة الحرارية: غير متصلة');

    document.querySelectorAll('[data-printer-status]').forEach((el) => {
      el.textContent = label;
      el.style.color = connected ? '#0f7653' : '#5b6b7a';
    });
    document.querySelectorAll('[data-printer-btn]').forEach((btn) => {
      btn.textContent = connected ? `طابعة متصلة (${cfg.paperWidth}mm)` : 'ربط طابعة بلوتوث';
    });

    const modalStatus = document.getElementById('tpModalStatus');
    if (modalStatus) {
      modalStatus.textContent = connected
        ? `متصلة بنجاح: ${name || 'طابعة بلوتوث'} · عرض الورق ${cfg.paperWidth}mm`
        : (isSupported()
          ? 'غير متصلة حالياً. شغّل الطابعة الحرارية وفعّل البلوتوث ثم اضغط «بحث وربط».'
          : 'المتصفح الحالي لا يدعم Web Bluetooth المباشر (مثل iOS أو بعض المتصفحات). يمكنك استخدام الطباعة الحرارية عبر المتصفح / Android (RawBT) تلقائياً.');
      modalStatus.style.color = connected ? '#0f7653' : '#486174';
    }
    const discBtn = document.getElementById('tpDisconnectBtn');
    if (discBtn) discBtn.style.display = connected ? '' : 'none';
  }

  async function findWritableCharacteristic(server) {
    // 1. Try known printer services first
    for (const uuid of THERMAL_SERVICE_UUIDS) {
      try {
        const service = await server.getPrimaryService(uuid);
        const chars = await service.getCharacteristics();
        const found =
          chars.find((c) => c.properties.writeWithoutResponse) ||
          chars.find((c) => c.properties.write);
        if (found) return found;
      } catch {
        // continue
      }
    }
    // 2. Fallback: enumerate all accessible primary services
    try {
      const services = await server.getPrimaryServices();
      for (const service of services) {
        const chars = await service.getCharacteristics();
        const found =
          chars.find((c) => c.properties.writeWithoutResponse) ||
          chars.find((c) => c.properties.write);
        if (found) return found;
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function connect() {
    if (!isSupported()) {
      const msg = 'هذا المتصفح لا يدعم الربط المباشر عبر Web Bluetooth. افتح التطبيق في Chrome على Android/الكمبيوتر، أو استخدم الطباعة الحرارية عبر المتصفح (RawBT).';
      if (typeof global.appNotice === 'function') global.appNotice(msg, 'الطابعة الحرارية');
      return false;
    }
    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: THERMAL_SERVICE_UUIDS,
      });
      btDevice = device;
      device.addEventListener('gattserverdisconnected', () => {
        btChar = null;
        btServer = null;
        renderStatusUI();
        notify('انقطع اتصال الطابعة الحرارية');
      });

      const server = await device.gatt.connect();
      const char = await findWritableCharacteristic(server);
      if (!char) {
        try {
          server.disconnect();
        } catch {
          // ignore
        }
        throw new Error('لم يتم العثور على قناة طباعة BLE في هذا الجهاز. تأكد أن الطابعة تدعم Bluetooth BLE أو استخدم طباعة المتصفح / RawBT.');
      }

      btServer = server;
      btChar = char;
      saveCfg({ lastPrinterName: device.name || 'طابعة حرارية' });
      notify(`تم ربط الطابعة: ${device.name || 'طابعة حرارية'}`);
      renderStatusUI();
      return true;
    } catch (err) {
      const name = String(err?.name || '');
      if (name === 'NotFoundError') {
        notify('تم إلغاء اختيار الطابعة');
        return false;
      }
      const msg = err?.message || 'تعذر الاتصال بالطابعة الحرارية';
      if (typeof global.appNotice === 'function') global.appNotice(msg, 'تعذر ربط الطابعة');
      renderStatusUI();
      return false;
    }
  }

  function disconnect() {
    try {
      if (btDevice?.gatt?.connected) btDevice.gatt.disconnect();
    } catch {
      // ignore
    }
    btChar = null;
    btServer = null;
    renderStatusUI();
    notify('تم فصل الطابعة الحرارية');
  }

  // ── Canvas RTL Arabic Slip Renderer → 1-bit ESC/POS Raster Bitmap (GS v 0) ──
  function wrapArabicText(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [''];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
    return lines;
  }

  function renderBlocksToCanvas(blocks, widthDots) {
    const is80 = widthDots >= 500;
    const padX = is80 ? 18 : 10;
    const contentW = widthDots - padX * 2;
    const scale = is80 ? 1.28 : 1;
    const fontFamily = "'IBM Plex Sans Arabic', 'Cairo', Tahoma, Arial, sans-serif";

    const probe = document.createElement('canvas');
    probe.width = widthDots;
    probe.height = 100;
    const pctx = probe.getContext('2d');
    pctx.direction = 'rtl';

    const laidOut = [];
    let y = 14;

    for (const blk of blocks) {
      if (blk.type === 'space') {
        y += Math.round((blk.h || 8) * scale);
        continue;
      }
      if (blk.type === 'rule') {
        laidOut.push({ ...blk, y: y + 5 });
        y += 12;
        continue;
      }
      if (blk.type === 'center') {
        const sz = Math.round((blk.size || 20) * scale);
        const lh = Math.round(sz * 1.38);
        pctx.font = `${blk.bold ? '700' : '500'} ${sz}px ${fontFamily}`;
        const lines = wrapArabicText(pctx, blk.text, contentW);
        for (const line of lines) {
          laidOut.push({ type: 'centerLine', text: line, y: y + sz, sz, bold: !!blk.bold });
          y += lh;
        }
        continue;
      }
      if (blk.type === 'kv') {
        const sz = Math.round((blk.size || 19) * scale);
        const lh = Math.round(sz * 1.42);
        pctx.font = `700 ${sz}px ${fontFamily}`;
        const valText = String(blk.value ?? '—');
        const valW = pctx.measureText(valText).width;
        const lblMaxW = Math.max(80, contentW - Math.min(valW, contentW * 0.58) - 10);
        pctx.font = `${blk.bold ? '700' : '500'} ${sz}px ${fontFamily}`;
        const lblLines = wrapArabicText(pctx, blk.label, lblMaxW);
        laidOut.push({
          type: 'kvDraw',
          lblLines,
          value: valText,
          y,
          sz,
          lh,
          bold: !!blk.bold,
          ltrVal: !!blk.ltrVal,
        });
        y += Math.max(1, lblLines.length) * lh + 2;
        continue;
      }
      if (blk.type === 'boxTotal') {
        const lblSz = Math.round(19 * scale);
        const valSz = Math.round(28 * scale);
        const subSz = Math.round(16 * scale);
        pctx.font = `500 ${subSz}px ${fontFamily}`;
        const subLines = blk.sub ? wrapArabicText(pctx, blk.sub, contentW - 18) : [];
        const boxH =
          12 +
          lblSz * 1.25 +
          valSz * 1.3 +
          (subLines.length ? subLines.length * (subSz * 1.32) + 4 : 0) +
          10;
        laidOut.push({ ...blk, y, boxH, lblSz, valSz, subSz, subLines });
        y += boxH + 8;
        continue;
      }
      if (blk.type === 'row3') {
        const sz = Math.round((blk.size || 16) * scale);
        const lh = Math.round(sz * 1.45);
        laidOut.push({ ...blk, y, sz, lh });
        y += lh + 2;
      }
    }

    const totalH = Math.ceil(y + 24);
    const canvas = document.createElement('canvas');
    canvas.width = widthDots;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, widthDots, totalH);
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.textBaseline = 'alphabetic';

    for (const item of laidOut) {
      if (item.type === 'rule') {
        ctx.save();
        ctx.lineWidth = item.thick ? 3 : 1.5;
        if (item.dashed) ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(padX, item.y);
        ctx.lineTo(widthDots - padX, item.y);
        ctx.stroke();
        ctx.restore();
      } else if (item.type === 'centerLine') {
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        ctx.font = `${item.bold ? '700' : '500'} ${item.sz}px ${fontFamily}`;
        ctx.fillText(item.text, widthDots / 2, item.y, contentW);
      } else if (item.type === 'kvDraw') {
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.font = `${item.bold ? '700' : '500'} ${item.sz}px ${fontFamily}`;
        item.lblLines.forEach((line, idx) => {
          ctx.fillText(line, widthDots - padX, item.y + item.sz + idx * item.lh);
        });
        ctx.direction = item.ltrVal ? 'ltr' : 'rtl';
        ctx.textAlign = 'left';
        ctx.font = `700 ${item.sz}px ${fontFamily}`;
        ctx.fillText(item.value, padX, item.y + item.sz, contentW * 0.62);
      } else if (item.type === 'boxTotal') {
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(padX, item.y, contentW, item.boxH);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 3;
        ctx.strokeRect(padX + 1.5, item.y + 1.5, contentW - 3, item.boxH - 3);
        ctx.lineWidth = 1;
        ctx.strokeRect(padX + 6, item.y + 6, contentW - 12, item.boxH - 12);
        ctx.fillStyle = '#000000';
        ctx.direction = 'rtl';
        ctx.textAlign = 'center';
        let cy = item.y + 12 + item.lblSz;
        ctx.font = `700 ${item.lblSz}px ${fontFamily}`;
        ctx.fillText(item.label, widthDots / 2, cy, contentW - 20);
        cy += item.valSz * 1.24;
        ctx.font = `800 ${item.valSz}px ${fontFamily}`;
        ctx.fillText(item.value, widthDots / 2, cy, contentW - 20);
        if (item.subLines.length) {
          ctx.font = `600 ${item.subSz}px ${fontFamily}`;
          cy += 5;
          for (const sl of item.subLines) {
            cy += item.subSz * 1.26;
            ctx.fillText(sl, widthDots / 2, cy, contentW - 22);
          }
        }
        ctx.restore();
      } else if (item.type === 'row3') {
        ctx.direction = 'rtl';
        ctx.font = `${item.bold ? '700' : '500'} ${item.sz}px ${fontFamily}`;
        const baseline = item.y + item.sz;
        ctx.textAlign = 'right';
        ctx.fillText(String(item.right || ''), widthDots - padX, baseline, contentW * 0.48);
        ctx.textAlign = 'center';
        ctx.fillText(String(item.mid || ''), padX + contentW * 0.36, baseline, contentW * 0.24);
        ctx.textAlign = 'left';
        ctx.fillText(String(item.left || ''), padX, baseline, contentW * 0.28);
      }
    }

    return canvas;
  }

  function canvasToEscPosRaster(canvas, threshold, autoCut) {
    const w = canvas.width;
    const h = canvas.height;
    const widthBytes = Math.ceil(w / 8);
    const ctx = canvas.getContext('2d');
    const rgba = ctx.getImageData(0, 0, w, h).data;

    // Split tall slips into 256-dot vertical bands so small printer RAM buffers never overflow
    const bandHeight = 256;
    const parts = [];
    // ESC @ (Initialize printer) + center alignment
    parts.push(new Uint8Array([0x1b, 0x40, 0x1b, 0x61, 0x01]));

    for (let y0 = 0; y0 < h; y0 += bandHeight) {
      const bh = Math.min(bandHeight, h - y0);
      const header = new Uint8Array([
        0x1d, 0x76, 0x30, 0x00,
        widthBytes & 0xff, (widthBytes >> 8) & 0xff,
        bh & 0xff, (bh >> 8) & 0xff,
      ]);
      const data = new Uint8Array(widthBytes * bh);
      for (let row = 0; row < bh; row++) {
        const y = y0 + row;
        for (let bx = 0; bx < widthBytes; bx++) {
          let byte = 0;
          for (let bit = 0; bit < 8; bit++) {
            const x = bx * 8 + bit;
            if (x < w) {
              const idx = (y * w + x) * 4;
              const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
              if (lum < threshold) {
                byte |= 0x80 >> bit;
              }
            }
          }
          data[row * widthBytes + bx] = byte;
        }
      }
      parts.push(header, data);
    }

    // Feed 4 lines + optional partial cut (GS V 66 3)
    parts.push(new Uint8Array([0x1b, 0x64, 0x04]));
    if (autoCut) {
      parts.push(new Uint8Array([0x1d, 0x56, 0x42, 0x03]));
    }

    const totalLen = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.length;
    }
    return out;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function sendBytesBle(bytes) {
    if (!isConnected()) throw new Error('الطابعة غير متصلة');
    const step = cfg.chunkSize || 100;
    const delay = cfg.chunkDelayMs || 16;
    const useNoResp = Boolean(btChar.properties.writeWithoutResponse);
    for (let i = 0; i < bytes.length; i += step) {
      const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
      if (useNoResp) {
        await btChar.writeValueWithoutResponse(slice);
      } else {
        await btChar.writeValue(slice);
      }
      if (delay > 0) await sleep(delay);
    }
  }

  function blocksToThermalHtml(title, blocks, paperMm) {
    const body = blocks
      .map((blk) => {
        if (blk.type === 'space') return `<div style="height:${blk.h || 6}px"></div>`;
        if (blk.type === 'rule') {
          return `<hr style="border:0;border-top:${blk.thick ? '2px' : '1px'} ${blk.dashed ? 'dashed' : 'solid'} #000;margin:5px 0">`;
        }
        if (blk.type === 'center') {
          const fs = Math.max(10, Math.round((blk.size || 19) * 0.62));
          return `<div style="text-align:center;font-size:${fs}px;font-weight:${blk.bold ? 800 : 600};line-height:1.42;color:#000">${esc(blk.text)}</div>`;
        }
        if (blk.type === 'kv') {
          const fs = Math.max(10, Math.round((blk.size || 18) * 0.62));
          return `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:${fs}px;line-height:1.48;font-weight:${blk.bold ? 700 : 500};color:#000;padding:1px 0"><span>${esc(blk.label)}</span><b style="${blk.ltrVal ? 'direction:ltr;unicode-bidi:embed;' : ''}text-align:left;font-weight:800;color:#000">${esc(blk.value)}</b></div>`;
        }
        if (blk.type === 'boxTotal') {
          return `<div class="total-box"><div class="tb-lbl">${esc(blk.label)}</div><div class="tb-val">${esc(blk.value)}</div>${blk.sub ? `<div class="tb-sub">${esc(blk.sub)}</div>` : ''}</div>`;
        }
        if (blk.type === 'row3') {
          const fs = Math.max(9.5, Math.round((blk.size || 16) * 0.6));
          return `<div style="display:flex;justify-content:space-between;gap:4px;font-size:${fs}px;font-weight:${blk.bold ? 800 : 500};line-height:1.45;color:#000"><span style="flex:1;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(blk.right)}</span><span style="min-width:44px;text-align:center">${esc(blk.mid)}</span><span style="min-width:66px;text-align:left;direction:ltr">${esc(blk.left)}</span></div>`;
        }
        return '';
      })
      .join('');

    const wMm = paperMm === 80 ? 74 : 52;
    return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>
  *,*::before,*::after{box-sizing:border-box;color:#000!important;background-image:none!important;border-color:#000!important;box-shadow:none!important;text-shadow:none!important}
  html,body{margin:0;padding:0;background:#fff!important;color:#000!important;font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .slip{width:${wMm}mm;margin:6px auto;background:#fff!important;color:#000!important;padding:3.5mm 2.8mm;border:1px solid #000}
  .total-box{background:#fff!important;color:#000!important;text-align:center;padding:7px 6px;margin:7px 0;border:2.5px solid #000!important;outline:1px solid #000!important;outline-offset:-4px}
  .total-box .tb-lbl{font-size:11px;font-weight:800;line-height:1.35}
  .total-box .tb-val{font-size:18px;font-weight:900;margin:2px 0;line-height:1.25;font-variant-numeric:tabular-nums}
  .total-box .tb-sub{font-size:9.5px;font-weight:600;line-height:1.35}
  @page{size:${paperMm}mm auto;margin:1.5mm}
  @media print{
    html,body{background:#fff!important;margin:0;padding:0}
    .slip{margin:0 auto;border:0!important;width:100%;max-width:${wMm}mm;padding:1.5mm 1mm}
    button,script,.no-print{display:none!important;visibility:hidden!important}
  }
</style>
</head>
<body>
  <div class="slip">${body}</div>
</body>
</html>`;
  }

  async function printBlocks(title, blocks) {
    if (isBusy) return;
    isBusy = true;
    try {
      const widthDots = cfg.paperWidth === 80 ? 576 : 384;
      if (isConnected()) {
        notify('جارٍ الإرسال إلى الطابعة الحرارية…');
        const canvas = renderBlocksToCanvas(blocks, widthDots);
        const bytes = canvasToEscPosRaster(canvas, cfg.threshold, cfg.autoCut);
        await sendBytesBle(bytes);
        notify('تمت الطباعة الحرارية بنجاح');
        return true;
      }

      // If Android WebView bridge provides direct thermal printer support
      if (global.AndroidApp && typeof global.AndroidApp.printThermal === 'function') {
        const html = blocksToThermalHtml(title, blocks, cfg.paperWidth);
        global.AndroidApp.printThermal(html, title, cfg.paperWidth);
        return true;
      }

      // Fallback: pure black-and-white thermal slip preview (controls stay outside the slip document!)
      let previewMm = cfg.paperWidth === 80 ? 80 : 58;
      let currentHtml = blocksToThermalHtml(title, blocks, previewMm);
      if (typeof global.openModal === 'function') {
        global.openModal(
          `طباعة حرارية (أبيض وأسود) — ${title}`,
          `<div class="actions no-print" style="margin-bottom:8px;justify-content:space-between;flex-wrap:wrap">
             <div class="actions">
               ${isSupported() ? '<button type="button" class="good small" id="tpQuickConnectPrintBtn">بلوتوث وطباعة</button>' : ''}
               <button type="button" class="small" id="tpFallbackBrowserPrintBtn">طباعة (${previewMm}mm)</button>
               <button type="button" class="secondary small" id="tpShareImgBtn">صورة PNG</button>
             </div>
             <div class="actions">
               <button type="button" class="small ${previewMm === 58 ? '' : 'secondary'}" id="tpSize58Btn">58mm</button>
               <button type="button" class="small ${previewMm === 80 ? '' : 'secondary'}" id="tpSize80Btn">80mm</button>
               <button type="button" class="secondary small" onclick="closeModal()">إغلاق</button>
             </div>
           </div>
           <iframe id="tpPreviewFrame" title="${esc(title)}" style="width:100%;height:58vh;border:1.5px solid #000;border-radius:6px;background:#fff"></iframe>`
        );
        const frame = document.getElementById('tpPreviewFrame');
        if (frame) frame.srcdoc = currentHtml;
        const brBtn = document.getElementById('tpFallbackBrowserPrintBtn');
        const setMm = (mm) => {
          previewMm = mm === 80 ? 80 : 58;
          saveCfg({ paperWidth: previewMm });
          currentHtml = blocksToThermalHtml(title, blocks, previewMm);
          if (frame) frame.srcdoc = currentHtml;
          if (brBtn) brBtn.textContent = `طباعة (${previewMm}mm)`;
          const b58 = document.getElementById('tpSize58Btn');
          const b80 = document.getElementById('tpSize80Btn');
          if (b58) b58.classList.toggle('secondary', previewMm !== 58);
          if (b80) b80.classList.toggle('secondary', previewMm !== 80);
        };
        document.getElementById('tpSize58Btn')?.addEventListener('click', () => setMm(58));
        document.getElementById('tpSize80Btn')?.addEventListener('click', () => setMm(80));
        const connBtn = document.getElementById('tpQuickConnectPrintBtn');
        if (connBtn) {
          connBtn.onclick = async () => {
            const ok = await connect();
            if (ok) {
              global.closeModal();
              isBusy = false;
              await printBlocks(title, blocks);
            }
          };
        }
        if (brBtn) {
          brBtn.onclick = () => {
            try {
              if (global.AndroidApp && typeof global.AndroidApp.printDocument === 'function') {
                global.AndroidApp.printDocument(currentHtml, title);
                return;
              }
              frame?.contentWindow?.focus();
              frame?.contentWindow?.print();
            } catch {
              global.print();
            }
          };
        }
        const imgBtn = document.getElementById('tpShareImgBtn');
        if (imgBtn) {
          imgBtn.onclick = async () => {
            const c = renderBlocksToCanvas(blocks, previewMm === 80 ? 576 : 384);
            if (global.AlmunirPDF?.shareOrDownloadCanvas) {
              await global.AlmunirPDF.shareOrDownloadCanvas(c, `${title}-حراري.png`, title);
            }
          };
        }
      }
      return false;
    } catch (err) {
      const msg = err?.message || 'تعذر الإرسال إلى الطابعة الحرارية';
      if (typeof global.appNotice === 'function') global.appNotice(msg, 'خطأ في الطباعة');
      return false;
    } finally {
      isBusy = false;
    }
  }

  // ── High-Level Thermal Templates (Invoice has ZERO tariff & ZERO monthly fee!) ──
  function buildInvoiceBlocks(b, c, settings) {
    const name = c?.name || b.customerName || '—';
    const meterNo = b.meterNo || c?.meterNo || '—';
    const accountNo = c?.accountNo || c?.legacyCode || b.accountNo || '—';
    const invNo = b.invoiceNumber || String(b.id || '').slice(-5) || '—';
    const cycleLabel = global.AlmunirPDF?.cycleLabelAr ? global.AlmunirPDF.cycleLabelAr(b.cycle) : (b.cycle || '—');
    const prev = Number(b.previous) || 0;
    const curr = Number(b.current) || 0;
    const units = Number(b.units) || Math.max(0, curr - prev);
    const billAmt = Number(b.amount) || 0;
    const arrears =
      b.arrears !== undefined
        ? Math.max(0, Number(b.arrears) || 0)
        : Math.max(0, (Number(c?.balance) || 0) - billAmt);
    const totalDue = Math.round((arrears + billAmt) * 100) / 100;
    const words = global.AlmunirPDF?.tafqeetMoney ? global.AlmunirPDF.tafqeetMoney(totalDue) : '';

    const blocks = [
      { type: 'center', text: stationNameOf(settings), size: 26, bold: true },
    ];
    if (settings?.phone) blocks.push({ type: 'center', text: `هاتف: ${settings.phone}`, size: 17 });
    if (settings?.address) blocks.push({ type: 'center', text: settings.address, size: 16 });
    blocks.push(
      { type: 'rule', thick: true },
      { type: 'center', text: 'فاتورة استهلاك كهرباء', size: 22, bold: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: 'رقم الفاتورة', value: `#${invNo}`, ltrVal: true },
      { type: 'kv', label: 'الدورة', value: cycleLabel },
      { type: 'kv', label: 'التاريخ', value: b.date || nowStamp().slice(0, 10), ltrVal: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: 'المشترك', value: name, bold: true },
      { type: 'kv', label: 'رقم العداد', value: meterNo, ltrVal: true },
      { type: 'kv', label: 'رقم الحساب', value: accountNo, ltrVal: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: 'القراءة السابقة', value: numFmt(prev), ltrVal: true },
      { type: 'kv', label: 'القراءة الحالية', value: numFmt(curr), ltrVal: true },
      { type: 'kv', label: 'كمية الاستهلاك', value: `${numFmt(units)} kWh`, bold: true, ltrVal: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: 'فاتورة الدورة', value: moneyFmt(billAmt), bold: true },
      { type: 'kv', label: 'متأخرات سابقة', value: moneyFmt(arrears) },
      { type: 'space', h: 4 },
      { type: 'boxTotal', label: 'إجمالي المبلغ المستحق', value: moneyFmt(totalDue), sub: words }
    );
    if (settings?.note) {
      blocks.push({ type: 'space', h: 4 }, { type: 'center', text: settings.note, size: 16 });
    }
    blocks.push(
      { type: 'rule', dashed: true },
      { type: 'center', text: `طُبع: ${nowStamp()}`, size: 14 }
    );
    return blocks;
  }

  function buildReceiptBlocks(p, settings, collectorName = '') {
    const isDisc = String(p?.method || '').trim() === 'خصم';
    const before = Number(p.balanceBefore);
    const after = Number(p.balanceAfter);
    const hasBalances = Number.isFinite(before) && Number.isFinite(after);
    const words = global.AlmunirPDF?.tafqeetMoney ? global.AlmunirPDF.tafqeetMoney(p.amount) : '';
    const cCode = String(p.collectorCode || '').trim();
    const cName = String(p.collectorName || collectorName || '').trim();
    const cGroup = ['1', '2', '3', '4'].includes(String(p.collectorGroup || '').trim())
      ? String(p.collectorGroup).trim()
      : '';

    const blocks = [
      { type: 'center', text: stationNameOf(settings), size: 26, bold: true },
    ];
    if (settings?.phone) blocks.push({ type: 'center', text: `هاتف: ${settings.phone}`, size: 17 });
    blocks.push(
      { type: 'rule', thick: true },
      { type: 'center', text: isDisc ? 'إشعار خصم مالي' : 'سند قبض مالي', size: 22, bold: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: isDisc ? 'رقم الإشعار' : 'رقم السند', value: p.receipt || String(p.id || ''), ltrVal: true },
      { type: 'kv', label: 'التاريخ', value: p.date || nowStamp().slice(0, 10), ltrVal: true },
      { type: 'kv', label: isDisc ? 'النوع' : 'طريقة الدفع', value: isDisc ? 'خصم إداري' : 'نقداً' }
    );
    if (cCode) blocks.push({ type: 'kv', label: isDisc ? 'رمز المسؤول' : 'رمز المحصّل', value: cCode, bold: true, ltrVal: true });
    if (cGroup) blocks.push({ type: 'kv', label: 'المجموعة', value: `مجموعة ${cGroup}` });
    blocks.push(
      { type: 'rule', dashed: true },
      { type: 'kv', label: isDisc ? 'المستفيد' : 'استلمنا من', value: p.customerName || '—', bold: true }
    );
    if (isDisc && p.note) {
      blocks.push({ type: 'kv', label: 'سبب الخصم', value: p.note });
    }
    blocks.push(
      { type: 'space', h: 4 },
      { type: 'boxTotal', label: isDisc ? 'قيمة الخصم' : 'المبلغ المستلم', value: moneyFmt(p.amount), sub: words }
    );
    if (hasBalances) {
      blocks.push(
        { type: 'kv', label: isDisc ? 'الرصيد قبل الخصم' : 'الرصيد قبل السداد', value: moneyFmt(before) },
        { type: 'kv', label: 'الرصيد المتبقي', value: moneyFmt(after), bold: true }
      );
    }
    if (cName) {
      blocks.push({ type: 'kv', label: isDisc ? 'اعتمد بواسطة' : 'المحصّل', value: cCode ? `${cName} (${cCode})` : cName });
    }
    blocks.push(
      { type: 'space', h: 4 },
      { type: 'center', text: settings?.note || 'شكراً لتعاونكم وسرعة سدادكم', size: 16 },
      { type: 'rule', dashed: true },
      { type: 'center', text: `طُبع: ${nowStamp()}`, size: 14 }
    );
    return blocks;
  }

  function buildDailyCollectionBlocks(payments, dateStr, settings, collectorLabel = '') {
    const list = Array.isArray(payments) ? payments : [];
    const total = list.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const words = global.AlmunirPDF?.tafqeetMoney ? global.AlmunirPDF.tafqeetMoney(total) : '';
    const hasCodes = list.some((p) => String(p.collectorCode || '').trim());

    const blocks = [
      { type: 'center', text: stationNameOf(settings), size: 25, bold: true },
      { type: 'rule', thick: true },
      { type: 'center', text: 'كشف التحصيل', size: 22, bold: true },
      { type: 'kv', label: 'الفترة / التاريخ', value: dateStr, ltrVal: true },
      { type: 'kv', label: 'عدد السندات', value: String(list.length), bold: true, ltrVal: true },
    ];
    if (collectorLabel) {
      blocks.push({ type: 'kv', label: 'المحصّل', value: collectorLabel });
    }
    blocks.push(
      { type: 'rule', dashed: true },
      { type: 'row3', right: 'المشترك', mid: hasCodes ? 'الرمز' : 'الطريقة', left: 'المبلغ', bold: true },
      { type: 'rule' }
    );
    if (!list.length) {
      blocks.push({ type: 'center', text: 'لا توجد تحصيلات مسجلة', size: 17 });
    } else {
      for (const p of list) {
        const shortName = String(p.customerName || '—').slice(0, 18);
        const midVal = hasCodes
          ? String(p.collectorCode || p.method || '—').slice(0, 8)
          : String(p.method || 'نقداً').slice(0, 8);
        blocks.push({
          type: 'row3',
          right: shortName,
          mid: midVal,
          left: numFmt(p.amount),
          size: 16,
        });
      }
    }
    blocks.push(
      { type: 'rule', thick: true },
      { type: 'boxTotal', label: 'إجمالي التحصيل', value: moneyFmt(total), sub: words },
      { type: 'space', h: 6 },
      { type: 'kv', label: 'توقيع المحصّل', value: '_____________' },
      { type: 'kv', label: 'توقيع المستلم', value: '_____________' },
      { type: 'rule', dashed: true },
      { type: 'center', text: `طُبع: ${nowStamp()}`, size: 14 }
    );
    return blocks;
  }

  function buildTestBlocks(settings) {
    return [
      { type: 'center', text: stationNameOf(settings), size: 26, bold: true },
      { type: 'rule', thick: true },
      { type: 'center', text: 'اختبار الطابعة الحرارية', size: 22, bold: true },
      { type: 'rule', dashed: true },
      { type: 'kv', label: 'الحالة', value: 'متصلة بنجاح' },
      { type: 'kv', label: 'عرض الورق', value: `${cfg.paperWidth}mm`, ltrVal: true },
      { type: 'kv', label: 'التشفير العربي', value: 'نقطي واضح ✓' },
      { type: 'boxTotal', label: 'تجربة الطباعة', value: '12,500 ريال', sub: 'فقط اثنا عشر ألفاً وخمسمائة ريال' },
      { type: 'center', text: nowStamp(), size: 15 },
    ];
  }

  function openPrinterModal(settings) {
    if (typeof global.openModal !== 'function') return;
    const st = settings || global.almunirBackup?.getSettings?.() || {};
    global.openModal(
      'إعدادات الطابعة الحرارية (Bluetooth)',
      `<div class="notice" id="tpModalStatus" style="margin-bottom:12px;font-weight:600"></div>
       <div class="formgrid">
         <div>
           <label for="tpWidthSel">عرض ورق الطابعة</label>
           <select id="tpWidthSel">
             <option value="58" ${cfg.paperWidth === 58 ? 'selected' : ''}>58mm (الطابعات المحمولة الصغيرة)</option>
             <option value="80" ${cfg.paperWidth === 80 ? 'selected' : ''}>80mm (الطابعات المتوسطة)</option>
           </select>
         </div>
         <div>
           <label for="tpDarknessSel">درجة وضوح وسواد الطباعة</label>
           <select id="tpDarknessSel">
             <option value="140" ${cfg.threshold <= 145 ? 'selected' : ''}>خفيف (توفير البطارية)</option>
             <option value="165" ${cfg.threshold > 145 && cfg.threshold <= 185 ? 'selected' : ''}>متوازن (موصى به)</option>
             <option value="200" ${cfg.threshold > 185 ? 'selected' : ''}>داكن جداً (واضح للعربي)</option>
           </select>
         </div>
       </div>
       <div class="auto-backup-checks" style="margin-top:12px">
         <label><input type="checkbox" id="tpAutoCutCb" ${cfg.autoCut ? 'checked' : ''}> أمر قص الورق التلقائي (إن كان مدعوماً)</label>
         <label><input type="checkbox" id="tpAutoReceiptCb" ${cfg.autoPrintReceipt ? 'checked' : ''}> طباعة حرارية تلقائية بعد حفظ سند القبض عند الاتصال</label>
         <label><input type="checkbox" id="tpAutoInvoiceCb" ${cfg.autoPrintInvoice ? 'checked' : ''}> طباعة حرارية تلقائية بعد اعتماد القراءة عند الاتصال</label>
       </div>
       <p class="muted" style="font-size:11.5px;margin:4px 0 12px">يتم تحويل النص العربي إلى صورة نقطية عالية الوضوح لتفادي تقطع الحروف على جميع الطابعات الحرارية الصينية وESC/POS.</p>
       <div class="actions">
         <button type="button" class="good" id="tpConnectBtn">بحث وربط طابعة بلوتوث</button>
         <button type="button" class="secondary" id="tpTestBtn">طباعة ورقة اختبار</button>
         <button type="button" class="danger" id="tpDisconnectBtn" style="display:none">فصل الطابعة</button>
         <button type="button" class="secondary" onclick="closeModal()">إغلاق</button>
       </div>`
    );

    const syncFromModal = () => {
      saveCfg({
        paperWidth: Number(document.getElementById('tpWidthSel')?.value) === 80 ? 80 : 58,
        threshold: Number(document.getElementById('tpDarknessSel')?.value) || 165,
        autoCut: Boolean(document.getElementById('tpAutoCutCb')?.checked),
        autoPrintReceipt: Boolean(document.getElementById('tpAutoReceiptCb')?.checked),
        autoPrintInvoice: Boolean(document.getElementById('tpAutoInvoiceCb')?.checked),
      });
    };

    ['tpWidthSel', 'tpDarknessSel', 'tpAutoCutCb', 'tpAutoReceiptCb', 'tpAutoInvoiceCb'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', syncFromModal);
    });
    document.getElementById('tpConnectBtn')?.addEventListener('click', () => connect());
    document.getElementById('tpTestBtn')?.addEventListener('click', () =>
      printBlocks('اختبار الطابعة', buildTestBlocks(st))
    );
    document.getElementById('tpDisconnectBtn')?.addEventListener('click', () => disconnect());
    renderStatusUI();
  }

  global.AlmunirThermal = {
    isSupported,
    isConnected,
    getConfig: () => ({ ...cfg }),
    saveConfig: saveCfg,
    connect,
    disconnect,
    openPrinterModal,
    renderStatusUI,
    printInvoice: (bill, customer, settings) =>
      printBlocks(`فاتورة #${bill.invoiceNumber || bill.id || ''}`, buildInvoiceBlocks(bill, customer, settings)),
    printReceipt: (payment, settings, collectorName) =>
      printBlocks(`سند قبض ${payment.receipt || payment.id || ''}`, buildReceiptBlocks(payment, settings, collectorName)),
    printDailyCollectionReport: (payments, dateStr, settings, collectorLabel) =>
      printBlocks(`كشف التحصيل اليومي ${dateStr}`, buildDailyCollectionBlocks(payments, dateStr, settings, collectorLabel)),
    printTestPage: (settings) =>
      printBlocks('اختبار الطابعة الحرارية', buildTestBlocks(settings)),
    // Exposed for automated checks
    _buildInvoiceBlocks: buildInvoiceBlocks,
    _buildReceiptBlocks: buildReceiptBlocks,
    _buildDailyCollectionBlocks: buildDailyCollectionBlocks,
    _blocksToThermalHtml: blocksToThermalHtml,
  };
})(window);

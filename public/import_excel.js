function importExcelSubscribers(event) {
  const input = event && event.target;
  const file = input && input.files && input.files[0];
  const info = document.getElementById('excelImportInfo');
  if (!file) return;

  const finish = () => {
    if (input) input.value = '';
  };
  const setInfo = (text, isError = false) => {
    if (!info) return;
    info.textContent = text;
    info.style.color = isError ? '#bd3b32' : '';
  };
  const showNoticeModal = (title, messageHtml) => {
    if (typeof window.openModal === 'function') {
      window.openModal(
        title,
        `<div class="notice">${messageHtml}</div>
         <div class="actions"><button type="button" onclick="closeModal()">إغلاق</button></div>`
      );
    } else {
      setInfo(String(messageHtml).replace(/<[^>]+>/g, ' '), true);
    }
  };
  const escHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));

  (async () => {
    try {
      if (!window.XLSX && typeof window.ensureXlsxLoaded === 'function') {
        setInfo('جارٍ تجهيز أداة قراءة Excel…');
        await window.ensureXlsxLoaded();
      }
      if (!window.XLSX) throw new Error('لم يتم تحميل قارئ Excel');
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('حجم الملف أكبر من الحد المسموح (25 ميجابايت)');
      }
      setInfo('جارٍ قراءة ملف Excel على الجهاز…');

      const buffer = file.arrayBuffer
        ? await file.arrayBuffer()
        : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('تعذرت قراءة الملف'));
            reader.onload = () => resolve(reader.result);
            reader.readAsArrayBuffer(file);
          });

      const book = XLSX.read(new Uint8Array(buffer), {
        type: 'array',
        cellDates: false,
      });
      if (!book.SheetNames || !book.SheetNames.length) {
        throw new Error('لم أجد أوراق بيانات في الملف');
      }

      const normalizeHeader = (value) =>
        String(value ?? '')
          .trim()
          .toLowerCase()
          .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
          .replace(/[أإآ]/g, 'ا')
          .replace(/ى/g, 'ي')
          .replace(/ة/g, 'ه')
          .replace(/[^a-z0-9\u0600-\u06FF]/g, '');

      const headerAliases = {
        name: [
          'name',
          'fullname',
          'customername',
          'clientname',
          'subscriber',
          'subscribername',
          'اسم',
          'الاسم',
          'الاسمالكامل',
          'اسمالمشترك',
          'اسمالعميل',
          'المشترك',
          'العميل',
          'اسمالمشتركين',
          'اسمالزبون',
        ],
        code: [
          'accountno',
          'accountnumber',
          'customerid',
          'customerno',
          'legacycode',
          'code',
          'رقمالحساب',
          'رقمالمشترك',
          'رقمالاشتراك',
          'رقمالعميل',
          'كودالمشترك',
          'الكود',
          'كود',
        ],
        phone: [
          'phone',
          'mobile',
          'tel',
          'telephone',
          'phonenumber',
          'mobilenumber',
          'رقمالهاتف',
          'رقمالجوال',
          'رقمالموبايل',
          'رقمالتواصل',
          'الهاتف',
          'هاتف',
          'الجوال',
          'جوال',
          'موبايل',
          'الموبايل',
          'تلفون',
          'التلفون',
        ],
        address: ['address', 'العنوان', 'عنوان', 'الحي', 'عنوانالمشترك'],
        place: [
          'place',
          'location',
          'group',
          'area',
          'الموقع',
          'المنطقه',
          'المجموعه',
        ],
        currentRead: [
          'newread',
          'currentread',
          'currentreading',
          'meterreading',
          'reading',
          'القراءهالجديده',
          'القراءهالحاليه',
          'القراءه',
          'قراءهالعداد',
          'الحاليه',
        ],
        lastRead: [
          'lastread',
          'previousread',
          'previousreading',
          'القراءهالسابقه',
          'السابقه',
        ],
        meterNo: [
          'numberc',
          'meterno',
          'meternumber',
          'meterid',
          'رقمالعداد',
          'العداد',
          'عداد',
        ],
        balance: [
          'balance',
          'total',
          'due',
          'debt',
          'currentbalance',
          'amountdue',
          'amount',
          'الرصيد',
          'رصيد',
          'الرصيدالحالي',
          'الرصيدالمستحق',
          'المديونيه',
          'مديونيه',
          'المديونيهالحاليه',
          'الاجمالي',
          'اجمالي',
          'المجموع',
          'المستحق',
          'المبلغالمستحق',
          'الدين',
        ],
        subscription: [
          'subscripfee',
          'subscriptionfee',
          'subscription',
          'subscriptionamount',
          'رسومالاشتراك',
          'الاشتراك',
          'الاشتراكالشهري',
        ],
        arrears: ['latefee', 'arrears', 'olddebt', 'المتاخرات', 'متاخرات'],
        unitPrice: [
          'unityprice',
          'unitprice',
          'rate',
          'سعرالوحده',
          'سعرالكيلو',
        ],
      };
      const aliasSets = Object.fromEntries(
        Object.entries(headerAliases).map(([key, values]) => [
          key,
          new Set(values.map(normalizeHeader)),
        ])
      );

      let chosenSheetRows = [];
      let headerRow = -1;
      let bestScore = -1;
      let columns = {};

      for (const sheetName of book.SheetNames) {
        const sheet = book.Sheets[sheetName];
        if (!sheet) continue;
        const rows = XLSX.utils.sheet_to_json(sheet, {
          header: 1,
          defval: '',
          raw: false,
          blankrows: false,
        });
        if (!rows.length) continue;

        for (let r = 0; r < Math.min(rows.length, 25); r++) {
          const row = rows[r] || [];
          const candidate = {};
          for (const key of Object.keys(aliasSets)) {
            candidate[key] = row.findIndex((cell) =>
              aliasSets[key].has(normalizeHeader(cell))
            );
          }
          // Fallback partial matching for Arabic column headers
          if (candidate.name < 0) {
            candidate.name = row.findIndex((cell) => {
              const nh = normalizeHeader(cell);
              return (
                nh &&
                !nh.includes('رقم') &&
                !nh.includes('هاتف') &&
                !nh.includes('جوال') &&
                (nh.includes('اسم') || nh.includes('عميل') || nh.includes('مشترك'))
              );
            });
          }
          if (candidate.phone < 0) {
            candidate.phone = row.findIndex((cell) => {
              const nh = normalizeHeader(cell);
              return (
                nh &&
                (nh.includes('جوال') ||
                  nh.includes('هاتف') ||
                  nh.includes('موبايل') ||
                  nh.includes('تلفون'))
              );
            });
          }
          if (candidate.balance < 0) {
            candidate.balance = row.findIndex((cell) => {
              const nh = normalizeHeader(cell);
              return (
                nh &&
                (nh.includes('مديوني') ||
                  nh.includes('الرصيد') ||
                  nh.includes('اجمالي') ||
                  nh.includes('مستحق'))
              );
            });
          }

          const score =
            Object.values(candidate).filter((i) => i >= 0).length +
            (candidate.name >= 0 ? 4 : 0) +
            (candidate.code >= 0 ? 2 : 0) +
            (candidate.phone >= 0 ? 1 : 0);
          if (candidate.name >= 0 && score > bestScore) {
            bestScore = score;
            headerRow = r;
            columns = candidate;
            chosenSheetRows = rows;
          }
        }
        if (headerRow >= 0 && columns.name >= 0) break;
      }

      if (!chosenSheetRows.length && book.Sheets[book.SheetNames[0]]) {
        const firstRows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
          header: 1,
          defval: '',
          raw: false,
          blankrows: false,
        });
        if (!firstRows.length) throw new Error('الملف فارغ');
      }

      if (headerRow < 0 || columns.name < 0) {
        throw new Error(
          'لم أتعرف على عمود الاسم. تأكد من وجود عمود بعنوان "الاسم" أو "اسم المشترك" أو "name".'
        );
      }

      const rows = chosenSheetRows;
      if (rows.length - headerRow - 1 > 20000) {
        throw new Error('عدد الصفوف يتجاوز الحد المسموح (20,000 صف)');
      }

      const normalizedHeaders = (rows[headerRow] || []).map(normalizeHeader);
      const isNovember2026Layout =
        normalizedHeaders.includes('رقمالحساب') &&
        normalizedHeaders.includes('اسمالمشترك') &&
        normalizedHeaders.includes('الاجمالي') &&
        normalizedHeaders.includes('الجوال');
      const isLegacyFixedLayout =
        normalizedHeaders.includes('accountno') &&
        normalizedHeaders.includes('newread') &&
        normalizedHeaders.includes('unityprice');

      const setCol = (key, index) => {
        if (columns[key] < 0) columns[key] = index;
      };
      if (isNovember2026Layout) {
        setCol('code', 1);
        setCol('name', 2);
        setCol('address', 3);
        setCol('place', 4);
        setCol('lastRead', 5);
        setCol('currentRead', 6);
        setCol('meterNo', 12);
        setCol('phone', 13);
        setCol('subscription', 9);
        setCol('arrears', 10);
        setCol('balance', 11);
        setCol('unitPrice', 14);
      } else if (isLegacyFixedLayout) {
        if (columns.balance < 0) columns.balance = 11;
        if (columns.meterNo < 0) columns.meterNo = 12;
        if (columns.subscription < 0) columns.subscription = 9;
        if (columns.arrears < 0) columns.arrears = 10;
        if (columns.unitPrice < 0) columns.unitPrice = 15;
        if (columns.address < 0) columns.address = 3;
        if (columns.place < 0) columns.place = 13;
        if (columns.phone < 0) columns.phone = 14;
        if (columns.currentRead < 0) columns.currentRead = 6;
        if (columns.lastRead < 0) columns.lastRead = 5;
      }

      const arabicDigits = (value) =>
        String(value ?? '')
          .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
          .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
      const cell = (row, index) =>
        index >= 0 && index < row.length ? row[index] : '';
      const text = (value) => arabicDigits(value).trim();
      const number = (value) => {
        if (value === null || value === undefined || String(value).trim() === '')
          return null;
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        const s = arabicDigits(value)
          .replace(/[٬،,\s]/g, '')
          .replace(/[٫]/g, '.')
          .replace(/[^0-9.+-]/g, '');
        if (!s || s === '+' || s === '-' || s === '.') return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
      };
      const codeKey = (value) => text(value).toUpperCase().replace(/\s+/g, '');
      const phoneKey = (value) => arabicDigits(value).replace(/[^0-9]/g, '');
      const nameKey = (value) => normalizeHeader(value);
      const addressKey = (value) => normalizeHeader(value);

      const customers = Array.isArray(D.customers) ? D.customers : (D.customers = []);
      const existingCodes = new Set(
        customers.map((s) => codeKey(s.legacyCode || s.accountNo)).filter(Boolean)
      );
      const existingMeters = new Set(
        customers.map((s) => codeKey(s.meterNo)).filter(Boolean)
      );
      const existingNames = new Set(
        customers.map((s) => nameKey(s.name)).filter(Boolean)
      );
      const existingPhones = new Set(
        customers.map((s) => phoneKey(s.phone)).filter((p) => p.length >= 6)
      );

      const additions = [];
      let skipped = 0;
      let invalid = 0;
      const baseUid = Date.now() * 1000;

      for (let r = headerRow + 1; r < rows.length; r++) {
        const row = rows[r] || [];
        const name = text(cell(row, columns.name));
        if (!name) {
          invalid++;
          continue;
        }
        const phone = text(cell(row, columns.phone));
        const code = text(cell(row, columns.code));
        const address = text(cell(row, columns.address));
        const place = text(cell(row, columns.place));
        const meterNoRaw = text(cell(row, columns.meterNo));
        const codeId = codeKey(code);
        const mKey = codeKey(meterNoRaw);
        const pKey = phoneKey(phone);
        const nKey = nameKey(name);

        if (
          (codeId && existingCodes.has(codeId)) ||
          (mKey && existingMeters.has(mKey)) ||
          (nKey && existingNames.has(nKey)) ||
          (pKey.length >= 6 && existingPhones.has(pKey))
        ) {
          skipped++;
          continue;
        }

        let meter = number(cell(row, columns.currentRead));
        if (meter === null) meter = number(cell(row, columns.lastRead));
        const subscription = number(cell(row, columns.subscription));
        const arrears = number(cell(row, columns.arrears));
        const unitPrice = number(cell(row, columns.unitPrice));
        let balance = number(cell(row, columns.balance));
        if (balance === null && isLegacyFixedLayout) {
          const usageAmount = number(cell(row, 8));
          if (usageAmount !== null) {
            balance = usageAmount + (subscription || 0) + (arrears || 0);
          }
        }
        const notes = [];
        if (address) notes.push('العنوان: ' + address);
        if (place) notes.push('المجموعة/الموقع: ' + place);
        const meterNo = text(cell(row, columns.meterNo));
        if (meterNo) notes.push('رقم العداد: ' + meterNo);
        const reportNo = text(cell(row, isNovember2026Layout ? 0 : -1));
        const consumption = number(cell(row, isNovember2026Layout ? 7 : -1));
        const usageAmount = number(cell(row, isNovember2026Layout ? 8 : -1));
        if (reportNo) notes.push('رقم التقرير: ' + reportNo);
        if (consumption !== null) notes.push('الفارق/الاستهلاك: ' + consumption);
        if (usageAmount !== null) notes.push('مبلغ الاستهلاك: ' + usageAmount);
        if (subscription !== null) notes.push('رسوم الاشتراك: ' + subscription);
        if (arrears !== null) notes.push('المتأخرات: ' + arrears);
        if (unitPrice !== null) notes.push('سعر الوحدة: ' + unitPrice);

        const prevReadVal = number(cell(row, columns.lastRead));
        const currReadVal = number(cell(row, columns.currentRead));

        additions.push({
          id: baseUid + additions.length + 1,
          name,
          phone,
          meter: meter === null ? 0 : meter,
          balance: balance === null ? 0 : balance,
          notes: notes.join(' | '),
          accountNo: code,
          legacyCode: code,
          address,
          meterNo,
          subscription: subscription === null ? 0 : subscription,
          arrears: arrears === null ? 0 : arrears,
          reportNo,
          previousRead: prevReadVal === null ? 0 : prevReadVal,
          currentRead: currReadVal === null ? 0 : currReadVal,
          group: place,
          consumption: consumption === null ? 0 : consumption,
          usageAmount: usageAmount === null ? 0 : usageAmount,
          unitPrice: unitPrice === null ? 0 : unitPrice,
          importedCycle: isNovember2026Layout ? 'نوفمبر 2026' : '',
        });

        if (codeId) existingCodes.add(codeId);
        if (mKey) existingMeters.add(mKey);
        if (nKey) existingNames.add(nKey);
        if (pKey.length >= 6) existingPhones.add(pKey);
      }

      if (!additions.length) {
        const msg =
          'لم تتم إضافة مشتركين جدد. تم تجاهل ' +
          skipped +
          ' مطابقاً، والصفوف بلا اسم: ' +
          invalid +
          '.';
        setInfo(msg, true);
        showNoticeModal('لا يوجد مشتركون جدد للاستيراد', escHtml(msg));
        return;
      }

      const previewNames = additions
        .slice(0, 5)
        .map((a) => `<li>${escHtml(a.name)}${a.phone ? ' (' + escHtml(a.phone) + ')' : ''}</li>`)
        .join('');

      const applyAdditions = () => {
        const prevLen = D.customers.length;
        try {
          D.customers.push(...additions);
          persist();
        } catch (storageErr) {
          D.customers.length = prevLen;
          throw new Error(
            'تعذر حفظ جميع المشتركين في ذاكرة المتصفح (قد تكون الذاكرة ممتلئة).'
          );
        }
        const doneMsg =
          'اكتمل الاستيراد: أُضيف ' +
          additions.length +
          ' مشتركاً، وتُجاوز ' +
          skipped +
          ' مكرراً، واستُبعد ' +
          invalid +
          ' صفاً بلا اسم.';
        setInfo(doneMsg, false);
        show('customers');
        showNoticeModal(
          'اكتمل استيراد المشتركين بنجاح',
          `<b>أُضيف:</b> ${additions.length} مشترك<br><b>المكرر (تم تجاهله):</b> ${skipped}<br><b>بلا اسم:</b> ${invalid}`
        );
      };

      if (typeof window.openModal === 'function') {
        window.openModal(
          'تأكيد استيراد المشتركين من Excel',
          `<div class="notice">
             تم العثور على <b>${additions.length}</b> مشترك جديد.<br>
             سيتم تجاهل <b>${skipped}</b> مطابقاً و<b>${invalid}</b> صفاً بلا اسم.<br>
             لن تُستبدل بيانات المشتركين الحاليين ولا سجلات التحصيل أو الفواتير.
           </div>
           ${
             previewNames
               ? `<p class="muted" style="margin-bottom:4px">معاينة أوائل الأسماء:</p><ul style="margin:0 0 12px;padding-right:18px;font-size:13px">${previewNames}</ul>`
               : ''
           }
           <div class="actions">
             <button type="button" class="good" id="confirmExcelImportBtn">تأكيد استيراد ${additions.length} مشترك</button>
             <button type="button" class="secondary" id="cancelExcelImportBtn">إلغاء</button>
           </div>`
        );
        const confirmBtn = document.getElementById('confirmExcelImportBtn');
        const cancelBtn = document.getElementById('cancelExcelImportBtn');
        if (confirmBtn) {
          confirmBtn.onclick = () => {
            window.closeModal();
            try {
              applyAdditions();
            } catch (err) {
              const m = err?.message || 'تعذر حفظ البيانات';
              setInfo(m, true);
              showNoticeModal('تعذر استيراد الملف', escHtml(m));
            }
          };
        }
        if (cancelBtn) {
          cancelBtn.onclick = () => {
            window.closeModal();
            setInfo('أُلغي الاستيراد؛ لم تتغير البيانات.');
          };
        }
      } else {
        applyAdditions();
      }
    } catch (error) {
      const message =
        error && error.message ? error.message : 'تعذر قراءة ملف Excel';
      setInfo(message, true);
      showNoticeModal('تعذر استيراد ملف المشتركين', escHtml(message));
    } finally {
      finish();
    }
  })();
}

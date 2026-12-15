(function () {
  'use strict';

  const ACCOUNTS_KEY = 'amar-hisheb-accounts-v1';
  const SESSION_KEY = 'amar-hisheb-session-v1';
  const IDB_NAME = 'amar-hisheb-idb-v1';
  const IDB_STORE = 'kv';

  const memoryStore = new Map();
  let idbPromise = null;
  let isPremium = false;
  let showImages = true;
  let enableAnimations = true;

  function openIdb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const idb = req.result;
          if (!idb.objectStoreNames.contains(IDB_STORE)) {
            idb.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return idbPromise;
  }
  function idbPut(key, value) {
    openIdb().then((idb) => {
      if (!idb) return;
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(String(value), key);
      } catch {
        // Ignore IDB write failures
      }
    });
  }
  function idbRemove(key) {
    openIdb().then((idb) => {
      if (!idb) return;
      try {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
      } catch {
        // Ignore IDB delete failures
      }
    });
  }
  function idbGetAll() {
    return openIdb().then((idb) => new Promise((resolve) => {
      if (!idb) return resolve(null);
      try {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const out = {};
        if (typeof store.getAllKeys === 'function' && typeof store.getAll === 'function') {
          const keysReq = store.getAllKeys();
          const valsReq = store.getAll();
          tx.oncomplete = () => {
            const ks = keysReq.result || [];
            const vs = valsReq.result || [];
            ks.forEach((k, i) => { out[k] = vs[i]; });
            resolve(out);
          };
          tx.onerror = () => resolve(null);
        } else {
          const curReq = store.openCursor();
          curReq.onsuccess = () => {
            const cur = curReq.result;
            if (cur) {
              out[cur.key] = cur.value;
              cur.continue();
            } else {
              resolve(out);
            }
          };
          curReq.onerror = () => resolve(null);
        }
      } catch {
        resolve(null);
      }
    }));
  }

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return memoryStore.has(key) ? memoryStore.get(key) : null;
    }
  }
  function storageSet(key, value, syncIdb = true) {
    try {
      localStorage.setItem(key, value);
    } catch {
      memoryStore.set(key, String(value));
    }
    if (syncIdb) idbPut(key, value);
  }
  function storageRemove(key, syncIdb = true) {
    try {
      localStorage.removeItem(key);
    } catch {
      memoryStore.delete(key);
    }
    if (syncIdb) idbRemove(key);
  }

  const $ = (id) => document.getElementById(id);

  const blankData = () => ({
    products: [],
    customers: [],
    sales: [],
    orders: [],
    expenses: [],
    duePayments: [],
    activity: [],
    customPrices: {},
    security: { pinEnabled: false, pinCode: '' },
    backupConfig: {
      autoEnabled: false,
      gmail: '',
      time: '07:00',
      wifiOnly: true,
      lastAutoBackupDate: '',
      lastManualBackupAt: ''
    }
  });

  function normalizeDb(raw) {
    const b = blankData();
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      products: Array.isArray(src.products) ? src.products : [],
      customers: Array.isArray(src.customers) ? src.customers : [],
      sales: Array.isArray(src.sales) ? src.sales : [],
      orders: Array.isArray(src.orders) ? src.orders : [],
      expenses: Array.isArray(src.expenses) ? src.expenses : [],
      duePayments: Array.isArray(src.duePayments) ? src.duePayments : [],
      activity: Array.isArray(src.activity) ? src.activity : [],
      customPrices: src.customPrices && typeof src.customPrices === 'object' && !Array.isArray(src.customPrices) ? src.customPrices : {},
      security: { ...b.security, ...(src.security && typeof src.security === 'object' ? src.security : {}) },
      backupConfig: { ...b.backupConfig, ...(src.backupConfig && typeof src.backupConfig === 'object' ? src.backupConfig : {}) }
    };
  }

  let accounts = loadAccounts();
  let currentUserId = loadSession();
  let db = blankData();
  let guestMode = false;
  let pendingAuthRestore = null;
  let saleCart = [];
  let orderDraft = [];
  let activeOrder = null;
  let activeCustomer = null;
  let priceCustomer = null;
  let dueCustomer = null;
  let editProductId = null;
  let stockProductId = null;
  let pinBuffer = '';
  let pinAttempts = 0;
  let toastTimer = null;

  function loadAccounts() {
    try {
      const parsed = JSON.parse(storageGet(ACCOUNTS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  function saveAccounts() {
    storageSet(ACCOUNTS_KEY, JSON.stringify(accounts));
  }
  function loadSession() {
    return storageGet(SESSION_KEY) || '';
  }
  function setSession(uid) {
    if (uid) storageSet(SESSION_KEY, uid);
    else storageRemove(SESSION_KEY);
  }
  function userStorageKey(uid) {
    return 'amar-hisheb-user-data-' + uid;
  }
  function loadUserDb(uid) {
    try {
      const raw = JSON.parse(storageGet(userStorageKey(uid)) || '{}');
      return normalizeDb(raw);
    } catch {
      return blankData();
    }
  }
  function save(skipRender = false) {
    if (!currentUserId) return;
    storageSet(userStorageKey(currentUserId), JSON.stringify(db));
    if (!skipRender) render();
    if (typeof scheduleDriveSync === 'function') scheduleDriveSync();
  }

  function id() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return Date.now() + '-' + Math.random().toString(16).slice(2);
  }
  function round2(n) {
    const val = Number(n || 0);
    if (!Number.isFinite(val)) return 0;
    return Math.round((val + Number.EPSILON) * 100) / 100;
  }
  function money(n) {
    const num = round2(n);
    const formatted = Math.abs(num).toLocaleString('bn-BD', { maximumFractionDigits: 2 });
    return (num < 0 ? '-৳' : '৳') + formatted;
  }
  function qtyFmt(n) {
    return round2(n).toLocaleString('bn-BD', { maximumFractionDigits: 2 });
  }
  function dateNow() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function timeNowHHMM() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function parseLocalDate(d) {
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      const [y, m, day] = d.split('-').map(Number);
      return new Date(y, m - 1, day);
    }
    return new Date(d);
  }
  function fmtDate(d) {
    if (!d) return '';
    try {
      const parsed = parseLocalDate(d);
      if (Number.isNaN(parsed.getTime())) return String(d);
      return parsed.toLocaleDateString('bn-BD');
    } catch {
      return String(d);
    }
  }
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }
  function normalizePhone(p) {
    return String(p || '').trim().replace(/[\s-]/g, '');
  }
  function log(text) {
    db.activity.push({ text, date: dateNow() });
    if (db.activity.length > 300) {
      db.activity = db.activity.slice(-300);
    }
  }

  function clearDialogError(dlg) {
    if (!dlg) return;
    const errEl = dlg.querySelector('.dialog-error');
    if (errEl) errEl.textContent = '';
  }
  function openDialog(dlgId) {
    const dlg = $(dlgId);
    if (!dlg) return;
    clearDialogError(dlg);
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }
  function closeDialog(dlgId) {
    const dlg = $(dlgId);
    if (!dlg) return;
    clearDialogError(dlg);
    if (typeof dlg.close === 'function') {
      if (dlg.open) dlg.close();
    } else {
      dlg.removeAttribute('open');
    }
  }

  function toast(t) {
    const openDlg = document.querySelector('dialog[open]');
    if (openDlg) {
      const errEl = openDlg.querySelector('.dialog-error');
      if (errEl) errEl.textContent = t;
    }
    const el = $('toast');
    if (!el) return;
    el.textContent = t;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 2600);
  }

  function askConfirm(title, message, opts = {}) {
    return new Promise((resolve) => {
      const dlg = $('confirmDialog');
      $('confirmDialogTitle').textContent = title || 'নিশ্চিত করুন';
      $('confirmDialogMessage').textContent = message || '';
      $('confirmOkBtn').textContent = opts.okText || 'নিশ্চিত';
      $('confirmCancelBtn').textContent = opts.cancelText || 'বাতিল';
      let settled = false;

      function finish(result) {
        if (settled) return;
        settled = true;
        $('confirmOkBtn').removeEventListener('click', onOk);
        $('confirmCancelBtn').removeEventListener('click', onCancel);
        $('confirmCancelX').removeEventListener('click', onCancel);
        dlg.removeEventListener('close', onClose);
        $('confirmOkBtn').textContent = 'নিশ্চিত';
        $('confirmCancelBtn').textContent = 'বাতিল';
        closeDialog('confirmDialog');
        resolve(result);
      }
      function onOk() { finish(true); }
      function onCancel() { finish(false); }
      function onClose() { finish(false); }

      $('confirmOkBtn').addEventListener('click', onOk);
      $('confirmCancelBtn').addEventListener('click', onCancel);
      $('confirmCancelX').addEventListener('click', onCancel);
      dlg.addEventListener('close', onClose);
      openDialog('confirmDialog');
    });
  }

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => closeDialog(btn.dataset.closeDialog));
  });
  document.querySelectorAll('dialog input, dialog textarea, dialog select').forEach((inp) => {
    inp.addEventListener('input', () => clearDialogError(inp.closest('dialog')));
  });

  function nav(view) {
    document.querySelectorAll('.view').forEach((x) => x.classList.toggle('active', x.id === view));
    document.querySelectorAll('.nav-item').forEach((x) => x.classList.toggle('active', x.dataset.view === view));
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.addEventListener('click', () => nav(b.dataset.view));
  });
  document.querySelectorAll('[data-go]').forEach((b) => {
    b.addEventListener('click', () => nav(b.dataset.go));
  });

  /* -------- Customize Shortcut (Home quick actions + Bottom Nav) -------- */
  const QUICK_CUSTOM_KEY = 'amar-hisheb-quick-custom-v2';
  const QUICK_HIDDEN_KEY = 'amar-hisheb-quick-hidden-v1';
  const NAV_HIDDEN_KEY = 'amar-hisheb-nav-hidden-v1';
  const DEFAULT_NAV_HIDDEN = ['customersView', 'expensesView', 'reportsView'];
  function readJsonPref(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch { return fallback; }
  }
  function writeJsonPref(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch { /* ignore */ }
  }
  function getHiddenNavViews() {
    const saved = readJsonPref(NAV_HIDDEN_KEY, null);
    return Array.isArray(saved) ? saved : DEFAULT_NAV_HIDDEN.slice();
  }
  function applyShortcutPrefs() {
    const custom = readJsonPref(QUICK_CUSTOM_KEY, {});
    document.querySelectorAll('.quick').forEach((b) => {
      const c = custom[b.dataset.go];
      if (!c) return;
      const oldImg = b.querySelector('img');
      const oldSrc = oldImg ? oldImg.getAttribute('src') : '';
      const iconHtml = c.icon ? `<span>${esc(c.icon)}</span>` : (oldSrc ? `<span><img class="quick-icon-img" src="${esc(oldSrc)}" alt=""></span>` : '<span>＋</span>');
      b.innerHTML = `${iconHtml}${esc(c.label || b.textContent.trim())}`;
    });
    const quickHidden = readJsonPref(QUICK_HIDDEN_KEY, []);
    document.querySelectorAll('.quick').forEach((b) => {
      b.classList.toggle('quick-hidden', Array.isArray(quickHidden) && quickHidden.includes(b.dataset.go));
    });
    const navHidden = getHiddenNavViews();
    document.querySelectorAll('.nav-item').forEach((b) => {
      const always = b.dataset.view === 'dashboardView' || b.dataset.view === 'settingsView';
      b.classList.toggle('nav-hidden', !always && navHidden.includes(b.dataset.view));
    });
  }
  applyShortcutPrefs();

  function buildVisibilityLists() {
    const quickList = $('quickVisibleList');
    const navList = $('bottomNavVisibleList');
    if (quickList) {
      const hidden = readJsonPref(QUICK_HIDDEN_KEY, []);
      quickList.innerHTML = '';
      document.querySelectorAll('.quick').forEach((b) => {
        const label = document.createElement('label');
        label.className = 'check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.quickVisible = b.dataset.go;
        cb.checked = !(Array.isArray(hidden) && hidden.includes(b.dataset.go));
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + b.textContent.trim()));
        quickList.appendChild(label);
      });
    }
    if (navList) {
      const hidden = getHiddenNavViews();
      navList.innerHTML = '';
      document.querySelectorAll('.nav-item').forEach((b) => {
        const label = document.createElement('label');
        label.className = 'check-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.navVisible = b.dataset.view;
        cb.checked = !hidden.includes(b.dataset.view);
        if (b.dataset.view === 'dashboardView' || b.dataset.view === 'settingsView') cb.disabled = true;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + b.textContent.trim()));
        navList.appendChild(label);
      });
    }
  }

  document.querySelectorAll('.open-shortcut-customize').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dlg = $('shortcutDialog');
      if (!dlg) return;
      buildVisibilityLists();
      const select = $('shortcutSelect');
      select.innerHTML = '';
      document.querySelectorAll('.quick').forEach((b) => {
        const opt = document.createElement('option');
        opt.value = b.dataset.go;
        opt.textContent = b.textContent.trim();
        select.appendChild(opt);
      });
      if (select.options.length) select.selectedIndex = 0;
      const updateFields = () => {
        const val = select.value;
        const qbtn = document.querySelector(`.quick[data-go="${val}"]`);
        if (qbtn) {
          $('shortcutLabel').value = qbtn.textContent.trim();
          const span = qbtn.querySelector('span');
          $('shortcutIcon').value = span ? span.textContent : '';
        }
      };
      select.onchange = updateFields;
      updateFields();
      dlg.showModal();
    });
  });
  const saveShortcutBtn = $('saveShortcutBtn');
  if (saveShortcutBtn) {
    saveShortcutBtn.addEventListener('click', () => {
      const select = $('shortcutSelect');
      const label = ($('shortcutLabel')?.value || '').trim();
      const icon = ($('shortcutIcon')?.value || '').trim();
      const go = select?.value;
      if (go && label) {
        const custom = readJsonPref(QUICK_CUSTOM_KEY, {});
        custom[go] = { label, icon: icon || '＋' };
        writeJsonPref(QUICK_CUSTOM_KEY, custom);
      }
      const quickHidden = [];
      document.querySelectorAll('[data-quick-visible]').forEach((cb) => {
        if (!cb.checked) quickHidden.push(cb.dataset.quickVisible);
      });
      writeJsonPref(QUICK_HIDDEN_KEY, quickHidden);
      const navHidden = [];
      document.querySelectorAll('[data-nav-visible]').forEach((cb) => {
        if (!cb.checked) navHidden.push(cb.dataset.navVisible);
      });
      writeJsonPref(NAV_HIDDEN_KEY, navHidden);
      applyShortcutPrefs();
      const dlg = $('shortcutDialog');
      if (dlg && dlg.open) dlg.close();
      toast('Shortcut কাস্টমাইজ সংরক্ষিত হয়েছে');
    });
  }

  function refreshDateLabels() {
    $('todayLabel').textContent = new Date().toLocaleDateString('bn-BD', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
    if (!$('expenseDate').value) {
      $('expenseDate').value = dateNow();
    }
  }
  refreshDateLabels();

  /* -------- Account, Auth & Read-Only Preview Mode -------- */
  function getCurrentAccount() {
    return accounts.find((a) => a.id === currentUserId) || null;
  }
  function isPreviewMode() {
    if (isPremium) return false;
    return !currentUserId || !getCurrentAccount();
  }
  function updatePreviewModeUI() {
    const preview = isPreviewMode();
    if (document.body && document.body.classList) {
      document.body.classList.toggle('preview-mode', preview);
    }
    if ($('previewBanner')) $('previewBanner').style.display = preview ? 'flex' : 'none';
    if ($('previewLoginBtn')) $('previewLoginBtn').style.display = preview ? 'inline-block' : 'none';
    if ($('switchAccountBtn')) {
      $('switchAccountBtn').textContent = preview ? 'লগইন / নতুন অ্যাকাউন্ট তৈরি করুন' : 'অ্যাকাউন্ট পরিবর্তন / লগআউট';
    }
  }
  async function requireAccount(actionLabel = 'এই কাজটি') {
    if (!isPreviewMode()) return true;
    if ($('confirmDialog')?.open) return false;
    const goAuth = await askConfirm(
      'অ্যাকাউন্ট প্রয়োজন',
      `${actionLabel} করতে হলে আগে লগইন বা নতুন অ্যাকাউন্ট তৈরি করতে হবে। অ্যাকাউন্ট ছাড়া শুধু অপশনগুলো দেখা যায়।`,
      { okText: 'লগইন / অ্যাকাউন্ট তৈরি', cancelText: 'শুধু দেখি' }
    );
    if (goAuth) {
      guestMode = false;
      showAuth(true);
    }
    return false;
  }
  function renderExistingAccountHint() {
    const hintEl = $('existingAccountHint');
    if (!hintEl) return;
    if (!accounts.length) {
      hintEl.style.display = 'none';
      hintEl.innerHTML = '';
      return;
    }
    const first = accounts[0];
    hintEl.style.display = 'block';
    hintEl.innerHTML = `এই ডিভাইসে <strong>${accounts.length.toLocaleString('bn-BD')}টি</strong> অ্যাকাউন্ট সেভ আছে (${esc(first.name)} · ${esc(first.email)})। বারবার নতুন অ্যাকাউন্ট না খুলে সরাসরি লগইন করুন। <button type="button" class="link-btn" id="quickFillEmailBtn" style="padding:0 4px">ইমেইল বসান</button>`;
    const fillBtn = $('quickFillEmailBtn');
    if (fillBtn) {
      fillBtn.addEventListener('click', () => {
        $('loginId').value = first.email || first.phone || '';
        $('loginPass').value = '';
      });
    }
  }
  function showAuthTab(tab) {
    const isReg = tab === 'register';
    $('tabLogin').classList.toggle('active', !isReg);
    $('tabRegister').classList.toggle('active', isReg);
    $('loginForm').style.display = isReg ? 'none' : 'block';
    $('registerForm').style.display = isReg ? 'block' : 'none';
    $('authHeading').textContent = isReg ? 'নতুন অ্যাকাউন্ট তৈরি করুন' : 'অ্যাকাউন্টে লগইন করুন';
  }
  function showAuth(show) {
    if (show) {
      renderExistingAccountHint();
      showAuthTab('login');
    }
    $('authScreen').style.display = show ? 'flex' : 'none';
  }
  function clearAuthForms() {
    ['loginId', 'loginPass', 'regName', 'regEmail', 'regPhone', 'regPass'].forEach((idName) => {
      if ($(idName)) $(idName).value = '';
    });
  }
  $('tabLogin').addEventListener('click', () => showAuthTab('login'));
  $('tabRegister').addEventListener('click', () => showAuthTab('register'));

  /* -------- Account Safety: password hash + 1 Gmail = 1 account -------- */
  function findAccountByEmail(email) {
    const target = String(email || '').trim().toLowerCase();
    if (!target) return null;
    return accounts.find((a) => a.email && a.email.toLowerCase() === target) || null;
  }
  async function makePasswordHash(pass) {
    try {
      if (window.crypto && crypto.subtle) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(pass)));
        const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
        return 'sha256:' + hex;
      }
    } catch { /* fall through */ }
    return 'plain:' + String(pass);
  }
  async function verifyAccountPassword(acc, pass) {
    if (!acc || !pass) return false;
    if (acc.passHash) {
      return (await makePasswordHash(pass)) === acc.passHash;
    }
    if (acc.pass) {
      if (acc.pass !== pass) return false;
      acc.passHash = await makePasswordHash(pass);
      acc.pass = '';
      saveAccounts();
      return true;
    }
    return false;
  }

  $('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('regName').value.trim();
    const email = $('regEmail').value.trim().toLowerCase();
    const phone = normalizePhone($('regPhone').value);
    const pass = $('regPass').value;
    if (!name || !email || pass.length < 6) {
      return toast('নাম, জিমেইল এবং অন্তত ৬ অক্ষরের পাসওয়ার্ড দিন');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return toast('সঠিক ইমেইল ঠিকানা দিন');
    }
    if (findAccountByEmail(email)) {
      return toast('এই Gmail দিয়ে আগে থেকেই অ্যাকাউন্ট আছে — লগইন করুন বা একই Gmail দিয়ে চালু করুন');
    }
    if (phone && accounts.some((a) => normalizePhone(a.phone) === phone)) {
      return toast('এই মোবাইল নম্বর দিয়ে আগে থেকেই অ্যাকাউন্ট আছে');
    }
    const acc = { id: id(), name, email, phone, pass: '', passHash: await makePasswordHash(pass) };
    accounts.push(acc);
    saveAccounts();
    guestMode = false;
    currentUserId = acc.id;
    setSession(acc.id);
    db = blankData();
    db.backupConfig.gmail = email;
    save(true);
    clearAuthForms();
    showAuth(false);
    nav('dashboardView');
    initSessionUI();
    toast('অ্যাকাউন্ট তৈরি ও লগইন সফল হয়েছে');
  });

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawIdent = $('loginId').value.trim();
    const identLower = rawIdent.toLowerCase();
    const identPhone = normalizePhone(rawIdent);
    const pass = $('loginPass').value;
    const acc = accounts.find((a) => {
      const matchEmail = a.email && a.email.toLowerCase() === identLower;
      const matchPhone = a.phone && identPhone && normalizePhone(a.phone) === identPhone;
      return matchEmail || matchPhone;
    });
    if (!acc || !(await verifyAccountPassword(acc, pass))) return toast('জিমেইল/ফোন বা পাসওয়ার্ড সঠিক নয়');
    guestMode = false;
    currentUserId = acc.id;
    setSession(acc.id);
    db = loadUserDb(acc.id);
    clearAuthForms();
    showAuth(false);
    nav('dashboardView');
    initSessionUI();
    try {
      if ($('rememberMe')?.checked) localStorage.setItem('amar-hisheb-remember-id', rawIdent);
      else localStorage.removeItem('amar-hisheb-remember-id');
    } catch { /* ignore */ }
    toast('স্বাগতম, ' + acc.name);
  });

  function decodeJwtPayload(token) {
    const part = String(token || '').split('.')[1] || '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  const GOOGLE_CLIENT_ID_KEY = 'amar-hisheb-google-client-id';
  const DRIVE_SYNC_KEY = 'amar-hisheb-drive-sync-v1';
  const DRIVE_FILE_NAME = 'amar-hisheb-backup.json';
  const DEFAULT_GOOGLE_CLIENT_ID = '51108463021-4ad069tsga785877ua37bp6h9ree7ns8.apps.googleusercontent.com';
  function getGoogleClientId() {
    try {
      const saved = localStorage.getItem(GOOGLE_CLIENT_ID_KEY);
      const trimmed = saved ? saved.trim() : '';
      if (trimmed && /\.apps\.googleusercontent\.com$/.test(trimmed)) return trimmed;
    } catch { /* ignore */ }
    return DEFAULT_GOOGLE_CLIENT_ID;
  }
  function hasGoogleClientId() {
    const cid = getGoogleClientId();
    return cid !== DEFAULT_GOOGLE_CLIENT_ID && /\.apps\.googleusercontent\.com$/.test(cid);
  }
  let googleInitializedFor = '';
  let googleButtonRenderedFor = '';
  let gsiLoadPromise = null;
  let driveTokenClient = null;
  let driveAccessToken = '';
  let driveTokenExpiry = 0;
  let driveUploadTimer = null;

  function loadGSI() {
    if (window.google && google.accounts && google.accounts.id) return Promise.resolve(true);
    if (gsiLoadPromise) return gsiLoadPromise;
    gsiLoadPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
      setTimeout(() => resolve(!!(window.google && google.accounts)), 6000);
    });
    return gsiLoadPromise;
  }

  function loginWithGoogleProfile(profile) {
    const email = profile.email;
    let acc = accounts.find((a) => a.email && a.email.toLowerCase() === email.toLowerCase());
    if (!acc) {
      acc = {
        id: id(),
        name: profile.name || email.split('@')[0],
        email,
        phone: '',
        pass: '',
        google: true,
        picture: profile.picture || '',
        created: dateNow()
      };
      accounts.push(acc);
    } else {
      acc.google = true;
      if (profile.picture) acc.picture = profile.picture;
      if (profile.name && !acc.name) acc.name = profile.name;
    }
    if (profile.uid) acc.firebaseUid = profile.uid;
    saveAccounts();
    guestMode = false;
    currentUserId = acc.id;
    setSession(acc.id);
    db = loadUserDb(acc.id);
    clearAuthForms();
    showAuth(false);
    nav('dashboardView');
    initSessionUI();
    toast('Google লগইন সফল হয়েছে — স্বাগতম, ' + acc.name);
  }

  let googleLoginTokenClient = null;
  function ensureGoogleLoginTokenClient() {
    if (googleLoginTokenClient) return googleLoginTokenClient;
    if (!window.google || !google.accounts || !google.accounts.oauth2) return null;
    googleLoginTokenClient = google.accounts.oauth2.initTokenClient({
      client_id: getGoogleClientId(),
      scope: 'openid email profile https://www.googleapis.com/auth/drive.appdata',
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          console.error(resp);
          toast('Google সাইন-ইন বাতিল হয়েছে বা ব্যর্থ হয়েছে');
          return;
        }
        driveAccessToken = resp.access_token;
        driveTokenExpiry = Date.now() + ((resp.expires_in || 3600) * 1000);
        try {
          const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
            headers: { Authorization: 'Bearer ' + resp.access_token }
          });
          if (!infoRes.ok) throw new Error('userinfo failed');
          const profile = await infoRes.json();
          if (!profile.email) throw new Error('No email');
          if (profile.email_verified === false) {
            return toast('এই Google ইমেইলটি verified নয় — অন্য অ্যাকাউন্ট দিয়ে চেষ্টা করুন');
          }
          if (resp.id_token) {
            try {
              const claims = decodeJwtPayload(resp.id_token);
              if (claims.sub) profile.uid = claims.sub;
            } catch { /* ignore */ }
          }
          try { localStorage.setItem(DRIVE_SYNC_KEY, '1'); } catch { /* ignore */ }
          loginWithGoogleProfile(profile);
          updateDriveSyncStatus();
          scheduleDriveSync();
          toast('Google লগইন সফল হয়েছে — স্বাগতম, ' + (profile.name || profile.email));
        } catch (e) {
          console.error(e);
          toast('Google তথ্য পাওয়া যায়নি — আবার চেষ্টা করুন');
        }
      }
    });
    return googleLoginTokenClient;
  }

  function renderGoogleButton() {
    const wrap = $('googleButtonWrap');
    const customBtn = $('googleLoginBtn');
    if (wrap) wrap.innerHTML = '';
    if (customBtn) customBtn.style.display = '';
  }

  function setGoogleClientId(val) {
    const match = String(val || '').match(/[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com/);
    const v = match ? match[0] : String(val || '').trim();
    if (!v) return toast('Google Client ID লিখুন');
    if (!/^[^\s]+\.apps\.googleusercontent\.com$/.test(v)) {
      return toast('Client ID-এর ফরম্যাট ঠিক নেই — শেষে .apps.googleusercontent.com থাকতে হবে');
    }
    try { localStorage.setItem(GOOGLE_CLIENT_ID_KEY, v); } catch { /* ignore */ }
    googleInitializedFor = '';
    googleButtonRenderedFor = '';
    googleLoginTokenClient = null;
    driveTokenClient = null;
    const settingsInput = $('googleClientIdInput');
    const loginInput = $('googleClientIdLoginInput');
    if (settingsInput) settingsInput.value = v;
    if (loginInput) loginInput.value = v;
    const status = $('googleSetupStatus');
    if (status) status.textContent = '✔ Client ID সংরক্ষিত — এখন উপরের Google বাটনে চাপ দিন';
    renderGoogleButton();
    toast('Google Client ID সংরক্ষিত হয়েছে — এখন Google বাটন কাজ করবে');
  }

  $('googleLoginBtn')?.addEventListener('click', async () => {
    // 1) Google Identity Services (OAuth token) — firebaseapp.com handler-এ যায় না
    if (!hasGoogleClientId()) {
      const details = $('googleSetupDetails');
      if (details) { details.open = true; details.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      toast('প্রথমে Google Client ID দিন (নিচের Advanced ধাপে)');
      return;
    }
    await loadGSI();
    const client = ensureGoogleLoginTokenClient();
    if (!client) {
      return toast('Google লোড হচ্ছে না — Brave দিলে Shields বন্ধ করে আবার চাপুন');
    }
    try {
      client.requestAccessToken({ prompt: 'select_account consent' });
      return; // callback-এ লগইন হবে
    } catch (e) {
      console.error(e);
      toast('Google popup খুলতে ব্যর্থ — আবার চেষ্টা করুন');
    }

    // 2) Fallback: Firebase (_popup_) — শুধু ওপরটার কিছু গড়মিল হলেই
    let fbFn = null;
    for (let i = 0; i < 20; i++) {
      if (typeof window.signInWithGoogleFirebase === 'function') { fbFn = window.signInWithGoogleFirebase; break; }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!fbFn) return toast('Google login চালু করা যায়নি — Client ID চেক করুন');
    try {
      const profile = await fbFn();
      if (profile && profile.email) {
        if (window.__amarDriveToken && window.__amarDriveToken.access_token) {
          driveAccessToken = window.__amarDriveToken.access_token;
          driveTokenExpiry = window.__amarDriveToken.expires_at || (Date.now() + 55 * 60 * 1000);
          try { localStorage.setItem(DRIVE_SYNC_KEY, '1'); } catch { /* ignore */ }
        }
        loginWithGoogleProfile(profile);
        scheduleDriveSync();
      }
    } catch (e) {
      console.error('Firebase Google sign-in failed', e);
      if (e && e.code === 'auth/unauthorized-domain') {
        toast('Firebase Console-এ siamhasan420.github.io domain add করুন');
      } else {
        toast('Google লগইন ব্যর্থ — আবার চেষ্টা করুন');
      }
    }
  });

  /* -------- Easy Gmail Login (Client ID ছাড়া, এই ডিভাইসের জন্য) -------- */
  function loginWithEasyEmail(rawEmail) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return toast('সঠিক Gmail/ইমেইল লিখুন (jemon: naam@gmail.com)');
    }
    let acc = accounts.find((a) => a.email && a.email.toLowerCase() === email);
    if (acc && (acc.pass || acc.passHash)) {
      return toast('এই ইমেইল দিয়ে পাসওয়ার্ড অ্যাকাউন্ট আছে — নিচে পাসওয়ার্ড দিয়ে লগইন করুন');
    }
    if (!acc) {
      acc = {
        id: id(),
        name: email.split('@')[0],
        email,
        phone: '',
        pass: '',
        google: true,
        easy: true,
        created: dateNow()
      };
      accounts.push(acc);
      saveAccounts();
    }
    guestMode = false;
    currentUserId = acc.id;
    setSession(acc.id);
    db = loadUserDb(acc.id);
    try { localStorage.setItem('amar-hisheb-remember-id', email); } catch { /* ignore */ }
    clearAuthForms();
    showAuth(false);
    nav('dashboardView');
    initSessionUI();
    toast('Gmail দিয়ে চালু হয়েছে — স্বাগতম, ' + acc.name);
  }
  $('easyGmailBtn')?.addEventListener('click', () => loginWithEasyEmail($('easyGmailEmail')?.value || ''));
  $('easyGmailEmail')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); loginWithEasyEmail(e.target.value); }
  });

  /* -------- Google Drive Backup Sync (appDataFolder) -------- */
  function driveSyncEnabled() {
    try { return localStorage.getItem(DRIVE_SYNC_KEY) === '1'; } catch { return false; }
  }
  function updateDriveSyncStatus(extra) {
    const el = $('driveSyncStatus');
    if (!el) return;
    if (extra) { el.textContent = extra; return; }
    el.textContent = driveSyncEnabled()
      ? '✔ Drive ব্যাকআপ চালু আছে — অনলাইন হলেই অটো-আপলোড হবে।'
      : 'চালু করা হয়নি। চালু করলে অনলাইন হলেই আপনার ডেটার ব্যাকআপ Google Drive-এর অ্যাপ ফোল্ডারে আপলোড হবে।';
  }
  function ensureDriveTokenClient() {
    if (driveTokenClient) return driveTokenClient;
    if (!window.google || !google.accounts || !google.accounts.oauth2) return null;
    driveTokenClient = google.accounts.oauth2.initTokenClient({
      client_id: getGoogleClientId(),
      scope: 'openid email profile https://www.googleapis.com/auth/drive.appdata',
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          console.error(resp);
          updateDriveSyncStatus('Drive অনুমতি পাওয়া যায়নি — আবার চেষ্টা করুন।');
          return;
        }
        driveAccessToken = resp.access_token;
        driveTokenExpiry = Date.now() + ((resp.expires_in || 3600) * 1000);
        const acc = getCurrentAccount();
        if (acc && acc.email) {
          try {
            const infoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
              headers: { Authorization: 'Bearer ' + resp.access_token }
            });
            if (infoRes.ok) {
              const profile = await infoRes.json();
              if (profile.email && profile.email.toLowerCase() !== acc.email.toLowerCase()) {
                driveAccessToken = '';
                driveTokenExpiry = 0;
                updateDriveSyncStatus('⚠️ Drive অ্যাকাউন্ট (' + profile.email + ') তোমার অ্যাকাউন্ট Gmail (' + acc.email + ')-এর সাথে মেলে না — Drive backup বন্ধ রাখা হয়েছে। একই Gmail দিয়ে আবার চালু করুন।');
                return toast('Drive Gmail তোমার অ্যাকাউন্ট Gmail-এর সাথে মেলেনি');
              }
            }
          } catch (e) { console.error(e); }
        }
        try { localStorage.setItem(DRIVE_SYNC_KEY, '1'); } catch { /* ignore */ }
        uploadBackupToDrive().then((ok) => {
          updateDriveSyncStatus(ok ? '✔ Drive-এ ব্যাকআপ আপলোড হয়েছে (' + new Date().toLocaleString('bn-BD') + ')' : 'Drive আপলোড ব্যর্থ — অনলাইন আছেন কিনা দেখুন');
          toast(ok ? 'Google Drive-এ ব্যাকআপ হয়েছে' : 'Drive আপলোড ব্যর্থ হয়েছে');
        });
      }
    });
    return driveTokenClient;
  }
  async function requestDriveToken(withConsent) {
    if (!hasGoogleClientId()) {
      updateDriveSyncStatus('আগে সেটিংসে Google Client ID দিন।');
      return toast('আগে Google Client ID দিন');
    }
    await loadGSI();
    const client = ensureDriveTokenClient();
    if (!client) return toast('Google লোড হচ্ছে — এক মুহূর্ত পর আবার চেষ্টা করুন');
    try {
      client.requestAccessToken(withConsent ? { prompt: 'select_account consent' } : { prompt: '' });
    } catch (e) {
      console.error(e);
      toast('Drive অনুমতি খুলতে ব্যর্থ হয়েছে');
    }
  }
  async function uploadBackupToDrive() {
    if ((!driveAccessToken || Date.now() > driveTokenExpiry) && window.__amarDriveToken && window.__amarDriveToken.access_token && Date.now() < (window.__amarDriveToken.expires_at || 0)) {
      driveAccessToken = window.__amarDriveToken.access_token;
      driveTokenExpiry = window.__amarDriveToken.expires_at || (Date.now() + 55 * 60 * 1000);
    }
    if (!driveAccessToken || Date.now() > driveTokenExpiry || !navigator.onLine) return false;
    try {
      const headers = { Authorization: 'Bearer ' + driveAccessToken };
      const q = encodeURIComponent("name='" + DRIVE_FILE_NAME + "' and trashed=false");
      const listRes = await fetch('https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=' + q + '&fields=files(id,name)', { headers });
      if (!listRes.ok) return false;
      const list = await listRes.json();
      let fileId = list.files && list.files[0] ? list.files[0].id : '';
      const body = JSON.stringify(createBackupPayload('Google Drive sync'), null, 2);
      if (!fileId) {
        const createRes = await fetch('https://www.googleapis.com/drive/v3/files', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: DRIVE_FILE_NAME, parents: ['appDataFolder'] })
        });
        if (!createRes.ok) return false;
        const created = await createRes.json();
        fileId = created.id || '';
        if (!fileId) return false;
      }
      const upRes = await fetch('https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media', {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body
      });
      if (upRes.ok) {
        db.backupConfig.lastManualBackupAt = new Date().toLocaleString('bn-BD');
        db.backupConfig.lastAutoBackupDate = dateNow();
        try { storageSet(userStorageKey(currentUserId), JSON.stringify(db)); } catch { /* ignore */ }
        if ($('menuBackupValue')) $('menuBackupValue').textContent = db.backupConfig.lastManualBackupAt;
        if ($('backupStatusText')) $('backupStatusText').textContent = 'সর্বশেষ অটো-ব্যাকআপ তারিখ: ' + db.backupConfig.lastAutoBackupDate + ' · সর্বশেষ ব্যাকআপ: ' + db.backupConfig.lastManualBackupAt;
      }
      return !!upRes.ok;
    } catch (e) {
      console.error(e);
      return false;
    }
  }
  function scheduleDriveSync() {
    if (!driveSyncEnabled() || !navigator.onLine || !currentUserId) return;
    if (driveUploadTimer) clearTimeout(driveUploadTimer);
    driveUploadTimer = setTimeout(() => {
      if (!driveAccessToken || Date.now() > driveTokenExpiry) {
        if (hasGoogleClientId()) requestDriveToken(false);
        return;
      }
      uploadBackupToDrive().then((ok) => {
        if (ok) updateDriveSyncStatus('✔ সর্বশেষ Drive ব্যাকআপ: ' + new Date().toLocaleString('bn-BD'));
      });
    }, 1500);
  }
  window.addEventListener('online', () => scheduleDriveSync());
  $('driveSyncBtn')?.addEventListener('click', async () => {
    if (!(await requireAccount('Drive ব্যাকআপ চালু করা'))) return;
    requestDriveToken(true);
  });
  $('driveSyncNowBtn')?.addEventListener('click', async () => {
    if (!(await requireAccount('Drive ব্যাকআপ'))) return;
    if (driveAccessToken && Date.now() < driveTokenExpiry) {
      const ok = await uploadBackupToDrive();
      return toast(ok ? 'Google Drive-এ আপলোড হয়েছে' : 'Drive আপলোড ব্যর্থ — অনলাইন দেখুন');
    }
    requestDriveToken(true);
  });

  window.addEventListener('load', () => {
    const savedCid = getGoogleClientId();
    const loginInput = $('googleClientIdLoginInput');
    const settingsInput = $('googleClientIdInput');
    if (savedCid !== DEFAULT_GOOGLE_CLIENT_ID) {
      if (loginInput) loginInput.value = savedCid;
      if (settingsInput) settingsInput.value = savedCid;
    }
    updateDriveSyncStatus();
    renderGoogleButton();
  });

  $('previewModeBtn').addEventListener('click', () => {
    guestMode = true;
    currentUserId = '';
    db = blankData();
    saleCart = [];
    orderDraft = [];
    showPinLock(false);
    showAuth(false);
    nav('dashboardView');
    initPreviewUI();
    toast('প্রিভিউ মোড চালু হয়েছে — শুধু অপশনগুলো দেখতে পারবেন');
  });
  $('bannerAuthBtn').addEventListener('click', () => {
    guestMode = false;
    showAuth(true);
  });
  $('previewLoginBtn').addEventListener('click', () => {
    guestMode = false;
    showAuth(true);
  });

  $('authRestoreBtn').addEventListener('click', () => $('authRestoreFile').click());
  $('authRestoreFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const incoming = parsed && typeof parsed === 'object' ? (parsed.data || parsed) : null;
      const looksValid = incoming && typeof incoming === 'object' && (
        Array.isArray(incoming.products) ||
        Array.isArray(incoming.customers) ||
        Array.isArray(incoming.sales) ||
        Array.isArray(incoming.orders) ||
        Array.isArray(incoming.expenses)
      );
      if (!looksValid) return toast('ব্যাকআপ ফাইলটি সঠিক নয়');
      const meta = parsed.account && typeof parsed.account === 'object' ? parsed.account : null;
      pendingAuthRestore = { incomingDb: incoming, accountMeta: meta };
      $('restAccName').value = meta?.name || '';
      $('restAccEmail').value = meta?.email || parsed.targetGmail || '';
      $('restAccPhone').value = meta?.phone || '';
      $('restAccPass').value = '';
      const existingEmail = ($('restAccEmail').value || '').trim().toLowerCase();
      const exists = existingEmail && accounts.some((a) => a.email === existingEmail);
      $('restoreAccountHint').textContent = exists
        ? 'এই ইমেইলের অ্যাকাউন্ট আগে থেকেই আছে। ডেটা ফিরিয়ে আনতে আপনার পাসওয়ার্ড দিন।'
        : 'ব্যাকআপ ফাইল যাচাই হয়েছে। লগইনের জন্য একটি পাসওয়ার্ড সেট করুন।';
      openDialog('restoreAccountDialog');
    } catch {
      toast('ব্যাকআপ ফাইলটি সঠিক নয়');
    }
  });
  $('restoreAccountForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingAuthRestore) return closeDialog('restoreAccountDialog');
    const name = $('restAccName').value.trim();
    const email = $('restAccEmail').value.trim().toLowerCase();
    const phone = normalizePhone($('restAccPhone').value);
    const pass = $('restAccPass').value;
    if (!name || !email || pass.length < 4) {
      return toast('নাম, জিমেইল এবং অন্তত ৪ অক্ষরের পাসওয়ার্ড দিন');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return toast('সঠিক ইমেইল ঠিকানা দিন');
    }
    let targetAcc = findAccountByEmail(email);
    if (targetAcc) {
      if (!(await verifyAccountPassword(targetAcc, pass))) {
        return toast('এই ইমেইলের আগের অ্যাকাউন্টের পাসওয়ার্ড সঠিক নয়');
      }
      targetAcc.name = name;
      if (phone) targetAcc.phone = phone;
      saveAccounts();
    } else {
      if (pass.length < 6) return toast('নতুন অ্যাকাউন্টের পাসওয়ার্ড কমপক্ষে ৬ অক্ষর দিন');
      if (phone && accounts.some((a) => normalizePhone(a.phone) === phone)) {
        return toast('এই মোবাইল নম্বর দিয়ে আগে থেকেই অ্যাকাউন্ট আছে');
      }
      targetAcc = { id: id(), name, email, phone, pass: '', passHash: await makePasswordHash(pass) };
      accounts.push(targetAcc);
      saveAccounts();
    }
    guestMode = false;
    currentUserId = targetAcc.id;
    setSession(targetAcc.id);
    db = normalizeDb(pendingAuthRestore.incomingDb);
    saleCart = [];
    orderDraft = [];
    pendingAuthRestore = null;
    save(true);
    closeDialog('restoreAccountDialog');
    clearAuthForms();
    showAuth(false);
    nav('dashboardView');
    initSessionUI();
    toast('ব্যাকআপ থেকে অ্যাকাউন্ট ও ডেটা ফিরিয়ে আনা হয়েছে');
  });

  function logoutToAuth() {
    forgetPinUnlock();
    guestMode = false;
    currentUserId = '';
    setSession('');
    db = blankData();
    saleCart = [];
    orderDraft = [];
    activeOrder = null;
    activeCustomer = null;
    priceCustomer = null;
    dueCustomer = null;
    editProductId = null;
    stockProductId = null;
    showPinLock(false);
    clearAuthForms();
    nav('dashboardView');
    showAuth(true);
  }

  $('switchAccountBtn').addEventListener('click', () => {
    if (isPreviewMode()) {
      guestMode = false;
      showAuth(true);
      return;
    }
    logoutToAuth();
  });

  /* -------- bKash-style PIN Lock -------- */
  /* -------- PIN Lock (refresh-এ বারবার না চাওয়া) -------- */
  const PIN_UNLOCK_KEY = 'amar-hisheb-pin-unlocked-v1';
  function pinUnlockedThisSession() {
    try { return sessionStorage.getItem(PIN_UNLOCK_KEY) === '1'; } catch { return false; }
  }
  function rememberPinUnlock() {
    try { sessionStorage.setItem(PIN_UNLOCK_KEY, '1'); } catch { /* ignore */ }
  }
  function forgetPinUnlock() {
    try { sessionStorage.removeItem(PIN_UNLOCK_KEY); } catch { /* ignore */ }
  }
  function showPinLock(show) {
    const el = $('pinLockScreen');
    if (!el) return;
    pinBuffer = '';
    updatePinDots();
    $('pinError').textContent = '';
    el.style.display = show ? 'flex' : 'none';
  }
  function updatePinDots() {
    const dots = document.querySelectorAll('#pinDots span');
    dots.forEach((d, idx) => d.classList.toggle('filled', idx < pinBuffer.length));
  }
  function handlePinDigit(d) {
    if (pinBuffer.length >= 4) return;
    pinBuffer += d;
    updatePinDots();
    $('pinError').textContent = '';
    if (pinBuffer.length === 4) {
      if (pinBuffer === db.security.pinCode) {
        pinAttempts = 0;
        rememberPinUnlock();
        showPinLock(false);
        toast('পিন যাচাই সফল');
      } else {
        pinAttempts += 1;
        if (pinAttempts >= 5) {
          $('pinError').textContent = '৫ বার ভুল PIN হয়েছে — পাসওয়ার্ড দিয়ে আনলক করুন';
          setTimeout(() => {
            pinBuffer = '';
            updatePinDots();
            pinAttempts = 0;
            $('pinResetPass').value = '';
            openDialog('pinResetDialog');
          }, 450);
        } else {
          const remaining = 5 - pinAttempts;
          $('pinError').textContent = 'ভুল পিন! আর ' + remaining + ' বার চেষ্টা করতে পারবেন';
          setTimeout(() => {
            pinBuffer = '';
            updatePinDots();
          }, 260);
        }
      }
    }
  }
  document.querySelectorAll('.pin-key[data-pin]').forEach((btn) => {
    btn.addEventListener('click', () => handlePinDigit(btn.dataset.pin));
  });
  $('pinClearBtn').addEventListener('click', () => {
    pinBuffer = '';
    updatePinDots();
    $('pinError').textContent = '';
  });
  $('pinBackBtn').addEventListener('click', () => {
    pinBuffer = pinBuffer.slice(0, -1);
    updatePinDots();
  });
  document.addEventListener('keydown', (e) => {
    const lockEl = $('pinLockScreen');
    if (!lockEl || lockEl.style.display === 'none') return;
    if ($('pinResetDialog')?.open) return;
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      handlePinDigit(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      pinBuffer = pinBuffer.slice(0, -1);
      updatePinDots();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      pinBuffer = '';
      updatePinDots();
      $('pinError').textContent = '';
    }
  });

  $('forgotPinBtn').addEventListener('click', () => {
    $('pinResetPass').value = '';
    openDialog('pinResetDialog');
  });
  $('pinResetLogoutBtn').addEventListener('click', () => {
    closeDialog('pinResetDialog');
    logoutToAuth();
  });
  $('pinResetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const acc = getCurrentAccount();
    if (!acc) return logoutToAuth();
    const pass = $('pinResetPass').value;
    if (!(await verifyAccountPassword(acc, pass))) return toast('অ্যাকাউন্টের পাসওয়ার্ড সঠিক নয়');
    db.security.pinEnabled = false;
    db.security.pinCode = '';
    pinAttempts = 0;
    save();
    closeDialog('pinResetDialog');
    showPinLock(false);
    toast('সিকিউরিটি পিন রিসেট হয়েছে ও অ্যাপ আনলক হয়েছে');
  });

  $('lockNowBtn').addEventListener('click', async () => {
    if (!(await requireAccount('পিন লক ব্যবহার'))) return;
    if (!db.security.pinEnabled || !/^\d{4}$/.test(db.security.pinCode)) {
      return toast('আগে সেটিংস থেকে ৪ সংখ্যার পিন চালু করুন');
    }
    forgetPinUnlock();
    showPinLock(true);
  });
  $('lockAppNowSettingsBtn').addEventListener('click', async () => {
    if (!(await requireAccount('পিন লক ব্যবহার'))) return;
    if (!db.security.pinEnabled || !/^\d{4}$/.test(db.security.pinCode)) {
      return toast('আগে ৪-সংখ্যার পিন সেভ করুন');
    }
    forgetPinUnlock();
    showPinLock(true);
  });
  function isWeakPin(p) {
    if (!/^\d{4}$/.test(p)) return true;
    if (/^(\d)\1{3}$/.test(p)) return true;
    if (p[0] === p[2] && p[1] === p[3]) return true;
    const nums = p.split('').map(Number);
    const ascending = nums.every((n, i) => i === 0 || n === (nums[i - 1] + 1) % 10);
    const descending = nums.every((n, i) => i === 0 || n === (nums[i - 1] + 9) % 10);
    return ascending || descending;
  }
  $('savePinBtn').addEventListener('click', async () => {
    if (!(await requireAccount('পিন সেভ'))) return;
    const p1 = $('newPinInput').value.trim();
    const p2 = $('confirmPinInput').value.trim();
    const enabled = $('pinEnabledToggle').checked;
    if (enabled) {
      const keepingExisting = p1 === '' && p2 === '' && /^\d{4}$/.test(db.security.pinCode);
      if (!keepingExisting) {
        if (!/^\d{4}$/.test(p1)) return toast('ঠিক ৪ সংখ্যার পিন দিন (যেমন: 2580)');
        if (p1 !== p2) return toast('দুটি পিন এক হতে হবে');
        if (isWeakPin(p1)) return toast('দুর্বল PIN চলবে না (1234, 0000, 1111, 1212 ইত্যাদি বাদ দিন)');
        db.security.pinCode = p1;
      }
      db.security.pinEnabled = true;
    } else {
      db.security.pinEnabled = false;
    }
    $('newPinInput').value = '';
    $('confirmPinInput').value = '';
    save();
    if (db.security.pinEnabled) rememberPinUnlock();
    toast(db.security.pinEnabled ? 'সিকিউরিটি পিন লক চালু হয়েছে' : 'পিন লক বন্ধ করা হয়েছে');
  });
  $('saveNewPasswordBtn')?.addEventListener('click', async () => {
    if (!(await requireAccount('পাসওয়ার্ড বদলানো'))) return;
    const acc = getCurrentAccount();
    if (!acc) return toast('লগইন করা নেই');
    const current = $('changePassCurrent').value;
    const next = $('changePassNew').value;
    const confirm = $('changePassConfirm').value;
    const hasPassword = !!(acc.pass || acc.passHash);
    if (hasPassword && !(await verifyAccountPassword(acc, current))) {
      return toast('বর্তমান পাসওয়ার্ড সঠিক নয়');
    }
    if (next.length < 6) return toast('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষর দিন');
    if (next !== confirm) return toast('দুটি নতুন পাসওয়ার্ড এক হতে হবে');
    if (hasPassword && next === current) return toast('পুরনো পাসওয়ার্ডই আবার দেওয়া হয়েছে — অন্য পাসওয়ার্ড দিন');
    acc.passHash = await makePasswordHash(next);
    acc.pass = '';
    saveAccounts();
    $('changePassCurrent').value = '';
    $('changePassNew').value = '';
    $('changePassConfirm').value = '';
    toast('পাসওয়ার্ড বদলানো হয়েছে');
  });

  /* -------- Gmail & Wi-Fi Scheduled Auto-Backup -------- */
  function isWifiOrOnline() {
    if (!navigator.onLine) return false;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return true;
    if (db.backupConfig.wifiOnly) {
      if (conn.type) {
        return conn.type === 'wifi' || conn.type === 'ethernet';
      }
      return true;
    }
    return true;
  }
  function updateNetworkBadge() {
    const el = $('netState');
    if (!el) return;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!navigator.onLine) {
      el.innerHTML = '<span class="net-ico offline" aria-hidden="true">✕</span>';
      el.title = 'অফলাইন';
      if ($('settingsNetLabel')) $('settingsNetLabel').textContent = 'Offline';
      if ($('settingsOnlineWrap')) $('settingsOnlineWrap').classList.add('offline');
      return;
    }
    const type = conn && conn.type ? String(conn.type).toLowerCase() : '';
    if (type === 'wifi' || type === 'ethernet') {
      el.innerHTML = '<span class="net-ico" aria-hidden="true">📶</span>';
      el.title = 'Wi-Fi সংযুক্ত';
    } else if (type === 'cellular') {
      el.innerHTML = '<span class="net-ico" aria-hidden="true">↑↓</span>';
      el.title = 'মোবাইল ডেটা';
    } else {
      el.innerHTML = '<span class="net-ico" aria-hidden="true">↑↓</span>';
      el.title = 'অনলাইন';
    }
    if ($('settingsNetLabel')) $('settingsNetLabel').textContent = 'Online';
    if ($('settingsOnlineWrap')) $('settingsOnlineWrap').classList.remove('offline');
  }
  function createBackupPayload(reason) {
    const acc = getCurrentAccount();
    return {
      app: 'Amar Hisheb Premium',
      version: 4,
      reason,
      account: acc ? { name: acc.name, email: acc.email, phone: acc.phone } : null,
      targetGmail: db.backupConfig.gmail || acc?.email || '',
      exportedAt: new Date().toISOString(),
      data: db
    };
  }
  function triggerBackup(reason = 'ম্যানুয়াল', autoDownload = true, isAuto = false) {
    if (!currentUserId) return;
    const payload = createBackupPayload(reason);
    if (autoDownload) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'amar-hisheb-backup-' + dateNow() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    }
    db.backupConfig.lastManualBackupAt = new Date().toLocaleString('bn-BD') + (isAuto ? ' (অটো)' : '');
    save();
  }
  function checkScheduledAutoBackup() {
    updateNetworkBadge();
    if (!currentUserId || !getCurrentAccount()) return;
    const cfg = db.backupConfig;
    const banner = $('autoBackupBanner');
    if (!cfg || !cfg.autoEnabled) {
      if (banner) banner.style.display = 'none';
      return;
    }
    const today = dateNow();
    const nowHHMM = timeNowHHMM();
    const scheduledHHMM = cfg.time || '07:00';
    const netReady = isWifiOrOnline();

    if (cfg.lastAutoBackupDate !== today && nowHHMM >= scheduledHHMM && netReady) {
      cfg.lastAutoBackupDate = today;
      log('নির্ধারিত সময়ে Drive অটো-ব্যাকআপ (' + scheduledHHMM + ')');
      save(true);
      if (driveSyncEnabled()) {
        scheduleDriveSync();
      } else if (hasGoogleClientId()) {
        requestDriveToken(false);
      }
      if (banner) {
        banner.style.display = 'block';
        banner.textContent = driveSyncEnabled()
          ? `✅ আজকের নির্ধারিত সময় (${scheduledHHMM}) অনুযায়ী Google Drive-এ অটো-ব্যাকআপ হচ্ছে।`
          : `⏰ ব্যাকআপ সময় (${scheduledHHMM}) হয়েছে — Drive ব্যাকআপ চালু করতে Settings → Google সাইন-ইন থেকে Drive চালু করুন।`;
      }
      toast('নির্ধারিত সময়ে Drive অটো-ব্যাকআপ শুরু হয়েছে');
    } else if (banner) {
      banner.style.display = 'block';
      banner.textContent = `⏰ অটো-ব্যাকআপ সময়: ${scheduledHHMM} · Drive: ${driveSyncEnabled() ? 'চালু' : 'চালু করা হয়নি'} · সর্বশেষ অটো-ব্যাকআপ: ${cfg.lastAutoBackupDate || 'এখনো হয়নি'}`;
    }
  }
  ['pinEnabledToggle', 'autoBackupEnabled', 'wifiOnlyBackup'].forEach((idName) => {
    const el = $(idName);
    if (!el) return;
    el.addEventListener('change', async () => {
      if (isPreviewMode()) {
        el.checked = idName === 'wifiOnlyBackup';
        await requireAccount('সেটিংস পরিবর্তন');
      }
    });
  });

  const googleClientIdInput = $('googleClientIdInput');
  if (googleClientIdInput) {
    try {
      const savedCid = localStorage.getItem(GOOGLE_CLIENT_ID_KEY);
      if (savedCid) googleClientIdInput.value = savedCid;
    } catch { /* ignore */ }
  }
  $('saveGoogleClientIdBtn')?.addEventListener('click', () => {
    setGoogleClientId($('googleClientIdInput')?.value || '');
  });
  $('saveGoogleClientIdLoginBtn')?.addEventListener('click', () => {
    setGoogleClientId($('googleClientIdLoginInput')?.value || '');
  });

  /* -------- Theme (Light / Dark) -------- */
  const THEME_KEY = 'amar-hisheb-theme-v1';
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.body.classList.toggle('dark-theme', isDark);
    const sel = $('themeSelect');
    if (sel) sel.value = isDark ? 'dark' : 'light';
    if ($('menuThemeValue')) $('menuThemeValue').textContent = isDark ? 'Dark' : 'Light';
    const knob = $('themeKnob');
    if (knob) knob.textContent = isDark ? '🌙' : '☀️';
    if ($('themeToggleLabel')) $('themeToggleLabel').textContent = isDark ? 'Dark Mode' : 'Light Mode';
    if ($('themeToggleBtn')) $('themeToggleBtn').classList.toggle('dark-on', isDark);
    try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light'); } catch { /* ignore */ }
  }
  try {
    applyTheme(localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light');
  } catch { /* ignore */ }
  $('themeSelect')?.addEventListener('change', (e) => {
    applyTheme(e.target.value);
    toast(e.target.value === 'dark' ? 'Dark Theme চালু হয়েছে' : 'Light Theme চালু হয়েছে');
  });

  /* -------- Demo-style Login/Home helpers (v10) -------- */
  $('authThemeToggle')?.addEventListener('click', () => {
    applyTheme(document.body.classList.contains('dark-theme') ? 'light' : 'dark');
  });
  document.querySelectorAll('.pass-eye').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const input = $(btn.dataset.target);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? '👁️' : '🙈';
    });
  });
  try {
    const remembered = localStorage.getItem('amar-hisheb-remember-id');
    if (remembered && $('loginId')) $('loginId').value = remembered;
  } catch { /* ignore */ }
  $('forgotPassBtn')?.addEventListener('click', () => {
    toast('পাসওয়ার্ড ভুলে গেলে নিচের "ব্যাকআপ (.json) থেকে অ্যাকাউন্ট ফিরিয়ে আনুন" দিয়ে অ্যাকাউন্ট ফিরিয়ে আনুন');
  });
  const homeSearchInput = $('homeSearchInput');
  if (homeSearchInput) {
    homeSearchInput.addEventListener('input', () => {
      const ps = $('productSearch');
      if (ps) { ps.value = homeSearchInput.value; render(); }
    });
    homeSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') nav('productsView');
    });
  }

  const premiumToggle = $('premiumToggle');
  if (premiumToggle) {
    premiumToggle.addEventListener('change', () => {
      isPremium = premiumToggle.checked;
      updatePreviewModeUI();
      toast(isPremium ? 'প্রিমিয়াম চালু হয়েছে' : 'প্রিমিয়াম বন্ধ হয়েছে');
    });
  }

  const showImagesToggle = $('showImagesToggle');
  if (showImagesToggle) {
    showImagesToggle.addEventListener('change', () => {
      showImages = showImagesToggle.checked;
      render(); // re-render to apply
    });
  }

  const enableAnimationsToggle = $('enableAnimationsToggle');
  if (enableAnimationsToggle) {
    enableAnimationsToggle.addEventListener('change', () => {
      enableAnimations = enableAnimationsToggle.checked;
      document.body.classList.toggle('no-anim', !enableAnimations);
    });
  }

  $('saveBackupConfigBtn').addEventListener('click', async () => {
    if (!(await requireAccount('ব্যাকআপ সেটিংস সংরক্ষণ'))) return;
    const gmail = $('backupGmailInput').value.trim();
    if (gmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) {
      return toast('সঠিক জিমেইল অ্যাড্রেস দিন');
    }
    db.backupConfig.autoEnabled = $('autoBackupEnabled').checked;
    db.backupConfig.gmail = gmail;
    db.backupConfig.time = $('backupTimeInput').value || '07:00';
    db.backupConfig.wifiOnly = $('wifiOnlyBackup').checked;
    save();
    checkScheduledAutoBackup();
    toast('ব্যাকআপ শিডিউল সংরক্ষিত হয়েছে');
  });
  async function backupToDriveNow() {
    if (!(await requireAccount('ডেটা ব্যাকআপ'))) return;
    if (driveAccessToken && Date.now() < driveTokenExpiry) {
      const ok = await uploadBackupToDrive();
      return toast(ok ? 'Google Drive-এ ব্যাকআপ হয়েছে' : 'Drive আপলোড ব্যর্থ — অনলাইন/অনুমতি দেখুন');
    }
    requestDriveToken(true);
  }
  $('runBackupNowBtn').addEventListener('click', backupToDriveNow);
  $('backupBtn')?.addEventListener('click', backupToDriveNow);
  $('exportReportBackupBtn').addEventListener('click', async () => {
    if (!(await requireAccount('ডেটা ব্যাকআপ'))) return;
    triggerBackup('রিপোর্ট ব্যাকআপ', true, false);
    toast('ব্যাকআপ ডাউনলোড শুরু হয়েছে');
  });

  /* -------- Pricing & Custom Rates -------- */
  function cpKey(customerId, productId) { return `${customerId}__${productId}`; }
  function getCustomerProductPrice(customerId, productId) {
    if (!customerId || !productId) return null;
    const val = db.customPrices[cpKey(customerId, productId)];
    return typeof val === 'number' && Number.isFinite(val) ? val : null;
  }
  function setCustomerProductPrice(customerId, productId, price) {
    if (!customerId || !productId || !(price > 0)) return;
    db.customPrices[cpKey(customerId, productId)] = round2(price);
  }
  function removeCustomerProductPrice(customerId, productId) {
    delete db.customPrices[cpKey(customerId, productId)];
  }
  function resolveEffectivePrice(product, customerId, tier) {
    if (!product) return { price: '', source: '' };
    const custom = getCustomerProductPrice(customerId, product.id);
    if (custom !== null) return { price: custom, source: 'কাস্টম রেট' };
    if (tier === 'পাইকারি বিক্রি' && Number(product.wholesalePrice) > 0) {
      return { price: Number(product.wholesalePrice), source: 'পাইকারি রেট' };
    }
    return { price: Number(product.price), source: 'খুচরা রেট' };
  }

  /* -------- Customer Due / Baki Calculation -------- */
  function computeDueLedger() {
    const byCustomerId = new Map();
    const nameToCustomerId = new Map();
    for (const c of db.customers) {
      byCustomerId.set(c.id, 0);
      const key = (c.name || '').trim().toLowerCase();
      if (key && !nameToCustomerId.has(key)) {
        nameToCustomerId.set(key, c.id);
      }
    }
    let walkinDue = 0;
    for (const s of db.sales) {
      const unpaid = round2(Math.max(0, Number(s.total || 0) - Number(s.paid || 0)));
      if (unpaid <= 0) continue;
      if (s.customerId && byCustomerId.has(s.customerId)) {
        byCustomerId.set(s.customerId, round2(byCustomerId.get(s.customerId) + unpaid));
      } else if (!s.customerId && s.customerName) {
        const matchedId = nameToCustomerId.get(String(s.customerName).trim().toLowerCase());
        if (matchedId) {
          byCustomerId.set(matchedId, round2(byCustomerId.get(matchedId) + unpaid));
        } else {
          walkinDue = round2(walkinDue + unpaid);
        }
      } else {
        walkinDue = round2(walkinDue + unpaid);
      }
    }
    for (const d of (db.duePayments || [])) {
      if (d.customerId && byCustomerId.has(d.customerId)) {
        byCustomerId.set(d.customerId, round2(byCustomerId.get(d.customerId) - Number(d.amount || 0)));
      }
    }
    let totalCustomerDue = 0;
    for (const [cid, val] of byCustomerId.entries()) {
      const clamped = round2(Math.max(0, val));
      byCustomerId.set(cid, clamped);
      totalCustomerDue = round2(totalCustomerDue + clamped);
    }
    return {
      byCustomerId,
      walkinDue: round2(Math.max(0, walkinDue)),
      totalReceivable: round2(totalCustomerDue + Math.max(0, walkinDue))
    };
  }
  function getCustomerDue(customer, ledger) {
    const l = ledger || computeDueLedger();
    return l.byCustomerId.get(customer.id) || 0;
  }

  /* -------- Sale Cart & Autofill -------- */
  function updateSalePriceAutofill() {
    const p = db.products.find((x) => x.id === $('saleProduct').value);
    const cid = $('saleCustomer').value;
    const tier = $('saleTier').value;
    const hint = $('rateHint');
    if (!p) {
      $('salePrice').value = '';
      hint.textContent = '';
      updateSaleTotalPreview();
      return;
    }
    const resolved = resolveEffectivePrice(p, cid, tier);
    $('salePrice').value = resolved.price;
    hint.textContent = resolved.source ? `(${resolved.source})` : '';
    updateSaleTotalPreview();
  }
  function getEffectiveSaleItems() {
    if (saleCart.length) return saleCart.map((x) => ({ ...x }));
    const p = db.products.find((x) => x.id === $('saleProduct').value);
    const qty = +$('saleQty').value || 0;
    const price = +$('salePrice').value;
    if (p && qty > 0 && Number.isFinite(price) && price >= 0) {
      return [{ productId: p.id, name: p.name, qty, price, cost: Number(p.cost || 0), unit: p.unit || '' }];
    }
    return [];
  }
  function updateSaleTotalPreview() {
    const items = getEffectiveSaleItems();
    const total = round2(items.reduce((a, x) => a + x.qty * x.price, 0));
    const preview = $('saleTotalPreview');
    preview.textContent = total > 0 ? `· মোট বিল: ${money(total)}` : '';
    const paidEl = $('salePaid');
    if ($('saleMode').value === 'নগদ বিক্রি' && paidEl.dataset.auto === '1') {
      paidEl.value = total > 0 ? total : 0;
    }
  }
  function drawSaleCart() {
    const box = $('saleCartBox');
    if (!saleCart.length) {
      box.className = 'draft empty';
      box.textContent = 'বিলে একাধিক পণ্য যোগ করতে উপরে পণ্য সিলেক্ট করে "বিলে পণ্য যোগ" চাপুন।';
      updateSaleTotalPreview();
      return;
    }
    const cartTotal = round2(saleCart.reduce((a, x) => a + x.qty * x.price, 0));
    box.className = 'draft';
    box.innerHTML = saleCart.map((x, idx) => `
      <div class="draft-row">
        <span><strong>${esc(x.name)}</strong> × ${qtyFmt(x.qty)} ${esc(x.unit || '')} @ ${money(x.price)}</span>
        <span>${money(x.qty * x.price)} <button type="button" class="tiny-btn warn" data-action="remove-sale-cart" data-index="${idx}">×</button></span>
      </div>
    `).join('') + `<div class="draft-total"><span>মোট বিল (${saleCart.length.toLocaleString('bn-BD')} আইটেম)</span><span>${money(cartTotal)}</span></div>`;
    updateSaleTotalPreview();
  }

  $('saleCartBox').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="remove-sale-cart"]');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < saleCart.length) {
      saleCart.splice(idx, 1);
      drawSaleCart();
    }
  });

  $('addSaleCartItem').addEventListener('click', async () => {
    if (!(await requireAccount('বিলে পণ্য যোগ'))) return;
    const p = db.products.find((x) => x.id === $('saleProduct').value);
    const qty = +$('saleQty').value;
    const price = +$('salePrice').value;
    if (!p || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return toast('পণ্য, পরিমাণ ও সঠিক দাম দিন');
    }
    if ($('saleMode').value === 'নগদ বিক্রি') {
      const inCartQty = saleCart.filter((x) => x.productId === p.id).reduce((s, x) => s + x.qty, 0);
      if (round2(inCartQty + qty) > Number(p.stock)) {
        return toast(`${p.name} এর পর্যাপ্ত স্টক নেই (মজুত: ${qtyFmt(p.stock)})`);
      }
    }
    const cid = $('saleCustomer').value;
    if (cid && $('saveCustomRate').checked && price > 0) {
      setCustomerProductPrice(cid, p.id, price);
    }
    const roundedPrice = round2(price);
    const existing = saleCart.find((x) => x.productId === p.id && x.price === roundedPrice);
    if (existing) existing.qty = round2(existing.qty + qty);
    else saleCart.push({ productId: p.id, name: p.name, qty: round2(qty), price: roundedPrice, cost: Number(p.cost || 0), unit: p.unit || '' });
    $('saleQty').value = 1;
    drawSaleCart();
    save();
    toast('বিলে পণ্য যোগ হয়েছে');
  });

  function updateSaleModeUI() {
    const isOrder = $('saleMode').value === 'অর্ডার নেওয়া';
    $('salePaidWrap').style.display = isOrder ? 'none' : 'block';
    $('saleOrderNoteWrap').style.display = isOrder ? 'block' : 'none';
    $('saveSale').textContent = isOrder ? 'অর্ডার সংরক্ষণ করুন' : 'বিক্রি সংরক্ষণ করুন';
    updateSaleTotalPreview();
  }
  function updateCustomerVisibility() {
    const hasSelected = Boolean($('saleCustomer').value);
    $('walkinCustomerWrap').style.display = hasSelected ? 'none' : 'block';
    $('saveCustomRateWrap').style.display = hasSelected ? 'flex' : 'none';
    if (hasSelected) {
      const c = db.customers.find((x) => x.id === $('saleCustomer').value);
      if (c && c.customerType === 'পাইকারি') $('saleTier').value = 'পাইকারি বিক্রি';
      else if (c && c.customerType === 'খুচরা') $('saleTier').value = 'খুচরা বিক্রি';
    }
    updateSalePriceAutofill();
  }

  $('saleMode').addEventListener('change', updateSaleModeUI);
  $('saleTier').addEventListener('change', updateSalePriceAutofill);
  $('saleCustomer').addEventListener('change', updateCustomerVisibility);
  $('saleProduct').addEventListener('change', updateSalePriceAutofill);
  $('saleQty').addEventListener('input', updateSaleTotalPreview);
  $('salePrice').addEventListener('input', updateSaleTotalPreview);
  $('salePaid').addEventListener('input', () => {
    $('salePaid').dataset.auto = '0';
  });

  $('saveSale').addEventListener('click', async () => {
    if (!(await requireAccount('বিক্রি বা অর্ডার সংরক্ষণ'))) return;
    const items = getEffectiveSaleItems();
    if (!items.length) return toast('অন্তত একটি পণ্য নির্বাচন বা বিলে যোগ করুন');
    const mode = $('saleMode').value;
    const tier = $('saleTier').value;
    const c = db.customers.find((x) => x.id === $('saleCustomer').value);
    const walkinName = $('saleWalkinName').value.trim();
    const customerName = c ? c.name : (walkinName || 'সাধারণ ক্রেতা');

    if (c && $('saveCustomRate').checked) {
      items.forEach((it) => {
        if (it.price > 0) setCustomerProductPrice(c.id, it.productId, it.price);
      });
    }

    const total = round2(items.reduce((a, x) => a + x.qty * x.price, 0));

    if (mode === 'অর্ডার নেওয়া') {
      if (!c && !walkinName) return toast('অর্ডার নিতে ক্রেতা বা দোকানের নাম দিন');
      db.orders.push({
        id: id(),
        customerId: c?.id || null,
        customerName,
        saleTier: tier,
        items,
        total,
        note: $('saleOrderNote').value.trim(),
        status: 'অপেক্ষমাণ',
        created: dateNow(),
        accepted: []
      });
      log(`${customerName} (${tier}) এর অর্ডার নেওয়া হয়েছে`);
      saleCart = [];
      $('saleQty').value = 1;
      $('saleOrderNote').value = '';
      $('saleWalkinName').value = '';
      $('saveCustomRate').checked = false;
      drawSaleCart();
      save();
      updateSalePriceAutofill();
      toast('অর্ডার সংরক্ষিত হয়েছে');
      return;
    }

    // Aggregate requested quantities per productId before deducting stock
    const neededByPid = new Map();
    for (const it of items) {
      neededByPid.set(it.productId, round2((neededByPid.get(it.productId) || 0) + it.qty));
    }
    for (const [pid, neededQty] of neededByPid.entries()) {
      const p = db.products.find((x) => x.id === pid);
      if (!p || Number(p.stock) < neededQty) {
        const pname = p ? p.name : 'পণ্য';
        return toast(`${pname} এর পর্যাপ্ত স্টক নেই`);
      }
    }

    const paidInput = +$('salePaid').value;
    if (!Number.isFinite(paidInput) || paidInput < 0) return toast('প্রাপ্ত টাকার পরিমাণ সঠিক নয়');
    const clampedPaid = round2(Math.min(paidInput, total));

    let paidAllocated = 0;
    items.forEach((it, idx) => {
      const p = db.products.find((x) => x.id === it.productId);
      p.stock = round2(Number(p.stock) - it.qty);
      const lineTotal = round2(it.qty * it.price);
      const lineProfit = round2(it.qty * (it.price - it.cost));
      let linePaid = 0;
      if (idx === items.length - 1) {
        linePaid = round2(Math.max(0, clampedPaid - paidAllocated));
      } else {
        const shareRatio = total > 0 ? (lineTotal / total) : 0;
        linePaid = round2(clampedPaid * shareRatio);
        paidAllocated = round2(paidAllocated + linePaid);
      }
      db.sales.push({
        id: id(),
        productId: it.productId,
        productName: it.name,
        unit: it.unit,
        qty: it.qty,
        price: it.price,
        total: lineTotal,
        paid: linePaid,
        profit: lineProfit,
        saleMode: mode,
        saleTier: tier,
        customerId: c?.id || null,
        customerName,
        date: dateNow()
      });
    });

    log(`${customerName} এর কাছে ${items.length.toLocaleString('bn-BD')}টি আইটেম (${money(total)}) বিক্রি`);
    saleCart = [];
    $('saleQty').value = 1;
    $('salePaid').value = 0;
    $('salePaid').dataset.auto = '1';
    $('saleWalkinName').value = '';
    $('saveCustomRate').checked = false;
    drawSaleCart();
    save();
    updateSalePriceAutofill();
    toast('বিক্রি সংরক্ষিত হয়েছে');
  });

  /* -------- Render & Filters -------- */
  /* -------- Profile Card + Edit (demo style) -------- */
  function refreshProfileCard() {
    const acc = getCurrentAccount();
    const avatarEl = $('profileAvatar');
    const nameEl = $('profileNameDisplay');
    const emailEl = $('profileEmailDisplay');
    if (!avatarEl || !nameEl || !emailEl) return;
    if (!acc) {
      avatarEl.textContent = '👤';
      nameEl.textContent = 'প্রিভিউ মোড';
      emailEl.textContent = 'লগইন করলে তোমার প্রোফাইল এখানে দেখাবে';
      if ($('profileProductCount')) $('profileProductCount').textContent = '০';
      if ($('profileCustomerCount')) $('profileCustomerCount').textContent = '০';
      if ($('profileSalesCount')) $('profileSalesCount').textContent = '০';
      if ($('profileRecentList')) $('profileRecentList').innerHTML = '<div class="muted">কোনো কার্যক্রম নেই</div>';
      return;
    }
    nameEl.textContent = acc.name || 'ব্যবহারকারী';
    emailEl.textContent = [acc.email, acc.phone].filter(Boolean).join(' · ');
    if ($('profileBusinessDisplay')) $('profileBusinessDisplay').textContent = acc.businessName ? '🏪 ' + acc.businessName : '';
    if ($('profileOwnerNameInput')) $('profileOwnerNameInput').value = acc.name || '';
    if ($('profileBusinessNameInput')) $('profileBusinessNameInput').value = acc.businessName || '';
    if ($('menuProfileValue')) $('menuProfileValue').textContent = acc.businessName || acc.name || '';
    if (acc.picture) {
      avatarEl.innerHTML = '<img src="' + esc(acc.picture) + '" alt="">';
    } else {
      avatarEl.textContent = (acc.name || 'অ').trim().charAt(0) || 'অ';
    }
    if ($('profileProductCount')) $('profileProductCount').textContent = (db.products || []).length.toLocaleString('bn-BD');
    if ($('profileCustomerCount')) $('profileCustomerCount').textContent = (db.customers || []).length.toLocaleString('bn-BD');
    if ($('profileSalesCount')) $('profileSalesCount').textContent = (db.sales || []).length.toLocaleString('bn-BD');
    const recentEl = $('profileRecentList');
    if (recentEl) {
      const items = (db.activity || []).slice(-3).reverse();
      recentEl.innerHTML = items.length
        ? items.map((a) => '<div class="profile-recent-row"><span>' + esc(a.text) + '</span><small>' + esc(fmtDate(a.date)) + '</small></div>').join('')
        : '<div class="muted">কোনো কার্যক্রম নেই</div>';
    }
    const recentFullEl = $('recentFullList');
    if (recentFullEl) {
      const all = (db.activity || []).slice(-10).reverse();
      recentFullEl.innerHTML = all.length
        ? all.map((a) => '<div class="profile-recent-row"><span>' + esc(a.text) + '</span><small>' + esc(fmtDate(a.date)) + '</small></div>').join('')
        : '<div class="muted">এখনো কোনো কার্যক্রম নেই</div>';
    }
  }
  $('editProfileBtn')?.addEventListener('click', async () => {
    if (!(await requireAccount('প্রোফাইল এডিট'))) return;
    const acc = getCurrentAccount();
    if (!acc) return;
    $('editProfileName').value = acc.name || '';
    $('editProfileEmail').value = acc.email || '';
    $('editProfilePhone').value = acc.phone || '';
    openDialog('profileDialog');
  });
  $('saveProfileBtn')?.addEventListener('click', async () => {
    const acc = getCurrentAccount();
    if (!acc) return;
    const name = $('editProfileName').value.trim();
    const email = $('editProfileEmail').value.trim().toLowerCase();
    const phone = normalizePhone($('editProfilePhone').value);
    if (!name || !email) return toast('নাম ও ইমেইল দিন');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('সঠিক ইমেইল ঠিকানা দিন');
    const dup = findAccountByEmail(email);
    if (dup && dup.id !== acc.id) return toast('এই Gmail দিয়ে আগে থেকেই অন্য অ্যাকাউন্ট আছে');
    acc.name = name;
    acc.email = email;
    if (phone) acc.phone = phone;
    saveAccounts();
    closeDialog('profileDialog');
    refreshProfileCard();
    render();
    toast('প্রোফাইল সংরক্ষণ করা হয়েছে');
  });

  /* -------- Settings Sections (menu buttons) -------- */
  const SETTINGS_SECTIONS = {
    profile: ['panelProfile'],
    security: ['panelAccountInfo', 'panelPin', 'panelPassword'],
    recent: ['panelRecent'],
    backup: ['panelBackup', 'panelGoogle'],
    preferences: ['panelTheme', 'panelShortcuts'],
    more: ['panelPremium', 'panelExtra']
  };
  document.querySelectorAll('[data-open-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.openSection;
      const ids = SETTINGS_SECTIONS[key] || [];
      const first = ids.length ? $(ids[0]) : null;
      const wasOpen = first ? first.classList.contains('open') : false;
      document.querySelectorAll('.settings-collapsible-panel').forEach((p) => p.classList.remove('open'));
      document.querySelectorAll('.set-menu-row').forEach((r) => r.classList.remove('active'));
      if (!wasOpen) {
        ids.forEach((id) => { const el = $(id); if (el) el.classList.add('open'); });
        btn.classList.add('active');
        setTimeout(() => { if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
      }
    });
  });
  $('profilePicInput')?.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const acc = getCurrentAccount();
    if (!acc) return;
    const reader = new FileReader();
    reader.onload = () => {
      acc.picture = String(reader.result || '');
      saveAccounts();
      refreshProfileCard();
      toast('Profile picture বদলানো হয়েছে');
    };
    reader.readAsDataURL(file);
  });
  $('saveProfileInfoBtn')?.addEventListener('click', async () => {
    if (!(await requireAccount('প্রোফাইল সংরক্ষণ'))) return;
    const acc = getCurrentAccount();
    if (!acc) return;
    const owner = $('profileOwnerNameInput').value.trim();
    const business = $('profileBusinessNameInput').value.trim();
    if (!owner) return toast('Owner name দিন');
    acc.name = owner;
    acc.businessName = business;
    saveAccounts();
    refreshProfileCard();
    render();
    toast('Profile সংরক্ষণ করা হয়েছে');
  });

  /* -------- Splash + Bell (v17) -------- */
  const splashEl = $('splashScreen');
  if (splashEl) {
    setTimeout(() => splashEl.classList.add('hide'), 1500);
    setTimeout(() => { splashEl.style.display = 'none'; }, 2100);
  }
  $('topBellBtn')?.addEventListener('click', () => {
    nav('settingsView');
    setTimeout(() => {
      document.querySelector('[data-open-section="recent"]')?.click();
    }, 80);
  });
  $('themeToggleBtn')?.addEventListener('click', () => {
    applyTheme(document.body.classList.contains('dark-theme') ? 'light' : 'dark');
  });
  $('toggleProductFormBtn')?.addEventListener('click', () => {
    const panel = $('productFormPanel');
    const btn = $('toggleProductFormBtn');
    if (!panel || !btn) return;
    const opening = panel.style.display === 'none';
    panel.style.display = opening ? 'block' : 'none';
    btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
    const plus = btn.querySelector('.product-add-plus');
    const label = btn.querySelector('.product-add-label');
    if (plus) plus.textContent = opening ? '✕' : '＋';
    if (label) label.textContent = opening ? 'ফর্ম বন্ধ করুন' : 'পণ্য যোগ করুন';
    if (opening) setTimeout(() => { const el = $('pName'); if (el) el.focus(); }, 60);
  });
  $('homeRecentBtn')?.addEventListener('click', () => {
    const listEl = $('recentDialogList');
    if (listEl) {
      const items = (db.activity || []).slice(-10).reverse();
      listEl.innerHTML = items.length
        ? items.map((a) => '<div class="profile-recent-row"><span>' + esc(a.text) + '</span><small>' + esc(fmtDate(a.date)) + '</small></div>').join('')
        : '<div class="muted">এখনো কোনো কার্যক্রম নেই</div>';
    }
    openDialog('recentDialog');
  });

  function renderSettingsInputs() {
    refreshProfileCard();
    const menuAcc = getCurrentAccount();
    if (menuAcc) {
      if ($('accountGmailDisplay')) $('accountGmailDisplay').textContent = menuAcc.email || '—';
      if ($('accountPhoneDisplay')) $('accountPhoneDisplay').textContent = menuAcc.phone || '—';
      if ($('backupGmailDisplay')) $('backupGmailDisplay').textContent = db.backupConfig.gmail || menuAcc.email || '—';
    }
    if ($('menuBackupValue')) $('menuBackupValue').textContent = db.backupConfig.lastManualBackupAt || db.backupConfig.lastAutoBackupDate || 'তথ্য ব্যাকআপ ও রিস্টোর করুন';
    if ($('settingsDateLabel')) $('settingsDateLabel').textContent = $('todayLabel') ? $('todayLabel').textContent : '';
    if ($('settingsStoreName')) $('settingsStoreName').textContent = menuAcc.businessName || menuAcc.name || 'আমার হিসাব';
    if ($('settingsNetLabel')) $('settingsNetLabel').textContent = navigator.onLine ? 'Online' : 'Offline';
    if ($('settingsOnlineWrap')) $('settingsOnlineWrap').classList.toggle('offline', !navigator.onLine);
    if ($('menuThemeValue')) $('menuThemeValue').textContent = document.body.classList.contains('dark-theme') ? 'Dark' : 'Light';
    const acc = getCurrentAccount();
    if (!acc) {
      $('currentAccountInfo').textContent = 'আপনি এখন প্রিভিউ মোডে আছেন। কোনো কিছু সংরক্ষণ বা পরিবর্তন করতে লগইন/অ্যাকাউন্ট তৈরি করুন।';
      $('pinEnabledToggle').checked = false;
      $('pinStatusHint').textContent = 'সিকিউরিটি পিন চালু করতে আগে অ্যাকাউন্ট লগইন করুন।';
      $('autoBackupEnabled').checked = false;
      $('backupGmailInput').value = '';
      $('backupTimeInput').value = '07:00';
      $('wifiOnlyBackup').checked = true;
      $('backupStatusText').textContent = 'ব্যাকআপ সুবিধা ব্যবহার করতে অ্যাকাউন্ট লগইন করুন।';
      return;
    }
    $('currentAccountInfo').textContent = `লগইনকৃত অ্যাকাউন্ট: ${acc.name} (${acc.email})`;
    $('pinEnabledToggle').checked = Boolean(db.security.pinEnabled);
    $('pinStatusHint').textContent = /^\d{4}$/.test(db.security.pinCode)
      ? (db.security.pinEnabled ? 'বর্তমান অবস্থা: পিন লক চালু আছে।' : 'বর্তমান অবস্থা: পিন সংরক্ষিত আছে (লক বন্ধ)।')
      : 'বর্তমান অবস্থা: এখনো কোনো ৪-সংখ্যার পিন সেট করা হয়নি।';
    $('autoBackupEnabled').checked = Boolean(db.backupConfig.autoEnabled);
    $('backupGmailInput').value = db.backupConfig.gmail || acc?.email || '';
    $('backupTimeInput').value = db.backupConfig.time || '07:00';
    $('wifiOnlyBackup').checked = db.backupConfig.wifiOnly !== false;
    $('backupStatusText').textContent = `সর্বশেষ অটো-ব্যাকআপ তারিখ: ${db.backupConfig.lastAutoBackupDate || 'হয়নি'} · সর্বশেষ ব্যাকআপ: ${db.backupConfig.lastManualBackupAt || 'হয়নি'}`;
  }

  function fillSelect(selId, arr, placeholder) {
    const el = $(selId);
    if (!el) return;
    const old = el.value;
    el.innerHTML = `<option value="">${placeholder}</option>` + arr.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    if (arr.some((x) => x.id === old)) el.value = old;
  }

  function render() {
    refreshDateLabels();
    updatePreviewModeUI();
    const acc = getCurrentAccount();
    $('accountBadge').textContent = acc ? `${acc.name} · ব্যবসা হিসেব` : 'প্রিভিউ মোড · লগইন প্রয়োজন';
    if ($('homeGreeting')) $('homeGreeting').textContent = acc ? `স্বাগতম, ${acc.name} 👋` : 'স্বাগতম 👋';
    if (!acc && $('autoBackupBanner')) $('autoBackupBanner').style.display = 'none';
    updateNetworkBadge();

    const today = dateNow();
    const todaySales = db.sales.filter((s) => s.date === today);
    const totalToday = round2(todaySales.reduce((a, s) => a + Number(s.total || 0), 0));
    const profitToday = round2(todaySales.reduce((a, s) => a + Number(s.profit || 0), 0));
    const ledger = computeDueLedger();

    $('todaySales').textContent = money(totalToday);
    $('todayProfit').textContent = money(profitToday);
    $('receivable').textContent = money(ledger.totalReceivable);
    $('pendingOrders').textContent = db.orders.filter((o) => o.status === 'অপেক্ষমাণ').length.toLocaleString('bn-BD');
    if ($('bellBadge')) {
      const pendingCount = db.orders.filter((o) => o.status === 'অপেক্ষমাণ').length;
      $('bellBadge').style.display = pendingCount > 0 ? 'grid' : 'none';
      $('bellBadge').textContent = pendingCount.toLocaleString('bn-BD');
    }

    const qProd = ($('productSearch')?.value || '').trim().toLowerCase();
    const onlyLow = Boolean($('lowStockOnly')?.checked);
    const filteredProds = db.products.filter((p) => {
      const limit = Number(p.lowLimit ?? 5);
      const isLow = Number(p.stock) <= limit;
      if (onlyLow && !isLow) return false;
      if (!qProd) return true;
      return (p.name || '').toLowerCase().includes(qProd) || (p.sku || '').toLowerCase().includes(qProd);
    });

    $('productCount').textContent = filteredProds.length.toLocaleString('bn-BD') + 'টি';
    $('productList').innerHTML = filteredProds.length ? filteredProds.map((p) => {
      const ws = Number(p.wholesalePrice) > 0 ? ` · পাইকারি ${money(p.wholesalePrice)}` : '';
      const limit = Number(p.lowLimit ?? 5);
      const isLow = Number(p.stock) <= limit;
      const lowBadge = isLow ? ` <span class="tag bad">কম স্টক (সীমা ${qtyFmt(limit)})</span>` : '';
      const imgHtml = (showImages && p.image) ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" style="max-width:100%;height:auto;border-radius:12px;margin-bottom:8px;" />` : '';
      const unit = p.unit ? ` ${esc(p.unit)}` : '';
      return `
        <div class="item product-card ${isLow ? 'low-stock' : ''}">
          ${imgHtml}
          <div class="item-top">
            <div>
              <strong>${esc(p.name)}</strong>${lowBadge}
              <small>${esc(p.sku || 'কোড নেই')}</small>
            </div>
            <span class="product-price">${money(p.price)}</span>
          </div>
          <div class="product-meta">
            <span>🔢 স্টক: <b>${qtyFmt(p.stock)}${unit}</b></span>
            <span>💰 ক্রয়: <b>${money(p.cost)}</b></span>
            ${Number(p.wholesalePrice) > 0 ? `<span>🏷️ পাইকারি: <b>${money(p.wholesalePrice)}</b></span>` : ''}
          </div>
          <div class="action-row">
            <button type="button" class="tiny-btn" data-action="edit-stock" data-id="${esc(p.id)}">স্টক সমন্বয়</button>
            <button type="button" class="tiny-btn" data-action="edit-product" data-id="${esc(p.id)}">দাম ও তথ্য পরিবর্তন</button>
            <button type="button" class="tiny-btn bad" data-action="delete-product" data-id="${esc(p.id)}">মুছুন</button>
          </div>
        </div>`;
    }).join('') : '<div class="empty">কোনো পণ্য পাওয়া যায়নি।</div>';

    fillSelect('saleProduct', db.products, 'পণ্য নির্বাচন করুন');
    fillSelect('orderProduct', db.products, 'পণ্য নির্বাচন করুন');
    fillSelect('cpProduct', db.products, 'পণ্য নির্বাচন করুন');
    fillSelect('saleCustomer', db.customers, 'সাধারণ / নতুন ক্রেতা (নাম লিখুন)');
    fillSelect('orderCustomer', db.customers, '＋ নতুন ক্রেতা / দোকানদার');

    const qCust = ($('customerSearch')?.value || '').trim().toLowerCase();
    const dueOnly = Boolean($('dueOnlyFilter')?.checked);
    const filteredCusts = db.customers.filter((c) => {
      const d = getCustomerDue(c, ledger);
      if (dueOnly && d <= 0) return false;
      if (!qCust) return true;
      return (c.name || '').toLowerCase().includes(qCust)
        || (c.phone || '').toLowerCase().includes(qCust)
        || (c.address || '').toLowerCase().includes(qCust);
    });
    $('customerList').innerHTML = filteredCusts.length
      ? filteredCusts.map((c) => customerCard(c, ledger)).join('')
      : '<div class="empty">কোনো ক্রেতা বা দোকানদার পাওয়া যায়নি।</div>';

    const qSale = ($('salesSearch')?.value || '').trim().toLowerCase();
    const filteredSales = db.sales.slice().reverse().filter((s) => {
      if (!qSale) return true;
      return (s.productName || '').toLowerCase().includes(qSale)
        || (s.customerName || '').toLowerCase().includes(qSale);
    });
    const salesListEl = $('salesList');
    if (filteredSales.length) {
      salesListEl.className = 'stack';
      salesListEl.innerHTML = filteredSales.map((s) => {
        const modeTag = s.saleMode ? `<span class="tag">${esc(s.saleMode)}</span> ` : '';
        const tierTag = s.saleTier ? `<span class="tag mid">${esc(s.saleTier)}</span>` : '';
        const due = round2(Math.max(0, Number(s.total || 0) - Number(s.paid || 0)));
        const duePart = due > 0 ? ` · <span style="color:var(--gold)">বাকি ${money(due)}</span>` : '';
        return `
          <div class="item">
            <div class="item-top">
              <div>
                <strong>${esc(s.productName)}</strong> ${modeTag}${tierTag}
                <small>${fmtDate(s.date)} · ক্রেতা: ${esc(s.customerName || 'সাধারণ বিক্রি')} · ${qtyFmt(s.qty)} ${esc(s.unit || '')} @ ${money(s.price)}</small>
              </div>
              <span class="amount">${money(s.total)}</span>
            </div>
            <small>পেয়েছ ${money(s.paid)}${duePart} · লাভ ${money(s.profit)}</small>
          </div>`;
      }).join('');
    } else {
      salesListEl.className = 'stack empty';
      salesListEl.textContent = 'এখনো বিক্রি নেই।';
    }

    const qOrd = ($('orderSearch')?.value || '').trim().toLowerCase();
    const filteredOrders = db.orders.slice().reverse().filter((o) => {
      if (!qOrd) return true;
      const itemMatch = (o.items || []).some((i) => (i.name || '').toLowerCase().includes(qOrd));
      return (o.customerName || '').toLowerCase().includes(qOrd) || itemMatch;
    });
    $('orderList').innerHTML = filteredOrders.length
      ? filteredOrders.map(orderCard).join('')
      : '<div class="empty">এখনো অর্ডার নেই।</div>';

    $('expenseList').innerHTML = db.expenses.length
      ? db.expenses.slice().reverse().map((e) => `
          <div class="item">
            <div class="item-top">
              <div>
                <strong>${esc(e.category)} <span class="tag ${e.type === 'ব্যক্তিগত খরচ' ? 'mid' : ''}">${esc(e.type)}</span></strong>
                <small>${fmtDate(e.date)}${e.note ? ' · ' + esc(e.note) : ''}</small>
              </div>
              <span class="amount">${money(e.amount)}</span>
            </div>
            <div class="action-row">
              <button type="button" class="tiny-btn bad" data-action="delete-expense" data-id="${esc(e.id)}">মুছুন</button>
            </div>
          </div>`).join('')
      : '<div class="empty">এখনো খরচ নেই।</div>';

    const recentEl = $('recentList');
    if ($('homeRecentLatest')) {
      $('homeRecentLatest').textContent = db.activity.length
        ? db.activity[db.activity.length - 1].text
        : 'সাম্প্রতিক কার্যক্রম দেখুন';
    }
    if (recentEl) {
      if (db.activity.length) {
        recentEl.className = 'draft';
        recentEl.innerHTML = db.activity.slice(-6).reverse().map((a) => `
          <div class="draft-row"><span>${esc(a.text)}</span><small>${fmtDate(a.date)}</small></div>
        `).join('');
      } else {
        recentEl.className = 'empty';
        recentEl.textContent = 'এখনো কোনো কার্যক্রম নেই।';
      }
    }

    const allSalesTotal = round2(db.sales.reduce((a, s) => a + Number(s.total || 0), 0));
    const gross = round2(db.sales.reduce((a, s) => a + Number(s.profit || 0), 0));
    const exp = round2(db.expenses.filter((e) => e.type === 'ব্যবসার খরচ').reduce((a, e) => a + Number(e.amount || 0), 0));
    const net = round2(gross - exp);
    $('allSales').textContent = money(allSalesTotal);
    $('allGross').textContent = money(gross);
    $('businessExpense').textContent = money(exp);
    const netEl = $('netProfit');
    netEl.textContent = money(net);
    netEl.className = net < 0 ? 'bad-num' : '';

    drawOrderDraft();
    renderSettingsInputs();
    updateSalePriceAutofill();
    updateOrderPriceAutofill();
  }

  ['productSearch', 'lowStockOnly', 'customerSearch', 'dueOnlyFilter', 'salesSearch', 'orderSearch'].forEach((idName) => {
    const el = $(idName);
    if (el) {
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    }
  });

  /* -------- Products -------- */
  $('saveProduct').addEventListener('click', async () => {
    if (!(await requireAccount('পণ্য যোগ'))) return;
    const name = $('pName').value.trim();
    const cost = +$('pCost').value;
    const price = +$('pPrice').value;
    const wholesalePrice = $('pWholesalePrice').value === '' ? 0 : +$('pWholesalePrice').value;
    const stock = +$('pStock').value;
    const lowLimit = $('pLowLimit').value === '' ? 5 : +$('pLowLimit').value;

    if (!name || $('pCost').value === '' || $('pPrice').value === '' || $('pStock').value === '') {
      return toast('সব প্রয়োজনীয় তথ্য দিন');
    }
    if (![cost, price, wholesalePrice, stock, lowLimit].every(Number.isFinite)) {
      return toast('সঠিক সংখ্যা দিন');
    }
    if (cost < 0 || price < 0 || wholesalePrice < 0 || stock < 0 || lowLimit < 0) {
      return toast('ঋণাত্মক মান দেওয়া যাবে না');
    }
    const imageUrl = $('pImageUrl').value.trim();
    let image = imageUrl ? imageUrl : null;
    if ($('pImageFile').files.length) {
      const file = $('pImageFile').files[0];
      image = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
    }
    db.products.push({
      id: id(),
      name,
      sku: $('pSku').value.trim(),
      cost: round2(cost),
      price: round2(price),
      wholesalePrice: round2(wholesalePrice),
      stock: round2(stock),
      lowLimit: round2(lowLimit),
      unit: $('pUnit').value.trim(),
      image
    });
    log('নতুন পণ্য: ' + name);
    ['pName', 'pSku', 'pCost', 'pPrice', 'pWholesalePrice', 'pStock', 'pUnit', 'pImageUrl'].forEach((x) => { $(x).value = ''; });
    if ($('pImageFile')) $('pImageFile').value = '';
    $('pLowLimit').value = 5;
    save();
    const formPanel = $('productFormPanel');
    if (formPanel) formPanel.style.display = 'none';
    const addBtn = $('toggleProductFormBtn');
    if (addBtn) {
      addBtn.setAttribute('aria-expanded', 'false');
      const plus = addBtn.querySelector('.product-add-plus');
      const label = addBtn.querySelector('.product-add-label');
      if (plus) plus.textContent = '＋';
      if (label) label.textContent = 'পণ্য যোগ করুন';
    }
    toast('পণ্য যোগ হয়েছে');
  });

  $('productList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (!(await requireAccount('পণ্য পরিবর্তন বা মুছুন'))) return;
    const pid = btn.dataset.id;
    const p = db.products.find((x) => x.id === pid);
    if (!p) return;

    if (btn.dataset.action === 'edit-stock') {
      stockProductId = pid;
      $('stockDialogTitle').textContent = p.name + ' — স্টক সমন্বয়';
      $('stockDialogCurrent').textContent = `বর্তমান স্টক: ${qtyFmt(p.stock)} ${p.unit || ''}`;
      $('stockNewInput').value = p.stock;
      openDialog('stockDialog');
    } else if (btn.dataset.action === 'edit-product') {
      editProductId = pid;
      $('productEditTitle').textContent = p.name + ' — তথ্য ও দাম';
      $('editPName').value = p.name || '';
      $('editPSku').value = p.sku || '';
      $('editPCost').value = p.cost ?? 0;
      $('editPPrice').value = p.price ?? 0;
      $('editPWholesalePrice').value = p.wholesalePrice ?? 0;
      $('editPLowLimit').value = p.lowLimit ?? 5;
      $('editPUnit').value = p.unit || '';
      openDialog('productEditDialog');
    } else if (btn.dataset.action === 'delete-product') {
      const ok = await askConfirm('পণ্য মুছুন', `"${p.name}" পণ্যটি তালিকা থেকে মুছে ফেলবেন?`);
      if (!ok) return;
      db.products = db.products.filter((x) => x.id !== pid);
      Object.keys(db.customPrices).forEach((k) => {
        if (k.endsWith('__' + pid)) delete db.customPrices[k];
      });
      saleCart = saleCart.filter((x) => x.productId !== pid);
      orderDraft = orderDraft.filter((x) => x.productId !== pid);
      drawSaleCart();
      log('পণ্য মুছে ফেলা হয়েছে: ' + p.name);
      save();
      toast('পণ্য মুছে ফেলা হয়েছে');
    }
  });

  $('stockDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('stockDialog'); await requireAccount('স্টক সমন্বয়'); return; }
    const p = db.products.find((x) => x.id === stockProductId);
    if (!p) return closeDialog('stockDialog');
    const raw = $('stockNewInput').value.trim();
    const n = +raw;
    if (raw === '' || !Number.isFinite(n) || n < 0) {
      return toast('সঠিক অঋণাত্মক স্টক পরিমাণ দিন');
    }
    p.stock = round2(n);
    log(p.name + ' স্টক সমন্বয় (' + qtyFmt(p.stock) + ')');
    closeDialog('stockDialog');
    save();
    toast('স্টক আপডেট হয়েছে');
  });

  $('productEditDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('productEditDialog'); await requireAccount('পণ্যের তথ্য পরিবর্তন'); return; }
    const p = db.products.find((x) => x.id === editProductId);
    if (!p) return closeDialog('productEditDialog');
    const name = $('editPName').value.trim();
    const cost = +$('editPCost').value;
    const price = +$('editPPrice').value;
    const wholesalePrice = $('editPWholesalePrice').value === '' ? 0 : +$('editPWholesalePrice').value;
    const lowLimit = $('editPLowLimit').value === '' ? 5 : +$('editPLowLimit').value;
    if (!name || $('editPCost').value === '' || $('editPPrice').value === '') {
      return toast('নাম, ক্রয়মূল্য ও খুচরা দাম দিন');
    }
    if (![cost, price, wholesalePrice, lowLimit].every(Number.isFinite) || cost < 0 || price < 0 || wholesalePrice < 0 || lowLimit < 0) {
      return toast('দাম ও সীমা ঋণাত্মক হতে পারবে না');
    }
    p.name = name;
    p.sku = $('editPSku').value.trim();
    p.cost = round2(cost);
    p.price = round2(price);
    p.wholesalePrice = round2(wholesalePrice);
    p.lowLimit = round2(lowLimit);
    p.unit = $('editPUnit').value.trim();
    log(p.name + ' এর তথ্য/দাম আপডেট');
    closeDialog('productEditDialog');
    save();
    toast('পণ্যের তথ্য আপডেট হয়েছে');
  });

  /* -------- Customers & Due Collection -------- */
  $('saveCustomer').addEventListener('click', async () => {
    if (!(await requireAccount('ক্রেতা যোগ'))) return;
    const name = $('cName').value.trim();
    if (!name) return toast('দোকান / ক্রেতার নাম লিখুন');
    db.customers.push({
      id: id(),
      name,
      phone: $('cPhone').value.trim(),
      customerType: $('cType').value,
      address: $('cAddress').value.trim(),
      reports: [],
      orders: [],
      level: 'নতুন',
      created: dateNow()
    });
    log('ক্রেতা/দোকানদার যোগ: ' + name);
    ['cName', 'cPhone', 'cAddress'].forEach((x) => { $(x).value = ''; });
    save();
    toast('ক্রেতা / দোকানদার যোগ হয়েছে');
  });

  function calcLevel(c) {
    const open = (c.reports || []).filter((r) => r.status !== 'সমাধান হয়েছে' && r.type !== 'ভালো পেমেন্ট ইতিহাস');
    const bad = open.filter((r) => r.type === 'সময়মতো টাকা দেয়নি' || r.type === 'ভুল তথ্য দিয়েছে').length;
    const good = (c.reports || []).filter((r) => r.type === 'ভালো পেমেন্ট ইতিহাস').length;
    return bad >= 2 ? 'সতর্কতা' : bad === 1 ? 'পর্যবেক্ষণ' : good > 0 ? 'ভালো' : 'নতুন';
  }
  function countCustomPricesForCustomer(cid) {
    return Object.keys(db.customPrices).filter((k) => {
      if (!k.startsWith(cid + '__')) return false;
      const pid = k.slice(cid.length + 2);
      return db.products.some((p) => p.id === pid);
    }).length;
  }
  function customerCard(c, ledger) {
    const orders = db.orders.filter((o) => o.customerId === c.id);
    const reports = c.reports || [];
    const level = calcLevel(c);
    const cpCount = countCustomPricesForCustomer(c.id);
    const due = getCustomerDue(c, ledger);
    const typeBadge = c.customerType ? `<span class="tag mid">${esc(c.customerType)}</span>` : '';
    const dueBadge = due > 0 ? `<span class="due-amount">বাকি ${money(due)}</span>` : `<span class="amount">বাকি নেই</span>`;
    const dueBtn = due > 0 ? `<button type="button" class="tiny-btn gold" data-action="open-due" data-id="${esc(c.id)}">বাকি জমা</button>` : '';
    return `
      <div class="item">
        <div class="item-top">
          <div>
            <strong>${esc(c.name)}</strong> ${typeBadge}
            <small>${esc(c.phone || 'ফোন নেই')} · ${esc(c.address || 'ঠিকানা নেই')}</small>
          </div>
          ${dueBadge}
        </div>
        <small>স্তর: ${esc(level)} · অর্ডার ${orders.length.toLocaleString('bn-BD')}টি · কাস্টম রেট ${cpCount.toLocaleString('bn-BD')}টি · রিপোর্ট ${reports.length.toLocaleString('bn-BD')}টি</small>
        <div class="action-row">
          ${dueBtn}
          <button type="button" class="tiny-btn good" data-action="open-custom-price" data-id="${esc(c.id)}">কাস্টম দাম</button>
          <button type="button" class="tiny-btn" data-action="customer-history" data-id="${esc(c.id)}">ইতিহাস</button>
          <button type="button" class="tiny-btn warn" data-action="add-report" data-id="${esc(c.id)}">রিপোর্ট যোগ</button>
        </div>
      </div>`;
  }

  $('customerList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (!(await requireAccount('ক্রেতার তথ্য পরিচালনা'))) return;
    const cid = btn.dataset.id;
    const action = btn.dataset.action;
    if (action === 'open-due') openDueModal(cid);
    else if (action === 'open-custom-price') openCustomPrice(cid);
    else if (action === 'customer-history') openCustomerHistory(cid);
    else if (action === 'add-report') openAddReport(cid);
  });

  function openDueModal(cid) {
    const c = db.customers.find((x) => x.id === cid);
    if (!c) return;
    dueCustomer = cid;
    const due = getCustomerDue(c);
    $('dueDialogTitle').textContent = c.name + ' — বাকি জমা';
    $('dueSummaryText').textContent = `বর্তমান মোট বাকি: ${money(due)}`;
    $('dueCollectAmount').value = due;
    $('dueCollectNote').value = '';
    openDialog('dueDialog');
  }
  $('dueDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('dueDialog'); await requireAccount('বাকি জমা'); return; }
    const c = db.customers.find((x) => x.id === dueCustomer);
    if (!c) return closeDialog('dueDialog');
    const due = getCustomerDue(c);
    const amt = +$('dueCollectAmount').value;
    if (!Number.isFinite(amt) || amt <= 0) return toast('সঠিক জমার পরিমাণ দিন');
    if (amt > due + 0.01) return toast('বাকি টাকার চেয়ে বেশি জমা দেওয়া যাবে না');
    const finalAmt = round2(Math.min(amt, due));
    db.duePayments.push({
      id: id(),
      customerId: c.id,
      customerName: c.name,
      amount: finalAmt,
      note: $('dueCollectNote').value.trim(),
      date: dateNow()
    });
    log(`${c.name} এর ${money(finalAmt)} বাকি জমা নেওয়া হয়েছে`);
    closeDialog('dueDialog');
    save();
    toast('বাকি জমা সংরক্ষিত হয়েছে');
  });

  function openCustomPrice(cid) {
    const c = db.customers.find((x) => x.id === cid);
    if (!c) return;
    priceCustomer = cid;
    $('priceDialogTitle').textContent = c.name + ' — কাস্টম দাম';
    $('cpProduct').value = '';
    $('cpPrice').value = '';
    renderCustomPriceList();
    openDialog('priceDialog');
  }
  function renderCustomPriceList() {
    const listEl = $('customPriceList');
    if (!priceCustomer) { listEl.innerHTML = ''; return; }
    const entries = Object.entries(db.customPrices).filter(([k]) => k.startsWith(priceCustomer + '__'));
    if (!entries.length) {
      listEl.innerHTML = '<div class="empty">এই ক্রেতার জন্য এখনো কোনো কাস্টম দাম সেভ করা হয়নি।</div>';
      return;
    }
    listEl.innerHTML = entries.map(([k, val]) => {
      const pid = k.slice(priceCustomer.length + 2);
      const p = db.products.find((x) => x.id === pid);
      return `
        <div class="draft-row">
          <span><strong>${esc(p ? p.name : 'মুছে ফেলা পণ্য')}</strong> — ${money(val)}</span>
          <button type="button" class="tiny-btn warn" data-action="delete-custom-rate" data-cid="${esc(priceCustomer)}" data-pid="${esc(pid)}">মুছুন</button>
        </div>`;
    }).join('');
  }
  $('customPriceList').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="delete-custom-rate"]');
    if (!btn) return;
    removeCustomerProductPrice(btn.dataset.cid, btn.dataset.pid);
    save();
    renderCustomPriceList();
    toast('কাস্টম দাম মুছে ফেলা হয়েছে');
  });
  $('cpProduct').addEventListener('change', () => {
    if (!priceCustomer) return;
    const existing = getCustomerProductPrice(priceCustomer, $('cpProduct').value);
    const p = db.products.find((x) => x.id === $('cpProduct').value);
    $('cpPrice').value = existing !== null ? existing : (p ? p.price : '');
  });
  $('priceDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('priceDialog'); await requireAccount('কাস্টম দাম সেভ'); return; }
    if (!priceCustomer) return;
    const pid = $('cpProduct').value;
    const price = +$('cpPrice').value;
    if (!pid || !Number.isFinite(price) || price <= 0) return toast('পণ্য এবং সঠিক দাম দিন');
    setCustomerProductPrice(priceCustomer, pid, price);
    save();
    renderCustomPriceList();
    $('cpPrice').value = '';
    toast('কাস্টম দাম সংরক্ষিত হয়েছে');
  });

  function openCustomerHistory(cid) {
    const c = db.customers.find((x) => x.id === cid);
    if (!c) return;
    const os = db.orders.filter((o) => o.customerId === cid);
    const rs = c.reports || [];
    const pays = (db.duePayments || []).filter((d) => d.customerId === cid);
    const due = getCustomerDue(c);
    $('detailDialogEyebrow').textContent = 'ক্রেতার ইতিহাস';
    $('detailDialogTitle').textContent = c.name;
    $('detailDialogBody').innerHTML = `
      <div class="detail-grid">
        <div class="detail-stat"><span>বর্তমান বাকি</span><b class="gold">${money(due)}</b></div>
        <div class="detail-stat"><span>ক্রেতা স্তর</span><b>${esc(calcLevel(c))}</b></div>
        <div class="detail-stat"><span>মোট অর্ডার</span><b>${os.length.toLocaleString('bn-BD')}টি</b></div>
        <div class="detail-stat"><span>বাকি জমা</span><b>${pays.length.toLocaleString('bn-BD')}বার</b></div>
      </div>
      <div class="detail-section">
        <h3>সাম্প্রতিক বাকি জমা</h3>
        ${pays.length ? `<div class="draft">${pays.slice().reverse().map((d) => `
          <div class="draft-row">
            <span>${fmtDate(d.date)}${d.note ? ' · ' + esc(d.note) : ''}</span>
            <span class="amount">${money(d.amount)}</span>
          </div>`).join('')}</div>` : '<div class="empty">এখনো কোনো বাকি জমা নেই।</div>'}
      </div>
      <div class="detail-section">
        <h3>রিপোর্টসমূহ</h3>
        ${rs.length ? `<div class="stack">${rs.slice().reverse().map((r) => `
          <div class="item">
            <div class="item-top">
              <div>
                <strong>${esc(r.type)}</strong>
                <small>${fmtDate(r.date)} · ${esc(r.details)}</small>
              </div>
              <span class="tag ${r.status === 'সমাধান হয়েছে' ? 'good' : 'mid'}">${esc(r.status)}</span>
            </div>
            ${r.status !== 'সমাধান হয়েছে' ? `<div class="action-row"><button type="button" class="tiny-btn good" data-action="resolve-report" data-cid="${esc(c.id)}" data-rid="${esc(r.id)}">সমাধান হিসেবে চিহ্নিত করুন</button></div>` : ''}
          </div>`).join('')}</div>` : '<div class="empty">কোনো রিপোর্ট নেই।</div>'}
      </div>
    `;
    openDialog('detailDialog');
  }

  $('detailDialogBody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="resolve-report"]');
    if (!btn) return;
    const c = db.customers.find((x) => x.id === btn.dataset.cid);
    if (!c) return;
    const rep = (c.reports || []).find((r) => r.id === btn.dataset.rid);
    if (!rep) return;
    rep.status = 'সমাধান হয়েছে';
    log(`${c.name} এর রিপোর্ট সমাধান হয়েছে`);
    save();
    openCustomerHistory(c.id);
    toast('রিপোর্ট সমাধান হিসেবে চিহ্নিত হয়েছে');
  });

  function openAddReport(cid) {
    const c = db.customers.find((x) => x.id === cid);
    if (!c) return;
    activeCustomer = cid;
    $('levelDialogTitle').textContent = c.name + ' — রিপোর্ট যোগ';
    $('reportDetails').value = '';
    openDialog('levelDialog');
  }
  $('levelDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('levelDialog'); await requireAccount('রিপোর্ট সংরক্ষণ'); return; }
    const c = db.customers.find((x) => x.id === activeCustomer);
    if (!c) return closeDialog('levelDialog');
    const details = $('reportDetails').value.trim();
    if (!details) return toast('ঘটনার বিবরণ লিখুন');
    if (!Array.isArray(c.reports)) c.reports = [];
    c.reports.push({
      id: id(),
      type: $('reportType').value,
      status: $('reportStatus').value,
      details,
      date: dateNow()
    });
    log(c.name + ' সম্পর্কে রিপোর্ট যোগ');
    closeDialog('levelDialog');
    save();
    toast('রিপোর্ট সংরক্ষিত');
  });

  /* -------- Orders -------- */
  function updateOrderPriceAutofill() {
    const p = db.products.find((x) => x.id === $('orderProduct').value);
    if (!p) { $('orderPrice').value = ''; return; }
    $('orderPrice').value = resolveEffectivePrice(p, $('orderCustomer').value, $('orderTier').value).price;
  }
  function updateOrderCustomerVisibility() {
    const hasSelected = Boolean($('orderCustomer').value);
    const wrap = $('newOrderCustomerWrap');
    if (wrap) wrap.style.display = hasSelected ? 'none' : 'block';
    if (hasSelected) {
      const c = db.customers.find((x) => x.id === $('orderCustomer').value);
      if (c && c.customerType === 'খুচরা') $('orderTier').value = 'খুচরা বিক্রি';
      else if (c && c.customerType === 'পাইকারি') $('orderTier').value = 'পাইকারি বিক্রি';
    }
    updateOrderPriceAutofill();
  }
  $('orderCustomer').addEventListener('change', updateOrderCustomerVisibility);
  $('orderTier').addEventListener('change', updateOrderPriceAutofill);
  $('orderProduct').addEventListener('change', updateOrderPriceAutofill);

  $('addOrderItem').addEventListener('click', async () => {
    if (!(await requireAccount('অর্ডারে পণ্য যোগ'))) return;
    const p = db.products.find((x) => x.id === $('orderProduct').value);
    const qty = +$('orderQty').value;
    const price = +$('orderPrice').value;
    if (!p || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
      return toast('পণ্য, পরিমাণ ও সঠিক দাম দিন');
    }
    const roundedPrice = round2(price);
    const old = orderDraft.find((x) => x.productId === p.id && x.price === roundedPrice);
    if (old) old.qty = round2(old.qty + qty);
    else orderDraft.push({ productId: p.id, name: p.name, qty: round2(qty), price: roundedPrice, cost: Number(p.cost || 0), unit: p.unit || '' });
    $('orderQty').value = 1;
    drawOrderDraft();
    toast('অর্ডারে পণ্য যোগ হয়েছে');
  });
  function drawOrderDraft() {
    const el = $('orderDraft');
    if (!el) return;
    if (!orderDraft.length) {
      el.className = 'draft empty';
      el.textContent = 'এখনো পণ্য যোগ করা হয়নি।';
      return;
    }
    const draftTotal = round2(orderDraft.reduce((a, x) => a + x.qty * x.price, 0));
    el.className = 'draft';
    el.innerHTML = orderDraft.map((x, i) => `
      <div class="draft-row">
        <span>${esc(x.name)} × ${qtyFmt(x.qty)} ${esc(x.unit || '')} (${money(x.price)})</span>
        <span>${money(x.qty * x.price)} <button type="button" class="tiny-btn warn" data-action="remove-order-draft" data-index="${i}">×</button></span>
      </div>`).join('') + `<div class="draft-total"><span>অর্ডার মোট</span><span>${money(draftTotal)}</span></div>`;
  }
  $('orderDraft').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="remove-order-draft"]');
    if (!btn) return;
    const idx = Number(btn.dataset.index);
    if (Number.isInteger(idx) && idx >= 0 && idx < orderDraft.length) {
      orderDraft.splice(idx, 1);
      drawOrderDraft();
    }
  });

  $('saveOrder').addEventListener('click', async () => {
    if (!(await requireAccount('অর্ডার তৈরি'))) return;
    if (!orderDraft.length) return toast('অর্ডারে অন্তত একটি পণ্য যোগ করুন');
    const c = db.customers.find((x) => x.id === $('orderCustomer').value);
    let customerId = c?.id || null;
    let customerName = c?.name || '';
    if (!c) {
      const newName = $('orderNewCustomerName').value.trim();
      if (!newName) return toast('নতুন ক্রেতা বা দোকানের নাম লিখুন');
      customerName = newName;
      if ($('saveOrderNewCustomer').checked) {
        const newCust = {
          id: id(),
          name: newName,
          phone: $('orderNewCustomerPhone').value.trim(),
          customerType: $('orderTier').value === 'খুচরা বিক্রি' ? 'খুচরা' : 'পাইকারি',
          address: $('orderNewCustomerAddress').value.trim(),
          reports: [],
          orders: [],
          level: 'নতুন',
          created: dateNow()
        };
        db.customers.push(newCust);
        customerId = newCust.id;
        log('নতুন ক্রেতা/দোকানদার যোগ: ' + newName);
      }
    }
    const items = orderDraft.map((x) => ({ ...x }));
    const total = round2(items.reduce((a, x) => a + x.qty * x.price, 0));
    db.orders.push({
      id: id(),
      customerId,
      customerName,
      saleTier: $('orderTier').value,
      items,
      total,
      note: $('orderNote').value.trim(),
      status: 'অপেক্ষমাণ',
      created: dateNow(),
      accepted: []
    });
    log(customerName + ' এর অর্ডার তৈরি');
    orderDraft = [];
    $('orderQty').value = 1;
    $('orderNote').value = '';
    $('orderNewCustomerName').value = '';
    $('orderNewCustomerPhone').value = '';
    $('orderNewCustomerAddress').value = '';
    save();
    if (customerId) $('orderCustomer').value = customerId;
    updateOrderCustomerVisibility();
    toast('অর্ডার তৈরি হয়েছে');
  });

  function orderCard(o) {
    const statusCls = o.status === 'গৃহীত' ? 'good' : o.status === 'সম্পূর্ণ ফেরত' ? 'bad' : 'mid';
    const tierBadge = o.saleTier ? ` <span class="tag mid">${esc(o.saleTier)}</span>` : '';
    const lines = (o.items || []).map((i) => `${esc(i.name)} × ${qtyFmt(i.qty)}`).join(' · ');
    const accept = o.status === 'অপেক্ষমাণ'
      ? `<button type="button" class="tiny-btn good" data-action="open-accept" data-id="${esc(o.id)}">পণ্য যাচাই ও Accept</button>`
      : '';
    const delBtn = o.status === 'অপেক্ষমাণ'
      ? `<button type="button" class="tiny-btn bad" data-action="delete-order" data-id="${esc(o.id)}">বাতিল</button>`
      : '';
    const accepted = o.accepted?.length
      ? `<small>গৃহীত: ${o.accepted.map((a) => `${esc(a.name)} ${qtyFmt(a.acceptedQty)}/${qtyFmt(a.orderedQty)}`).join(' · ')}</small>`
      : '';
    return `
      <div class="item">
        <div class="item-top">
          <div>
            <strong>${esc(o.customerName)}</strong>${tierBadge}
            <small>${fmtDate(o.created)} · ${lines}</small>
          </div>
          <span class="tag ${statusCls}">${esc(o.status)}</span>
        </div>
        <small>অর্ডার মূল্য ${money(o.total)}</small>${accepted}
        <div class="action-row">
          ${accept}
          <button type="button" class="tiny-btn" data-action="show-order" data-id="${esc(o.id)}">বিস্তারিত</button>
          ${delBtn}
        </div>
      </div>`;
  }

  $('orderList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (!(await requireAccount('অর্ডার পরিচালনা'))) return;
    const oid = btn.dataset.id;
    const action = btn.dataset.action;
    if (action === 'open-accept') openAccept(oid);
    else if (action === 'show-order') showOrderDetails(oid);
    else if (action === 'delete-order') {
      const o = db.orders.find((x) => x.id === oid);
      if (!o) return;
      const ok = await askConfirm('অর্ডার বাতিল', `${o.customerName} এর অপেক্ষমাণ অর্ডারটি মুছে ফেলবেন?`);
      if (!ok) return;
      db.orders = db.orders.filter((x) => x.id !== oid);
      log(o.customerName + ' এর অর্ডার বাতিল');
      save();
      toast('অর্ডার বাতিল হয়েছে');
    }
  });

  function showOrderDetails(oid) {
    const o = db.orders.find((x) => x.id === oid);
    if (!o) return;
    $('detailDialogEyebrow').textContent = 'অর্ডারের বিবরণ';
    $('detailDialogTitle').textContent = o.customerName;
    $('detailDialogBody').innerHTML = `
      <div class="detail-grid">
        <div class="detail-stat"><span>অবস্থা</span><b>${esc(o.status)}</b></div>
        <div class="detail-stat"><span>ধরন</span><b>${esc(o.saleTier || 'পাইকারি বিক্রি')}</b></div>
        <div class="detail-stat"><span>তারিখ</span><b>${fmtDate(o.created)}</b></div>
        <div class="detail-stat"><span>অর্ডার মূল্য</span><b class="gold">${money(o.total)}</b></div>
      </div>
      ${o.note ? `<p class="muted"><strong>নোট:</strong> ${esc(o.note)}</p>` : ''}
      <div class="detail-section">
        <h3>অর্ডারকৃত পণ্য</h3>
        <div class="draft">${(o.items || []).map((i) => `
          <div class="draft-row">
            <span>${esc(i.name)} × ${qtyFmt(i.qty)} ${esc(i.unit || '')} @ ${money(i.price)}</span>
            <span>${money(i.qty * i.price)}</span>
          </div>`).join('')}
        </div>
      </div>
      ${o.accepted?.length ? `
        <div class="detail-section">
          <h3>গৃহীত ও ফেরত (${fmtDate(o.acceptedDate)})</h3>
          <div class="draft">${o.accepted.map((a) => `
            <div class="draft-row">
              <span>${esc(a.name)}</span>
              <span>গৃহীত ${qtyFmt(a.acceptedQty)}, ফেরত ${qtyFmt(a.returnQty)}</span>
            </div>`).join('')}
          </div>
          ${o.acceptNote ? `<p class="muted" style="margin-top:8px"><strong>গ্রহণের নোট:</strong> ${esc(o.acceptNote)}</p>` : ''}
        </div>` : ''}
    `;
    openDialog('detailDialog');
  }

  function openAccept(oid) {
    const o = db.orders.find((x) => x.id === oid);
    if (!o) return;
    activeOrder = oid;
    $('acceptShop').textContent = `${o.customerName} · অর্ডার ${money(o.total)}`;
    $('acceptNote').value = '';
    $('acceptItems').innerHTML = o.items.map((i, n) => `
      <div class="accept-line">
        <div><b>${esc(i.name)}</b><small>অর্ডার: ${qtyFmt(i.qty)} ${esc(i.unit || '')}</small></div>
        <label>গৃহীত<input type="number" min="0" max="${i.qty}" step="any" value="${i.qty}" data-accepted="${n}" data-qty="${i.qty}"></label>
        <label>ফেরত<input type="number" min="0" max="${i.qty}" step="any" value="0" data-returned="${n}" data-qty="${i.qty}"></label>
      </div>`).join('');
    openDialog('acceptDialog');
  }

  $('acceptItems').addEventListener('input', (e) => {
    const inp = e.target;
    if (inp.dataset.accepted !== undefined) {
      const n = inp.dataset.accepted;
      const totalQty = Number(inp.dataset.qty);
      const val = Number(inp.value);
      if (Number.isFinite(val) && val >= 0 && val <= totalQty) {
        const retEl = $('acceptItems').querySelector(`[data-returned="${n}"]`);
        if (retEl) retEl.value = round2(totalQty - val);
      }
    } else if (inp.dataset.returned !== undefined) {
      const n = inp.dataset.returned;
      const totalQty = Number(inp.dataset.qty);
      const val = Number(inp.value);
      if (Number.isFinite(val) && val >= 0 && val <= totalQty) {
        const accEl = $('acceptItems').querySelector(`[data-accepted="${n}"]`);
        if (accEl) accEl.value = round2(totalQty - val);
      }
    }
  });

  $('acceptDialogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isPreviewMode()) { closeDialog('acceptDialog'); await requireAccount('অর্ডার গ্রহণ'); return; }
    const o = db.orders.find((x) => x.id === activeOrder);
    if (!o) return closeDialog('acceptDialog');
    const accepted = [];
    let any = false;
    let all = true;
    const stockNeededByPid = new Map();

    for (let n = 0; n < o.items.length; n++) {
      const i = o.items[n];
      const accInput = $('acceptItems').querySelector(`[data-accepted="${n}"]`);
      const retInput = $('acceptItems').querySelector(`[data-returned="${n}"]`);
      const a = accInput.value === '' ? NaN : +accInput.value;
      const r = retInput.value === '' ? NaN : +retInput.value;
      if (!Number.isFinite(a) || !Number.isFinite(r) || a < 0 || r < 0 || Math.abs((a + r) - Number(i.qty)) > 1e-6) {
        return toast('প্রতিটি পণ্যের গৃহীত + ফেরত পরিমাণ অর্ডারের সমান হতে হবে');
      }
      if (a > 0) {
        stockNeededByPid.set(i.productId, round2((stockNeededByPid.get(i.productId) || 0) + a));
      }
      if (Math.abs(a - Number(i.qty)) > 1e-6) all = false;
      if (a > 0) any = true;
      accepted.push({
        productId: i.productId,
        name: i.name,
        orderedQty: round2(i.qty),
        acceptedQty: round2(a),
        returnQty: round2(r),
        price: Number(i.price),
        cost: Number(i.cost || 0),
        unit: i.unit || ''
      });
    }

    for (const [pid, neededQty] of stockNeededByPid.entries()) {
      const p = db.products.find((x) => x.id === pid);
      if (p && Number(p.stock) < neededQty) {
        return toast(p.name + ' এর স্টক যথেষ্ট নেই');
      }
    }

    for (const a of accepted) {
      const p = db.products.find((x) => x.id === a.productId);
      if (a.acceptedQty > 0 && p) {
        p.stock = round2(Number(p.stock) - a.acceptedQty);
      }
      if (a.acceptedQty > 0) {
        const total = round2(a.acceptedQty * a.price);
        const profit = round2(a.acceptedQty * (a.price - a.cost));
        db.sales.push({
          id: id(),
          productId: a.productId,
          productName: a.name,
          unit: a.unit,
          qty: a.acceptedQty,
          price: a.price,
          total,
          paid: 0,
          profit,
          saleMode: 'অর্ডার ডেলিভারি',
          saleTier: o.saleTier || 'পাইকারি বিক্রি',
          customerId: o.customerId,
          customerName: o.customerName,
          date: dateNow(),
          sourceOrder: o.id
        });
      }
    }
    o.accepted = accepted;
    o.acceptNote = $('acceptNote').value.trim();
    o.status = all ? 'গৃহীত' : any ? 'আংশিক গৃহীত' : 'সম্পূর্ণ ফেরত';
    o.acceptedDate = dateNow();
    log(o.customerName + ' এর অর্ডার ' + o.status);
    closeDialog('acceptDialog');
    save();
    toast('অর্ডার গ্রহণের হিসাব সংরক্ষিত');
  });

  /* -------- Expenses & Restore -------- */
  $('saveExpense').addEventListener('click', async () => {
    if (!(await requireAccount('খরচ যোগ'))) return;
    const amount = +$('expenseAmount').value;
    if (!Number.isFinite(amount) || amount <= 0) return toast('সঠিক খরচের পরিমাণ দিন');
    db.expenses.push({
      id: id(),
      type: $('expenseType').value,
      category: $('expenseCategory').value,
      amount: round2(amount),
      date: $('expenseDate').value || dateNow(),
      note: $('expenseNote').value.trim()
    });
    log($('expenseCategory').value + ' খরচ ' + money(amount));
    $('expenseAmount').value = '';
    $('expenseNote').value = '';
    save();
    toast('খরচ সংরক্ষিত');
  });

  $('expenseList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="delete-expense"]');
    if (!btn) return;
    if (!(await requireAccount('খরচ মুছুন'))) return;
    const eid = btn.dataset.id;
    const exp = db.expenses.find((x) => x.id === eid);
    if (!exp) return;
    const ok = await askConfirm('খরচ মুছুন', `${exp.category} (${money(exp.amount)}) খরচটি মুছে ফেলবেন?`);
    if (!ok) return;
    db.expenses = db.expenses.filter((x) => x.id !== eid);
    log('খরচ মুছে ফেলা হয়েছে: ' + exp.category);
    save();
    toast('খরচ মুছে ফেলা হয়েছে');
  });

  $('restoreBtn').addEventListener('click', async () => {
    if (!(await requireAccount('ব্যাকআপ ইমপোর্ট'))) return;
    $('restoreFile').click();
  });
  $('restoreFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !currentUserId) return;
    try {
      const parsed = JSON.parse(await f.text());
      const incoming = parsed && typeof parsed === 'object' ? (parsed.data || parsed) : null;
      const looksValid = incoming && typeof incoming === 'object' && (
        Array.isArray(incoming.products) ||
        Array.isArray(incoming.customers) ||
        Array.isArray(incoming.sales) ||
        Array.isArray(incoming.orders) ||
        Array.isArray(incoming.expenses)
      );
      if (!looksValid) return toast('ব্যাকআপ ফাইলটি সঠিক নয়');
      const ok = await askConfirm('ব্যাকআপ ফিরিয়ে আনুন', 'বর্তমান ডেটা প্রতিস্থাপন করে ব্যাকআপ ফিরিয়ে আনবেন?');
      if (!ok) return;
      db = normalizeDb(incoming);
      saleCart = [];
      orderDraft = [];
      save(true);
      initSessionUI();
      toast('ব্যাকআপ ফিরিয়ে আনা হয়েছে');
    } catch {
      toast('ব্যাকআপ ফাইলটি সঠিক নয়');
    }
  });

  function initPreviewUI() {
    $('salePaid').dataset.auto = '1';
    render();
    updateSaleModeUI();
    updateCustomerVisibility();
    updateOrderCustomerVisibility();
    drawSaleCart();
    updateNetworkBadge();
    showPinLock(false);
  }

  function initSessionUI() {
    guestMode = false;
    $('salePaid').dataset.auto = '1';
    render();
    updateSaleModeUI();
    updateCustomerVisibility();
    updateOrderCustomerVisibility();
    drawSaleCart();
    checkScheduledAutoBackup();
    if (db.security.pinEnabled && /^\d{4}$/.test(db.security.pinCode) && !pinUnlockedThisSession()) {
      showPinLock(true);
    } else {
      showPinLock(false);
    }
  }

  async function hydrateFromIdb() {
    const entries = await idbGetAll();
    if (!entries || typeof entries !== 'object') return;
    const restoredKeys = new Set();
    for (const [k, v] of Object.entries(entries)) {
      if ((k === ACCOUNTS_KEY || k === SESSION_KEY || k.startsWith('amar-hisheb-user-data-')) && v != null) {
        const cur = storageGet(k);
        if (!cur || (k === ACCOUNTS_KEY && cur === '[]')) {
          storageSet(k, v, false);
          restoredKeys.add(k);
        }
      }
    }
    if (!restoredKeys.size) return;
    const latestAccounts = loadAccounts();
    const latestSession = loadSession();
    if (latestAccounts.length && !accounts.length) {
      accounts = latestAccounts;
      renderExistingAccountHint();
    }
    if (!currentUserId && !guestMode && latestSession) {
      const matched = accounts.find((a) => a.id === latestSession);
      if (matched) {
        currentUserId = latestSession;
        db = loadUserDb(currentUserId);
        showAuth(false);
        initSessionUI();
        toast('সংরক্ষিত অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে চালু হয়েছে');
        return;
      }
    }
    if (currentUserId && restoredKeys.has(userStorageKey(currentUserId))) {
      db = loadUserDb(currentUserId);
      initSessionUI();
    }
  }

  window.addEventListener('online', checkScheduledAutoBackup);
  window.addEventListener('offline', updateNetworkBadge);
  setInterval(checkScheduledAutoBackup, 30000);

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }

  if (!currentUserId || !getCurrentAccount()) {
    updatePreviewModeUI();
    showAuth(true);
  } else {
    db = loadUserDb(currentUserId);
    showAuth(false);
    initSessionUI();
  }
  hydrateFromIdb();
})();

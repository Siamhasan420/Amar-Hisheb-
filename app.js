const ACCOUNTS_KEY = 'amar-hisheb-accounts-v1';
const SESSION_KEY = 'amar-hisheb-session-v1';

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

let accounts = loadAccounts();
let currentUserId = loadSession();
let db = blankData();
let saleCart = [];
let orderDraft = [];
let activeOrder = null;
let activeCustomer = null;
let priceCustomer = null;
let dueCustomer = null;
let pinBuffer = '';

function loadAccounts() {
  try {
    return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveAccounts() {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

function loadSession() {
  return localStorage.getItem(SESSION_KEY) || '';
}

function setSession(uid) {
  if (uid) localStorage.setItem(SESSION_KEY, uid);
  else localStorage.removeItem(SESSION_KEY);
}

function userStorageKey(uid) {
  return 'amar-hisheb-user-data-' + uid;
}

function loadUserDb(uid) {
  try {
    const raw = JSON.parse(localStorage.getItem(userStorageKey(uid)) || '{}');
    const b = blankData();
    return {
      ...b,
      ...raw,
      customPrices: raw.customPrices || {},
      duePayments: raw.duePayments || [],
      security: { ...b.security, ...(raw.security || {}) },
      backupConfig: { ...b.backupConfig, ...(raw.backupConfig || {}) }
    };
  } catch {
    return blankData();
  }
}

function save(skipRender = false) {
  if (!currentUserId) return;
  localStorage.setItem(userStorageKey(currentUserId), JSON.stringify(db));
  if (!skipRender) render();
}

function id() {
  return crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2);
}

function money(n) {
  return '৳' + Number(n || 0).toLocaleString('bn-BD', { maximumFractionDigits: 2 });
}

function dateNow() {
  return new Date().toISOString().slice(0, 10);
}

function timeNowHHMM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function fmtDate(d) {
  try {
    return new Date(d).toLocaleDateString('bn-BD');
  } catch {
    return d;
  }
}

function toast(t) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = t;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2400);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function log(text) {
  db.activity.push({ text, date: dateNow() });
}

function nav(view) {
  document.querySelectorAll('.view').forEach(x => x.classList.toggle('active', x.id === view));
  document.querySelectorAll('.nav-item').forEach(x => x.classList.toggle('active', x.dataset.view === view));
  window.scrollTo(0, 0);
}

document.querySelectorAll('[data-view]').forEach(b => {
  b.onclick = () => nav(b.dataset.view);
});

document.querySelectorAll('[data-go]').forEach(b => {
  b.onclick = () => nav(b.dataset.go);
});

document.getElementById('todayLabel').textContent = new Date().toLocaleDateString('bn-BD', {
  weekday: 'long',
  year: 'numeric',
  month: 'long',
  day: 'numeric'
});
document.getElementById('expenseDate').value = dateNow();

function getCurrentAccount() {
  return accounts.find(a => a.id === currentUserId) || null;
}

function showAuth(show) {
  document.getElementById('authScreen').style.display = show ? 'flex' : 'none';
}

document.getElementById('tabLogin').onclick = () => {
  tabLogin.classList.add('active');
  tabRegister.classList.remove('active');
  loginForm.style.display = 'block';
  registerForm.style.display = 'none';
  authHeading.textContent = 'অ্যাকাউন্টে লগইন করুন';
};

document.getElementById('tabRegister').onclick = () => {
  tabRegister.classList.add('active');
  tabLogin.classList.remove('active');
  registerForm.style.display = 'block';
  loginForm.style.display = 'none';
  authHeading.textContent = 'নতুন অ্যাকাউন্ট তৈরি করুন';
};

document.getElementById('doRegisterBtn').onclick = () => {
  const name = regName.value.trim();
  const email = regEmail.value.trim().toLowerCase();
  const phone = regPhone.value.trim();
  const pass = regPass.value;
  if (!name || !email || pass.length < 4) return toast('নাম, জিমেইল এবং অন্তত ৪ অক্ষরের পাসওয়ার্ড দিন');
  if (accounts.some(a => a.email === email)) return toast('এই জিমেইল দিয়ে আগে থেকেই অ্যাকাউন্ট আছে');
  const acc = { id: id(), name, email, phone, pass };
  accounts.push(acc);
  saveAccounts();
  currentUserId = acc.id;
  setSession(acc.id);
  db = blankData();
  db.backupConfig.gmail = email;
  save(true);
  showAuth(false);
  initSessionUI();
  toast('অ্যাকাউন্ট তৈরি ও লগইন সফল হয়েছে');
};

document.getElementById('doLoginBtn').onclick = () => {
  const ident = loginId.value.trim().toLowerCase();
  const pass = loginPass.value;
  const acc = accounts.find(a => (a.email === ident || (a.phone && a.phone === ident)) && a.pass === pass);
  if (!acc) return toast('জিমেইল/ফোন বা পাসওয়ার্ড সঠিক নয়');
  currentUserId = acc.id;
  setSession(acc.id);
  db = loadUserDb(acc.id);
  showAuth(false);
  initSessionUI();
  toast('স্বাগতম, ' + acc.name);
};

document.getElementById('switchAccountBtn').onclick = () => {
  currentUserId = '';
  setSession('');
  saleCart = [];
  orderDraft = [];
  showAuth(true);
};

function showPinLock(show) {
  const el = document.getElementById('pinLockScreen');
  if (!el) return;
  pinBuffer = '';
  updatePinDots();
  pinError.textContent = '';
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
  pinError.textContent = '';
  if (pinBuffer.length === 4) {
    if (pinBuffer === db.security.pinCode) {
      showPinLock(false);
      toast('পিন যাচাই সফল');
    } else {
      pinError.textContent = 'ভুল পিন! আবার চেষ্টা করুন';
      setTimeout(() => {
        pinBuffer = '';
        updatePinDots();
      }, 260);
    }
  }
}

document.querySelectorAll('.pin-key[data-pin]').forEach(btn => {
  btn.onclick = () => handlePinDigit(btn.dataset.pin);
});

document.getElementById('pinClearBtn').onclick = () => {
  pinBuffer = '';
  updatePinDots();
  pinError.textContent = '';
};

document.getElementById('pinBackBtn').onclick = () => {
  pinBuffer = pinBuffer.slice(0, -1);
  updatePinDots();
};

document.getElementById('lockNowBtn').onclick = () => {
  if (!db.security.pinEnabled || !db.security.pinCode) return toast('আগে সেটিংস থেকে পিন চালু করুন');
  showPinLock(true);
};

document.getElementById('lockAppNowSettingsBtn').onclick = () => {
  if (!db.security.pinEnabled || !db.security.pinCode) return toast('আগে ৪-সংখ্যার পিন সেভ করুন');
  showPinLock(true);
};

document.getElementById('savePinBtn').onclick = () => {
  const p1 = newPinInput.value.trim();
  const p2 = confirmPinInput.value.trim();
  const enabled = pinEnabledToggle.checked;
  if (enabled) {
    if (!/^\d{4}$/.test(p1)) return toast('ঠিক ৪ সংখ্যার পিন দিন (যেমন: 1234)');
    if (p1 !== p2) return toast('দুটি পিন এক হতে হবে');
    db.security.pinCode = p1;
    db.security.pinEnabled = true;
  } else {
    db.security.pinEnabled = false;
  }
  newPinInput.value = '';
  confirmPinInput.value = '';
  save();
  toast(db.security.pinEnabled ? 'সিকিউরিটি পিন লক চালু হয়েছে' : 'পিন লক বন্ধ করা হয়েছে');
};

function isWifiOrOnline() {
  if (!navigator.onLine) return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!conn) return true;
  if (db.backupConfig.wifiOnly) {
    return !conn.type || conn.type === 'wifi' || conn.type === 'ethernet' || conn.effectiveType === '4g' || conn.effectiveType === '3g';
  }
  return true;
}

function updateNetworkBadge() {
  const el = document.getElementById('netState');
  if (!el) return;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const typeLabel = conn && conn.type ? conn.type.toUpperCase() : (navigator.onLine ? 'ONLINE' : 'OFFLINE');
  el.textContent = navigator.onLine ? ('সংযুক্ত · ' + typeLabel) : 'অফলাইন';
}

function createBackupPayload(reason) {
  const acc = getCurrentAccount();
  return {
    app: 'Amar Hisheb',
    version: 4,
    reason,
    account: acc ? { name: acc.name, email: acc.email, phone: acc.phone } : null,
    targetGmail: db.backupConfig.gmail || acc?.email || '',
    exportedAt: new Date().toISOString(),
    data: db
  };
}

function triggerBackup(reason = 'ম্যানুয়াল', autoDownload = true) {
  const payload = createBackupPayload(reason);
  if (autoDownload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'amar-hisheb-backup-' + dateNow() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1200);
  }
  db.backupConfig.lastManualBackupAt = new Date().toLocaleString('bn-BD');
  save(true);
}

function checkScheduledAutoBackup() {
  updateNetworkBadge();
  const cfg = db.backupConfig;
  const banner = document.getElementById('autoBackupBanner');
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
    cfg.lastManualBackupAt = new Date().toLocaleString('bn-BD') + ' (অটো)';
    log('অটো-ব্যাকআপ সম্পন্ন (' + (cfg.gmail || 'নির্ধারিত জিমেইল') + ' @ ' + scheduledHHMM + ')');
    triggerBackup('নির্ধারিত সময় ও নেটওয়ার্ক অটো-ব্যাকআপ', true);
    if (banner) {
      banner.style.display = 'block';
      banner.textContent = `আজকের নির্ধারিত সময় (${scheduledHHMM}) অনুযায়ী নেটওয়ার্ক সংযোগে অটো-ব্যাকআপ তৈরি হয়েছে (${cfg.gmail || 'জিমেইল সেট করা নেই'})।`;
    }
    toast('নির্ধারিত সময়ে অটো-ব্যাকআপ সম্পন্ন হয়েছে');
  } else if (banner) {
    banner.style.display = 'block';
    banner.textContent = `অটো-ব্যাকআপ সময়: ${scheduledHHMM} · জিমেইল: ${cfg.gmail || 'সেট করা হয়নি'} · সর্বশেষ ব্যাকআপ: ${cfg.lastAutoBackupDate || 'এখনো হয়নি'}`;
  }
}

document.getElementById('saveBackupConfigBtn').onclick = () => {
  db.backupConfig.autoEnabled = autoBackupEnabled.checked;
  db.backupConfig.gmail = backupGmailInput.value.trim();
  db.backupConfig.time = backupTimeInput.value || '07:00';
  db.backupConfig.wifiOnly = wifiOnlyBackup.checked;
  save();
  checkScheduledAutoBackup();
  toast('ব্যাকআপ শিডিউল সংরক্ষিত হয়েছে');
};

document.getElementById('runBackupNowBtn').onclick = () => {
  triggerBackup('ম্যানুয়াল ব্যাকআপ', true);
  renderSettingsInputs();
  toast('ব্যাকআপ ফাইল ডাউনলোড হয়েছে');
};

document.getElementById('backupBtn').onclick = () => {
  triggerBackup('টপবার ব্যাকআপ', true);
  toast('ব্যাকআপ ডাউনলোড শুরু হয়েছে');
};

function cpKey(customerId, productId) {
  return `${customerId}__${productId}`;
}

function getCustomerProductPrice(customerId, productId) {
  if (!customerId || !productId) return null;
  const val = db.customPrices[cpKey(customerId, productId)];
  return typeof val === 'number' ? val : null;
}

function setCustomerProductPrice(customerId, productId, price) {
  if (!customerId || !productId || !(price > 0)) return;
  db.customPrices[cpKey(customerId, productId)] = Number(price);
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

function getCustomerDue(customer) {
  const saleDue = db.sales
    .filter(s => (s.customerId && s.customerId === customer.id) || (!s.customerId && s.customerName === customer.name))
    .reduce((sum, s) => sum + Math.max(0, Number(s.total || 0) - Number(s.paid || 0)), 0);
  const collected = (db.duePayments || [])
    .filter(d => d.customerId === customer.id)
    .reduce((sum, d) => sum + Number(d.amount || 0), 0);
  return Math.max(0, saleDue - collected);
}

function getTotalReceivable() {
  const rawSaleDue = db.sales.reduce((sum, s) => sum + Math.max(0, Number(s.total || 0) - Number(s.paid || 0)), 0);
  const totalCollected = (db.duePayments || []).reduce((sum, d) => sum + Number(d.amount || 0), 0);
  return Math.max(0, rawSaleDue - totalCollected);
}

function updateSalePriceAutofill() {
  const p = db.products.find(x => x.id === saleProduct.value);
  const cid = saleCustomer.value;
  const tier = saleTier.value;
  const hint = document.getElementById('rateHint');
  if (!p) {
    salePrice.value = '';
    hint.textContent = '';
    updateSaleTotalPreview();
    return;
  }
  const resolved = resolveEffectivePrice(p, cid, tier);
  salePrice.value = resolved.price;
  hint.textContent = resolved.source ? `(${resolved.source})` : '';
  updateSaleTotalPreview();
}

function getEffectiveSaleItems() {
  if (saleCart.length) return saleCart.map(x => ({ ...x }));
  const p = db.products.find(x => x.id === saleProduct.value);
  const qty = +saleQty.value || 0;
  const price = +salePrice.value;
  if (p && qty > 0 && Number.isFinite(price) && price >= 0) {
    return [{ productId: p.id, name: p.name, qty, price, cost: p.cost, unit: p.unit }];
  }
  return [];
}

function updateSaleTotalPreview() {
  const items = getEffectiveSaleItems();
  const total = items.reduce((a, x) => a + x.qty * x.price, 0);
  const preview = document.getElementById('saleTotalPreview');
  preview.textContent = total > 0 ? `· মোট বিল: ${money(total)}` : '';
  if (saleMode.value === 'নগদ বিক্রি' && total > 0 && (+salePaid.value === 0 || salePaid.dataset.auto === '1')) {
    salePaid.value = total;
    salePaid.dataset.auto = '1';
  }
}

function drawSaleCart() {
  const box = document.getElementById('saleCartBox');
  if (!saleCart.length) {
    box.className = 'draft empty';
    box.textContent = 'বিলে একাধিক পণ্য যোগ করতে উপরে পণ্য সিলেক্ট করে "বিলে পণ্য যোগ" চাপুন।';
    updateSaleTotalPreview();
    return;
  }
  box.className = 'draft';
  box.innerHTML = saleCart.map((x, idx) => `
    <div class="draft-row">
      <span><strong>${esc(x.name)}</strong> × ${x.qty} @ ${money(x.price)}</span>
      <span>${money(x.qty * x.price)} <button type="button" class="tiny-btn warn" onclick="removeSaleCartItem(${idx})">×</button></span>
    </div>
  `).join('');
  updateSaleTotalPreview();
}

window.removeSaleCartItem = (idx) => {
  saleCart.splice(idx, 1);
  drawSaleCart();
};

document.getElementById('addSaleCartItem').onclick = () => {
  const p = db.products.find(x => x.id === saleProduct.value);
  const qty = +saleQty.value;
  const price = +salePrice.value;
  if (!p || qty <= 0 || !Number.isFinite(price) || price < 0) return toast('পণ্য, পরিমাণ ও দাম দিন');
  const cid = saleCustomer.value;
  if (cid && document.getElementById('saveCustomRate').checked && price > 0) {
    setCustomerProductPrice(cid, p.id, price);
  }
  const existing = saleCart.find(x => x.productId === p.id && x.price === price);
  if (existing) existing.qty += qty;
  else saleCart.push({ productId: p.id, name: p.name, qty, price, cost: p.cost, unit: p.unit });
  saleQty.value = 1;
  drawSaleCart();
  save();
  toast('বিলে পণ্য যোগ হয়েছে');
};

function updateSaleModeUI() {
  const isOrder = saleMode.value === 'অর্ডার নেওয়া';
  document.getElementById('salePaidWrap').style.display = isOrder ? 'none' : 'block';
  document.getElementById('saleOrderNoteWrap').style.display = isOrder ? 'block' : 'none';
  document.getElementById('saveSale').textContent = isOrder ? 'অর্ডার সংরক্ষণ করুন' : 'বিক্রি সংরক্ষণ করুন';
}

function updateCustomerVisibility() {
  const hasSelected = Boolean(saleCustomer.value);
  document.getElementById('walkinCustomerWrap').style.display = hasSelected ? 'none' : 'block';
  document.getElementById('saveCustomRateWrap').style.display = hasSelected ? 'flex' : 'none';
  if (hasSelected) {
    const c = db.customers.find(x => x.id === saleCustomer.value);
    if (c && c.customerType === 'পাইকারি') saleTier.value = 'পাইকারি বিক্রি';
    else if (c && c.customerType === 'খুচরা') saleTier.value = 'খুচরা বিক্রি';
  }
  updateSalePriceAutofill();
}

document.getElementById('saleMode').onchange = updateSaleModeUI;
document.getElementById('saleTier').onchange = updateSalePriceAutofill;
document.getElementById('saleCustomer').onchange = updateCustomerVisibility;
document.getElementById('saleProduct').onchange = updateSalePriceAutofill;
document.getElementById('saleQty').oninput = updateSaleTotalPreview;
document.getElementById('salePrice').oninput = updateSaleTotalPreview;
document.getElementById('salePaid').oninput = () => {
  salePaid.dataset.auto = '0';
};

document.getElementById('saveSale').onclick = () => {
  const items = getEffectiveSaleItems();
  if (!items.length) return toast('অন্তত একটি পণ্য নির্বাচন বা বিলে যোগ করুন');
  const mode = saleMode.value;
  const tier = saleTier.value;
  const c = db.customers.find(x => x.id === saleCustomer.value);
  const walkinName = saleWalkinName.value.trim();
  const customerName = c ? c.name : (walkinName || 'সাধারণ ক্রেতা');

  if (c && document.getElementById('saveCustomRate').checked) {
    items.forEach(it => {
      if (it.price > 0) setCustomerProductPrice(c.id, it.productId, it.price);
    });
  }

  const total = items.reduce((a, x) => a + x.qty * x.price, 0);

  if (mode === 'অর্ডার নেওয়া') {
    if (!c && !walkinName) return toast('অর্ডার নিতে ক্রেতা বা দোকানের নাম দিন');
    db.orders.push({
      id: id(),
      customerId: c?.id || null,
      customerName,
      saleTier: tier,
      items,
      total,
      note: saleOrderNote.value.trim(),
      status: 'অপেক্ষমাণ',
      created: dateNow(),
      accepted: []
    });
    log(`${customerName} (${tier}) এর অর্ডার নেওয়া হয়েছে`);
    saleCart = [];
    saleOrderNote.value = '';
    saleWalkinName.value = '';
    document.getElementById('saveCustomRate').checked = false;
    drawSaleCart();
    save();
    toast('অর্ডার সংরক্ষিত হয়েছে');
    return;
  }

  for (const it of items) {
    const p = db.products.find(x => x.id === it.productId);
    if (!p || p.stock < it.qty) return toast(`${it.name} এর পর্যাপ্ত স্টক নেই`);
  }

  const paidInput = +salePaid.value;
  if (!Number.isFinite(paidInput) || paidInput < 0) return toast('প্রাপ্ত টাকার পরিমাণ সঠিক নয়');
  const clampedPaid = Math.min(paidInput, total);

  for (const it of items) {
    const p = db.products.find(x => x.id === it.productId);
    p.stock -= it.qty;
    const lineTotal = it.qty * it.price;
    const lineProfit = it.qty * (it.price - it.cost);
    const shareRatio = total > 0 ? (lineTotal / total) : 0;
    const linePaid = Number((clampedPaid * shareRatio).toFixed(2));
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
  }

  log(`${customerName} এর কাছে ${items.length}টি আইট

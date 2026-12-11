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

function loadAccounts(){
  try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]'); }
  catch { return []; }
}
function saveAccounts(){
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}
function loadSession(){
  return localStorage.getItem(SESSION_KEY) || '';
}
function setSession(uid){
  if(uid) localStorage.setItem(SESSION_KEY, uid);
  else localStorage.removeItem(SESSION_KEY);
}
function userStorageKey(uid){
  return 'amar-hisheb-user-data-' + uid;
}
function loadUserDb(uid){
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
function save(skipRender = false){
  if(!currentUserId) return;
  localStorage.setItem(userStorageKey(currentUserId), JSON.stringify(db));
  if(!skipRender) render();
}
function id(){return crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)}
function money(n){return '৳'+Number(n||0).toLocaleString('bn-BD',{maximumFractionDigits:2})}
function dateNow(){return new Date().toISOString().slice(0,10)}
function timeNowHHMM(){
  const d = new Date();
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}
function fmtDate(d){try{return new Date(d).toLocaleDateString('bn-BD')}catch{return d}}
function toast(t){
  const el=document.getElementById('toast');
  el.textContent=t;el.classList.add('show');
  setTimeout(()=>el.classList.remove('show'),2400);
}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function log(text){db.activity.push({text,date:dateNow()})}

function nav(view){
  document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===view));
  document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
  window.scrollTo(0,0);
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>nav(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>nav(b.dataset.go));
document.getElementById('todayLabel').textContent=new Date().toLocaleDateString('bn-BD',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
document.getElementById('expenseDate').value=dateNow();

/* -------- Account & Auth -------- */
function getCurrentAccount(){
  return accounts.find(a=>a.id===currentUserId) || null;
}
function showAuth(show){
  document.getElementById('authScreen').style.display = show ? 'flex' : 'none';
}
document.getElementById('tabLogin').onclick=()=>{
  tabLogin.classList.add('active'); tabRegister.classList.remove('active');
  loginForm.style.display='block'; registerForm.style.display='none';
  authHeading.textContent='অ্যাকাউন্টে লগইন করুন';
};
document.getElementById('tabRegister').onclick=()=>{
  tabRegister.classList.add('active'); tabLogin.classList.remove('active');
  registerForm.style.display='block'; loginForm.style.display='none';
  authHeading.textContent='নতুন অ্যাকাউন্ট তৈরি করুন';
};
document.getElementById('doRegisterBtn').onclick=()=>{
  const name = regName.value.trim();
  const email = regEmail.value.trim().toLowerCase();
  const phone = regPhone.value.trim();
  const pass = regPass.value;
  if(!name || !email || pass.length < 4) return toast('নাম, জিমেইল এবং অন্তত ৪ অক্ষরের পাসওয়ার্ড দিন');
  if(accounts.some(a=>a.email===email)) return toast('এই জিমেইল দিয়ে আগে থেকেই অ্যাকাউন্ট আছে');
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
document.getElementById('doLoginBtn').onclick=()=>{
  const ident = loginId.value.trim().toLowerCase();
  const pass = loginPass.value;
  const acc = accounts.find(a=> (a.email===ident || (a.phone && a.phone===ident)) && a.pass===pass);
  if(!acc) return toast('জিমেইল/ফোন বা পাসওয়ার্ড সঠিক নয়');
  currentUserId = acc.id;
  setSession(acc.id);
  db = loadUserDb(acc.id);
  showAuth(false);
  initSessionUI();
  toast('স্বাগতম, ' + acc.name);
};
document.getElementById('switchAccountBtn').onclick=()=>{
  currentUserId = '';
  setSession('');
  saleCart = [];
  orderDraft = [];
  showAuth(true);
};

/* -------- bKash-style PIN Lock -------- */
function showPinLock(show){
  const el = document.getElementById('pinLockScreen');
  if(!el) return;
  pinBuffer = '';
  updatePinDots();
  pinError.textContent = '';
  el.style.display = show ? 'flex' : 'none';
}
function updatePinDots(){
  const dots = document.querySelectorAll('#pinDots span');
  dots.forEach((d, idx)=> d.classList.toggle('filled', idx < pinBuffer.length));
}
function handlePinDigit(d){
  if(pinBuffer.length >= 4) return;
  pinBuffer += d;
  updatePinDots();
  pinError.textContent = '';
  if(pinBuffer.length === 4){
    if(pinBuffer === db.security.pinCode){
      showPinLock(false);
      toast('পিন যাচাই সফল');
    } else {
      pinError.textContent = 'ভুল পিন! আবার চেষ্টা করুন';
      setTimeout(()=>{ pinBuffer=''; updatePinDots(); }, 260);
    }
  }
}
document.querySelectorAll('.pin-key[data-pin]').forEach(btn=>{
  btn.onclick = ()=> handlePinDigit(btn.dataset.pin);
});
document.getElementById('pinClearBtn').onclick = ()=>{ pinBuffer=''; updatePinDots(); pinError.textContent=''; };
document.getElementById('pinBackBtn').onclick = ()=>{ pinBuffer=pinBuffer.slice(0,-1); updatePinDots(); };
document.getElementById('lockNowBtn').onclick = ()=>{
  if(!db.security.pinEnabled || !db.security.pinCode) return toast('আগে সেটিংস থেকে পিন চালু করুন');
  showPinLock(true);
};
document.getElementById('lockAppNowSettingsBtn').onclick = ()=>{
  if(!db.security.pinEnabled || !db.security.pinCode) return toast('আগে ৪-সংখ্যার পিন সেভ করুন');
  showPinLock(true);
};
document.getElementById('savePinBtn').onclick = ()=>{
  const p1 = newPinInput.value.trim();
  const p2 = confirmPinInput.value.trim();
  const enabled = pinEnabledToggle.checked;
  if(enabled){
    if(!/^\d{4}$/.test(p1)) return toast('ঠিক ৪ সংখ্যার পিন দিন (যেমন: 1234)');
    if(p1 !== p2) return toast('দুটি পিন এক হতে হবে');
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

/* -------- Gmail & Wi-Fi Scheduled Auto-Backup -------- */
function isWifiOrOnline(){
  if(!navigator.onLine) return false;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if(!conn) return true;
  if(db.backupConfig.wifiOnly){
    return !conn.type || conn.type === 'wifi' || conn.type === 'ethernet' || conn.effectiveType === '4g' || conn.effectiveType === '3g';
  }
  return true;
}
function updateNetworkBadge(){
  const el = document.getElementById('netState');
  if(!el) return;
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const typeLabel = conn && conn.type ? conn.type.toUpperCase() : (navigator.onLine ? 'ONLINE' : 'OFFLINE');
  el.textContent = navigator.onLine ? ('সংযুক্ত · ' + typeLabel) : 'অফলাইন';
}
function createBackupPayload(reason){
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
function triggerBackup(reason = 'ম্যানুয়াল', autoDownload = true){
  const payload = createBackupPayload(reason);
  if(autoDownload){
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'amar-hisheb-backup-' + dateNow() + '.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href), 1200);
  }
  db.backupConfig.lastManualBackupAt = new Date().toLocaleString('bn-BD');
  save(true);
}
function checkScheduledAutoBackup(){
  updateNetworkBadge();
  const cfg = db.backupConfig;
  const banner = document.getElementById('autoBackupBanner');
  if(!cfg || !cfg.autoEnabled){
    if(banner) banner.style.display = 'none';
    return;
  }
  const today = dateNow();
  const nowHHMM = timeNowHHMM();
  const scheduledHHMM = cfg.time || '07:00';
  const netReady = isWifiOrOnline();

  if(cfg.lastAutoBackupDate !== today && nowHHMM >= scheduledHHMM && netReady){
    cfg.lastAutoBackupDate = today;
    cfg.lastManualBackupAt = new Date().toLocaleString('bn-BD') + ' (অটো)';
    log('অটো-ব্যাকআপ সম্পন্ন (' + (cfg.gmail || 'নির্ধারিত জিমেইল') + ' @ ' + scheduledHHMM + ')');
    triggerBackup('নির্ধারিত সময় ও নেটওয়ার্ক অটো-ব্যাকআপ', true);
    if(banner){
      banner.style.display = 'block';
      banner.textContent = `✅ আজকের নির্ধারিত সময় (${scheduledHHMM}) অনুযায়ী নেটওয়ার্ক সংযোগে অটো-ব্যাকআপ তৈরি হয়েছে (${cfg.gmail || 'জিমেইল সেট করা নেই'})।`;
    }
    toast('নির্ধারিত সময়ে অটো-ব্যাকআপ সম্পন্ন হয়েছে');
  } else if(banner){
    banner.style.display = 'block';
    banner.textContent = `⏰ অটো-ব্যাকআপ সময়: ${scheduledHHMM} · জিমেইল: ${cfg.gmail || 'সেট করা হয়নি'} · সর্বশেষ ব্যাকআপ: ${cfg.lastAutoBackupDate || 'এখনো হয়নি'}`;
  }
}
document.getElementById('saveBackupConfigBtn').onclick=()=>{
  db.backupConfig.autoEnabled = autoBackupEnabled.checked;
  db.backupConfig.gmail = backupGmailInput.value.trim();
  db.backupConfig.time = backupTimeInput.value || '07:00';
  db.backupConfig.wifiOnly = wifiOnlyBackup.checked;
  save();
  checkScheduledAutoBackup();
  toast('ব্যাকআপ শিডিউল সংরক্ষিত হয়েছে');
};
document.getElementById('runBackupNowBtn').onclick=()=>{
  triggerBackup('ম্যানুয়াল ব্যাকআপ', true);
  renderSettingsInputs();
  toast('ব্যাকআপ ফাইল ডাউনলোড হয়েছে');
};
document.getElementById('backupBtn').onclick=()=>{
  triggerBackup('টপবার ব্যাকআপ', true);
  toast('ব্যাকআপ ডাউনলোড শুরু হয়েছে');
};

/* -------- Pricing & Custom Rates -------- */
function cpKey(customerId, productId){return `${customerId}__${productId}`}
function getCustomerProductPrice(customerId, productId){
  if(!customerId || !productId) return null;
  const val = db.customPrices[cpKey(customerId, productId)];
  return typeof val === 'number' ? val : null;
}
function setCustomerProductPrice(customerId, productId, price){
  if(!customerId || !productId || !(price > 0)) return;
  db.customPrices[cpKey(customerId, productId)] = Number(price);
}
function removeCustomerProductPrice(customerId, productId){
  delete db.customPrices[cpKey(customerId, productId)];
}
function resolveEffectivePrice(product, customerId, tier){
  if(!product) return {price:'', source:''};
  const custom = getCustomerProductPrice(customerId, product.id);
  if(custom !== null) return {price: custom, source: 'কাস্টম রেট'};
  if(tier === 'পাইকারি বিক্রি' && Number(product.wholesalePrice) > 0) return {price: Number(product.wholesalePrice), source: 'পাইকারি রেট'};
  return {price: Number(product.price), source: 'খুচরা রেট'};
}

/* -------- Customer Due / Baki Calculation -------- */
function getCustomerDue(customer){
  const saleDue = db.sales
    .filter(s => (s.customerId && s.customerId === customer.id) || (!s.customerId && s.customerName === customer.name))
    .reduce((sum, s) => sum + Math.max(0, Number(s.total||0) - Number(s.paid||0)), 0);
  const collected = (db.duePayments || [])
    .filter(d => d.customerId === customer.id)
    .reduce((sum, d) => sum + Number(d.amount||0), 0);
  return Math.max(0, saleDue - collected);
}
function getTotalReceivable(){
  const rawSaleDue = db.sales.reduce((sum, s) => sum + Math.max(0, Number(s.total||0) - Number(s.paid||0)), 0);
  const totalCollected = (db.duePayments || []).reduce((sum, d) => sum + Number(d.amount||0), 0);
  return Math.max(0, rawSaleDue - totalCollected);
}

/* -------- Sale Cart & Autofill -------- */
function updateSalePriceAutofill(){
  const p = db.products.find(x=>x.id===saleProduct.value);
  const cid = saleCustomer.value;
  const tier = saleTier.value;
  const hint = document.getElementById('rateHint');
  if(!p){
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
function getEffectiveSaleItems(){
  if(saleCart.length) return saleCart.map(x=>({...x}));
  const p = db.products.find(x=>x.id===saleProduct.value);
  const qty = +saleQty.value || 0;
  const price = +salePrice.value;
  if(p && qty > 0 && Number.isFinite(price) && price >= 0){
    return [{productId:p.id, name:p.name, qty, price, cost:p.cost, unit:p.unit}];
  }
  return [];
}
function updateSaleTotalPreview(){
  const items = getEffectiveSaleItems();
  const total = items.reduce((a,x)=>a + x.qty*x.price, 0);
  const preview = document.getElementById('saleTotalPreview');
  preview.textContent = total > 0 ? `· মোট বিল: ${money(total)}` : '';
  if(saleMode.value === 'নগদ বিক্রি' && total > 0 && (+salePaid.value === 0 || salePaid.dataset.auto === '1')){
    salePaid.value = total;
    salePaid.dataset.auto = '1';
  }
}
function drawSaleCart(){
  const box = document.getElementById('saleCartBox');
  if(!saleCart.length){
    box.className = 'draft empty';
    box.textContent = 'বিলে একাধিক পণ্য যোগ করতে উপরে পণ্য সিলেক্ট করে "বিলে পণ্য যোগ" চাপুন।';
    updateSaleTotalPreview();
    return;
  }
  box.className = 'draft';
  box.innerHTML = saleCart.map((x, idx)=>`
    <div class="draft-row">
      <span><strong>${esc(x.name)}</strong> × ${x.qty} @ ${money(x.price)}</span>
      <span>${money(x.qty*x.price)} <button type="button" class="tiny-btn warn" onclick="removeSaleCartItem(${idx})">×</button></span>
    </div>
  `).join('');
  updateSaleTotalPreview();
}
window.removeSaleCartItem = (idx)=>{ saleCart.splice(idx,1); drawSaleCart(); };

document.getElementById('addSaleCartItem').onclick=()=>{
  const p = db.products.find(x=>x.id===saleProduct.value);
  const qty = +saleQty.value;
  const price = +salePrice.value;
  if(!p || qty <= 0 || !Number.isFinite(price) || price < 0) return toast('পণ্য, পরিমাণ ও দাম দিন');
  const cid = saleCustomer.value;
  if(cid && document.getElementById('saveCustomRate').checked && price > 0){
    setCustomerProductPrice(cid, p.id, price);
  }
  const existing = saleCart.find(x=>x.productId===p.id && x.price===price);
  if(existing) existing.qty += qty;
  else saleCart.push({productId:p.id, name:p.name, qty, price, cost:p.cost, unit:p.unit});
  saleQty.value = 1;
  drawSaleCart();
  save();
  toast('বিলে পণ্য যোগ হয়েছে');
};

function updateSaleModeUI(){
  const isOrder = saleMode.value === 'অর্ডার নেওয়া';
  document.getElementById('salePaidWrap').style.display = isOrder ? 'none' : 'block';
  document.getElementById('saleOrderNoteWrap').style.display = isOrder ? 'block' : 'none';
  document.getElementById('saveSale').textContent = isOrder ? 'অর্ডার সংরক্ষণ করুন' : 'বিক্রি সংরক্ষণ করুন';
}
function updateCustomerVisibility(){
  const hasSelected = Boolean(saleCustomer.value);
  document.getElementById('walkinCustomerWrap').style.display = hasSelected ? 'none' : 'block';
  document.getElementById('saveCustomRateWrap').style.display = hasSelected ? 'flex' : 'none';
  if(hasSelected){
    const c = db.customers.find(x=>x.id===saleCustomer.value);
    if(c && c.customerType === 'পাইকারি') saleTier.value = 'পাইকারি বিক্রি';
    else if(c && c.customerType === 'খুচরা') saleTier.value = 'খুচরা বিক্রি';
  }
  updateSalePriceAutofill();
}

document.getElementById('saleMode').onchange=updateSaleModeUI;
document.getElementById('saleTier').onchange=updateSalePriceAutofill;
document.getElementById('saleCustomer').onchange=updateCustomerVisibility;
document.getElementById('saleProduct').onchange=updateSalePriceAutofill;
document.getElementById('saleQty').oninput=updateSaleTotalPreview;
document.getElementById('salePrice').oninput=updateSaleTotalPreview;
document.getElementById('salePaid').oninput=()=>{salePaid.dataset.auto='0'};

document.getElementById('saveSale').onclick=()=>{
  const items = getEffectiveSaleItems();
  if(!items.length) return toast('অন্তত একটি পণ্য নির্বাচন বা বিলে যোগ করুন');
  const mode = saleMode.value;
  const tier = saleTier.value;
  const c = db.customers.find(x=>x.id===saleCustomer.value);
  const walkinName = saleWalkinName.value.trim();
  const customerName = c ? c.name : (walkinName || 'সাধারণ ক্রেতা');

  if(c && document.getElementById('saveCustomRate').checked){
    items.forEach(it=>{ if(it.price > 0) setCustomerProductPrice(c.id, it.productId, it.price); });
  }

  const total = items.reduce((a,x)=>a + x.qty*x.price, 0);

  if(mode === 'অর্ডার নেওয়া'){
    if(!c && !walkinName) return toast('অর্ডার নিতে ক্রেতা বা দোকানের নাম দিন');
    db.orders.push({
      id: id(), customerId: c?.id || null, customerName, saleTier: tier,
      items, total, note: saleOrderNote.value.trim(), status: 'অপেক্ষমাণ', created: dateNow(), accepted: []
    });
    log(`${customerName} (${tier}) এর অর্ডার নেওয়া হয়েছে`);
    saleCart = []; saleOrderNote.value = ''; saleWalkinName.value = '';
    document.getElementById('saveCustomRate').checked = false;
    drawSaleCart(); save(); toast('অর্ডার সংরক্ষিত হয়েছে');
    return;
  }

  // Stock check for all items first
  for(const it of items){
    const p = db.products.find(x=>x.id===it.productId);
    if(!p || p.stock < it.qty) return toast(`${it.name} এর পর্যাপ্ত স্টক নেই`);
  }

  const paidInput = +salePaid.value;
  if(!Number.isFinite(paidInput) || paidInput < 0) return toast('প্রাপ্ত টাকার পরিমাণ সঠিক নয়');
  const clampedPaid = Math.min(paidInput, total);

  for(const it of items){
    const p = db.products.find(x=>x.id===it.productId);
    p.stock -= it.qty;
    const lineTotal = it.qty * it.price;
    const lineProfit = it.qty * (it.price - it.cost);
    const shareRatio = total > 0 ? (lineTotal / total) : 0;
    const linePaid = Number((clampedPaid * shareRatio).toFixed(2));
    db.sales.push({
      id: id(), productId: it.productId, productName: it.name, unit: it.unit,
      qty: it.qty, price: it.price, total: lineTotal, paid: linePaid, profit: lineProfit,
      saleMode: mode, saleTier: tier, customerId: c?.id || null, customerName, date: dateNow()
    });
  }

  log(`${customerName} এর কাছে ${items.length}টি আইটেম (${money(total)}) বিক্রি`);
  saleCart = []; saleQty.value = 1; salePaid.value = 0; salePaid.dataset.auto = '1';
  saleWalkinName.value = ''; document.getElementById('saveCustomRate').checked = false;
  drawSaleCart(); save(); toast('বিক্রি সংরক্ষিত হয়েছে');
};

/* -------- Render & Filters -------- */
function renderSettingsInputs(){
  const acc = getCurrentAccount();
  currentAccountInfo.textContent = acc ? `লগইনকৃত অ্যাকাউন্ট: ${acc.name} (${acc.email})` : 'অ্যাকাউন্ট পাওয়া যায়নি';
  pinEnabledToggle.checked = Boolean(db.security.pinEnabled);
  autoBackupEnabled.checked = Boolean(db.backupConfig.autoEnabled);
  backupGmailInput.value = db.backupConfig.gmail || acc?.email || '';
  backupTimeInput.value = db.backupConfig.time || '07:00';
  wifiOnlyBackup.checked = db.backupConfig.wifiOnly !== false;
  backupStatusText.textContent = `সর্বশেষ অটো-ব্যাকআপ তারিখ: ${db.backupConfig.lastAutoBackupDate || 'হয়নি'} · সর্বশেষ ব্যাকআপ: ${db.backupConfig.lastManualBackupAt || 'হয়নি'}`;
}

function render(){
  const acc = getCurrentAccount();
  document.getElementById('accountBadge').textContent = acc ? `${acc.name} · ব্যবসা হিসেব` : 'ব্যবসা পরিচালনা';
  updateNetworkBadge();

  const today = dateNow();
  const todaySales = db.sales.filter(s=>s.date===today);
  const totalToday = todaySales.reduce((a,s)=>a+s.total, 0);
  const profitToday = todaySales.reduce((a,s)=>a+s.profit, 0);
  const due = getTotalReceivable();

  document.getElementById('todaySales').textContent = money(totalToday);
  document.getElementById('todayProfit').textContent = money(profitToday);
  document.getElementById('receivable').textContent = money(due);
  document.getElementById('pendingOrders').textContent = db.orders.filter(o=>o.status==='অপেক্ষমাণ').length.toLocaleString('bn-BD');

  const qProd = (document.getElementById('productSearch')?.value || '').trim().toLowerCase();
  const onlyLow = Boolean(document.getElementById('lowStockOnly')?.checked);
  const filteredProds = db.products.filter(p=>{
    const limit = Number(p.lowLimit ?? 5);
    const isLow = Number(p.stock) <= limit;
    if(onlyLow && !isLow) return false;
    if(!qProd) return true;
    return (p.name||'').toLowerCase().includes(qProd) || (p.sku||'').toLowerCase().includes(qProd);
  });

  document.getElementById('productCount').textContent = filteredProds.length.toLocaleString('bn-BD') + 'টি';
  document.getElementById('productList').innerHTML = filteredProds.length ? filteredProds.map(p=>{
    const ws = Number(p.wholesalePrice)>0 ? ` · পাইকারি ${money(p.wholesalePrice)}` : '';
    const limit = Number(p.lowLimit ?? 5);
    const isLow = Number(p.stock) <= limit;
    const lowBadge = isLow ? ` <span class="tag bad">কম স্টক (সীমা ${limit})</span>` : '';
    return `<div class="item ${isLow?'low-stock':''}"><div class="item-top"><div><strong>${esc(p.name)}</strong>${lowBadge}<small>${esc(p.sku||'কোড নেই')} · ক্রয় ${money(p.cost)} · খুচরা ${money(p.price)}${ws}</small></div><span class="amount">স্টক ${p.stock} ${esc(p.unit||'')}</span></div><div class="action-row"><button class="tiny-btn" onclick="editStock('${p.id}')">স্টক সমন্বয়</button><button class="tiny-btn" onclick="editProductPrices('${p.id}')">দাম পরিবর্তন</button><button class="tiny-btn warn" onclick="deleteProduct('${p.id}')">মুছুন</button></div></div>`;
  }).join('') : '<div class="empty">কোনো পণ্য পাওয়া যায়নি।</div>';

  fillSelect('saleProduct', db.products, 'পণ্য নির্বাচন করুন');
  fillSelect('orderProduct', db.products, 'পণ্য নির্বাচন করুন');
  fillSelect('cpProduct', db.products, 'পণ্য নির্বাচন করুন');
  fillSelect('saleCustomer', db.customers, 'সাধারণ / নতুন ক্রেতা (নাম লিখুন)');
  fillSelect('orderCustomer', db.customers, '＋ নতুন ক্রেতা / দোকানদার');

  const qCust = (document.getElementById('customerSearch')?.value || '').trim().toLowerCase();
  const dueOnly = Boolean(document.getElementById('dueOnlyFilter')?.checked);
  const filteredCusts = db.customers.filter(c=>{
    const d = getCustomerDue(c);
    if(dueOnly && d <= 0) return false;
    if(!qCust) return true;
    return (c.name||'').toLowerCase().includes(qCust) || (c.phone||'').toLowerCase().includes(qCust) || (c.address||'').toLowerCase().includes(qCust);
  });
  document.getElementById('customerList').innerHTML = filteredCusts.length ? filteredCusts.map(customerCard).join('') : '<div class="empty">কোনো ক্রেতা বা দোকানদার পাওয়া যায়নি।</div>';

  const qSale = (document.getElementById('salesSearch')?.value || '').trim().toLowerCase();
  const filteredSales = db.sales.slice().reverse().filter(s=>{
    if(!qSale) return true;
    return (s.productName||'').toLowerCase().includes(qSale) || (s.customerName||'').toLowerCase().includes(qSale);
  });
  document.getElementById('salesList').innerHTML = filteredSales.length ? filteredSales.map(s=>{
    const modeTag = s.saleMode ? `<span class="tag">${esc(s.saleMode)}</span> ` : '';
    const tierTag = s.saleTier ? `<span class="tag mid">${esc(s.saleTier)}</span>` : '';
    return `<div class="item"><div class="item-top"><div><strong>${esc(s.productName)}</strong> ${modeTag}${tierTag}<small>${fmtDate(s.date)} · ক্রেতা: ${esc(s.customerName||'সাধারণ বিক্রি')} · ${s.qty} ${esc(s.unit||'')} @ ${money(s.price)}</small></div><span class="amount">${money(s.total)}</span></div><small>পেয়েছ ${money(s.paid)} · লাভ ${money(s.profit)}</small></div>`;
  }).join('') : '<div class="empty">এখনো বিক্রি নেই।</div>';

  const qOrd = (document.getElementById('orderSearch')?.value || '').trim().toLowerCase();
  const filteredOrders = db.orders.slice().reverse().filter(o=>{
    if(!qOrd) return true;
    const itemMatch = (o.items||[]).some(i=>(i.name||'').toLowerCase().includes(qOrd));
    return (o.customerName||'').toLowerCase().includes(qOrd) || itemMatch;
  });
  document.getElementById('orderList').innerHTML = filteredOrders.length ? filteredOrders.map(orderCard).join('') : '<div class="empty">এখনো অর্ডার নেই।</div>';

  document.getElementById('expenseList').innerHTML = db.expenses.length ? db.expenses.slice().reverse().map(e=>`<div class="item"><div class="item-top"><div><strong>${esc(e.category)} <span class="tag ${e.type==='ব্যক্তিগত খরচ'?'mid':''}">${esc(e.type)}</span></strong><small>${fmtDate(e.date)} · ${esc(e.note||'')}</small></div><span class="amount">${money(e.amount)}</span></div></div>`).join('') : '<div class="empty">এখনো খরচ নেই।</div>';

  document.getElementById('recentList').innerHTML = db.activity.length ? db.activity.slice(-6).reverse().map(a=>`<div class="draft-row"><span>${esc(a.text)}</span><small>${fmtDate(a.date)}</small></div>`).join('') : 'এখনো কোনো কার্যক্রম নেই।';

  document.getElementById('allSales').textContent = money(db.sales.reduce((a,s)=>a+s.total, 0));
  const gross = db.sales.reduce((a,s)=>a+s.profit, 0);
  const exp = db.expenses.filter(e=>e.type==='ব্যবসার খরচ').reduce((a,e)=>a+e.amount, 0);
  document.getElementById('allGross').textContent = money(gross);
  document.getElementById('businessExpense').textContent = money(exp);
  document.getElementById('netProfit').textContent = money(gross - exp);

  drawOrderDraft();
  renderSettingsInputs();
}

function fillSelect(selId, arr, placeholder){
  const el = document.getElementById(selId);
  if(!el) return;
  const old = el.value;
  el.innerHTML = `<option value="">${placeholder}</option>` + arr.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
  if(arr.some(x=>x.id===old)) el.value = old;
}

['productSearch','lowStockOnly','customerSearch','dueOnlyFilter','salesSearch','orderSearch'].forEach(idName=>{
  const el = document.getElementById(idName);
  if(el){ el.oninput = render; el.onchange = render; }
});

/* -------- Products -------- */
document.getElementById('saveProduct').onclick=()=>{
  const name = pName.value.trim();
  const cost = +pCost.value, price = +pPrice.value, wholesalePrice = pWholesalePrice.value===''?0:+pWholesalePrice.value;
  const stock = +pStock.value, lowLimit = pLowLimit.value===''?5:+pLowLimit.value;
  if(!name || pCost.value==='' || pPrice.value==='' || pStock.value==='') return toast('সব প্রয়োজনীয় তথ্য দিন');
  if(cost<0 || price<0 || wholesalePrice<0 || stock<0 || lowLimit<0) return toast('ঋণাত্মক মান দেওয়া যাবে না');
  db.products.push({id:id(), name, sku:pSku.value.trim(), cost, price, wholesalePrice, stock, lowLimit, unit:pUnit.value.trim()});
  log('নতুন পণ্য: ' + name);
  ['pName','pSku','pCost','pPrice','pWholesalePrice','pStock','pUnit'].forEach(x=>document.getElementById(x).value='');
  pLowLimit.value = 5;
  save(); toast('পণ্য যোগ হয়েছে');
};
window.editStock=(pid)=>{
  const p = db.products.find(x=>x.id===pid);
  if(!p) return;
  const n = prompt(p.name + ' এর বর্তমান স্টক: ' + p.stock + '\nনতুন স্টক লিখুন', p.stock);
  if(n===null || n.trim()==='' || !Number.isFinite(+n) || +n<0) return;
  p.stock = +n; log(p.name + ' স্টক সমন্বয়'); save();
};
window.editProductPrices=(pid)=>{
  const p = db.products.find(x=>x.id===pid); if(!p) return;
  const r = prompt(p.name + ' এর খুচরা বিক্রয়মূল্য (বর্তমান: ' + p.price + ')', p.price);
  if(r===null || r.trim()==='' || !Number.isFinite(+r) || +r<0) return;
  const w = prompt(p.name + ' এর পাইকারি বিক্রয়মূল্য (বর্তমান: ' + (p.wholesalePrice||0) + ')', p.wholesalePrice||0);
  if(w===null || w.trim()==='' || !Number.isFinite(+w) || +w<0) return;
  p.price = +r; p.wholesalePrice = +w;
  log(p.name + ' এর দাম আপডেট'); save(); toast('পণ্যের দাম আপডেট হয়েছে');
};
window.deleteProduct=(pid)=>{
  if(!confirm('পণ্যটি মুছে ফেলবেন?')) return;
  db.products = db.products.filter(x=>x.id!==pid); save();
};

/* -------- Customers & Due Collection -------- */
document.getElementById('saveCustomer').onclick=()=>{
  const name = cName.value.trim();
  if(!name) return toast('দোকান / ক্রেতার নাম লিখুন');
  db.customers.push({
    id:id(), name, phone:cPhone.value.trim(), customerType:cType.value,
    address:cAddress.value.trim(), reports:[], orders:[], level:'নতুন', created:dateNow()
  });
  log('ক্রেতা/দোকানদার যোগ: ' + name);
  ['cName','cPhone','cAddress'].forEach(x=>document.getElementById(x).value='');
  save(); toast('ক্রেতা / দোকানদার যোগ হয়েছে');
};

function calcLevel(c){
  const open = (c.reports||[]).filter(r=>r.status!=='সমাধান হয়েছে' && r.type!=='ভালো পেমেন্ট ইতিহাস');
  const bad = open.filter(r=>r.type==='সময়মতো টাকা দেয়নি' || r.type==='ভুল তথ্য দিয়েছে').length;
  const good = (c.reports||[]).filter(r=>r.type==='ভালো পেমেন্ট ইতিহাস').length;
  return bad>=2 ? 'সতর্কতা' : bad===1 ? 'পর্যবেক্ষণ' : good>0 ? 'ভালো' : 'নতুন';
}
function countCustomPricesForCustomer(cid){
  return Object.keys(db.customPrices).filter(k=>k.startsWith(cid+'__')).length;
}
function customerCard(c){
  const orders = db.orders.filter(o=>o.customerId===c.id);
  const reports = c.reports || [];
  const level = calcLevel(c);
  const cpCount = countCustomPricesForCustomer(c.id);
  const due = getCustomerDue(c);
  const typeBadge = c.customerType ? `<span class="tag mid">${esc(c.customerType)}</span>` : '';
  const dueBadge = due > 0 ? `<span class="due-amount">বাকি ${money(due)}</span>` : `<span class="amount">বাকি নেই</span>`;
  const dueBtn = due > 0 ? `<button class="tiny-btn gold" onclick="openDueModal('${c.id}')">বাকি জমা</button>` : '';
  return `<div class="item"><div class="item-top"><div><strong>${esc(c.name)}</strong> ${typeBadge}<small>${esc(c.phone||'ফোন নেই')} · ${esc(c.address||'ঠিকানা নেই')}</small></div>${dueBadge}</div><small>স্তর: ${level} · অর্ডার ${orders.length.toLocaleString('bn-BD')}টি · কাস্টম রেট ${cpCount.toLocaleString('bn-BD')}টি · রিপোর্ট ${reports.length.toLocaleString('bn-BD')}টি</small><div class="action-row">${dueBtn}<button class="tiny-btn good" onclick="openCustomPrice('${c.id}')">কাস্টম দাম</button><button class="tiny-btn" onclick="customerHistory('${c.id}')">ইতিহাস</button><button class="tiny-btn warn" onclick="addReport('${c.id}')">রিপোর্ট যোগ</button></div></div>`;
}

window.openDueModal=(cid)=>{
  const c = db.customers.find(x=>x.id===cid); if(!c) return;
  dueCustomer = cid;
  const due = getCustomerDue(c);
  dueDialogTitle.textContent = c.name + ' — বাকি জমা';
  dueSummaryText.textContent = `বর্তমান মোট বাকি: ${money(due)}`;
  dueCollectAmount.value = due;
  dueCollectNote.value = '';
  dueDialog.showModal();
};
document.getElementById('confirmDueBtn').onclick=()=>{
  const c = db.customers.find(x=>x.id===dueCustomer); if(!c) return;
  const due = getCustomerDue(c);
  const amt = +dueCollectAmount.value;
  if(!Number.isFinite(amt) || amt <= 0) return toast('সঠিক জমার পরিমাণ দিন');
  if(amt > due + 0.01) return toast('বাকি টাকার চেয়ে বেশি জমা দেওয়া যাবে না');
  db.duePayments.push({id:id(), customerId:c.id, customerName:c.name, amount:amt, note:dueCollectNote.value.trim(), date:dateNow()});
  log(`${c.name} এর ${money(amt)} বাকি জমা নেওয়া হয়েছে`);
  dueDialog.close(); save(); toast('বাকি জমা সংরক্ষিত হয়েছে');
};

window.openCustomPrice=(cid)=>{
  priceCustomer = cid;
  const c = db.customers.find(x=>x.id===cid); if(!c) return;
  priceDialogTitle.textContent = c.name + ' — কাস্টম দাম';
  cpProduct.value = ''; cpPrice.value = '';
  renderCustomPriceList(); priceDialog.showModal();
};
function renderCustomPriceList(){
  const listEl = document.getElementById('customPriceList');
  if(!priceCustomer){ listEl.innerHTML=''; return; }
  const entries = Object.entries(db.customPrices).filter(([k])=>k.startsWith(priceCustomer+'__'));
  if(!entries.length){ listEl.innerHTML='<div class="empty">এই ক্রেতার জন্য এখনো কোনো কাস্টম দাম সেভ করা হয়নি।</div>'; return; }
  listEl.innerHTML = entries.map(([k,val])=>{
    const pid = k.split('__')[1];
    const p = db.products.find(x=>x.id===pid);
    return `<div class="draft-row"><span><strong>${esc(p?p.name:'মুছে ফেলা পণ্য')}</strong> — ${money(val)}</span><button type="button" class="tiny-btn warn" onclick="deleteCustomRate('${priceCustomer}','${pid}')">মুছুন</button></div>`;
  }).join('');
}
window.deleteCustomRate=(cid,pid)=>{ removeCustomerProductPrice(cid,pid); save(); renderCustomPriceList(); toast('কাস্টম দাম মুছে ফেলা হয়েছে'); };
document.getElementById('cpProduct').onchange=()=>{
  if(!priceCustomer) return;
  const existing = getCustomerProductPrice(priceCustomer, cpProduct.value);
  const p = db.products.find(x=>x.id===cpProduct.value);
  cpPrice.value = existing !== null ? existing : (p ? p.price : '');
};
document.getElementById('saveCustomPriceBtn').onclick=()=>{
  if(!priceCustomer) return;
  const pid = cpProduct.value, price = +cpPrice.value;
  if(!pid || !(price>0)) return toast('পণ্য এবং সঠিক দাম দিন');
  setCustomerProductPrice(priceCustomer, pid, price);
  save(); renderCustomPriceList(); cpPrice.value=''; toast('কাস্টম দাম সংরক্ষিত হয়েছে');
};
window.customerHistory=(cid)=>{
  const c = db.customers.find(x=>x.id===cid);
  const os = db.orders.filter(o=>o.customerId===cid);
  const rs = c.reports || [];
  const pays = (db.duePayments||[]).filter(d=>d.customerId===cid);
  if(!c) return;
  alert(c.name + '\nবর্তমান বাকি: ' + money(getCustomerDue(c)) + '\nস্তর: ' + calcLevel(c) + '\nঅর্ডার: ' + os.length + 'টি\nবাকি জমা: ' + pays.length + 'টি\nরিপোর্ট:\n' + (rs.map(r=>r.date+' | '+r.type+' | '+r.status+' | '+r.details).join('\n') || 'কোনো রিপোর্ট নেই'));
};
window.addReport=(cid)=>{activeCustomer=cid; reportDetails.value=''; levelDialog.showModal()};
document.getElementById('saveReport').onclick=()=>{
  const c = db.customers.find(x=>x.id===activeCustomer); if(!c) return;
  const details = reportDetails.value.trim(); if(!details) return toast('ঘটনার বিবরণ লিখুন');
  c.reports.push({id:id(), type:reportType.value, status:reportStatus.value, details, date:dateNow()});
  log(c.name + ' সম্পর্কে রিপোর্ট যোগ'); levelDialog.close(); save(); toast('রিপোর্ট সংরক্ষিত');
};

/* -------- Orders -------- */
function updateOrderPriceAutofill(){
  const p = db.products.find(x=>x.id===orderProduct.value);
  if(!p){ orderPrice.value=''; return; }
  orderPrice.value = resolveEffectivePrice(p, orderCustomer.value, orderTier.value).price;
}
function updateOrderCustomerVisibility(){
  const hasSelected = Boolean(orderCustomer.value);
  const wrap = document.getElementById('newOrderCustomerWrap');
  if(wrap) wrap.style.display = hasSelected ? 'none' : 'block';
  if(hasSelected){
    const c = db.customers.find(x=>x.id===orderCustomer.value);
    if(c && c.customerType==='খুচরা') orderTier.value='খুচরা বিক্রি';
    else if(c && c.customerType==='পাইকারি') orderTier.value='পাইকারি বিক্রি';
  }
  updateOrderPriceAutofill();
}
document.getElementById('orderCustomer').onchange=updateOrderCustomerVisibility;
document.getElementById('orderTier').onchange=updateOrderPriceAutofill;
document.getElementById('orderProduct').onchange=updateOrderPriceAutofill;

document.getElementById('addOrderItem').onclick=()=>{
  const p = db.products.find(x=>x.id===orderProduct.value);
  const qty = +orderQty.value, price = +orderPrice.value;
  if(!p || qty<=0 || !(price>=0)) return toast('পণ্য, পরিমাণ ও সঠিক দাম দিন');
  const old = orderDraft.find(x=>x.productId===p.id && x.price===price);
  if(old) old.qty += qty;
  else orderDraft.push({productId:p.id, name:p.name, qty, price, cost:p.cost, unit:p.unit});
  drawOrderDraft();
};
function drawOrderDraft(){
  const el = document.getElementById('orderDraft');
  if(!el) return;
  el.innerHTML = orderDraft.length ? orderDraft.map((x,i)=>`<div class="draft-row"><span>${esc(x.name)} × ${x.qty} (${money(x.price)})</span><span>${money(x.qty*x.price)} <button class="tiny-btn" onclick="removeOrderDraft(${i})">×</button></span></div>`).join('') : 'এখনো পণ্য যোগ করা হয়নি।';
}
window.removeOrderDraft=i=>{orderDraft.splice(i,1); drawOrderDraft()};

document.getElementById('saveOrder').onclick=()=>{
  if(!orderDraft.length) return toast('অর্ডারে অন্তত একটি পণ্য যোগ করুন');
  const c = db.customers.find(x=>x.id===orderCustomer.value);
  let customerId = c?.id || null;
  let customerName = c?.name || '';
  if(!c){
    const newName = orderNewCustomerName.value.trim();
    if(!newName) return toast('নতুন ক্রেতা বা দোকানের নাম লিখুন');
    customerName = newName;
    if(document.getElementById('saveOrderNewCustomer').checked){
      const newCust = {
        id:id(), name:newName, phone:orderNewCustomerPhone.value.trim(),
        customerType: orderTier.value==='খুচরা বিক্রি'?'খুচরা':'পাইকারি',
        address: orderNewCustomerAddress.value.trim(), reports:[], orders:[], level:'নতুন', created:dateNow()
      };
      db.customers.push(newCust);
      customerId = newCust.id;
      log('নতুন ক্রেতা/দোকানদার যোগ: ' + newName);
    }
  }
  const items = orderDraft.map(x=>({...x}));
  const total = items.reduce((a,x)=>a + x.qty*x.price, 0);
  db.orders.push({id:id(), customerId, customerName, saleTier:orderTier.value, items, total, note:orderNote.value.trim(), status:'অপেক্ষমাণ', created:dateNow(), accepted:[]});
  log(customerName + ' এর অর্ডার তৈরি');
  orderDraft=[]; orderNote.value=''; orderNewCustomerName.value=''; orderNewCustomerPhone.value=''; orderNewCustomerAddress.value='';
  save();
  if(customerId) orderCustomer.value = customerId;
  updateOrderCustomerVisibility();
  toast('অর্ডার তৈরি হয়েছে');
};

function orderCard(o){
  const status = o.status==='গৃহীত'?'good':'mid';
  const tierBadge = o.saleTier?` <span class="tag mid">${esc(o.saleTier)}</span>`:'';
  const lines = o.items.map(i=>`${esc(i.name)} × ${i.qty}`).join(' · ');
  const accept = o.status==='অপেক্ষমাণ'?`<button class="tiny-btn good" onclick="openAccept('${o.id}')">পণ্য যাচাই ও Accept</button>`:'';
  const accepted = o.accepted?.length?`<small>গৃহীত: ${o.accepted.map(a=>`${esc(a.name)} ${a.acceptedQty}/${a.orderedQty}`).join(' · ')}</small>`:'';
  return `<div class="item"><div class="item-top"><div><strong>${esc(o.customerName)}</strong>${tierBadge}<small>${fmtDate(o.created)} · ${lines}</small></div><span class="tag ${status}">${o.status}</span></div><small>অর্ডার মূল্য ${money(o.total)}</small>${accepted}<div class="action-row">${accept}<button class="tiny-btn" onclick="showOrder('${o.id}')">বিস্তারিত</button></div></div>`;
}
window.showOrder=oid=>{
  const o = db.orders.find(x=>x.id===oid);
  if(!o) return;
  alert(o.customerName+'\nধরন: '+(o.saleTier||'পাইকারি বিক্রি')+'\nঅর্ডার মূল্য: '+money(o.total)+'\nঅবস্থা: '+o.status+'\n'+o.items.map(i=>i.name+': '+i.qty+' × '+money(i.price)).join('\n')+(o.accepted?.length?'\nগৃহীত/ফেরত:\n'+o.accepted.map(a=>a.name+': গৃহীত '+a.acceptedQty+', ফেরত '+a.returnQty).join('\n'):''));
};
window.openAccept=oid=>{
  activeOrder = oid; const o = db.orders.find(x=>x.id===oid);
  acceptShop.textContent = o.customerName+' · অর্ডার '+money(o.total);
  acceptNote.value = '';
  acceptItems.innerHTML = o.items.map((i,n)=>`<div class="accept-line"><div><b>${esc(i.name)}</b><small>অর্ডার: ${i.qty} ${esc(i.unit||'')}</small></div><label>গৃহীত<input type="number" min="0" max="${i.qty}" value="${i.qty}" data-accepted="${n}"></label><label>ফেরত<input type="number" min="0" max="${i.qty}" value="0" data-returned="${n}"></label></div>`).join('');
  acceptDialog.showModal();
};
document.getElementById('confirmAccept').onclick=()=>{
  const o = db.orders.find(x=>x.id===activeOrder); if(!o) return;
  const accepted = []; let any=false, all=true;
  for(let n=0;n<o.items.length;n++){
    const i = o.items[n];
    const a = +document.querySelector(`[data-accepted="${n}"]`).value;
    const r = +document.querySelector(`[data-returned="${n}"]`).value;
    if(a<0 || r<0 || a+r!==i.qty) return toast('প্রতিটি পণ্যের গৃহীত + ফেরত পরিমাণ অর্ডারের সমান হতে হবে');
    const p = db.products.find(x=>x.id===i.productId);
    if(a>0 && p && p.stock<a) return toast(i.name+' এর স্টক যথেষ্ট নেই');
    if(a!==i.qty) all=false;
    if(a>0) any=true;
    accepted.push({productId:i.productId, name:i.name, orderedQty:i.qty, acceptedQty:a, returnQty:r, price:i.price, cost:i.cost, unit:i.unit});
  }
  for(const a of accepted){
    const p = db.products.find(x=>x.id===a.productId);
    if(a.acceptedQty>0 && p) p.stock -= a.acceptedQty;
    if(a.acceptedQty>0){
      const total = a.acceptedQty*a.price, profit = a.acceptedQty*(a.price-a.cost);
      db.sales.push({
        id:id(), productId:a.productId, productName:a.name, unit:a.unit, qty:a.acceptedQty,
        price:a.price, total, paid:0, profit, saleMode:'অর্ডার ডেলিভারি',
        saleTier:o.saleTier||'পাইকারি বিক্রি', customerId:o.customerId, customerName:o.customerName,
        date:dateNow(), sourceOrder:o.id
      });
    }
  }
  o.accepted = accepted; o.acceptNote = acceptNote.value.trim();
  o.status = all?'গৃহীত':any?'আংশিক গৃহীত':'সম্পূর্ণ ফেরত'; o.acceptedDate = dateNow();
  log(o.customerName+' এর অর্ডার '+o.status); acceptDialog.close(); save(); toast('অর্ডার গ্রহণের হিসাব সংরক্ষিত');
};

/* -------- Expenses & Restore -------- */
document.getElementById('saveExpense').onclick=()=>{
  const amount = +expenseAmount.value;
  if(!Number.isFinite(amount) || amount<=0) return toast('সঠিক খরচের পরিমাণ দিন');
  db.expenses.push({id:id(), type:expenseType.value, category:expenseCategory.value, amount, date:expenseDate.value||dateNow(), note:expenseNote.value.trim()});
  log(expenseCategory.value+' খরচ '+money(amount));
  expenseAmount.value=''; expenseNote.value=''; save(); toast('খরচ সংরক্ষিত');
};
document.getElementById('restoreBtn').onclick=()=>restoreFile.click();
document.getElementById('restoreFile').onchange=async e=>{
  const f = e.target.files[0]; if(!f) return;
  try{
    const x = JSON.parse(await f.text()); const incoming = x.data || x;
    if(!confirm('বর্তমান ডেটা প্রতিস্থাপন করে ব্যাকআপ ফিরিয়ে আনবেন?')) return;
    const b = blankData();
    db = {
      ...b, ...incoming,
      customPrices: incoming.customPrices || {},
      duePayments: incoming.duePayments || [],
      security: { ...b.security, ...(incoming.security || {}) },
      backupConfig: { ...b.backupConfig, ...(incoming.backupConfig || {}) }
    };
    save(); toast('ব্যাকআপ ফিরিয়ে আনা হয়েছে');
  }catch{ toast('ব্যাকআপ ফাইলটি সঠিক নয়'); }
  e.target.value = '';
};

function initSessionUI(){
  render();
  updateSaleModeUI();
  updateCustomerVisibility();
  updateOrderCustomerVisibility();
  drawSaleCart();
  checkScheduledAutoBackup();
  if(db.security.pinEnabled && db.security.pinCode){
    showPinLock(true);
  } else {
    showPinLock(false);
  }
}

window.addEventListener('online', checkScheduledAutoBackup);
window.addEventListener('offline', updateNetworkBadge);
setInterval(checkScheduledAutoBackup, 30000);

if('serviceWorker' in navigator){
  window.addEventListener('load', ()=> navigator.serviceWorker.register('./sw.js').catch(()=>{}));
}

if(!currentUserId || !getCurrentAccount()){
  showAuth(true);
} else {
  db = loadUserDb(currentUserId);
  showAuth(false);
  initSessionUI();
}

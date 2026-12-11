const KEY='amar-hisheb-v1';
const blank=()=>({products:[],customers:[],sales:[],orders:[],expenses:[],reports:[],activity:[],customPrices:{}});
let db=load(), draft=[], activeOrder=null, activeCustomer=null, priceCustomer=null;

function load(){
  try{
    const parsed=JSON.parse(localStorage.getItem(KEY)||'{}');
    return {...blank(),...parsed,customPrices:parsed.customPrices||{}};
  }catch{
    return blank();
  }
}
function save(){
  localStorage.setItem(KEY,JSON.stringify(db));
  render();
  document.getElementById('syncState').textContent='এই ডিভাইসে সংরক্ষিত';
}
function id(){return crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(16).slice(2)}
function money(n){return '৳'+Number(n||0).toLocaleString('bn-BD',{maximumFractionDigits:2})}
function dateNow(){return new Date().toISOString().slice(0,10)}
function fmtDate(d){try{return new Date(d).toLocaleDateString('bn-BD')}catch{return d}}
function toast(t){let el=document.getElementById('toast');el.textContent=t;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2300)}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function nav(view){
  document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id===view));
  document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.view===view));
  window.scrollTo(0,0);
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>nav(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>nav(b.dataset.go));
document.getElementById('todayLabel').textContent=new Date().toLocaleDateString('bn-BD',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
document.getElementById('expenseDate').value=dateNow();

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
  if(custom !== null){
    return {price: custom, source: 'কাস্টম রেট'};
  }
  if(tier === 'পাইকারি বিক্রি' && Number(product.wholesalePrice) > 0){
    return {price: Number(product.wholesalePrice), source: 'পাইকারি রেট'};
  }
  return {price: Number(product.price), source: 'খুচরা রেট'};
}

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

function updateSaleTotalPreview(){
  const qty = +saleQty.value || 0;
  const price = +salePrice.value || 0;
  const total = qty * price;
  const preview = document.getElementById('saleTotalPreview');
  preview.textContent = total > 0 ? `· মোট বিল: ${money(total)}` : '';
  if(saleMode.value === 'নগদ বিক্রি' && total > 0 && (+salePaid.value === 0 || salePaid.dataset.auto === '1')){
    salePaid.value = total;
    salePaid.dataset.auto = '1';
  }
}

function updateSaleModeUI(){
  const mode = saleMode.value;
  const isOrder = mode === 'অর্ডার নেওয়া';
  document.getElementById('salePaidWrap').style.display = isOrder ? 'none' : 'block';
  document.getElementById('saleOrderNoteWrap').style.display = isOrder ? 'block' : 'none';
  document.getElementById('saveSale').textContent = isOrder ? 'অর্ডার সংরক্ষণ করুন' : 'নগদ বিক্রি সংরক্ষণ';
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

function updateOrderPriceAutofill(){
  const p = db.products.find(x=>x.id===orderProduct.value);
  const cid = orderCustomer.value;
  const tier = orderTier.value;
  if(!p){
    orderPrice.value = '';
    return;
  }
  const resolved = resolveEffectivePrice(p, cid, tier);
  orderPrice.value = resolved.price;
}

function render(){
  const today=dateNow(), todaySales=db.sales.filter(s=>s.date===today);
  const totalToday=todaySales.reduce((a,s)=>a+s.total,0), profitToday=todaySales.reduce((a,s)=>a+s.profit,0);
  const due=db.sales.reduce((a,s)=>a+Math.max(0,s.total-s.paid),0);
  document.getElementById('todaySales').textContent=money(totalToday);
  document.getElementById('todayProfit').textContent=money(profitToday);
  document.getElementById('receivable').textContent=money(due);
  document.getElementById('pendingOrders').textContent=db.orders.filter(o=>o.status==='অপেক্ষমাণ').length.toLocaleString('bn-BD');
  document.getElementById('productCount').textContent=db.products.length.toLocaleString('bn-BD')+'টি';
  document.getElementById('allSales').textContent=money(db.sales.reduce((a,s)=>a+s.total,0));
  const gross=db.sales.reduce((a,s)=>a+s.profit,0), exp=db.expenses.filter(e=>e.type==='ব্যবসার খরচ').reduce((a,e)=>a+e.amount,0);
  document.getElementById('allGross').textContent=money(gross);
  document.getElementById('businessExpense').textContent=money(exp);
  document.getElementById('netProfit').textContent=money(gross-exp);

  document.getElementById('productList').innerHTML=db.products.length?db.products.map(p=>{
    const ws = Number(p.wholesalePrice)>0 ? ` · পাইকারি ${money(p.wholesalePrice)}` : '';
    return `<div class="item"><div class="item-top"><div><strong>${esc(p.name)}</strong><small>${esc(p.sku||'কোড নেই')} · ক্রয় ${money(p.cost)} · খুচরা ${money(p.price)}${ws}</small></div><span class="amount">স্টক ${p.stock} ${esc(p.unit||'')}</span></div><div class="action-row"><button class="tiny-btn" onclick="editStock('${p.id}')">স্টক সমন্বয়</button><button class="tiny-btn" onclick="editProductPrices('${p.id}')">দাম পরিবর্তন</button><button class="tiny-btn warn" onclick="deleteProduct('${p.id}')">মুছুন</button></div></div>`;
  }).join(''):'<div class="empty">এখনো পণ্য যোগ করা হয়নি।</div>';

  fillSelect('saleProduct',db.products,'পণ্য নির্বাচন করুন');
  fillSelect('orderProduct',db.products,'পণ্য নির্বাচন করুন');
  fillSelect('cpProduct',db.products,'পণ্য নির্বাচন করুন');
  fillSelect('saleCustomer',db.customers,'সাধারণ / নতুন ক্রেতা (নাম লিখুন)');
  fillSelect('orderCustomer',db.customers,'＋ নতুন ক্রেতা / দোকানদার');

  document.getElementById('customerList').innerHTML=db.customers.length?db.customers.map(c=>customerCard(c)).join(''):'<div class="empty">এখনো দোকানদার বা ক্রেতা যোগ করা হয়নি।</div>';

  document.getElementById('salesList').innerHTML=db.sales.length?db.sales.slice().reverse().map(s=>{
    const modeTag = s.saleMode ? `<span class="tag">${esc(s.saleMode)}</span> ` : '';
    const tierTag = s.saleTier ? `<span class="tag mid">${esc(s.saleTier)}</span>` : '';
    return `<div class="item"><div class="item-top"><div><strong>${esc(s.productName)}</strong> ${modeTag}${tierTag}<small>${fmtDate(s.date)} · ক্রেতা: ${esc(s.customerName||'সাধারণ বিক্রি')} · ${s.qty} ${esc(s.unit||'')} @ ${money(s.price)}</small></div><span class="amount">${money(s.total)}</span></div><small>পেয়েছ ${money(s.paid)} · বাকি ${money(Math.max(0,s.total-s.paid))} · লাভ ${money(s.profit)}</small></div>`;
  }).join(''):'<div class="empty">এখনো বিক্রি নেই।</div>';

  document.getElementById('orderList').innerHTML=db.orders.length?db.orders.slice().reverse().map(orderCard).join(''):'<div class="empty">এখনো অর্ডার নেই।</div>';
  document.getElementById('expenseList').innerHTML=db.expenses.length?db.expenses.slice().reverse().map(e=>`<div class="item"><div class="item-top"><div><strong>${esc(e.category)} <span class="tag ${e.type==='ব্যক্তিগত খরচ'?'mid':''}">${esc(e.type)}</span></strong><small>${fmtDate(e.date)} · ${esc(e.note||'')}</small></div><span class="amount">${money(e.amount)}</span></div></div>`).join(''):'<div class="empty">এখনো খরচ নেই।</div>';
  document.getElementById('recentList').innerHTML=db.activity.length?db.activity.slice(-5).reverse().map(a=>`<div class="draft-row"><span>${esc(a.text)}</span><small>${fmtDate(a.date)}</small></div>`).join(''):'এখনো কোনো কার্যক্রম নেই।';
  drawDraft();
}

function fillSelect(id,arr,placeholder){
  let el=document.getElementById(id);
  if(!el) return;
  let old=el.value;
  el.innerHTML=`<option value="">${placeholder}</option>`+arr.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
  if(arr.some(x=>x.id===old)) el.value=old;
}
function log(text){db.activity.push({text,date:dateNow()})}

document.getElementById('saveProduct').onclick=()=>{
  let name=pName.value.trim(),cost=+pCost.value,price=+pPrice.value,wholesalePrice=pWholesalePrice.value===''?0:+pWholesalePrice.value,stock=+pStock.value;
  if(!name||pCost.value===''||pPrice.value===''||pStock.value==='')return toast('সব প্রয়োজনীয় তথ্য দিন');
  if(cost<0||price<0||wholesalePrice<0||stock<0)return toast('ঋণাত্মক মান দেওয়া যাবে না');
  db.products.push({id:id(),name,sku:pSku.value.trim(),cost,price,wholesalePrice,stock,unit:pUnit.value.trim()});
  log('নতুন পণ্য: '+name);
  ['pName','pSku','pCost','pPrice','pWholesalePrice','pStock','pUnit'].forEach(x=>document.getElementById(x).value='');
  save();toast('পণ্য যোগ হয়েছে');
};

window.editStock=(pid)=>{
  let p=db.products.find(x=>x.id===pid),n=prompt(p.name+' এর বর্তমান স্টক: '+p.stock+'\nনতুন স্টক লিখুন');
  if(n===null||n.trim()===''||!Number.isFinite(+n)||+n<0)return;
  p.stock=+n;log(p.name+' স্টক সমন্বয়');save();
};

window.editProductPrices=(pid)=>{
  let p=db.products.find(x=>x.id===pid);
  if(!p) return;
  let r=prompt(p.name+' এর খুচরা বিক্রয়মূল্য (বর্তমান: '+p.price+')', p.price);
  if(r===null||r.trim()===''||!Number.isFinite(+r)||+r<0)return;
  let w=prompt(p.name+' এর পাইকারি বিক্রয়মূল্য (বর্তমান: '+(p.wholesalePrice||0)+')', p.wholesalePrice||0);
  if(w===null||w.trim()===''||!Number.isFinite(+w)||+w<0)return;
  p.price=+r;
  p.wholesalePrice=+w;
  log(p.name+' এর দাম আপডেট');
  save();toast('পণ্যের দাম আপডেট হয়েছে');
};

window.deleteProduct=(pid)=>{
  if(!confirm('পণ্যটি মুছে ফেলবেন? পুরোনো বিক্রির ইতিহাস থাকবে।'))return;
  db.products=db.products.filter(x=>x.id!==pid);save();
};

document.getElementById('saleMode').onchange=updateSaleModeUI;
document.getElementById('saleTier').onchange=updateSalePriceAutofill;
document.getElementById('saleCustomer').onchange=updateCustomerVisibility;
document.getElementById('saleProduct').onchange=updateSalePriceAutofill;
document.getElementById('saleQty').oninput=updateSaleTotalPreview;
document.getElementById('salePrice').oninput=updateSaleTotalPreview;
document.getElementById('salePaid').oninput=()=>{salePaid.dataset.auto='0'};

document.getElementById('saveSale').onclick=()=>{
  let p=db.products.find(x=>x.id===saleProduct.value),qty=+saleQty.value,price=+salePrice.value,paid=+salePaid.value;
  let mode=saleMode.value, tier=saleTier.value;
  if(!p||qty<=0||price<0)return toast('বিক্রির তথ্য ঠিক করুন');

  let c=db.customers.find(x=>x.id===saleCustomer.value);
  let walkinName=saleWalkinName.value.trim();
  let customerName=c?c.name:(walkinName||'সাধারণ ক্রেতা');

  if(c && document.getElementById('saveCustomRate').checked && price>0){
    setCustomerProductPrice(c.id, p.id, price);
  }

  if(mode === 'অর্ডার নেওয়া'){
    if(!c && !walkinName) return toast('অর্ডার নিতে ক্রেতা বা দোকানের নাম দিন');
    let total=qty*price;
    db.orders.push({
      id:id(),
      customerId:c?.id||null,
      customerName,
      saleTier:tier,
      items:[{productId:p.id,name:p.name,qty,price,cost:p.cost,unit:p.unit}],
      total,
      note:saleOrderNote.value.trim(),
      status:'অপেক্ষমাণ',
      created:dateNow(),
      accepted:[]
    });
    log(`${customerName} (${tier}) এর অর্ডার নেওয়া হয়েছে`);
    saleQty.value=1;
    saleOrderNote.value='';
    saleWalkinName.value='';
    document.getElementById('saveCustomRate').checked=false;
    save();toast('অর্ডার সংরক্ষিত হয়েছে');
    return;
  }

  if(paid<0)return toast('প্রাপ্ত টাকার পরিমাণ সঠিক নয়');
  if(p.stock<qty)return toast('পর্যাপ্ত স্টক নেই');
  let total=qty*price,profit=qty*(price-p.cost);
  p.stock-=qty;
  db.sales.push({
    id:id(),
    productId:p.id,
    productName:p.name,
    unit:p.unit,
    qty,
    price,
    total,
    paid:Math.min(paid,total),
    profit,
    saleMode:mode,
    saleTier:tier,
    customerId:c?.id||null,
    customerName,
    date:dateNow()
  });
  log(`${customerName}-এর কাছে ${p.name} (${mode} · ${tier}) বিক্রি`);
  saleQty.value=1;
  salePaid.value=0;
  salePaid.dataset.auto='1';
  saleWalkinName.value='';
  document.getElementById('saveCustomRate').checked=false;
  save();toast('নগদ বিক্রি সংরক্ষিত');
};

document.getElementById('saveCustomer').onclick=()=>{
  let name=cName.value.trim();
  if(!name)return toast('দোকান / ক্রেতার নাম লিখুন');
  db.customers.push({
    id:id(),
    name,
    phone:cPhone.value.trim(),
    customerType:cType.value,
    address:cAddress.value.trim(),
    reports:[],
    orders:[],
    level:'নতুন',
    created:dateNow()
  });
  log('ক্রেতা/দোকানদার যোগ: '+name);
  ['cName','cPhone','cAddress'].forEach(x=>document.getElementById(x).value='');
  save();toast('ক্রেতা / দোকানদার যোগ হয়েছে');
};

function calcLevel(c){
  let open=(c.reports||[]).filter(r=>r.status!=='সমাধান হয়েছে'&&r.type!=='ভালো পেমেন্ট ইতিহাস');
  let bad=open.filter(r=>r.type==='সময়মতো টাকা দেয়নি'||r.type==='ভুল তথ্য দিয়েছে').length;
  let good=(c.reports||[]).filter(r=>r.type==='ভালো পেমেন্ট ইতিহাস').length;
  return bad>=2?'সতর্কতা':bad===1?'পর্যবেক্ষণ':good>0?'ভালো':'নতুন';
}

function countCustomPricesForCustomer(cid){
  return Object.keys(db.customPrices).filter(k=>k.startsWith(cid+'__')).length;
}

function customerCard(c){
  let orders=db.orders.filter(o=>o.customerId===c.id),reports=c.reports||[],level=calcLevel(c);
  let cpCount=countCustomPricesForCustomer(c.id);
  let typeBadge = c.customerType ? `<span class="tag mid">${esc(c.customerType)}</span>` : '';
  return `<div class="item"><div class="item-top"><div><strong>${esc(c.name)}</strong> ${typeBadge}<small>${esc(c.phone||'ফোন নেই')} · ${esc(c.address||'ঠিকানা নেই')}</small></div><span class="level">${level}</span></div><small>অর্ডার ${orders.length.toLocaleString('bn-BD')}টি · কাস্টম রেট ${cpCount.toLocaleString('bn-BD')}টি · রিপোর্ট ${reports.length.toLocaleString('bn-BD')}টি</small><div class="action-row"><button class="tiny-btn good" onclick="openCustomPrice('${c.id}')">কাস্টম দাম</button><button class="tiny-btn" onclick="customerHistory('${c.id}')">ইতিহাস</button><button class="tiny-btn warn" onclick="addReport('${c.id}')">রিপোর্ট যোগ</button></div></div>`;
}

window.openCustomPrice=(cid)=>{
  priceCustomer=cid;
  let c=db.customers.find(x=>x.id===cid);
  if(!c) return;
  document.getElementById('priceDialogTitle').textContent=c.name+' — কাস্টম দাম';
  cpProduct.value='';
  cpPrice.value='';
  renderCustomPriceList();
  priceDialog.showModal();
};

function renderCustomPriceList(){
  const listEl=document.getElementById('customPriceList');
  if(!priceCustomer){listEl.innerHTML='';return;}
  const entries=Object.entries(db.customPrices).filter(([k])=>k.startsWith(priceCustomer+'__'));
  if(!entries.length){
    listEl.innerHTML='<div class="empty">এই ক্রেতার জন্য এখনো কোনো কাস্টম দাম সেভ করা হয়নি।</div>';
    return;
  }
  listEl.innerHTML=entries.map(([k,val])=>{
    const pid=k.split('__')[1];
    const p=db.products.find(x=>x.id===pid);
    const pTitle=p?p.name:'মুছে ফেলা পণ্য';
    return `<div class="draft-row"><span><strong>${esc(pTitle)}</strong> — ${money(val)}</span><button type="button" class="tiny-btn warn" onclick="deleteCustomRate('${priceCustomer}','${pid}')">মুছুন</button></div>`;
  }).join('');
}

window.deleteCustomRate=(cid,pid)=>{
  removeCustomerProductPrice(cid,pid);
  save();
  renderCustomPriceList();
  toast('কাস্টম দাম মুছে ফেলা হয়েছে');
};

document.getElementById('cpProduct').onchange=()=>{
  if(!priceCustomer) return;
  const existing=getCustomerProductPrice(priceCustomer, cpProduct.value);
  const p=db.products.find(x=>x.id===cpProduct.value);
  cpPrice.value = existing !== null ? existing : (p ? p.price : '');
};

document.getElementById('saveCustomPriceBtn').onclick=()=>{
  if(!priceCustomer) return;
  const pid=cpProduct.value;
  const price=+cpPrice.value;
  if(!pid || !(price>0)) return toast('পণ্য এবং সঠিক দাম দিন');
  setCustomerProductPrice(priceCustomer, pid, price);
  save();
  renderCustomPriceList();
  cpPrice.value='';
  toast('কাস্টম দাম সংরক্ষিত হয়েছে');
};

window.customerHistory=(cid)=>{
  let c=db.customers.find(x=>x.id===cid),os=db.orders.filter(o=>o.customerId===cid),rs=c.reports||[];
  alert(c.name+'\nবিশ্বাস/ঝুঁকি স্তর: '+calcLevel(c)+'\nঅর্ডার: '+os.length+'টি\nরিপোর্ট:\n'+(rs.map(r=>r.date+' | '+r.type+' | '+r.status+' | '+r.details).join('\n')||'কোনো রিপোর্ট নেই'));
};
window.addReport=(cid)=>{activeCustomer=cid;reportDetails.value='';levelDialog.showModal()};
document.getElementById('saveReport').onclick=()=>{
  let c=db.customers.find(x=>x.id===activeCustomer);if(!c)return;
  let details=reportDetails.value.trim();if(!details)return toast('ঘটনার বিবরণ লিখুন');
  c.reports.push({id:id(),type:reportType.value,status:reportStatus.value,details,date:dateNow()});
  log(c.name+' সম্পর্কে রিপোর্ট যোগ');levelDialog.close();save();toast('রিপোর্ট সংরক্ষিত');
};

function updateOrderCustomerVisibility(){
  const hasSelected = Boolean(orderCustomer.value);
  const wrap = document.getElementById('newOrderCustomerWrap');
  if(wrap) wrap.style.display = hasSelected ? 'none' : 'block';
  if(hasSelected){
    const c=db.customers.find(x=>x.id===orderCustomer.value);
    if(c && c.customerType==='খুচরা') orderTier.value='খুচরা বিক্রি';
    else if(c && c.customerType==='পাইকারি') orderTier.value='পাইকারি বিক্রি';
  }
  updateOrderPriceAutofill();
}
document.getElementById('orderCustomer').onchange=updateOrderCustomerVisibility;
document.getElementById('orderTier').onchange=updateOrderPriceAutofill;
document.getElementById('orderProduct').onchange=updateOrderPriceAutofill;

document.getElementById('addOrderItem').onclick=()=>{
  let p=db.products.find(x=>x.id===orderProduct.value),qty=+orderQty.value,price=+orderPrice.value;
  if(!p||qty<=0||!(price>=0))return toast('পণ্য, পরিমাণ ও সঠিক দাম দিন');
  let old=draft.find(x=>x.productId===p.id && x.price===price);
  if(old)old.qty+=qty;
  else draft.push({productId:p.id,name:p.name,qty,price,cost:p.cost,unit:p.unit});
  drawDraft();
};
function drawDraft(){
  let el=document.getElementById('orderDraft');
  el.innerHTML=draft.length?draft.map((x,i)=>`<div class="draft-row"><span>${esc(x.name)} × ${x.qty} (${money(x.price)})</span><span>${money(x.qty*x.price)} <button class="tiny-btn" onclick="removeDraft(${i})">×</button></span></div>`).join(''):'এখনো পণ্য যোগ করা হয়নি।';
}
window.removeDraft=i=>{draft.splice(i,1);drawDraft()};

document.getElementById('saveOrder').onclick=()=>{
  if(!draft.length) return toast('অর্ডারে অন্তত একটি পণ্য যোগ করুন');
  let c=db.customers.find(x=>x.id===orderCustomer.value);
  let customerId=c?.id||null;
  let customerName=c?.name||'';

  if(!c){
    const newName=orderNewCustomerName.value.trim();
    if(!newName) return toast('নতুন ক্রেতা বা দোকানের নাম লিখুন');
    customerName=newName;
    if(document.getElementById('saveOrderNewCustomer').checked){
      const newCust={
        id:id(),
        name:newName,
        phone:orderNewCustomerPhone.value.trim(),
        customerType:orderTier.value==='খুচরা বিক্রি'?'খুচরা':'পাইকারি',
        address:orderNewCustomerAddress.value.trim(),
        reports:[],
        orders:[],
        level:'নতুন',
        created:dateNow()
      };
      db.customers.push(newCust);
      customerId=newCust.id;
      log('নতুন ক্রেতা/দোকানদার যোগ: '+newName);
    }
  }

  let items=draft.map(x=>({...x}));
  let total=items.reduce((a,x)=>a+x.qty*x.price,0);
  db.orders.push({id:id(),customerId,customerName,saleTier:orderTier.value,items,total,note:orderNote.value.trim(),status:'অপেক্ষমাণ',created:dateNow(),accepted:[]});
  log(customerName+' এর অর্ডার তৈরি');
  draft=[];
  orderNote.value='';
  orderNewCustomerName.value='';
  orderNewCustomerPhone.value='';
  orderNewCustomerAddress.value='';
  save();
  if(customerId) orderCustomer.value=customerId;
  updateOrderCustomerVisibility();
  toast('অর্ডার তৈরি হয়েছে');
};

function orderCard(o){
  let status=o.status==='গৃহীত'?'good':o.status==='আংশিক গৃহীত'?'mid':'mid';
  let tierBadge=o.saleTier?` <span class="tag mid">${esc(o.saleTier)}</span>`:'';
  let lines=o.items.map(i=>`${esc(i.name)} × ${i.qty}`).join(' · ');
  let accept=o.status==='অপেক্ষমাণ'?`<button class="tiny-btn good" onclick="openAccept('${o.id}')">পণ্য যাচাই ও Accept</button>`:'';
  let accepted=o.accepted?.length?`<small>গৃহীত: ${o.accepted.map(a=>`${esc(a.name)} ${a.acceptedQty}/${a.orderedQty}`).join(' · ')}</small>`:'';
  return `<div class="item"><div class="item-top"><div><strong>${esc(o.customerName)}</strong>${tierBadge}<small>${fmtDate(o.created)} · ${lines}</small></div><span class="tag ${status}">${o.status}</span></div><small>অর্ডার মূল্য ${money(o.total)}</small>${accepted}<div class="action-row">${accept}<button class="tiny-btn" onclick="showOrder('${o.id}')">বিস্তারিত</button></div></div>`;
}
window.showOrder=oid=>{
  let o=db.orders.find(x=>x.id===oid);
  alert(o.customerName+'\nধরন: '+(o.saleTier||'পাইকারি বিক্রি')+'\nঅর্ডার মূল্য: '+money(o.total)+'\nঅবস্থা: '+o.status+'\n'+o.items.map(i=>i.name+': '+i.qty+' × '+money(i.price)).join('\n')+(o.accepted?.length?'\nগৃহীত/ফেরত:\n'+o.accepted.map(a=>a.name+': গৃহীত '+a.acceptedQty+', ফেরত '+a.returnQty).join('\n'):''));
};
window.openAccept=oid=>{
  activeOrder=oid;let o=db.orders.find(x=>x.id===oid);
  acceptShop.textContent=o.customerName+' · অর্ডার '+money(o.total);
  acceptNote.value='';
  acceptItems.innerHTML=o.items.map((i,n)=>`<div class="accept-line"><div><b>${esc(i.name)}</b><small>অর্ডার: ${i.qty} ${esc(i.unit||'')}</small></div><label>গৃহীত<input type="number" min="0" max="${i.qty}" value="${i.qty}" data-accepted="${n}"></label><label>ফেরত<input type="number" min="0" max="${i.qty}" value="0" data-returned="${n}"></label></div>`).join('');
  acceptDialog.showModal();
};
document.getElementById('confirmAccept').onclick=()=>{
  let o=db.orders.find(x=>x.id===activeOrder);if(!o)return;
  let accepted=[],any=false,all=true;
  for(let n=0;n<o.items.length;n++){
    let i=o.items[n],a=+document.querySelector(`[data-accepted="${n}"]`).value,r=+document.querySelector(`[data-returned="${n}"]`).value;
    if(a<0||r<0||a+r!==i.qty)return toast('প্রতিটি পণ্যের গৃহীত + ফেরত পরিমাণ অর্ডারের সমান হতে হবে');
    let p=db.products.find(x=>x.id===i.productId);
    if(a>0&&p&&p.stock<a)return toast(i.name+' এর স্টক যথেষ্ট নেই');
    if(a!==i.qty)all=false;
    if(a>0)any=true;
    accepted.push({productId:i.productId,name:i.name,orderedQty:i.qty,acceptedQty:a,returnQty:r,price:i.price,cost:i.cost,unit:i.unit});
  }
  for(let a of accepted){
    let p=db.products.find(x=>x.id===a.productId);
    if(a.acceptedQty>0&&p)p.stock-=a.acceptedQty;
    if(a.acceptedQty>0){
      let total=a.acceptedQty*a.price,profit=a.acceptedQty*(a.price-a.cost);
      db.sales.push({
        id:id(),
        productId:a.productId,
        productName:a.name,
        unit:a.unit,
        qty:a.acceptedQty,
        price:a.price,
        total,
        paid:0,
        profit,
        saleMode:'অর্ডার ডেলিভারি',
        saleTier:o.saleTier||'পাইকারি বিক্রি',
        customerId:o.customerId,
        customerName:o.customerName,
        date:dateNow(),
        sourceOrder:o.id
      });
    }
  }
  o.accepted=accepted;o.acceptNote=acceptNote.value.trim();o.status=all?'গৃহীত':any?'আংশিক গৃহীত':'সম্পূর্ণ ফেরত';o.acceptedDate=dateNow();
  log(o.customerName+' এর অর্ডার '+o.status);acceptDialog.close();save();toast('অর্ডার গ্রহণের হিসাব সংরক্ষিত');
};

document.getElementById('saveExpense').onclick=()=>{
  let amount=+expenseAmount.value;if(amount<=0)return toast('সঠিক খরচের পরিমাণ দিন');
  db.expenses.push({id:id(),type:expenseType.value,category:expenseCategory.value,amount,date:expenseDate.value||dateNow(),note:expenseNote.value.trim()});
  log(expenseCategory.value+' খরচ '+money(amount));expenseAmount.value='';expenseNote.value='';save();toast('খরচ সংরক্ষিত');
};

function download(name,blob){let a=document.createElement('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function backup(){download('amar-hisheb-backup-'+dateNow()+'.json',new Blob([JSON.stringify({app:'Amar Hisheb',version:1,exportedAt:new Date().toISOString(),data:db},null,2)],{type:'application/json'}));toast('ব্যাকআপ ডাউনলোড শুরু হয়েছে')}
document.getElementById('backupBtn').onclick=backup;
document.getElementById('restoreBtn').onclick=()=>restoreFile.click();
document.getElementById('restoreFile').onchange=async e=>{
  let f=e.target.files[0];if(!f)return;
  try{
    let x=JSON.parse(await f.text());let incoming=x.data||x;
    if(!confirm('বর্তমান ডেটা প্রতিস্থাপন করে ব্যাকআপ ফিরিয়ে আনবেন?'))return;
    db={...blank(),...incoming,customPrices:incoming.customPrices||{}};save();toast('ব্যাকআপ ফিরিয়ে আনা হয়েছে');
  }catch{toast('ব্যাকআপ ফাইলটি সঠিক নয়')}
  e.target.value='';
};
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
render();
updateSaleModeUI();
updateCustomerVisibility();
updateOrderCustomerVisibility();

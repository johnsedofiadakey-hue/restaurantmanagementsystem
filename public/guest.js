import { hasFirebaseConfig, command } from './firebase-client.js';

const app = document.querySelector('#app');
const token = new URLSearchParams(location.search).get('table') || '';
const pickupSlug = new URLSearchParams(location.search).get('pickup') || '';
const isPickup = Boolean(pickupSlug);
const state = { menu: null, cart: new Map(), category: 'All', busy: false, order: null, requestBusy: false, error: '', timer: null, pickupMode: 'ASAP', pickupSlotId: '' };
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = value => `GH₵ ${(Number(value || 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cartRows = () => [...state.cart.entries()].map(([id, quantity]) => ({ item: state.menu?.menuItems.find(row => row.id === id), quantity })).filter(row => row.item);
const total = () => cartRows().reduce((sum, row) => sum + row.item.pricePesewas * row.quantity, 0);

function render() {
  if (!hasFirebaseConfig()) {
    app.innerHTML = `<main class="guest-page"><section class="guest-empty"><span class="guest-brand">kora<span>table</span></span><h1>Restaurant ordering is not connected yet</h1><p>The restaurant needs to connect its live Firebase workspace before guests can place an order.</p></section></main>`;
    return;
  }
  if (state.error && !state.menu) {
    app.innerHTML = `<main class="guest-page"><section class="guest-empty"><span class="guest-brand">kora<span>table</span></span><h1>We couldn’t load this menu</h1><p>${escape(state.error)}</p><button class="guest-button" data-guest="reload">Try again</button></section></main>`;
    return;
  }
  const categories = ['All', ...new Set((state.menu?.menuItems || []).map(item => item.category).filter(Boolean))];
  const items = (state.menu?.menuItems || []).filter(item => state.category === 'All' || item.category === state.category);
  app.innerHTML = `<main class="guest-page"><header class="guest-header"><div class="guest-brand">kora<span>table</span></div><span class="guest-table">${escape(isPickup ? 'Pickup order' : state.menu?.table.label ? `Table ${state.menu.table.label}` : 'Restaurant menu')}</span></header><section class="guest-welcome"><span class="guest-eyebrow">${escape(state.menu?.branchName || 'Restaurant')}</span><h1>${escape(state.menu?.restaurantName || 'Menu')}</h1><p>${isPickup ? 'Choose your meal and pickup time. Your order goes straight to the kitchen.' : 'Browse the menu and send your order straight to the restaurant team.'}</p></section>${state.error ? `<div class="guest-inline-error">${escape(state.error)}</div>` : ''}
    ${state.order ? renderOrder() : `${!isPickup ? `<section class="guest-actions"><span>Need anything?</span><div>${[['WAITER','Call waiter'],['BILL','Request bill'],['WATER','Water'],['CUTLERY','Cutlery']].map(([type,label]) => `<button data-request="${type}" ${state.requestBusy?'disabled':''}>${label}</button>`).join('')}</div></section>` : ''}
    <nav class="guest-categories">${categories.map(category => `<button class="${state.category===category?'selected':''}" data-category="${escape(category)}">${escape(category)}</button>`).join('')}</nav>
    <section class="guest-menu">${items.length ? items.map(item => `<article class="guest-item">${item.imageUrl ? `<img src="${escape(item.imageUrl)}" alt="${escape(item.name)}" loading="lazy" />` : `<div class="guest-item-placeholder">${escape(item.name.slice(0,1))}</div>`}<div class="guest-item-copy"><span>${escape(item.category || 'Menu')}</span><h2>${escape(item.name)}</h2>${item.description?`<p>${escape(item.description)}</p>`:''}<strong>${money(item.pricePesewas)}</strong></div><div class="guest-quantity">${state.cart.has(item.id)?`<button data-cart="minus" data-item="${escape(item.id)}" aria-label="Remove one">−</button><b>${state.cart.get(item.id)}</b>`:''}<button data-cart="plus" data-item="${escape(item.id)}" aria-label="Add ${escape(item.name)}">+</button></div></article>`).join('') : `<div class="guest-empty"><h2>Menu is being updated</h2><p>There are no published items in this category yet. Ask a team member for help.</p></div>`}</section>
    ${cartRows().length ? `<aside class="guest-cart"><div><strong>${cartRows().reduce((sum,row)=>sum+row.quantity,0)} items</strong><small>${money(total())}</small></div><button class="guest-button" data-guest="checkout">Review order</button></aside>` : ''}`}
    <footer class="guest-footer">Powered by Kora Table · GH₵ · Ghana</footer></main>${state.checkoutOpen ? renderCheckout() : ''}`;
}
function renderCheckout() {
  const slots = state.menu?.pickup?.slots || [];
  const selected = slots.find(slot => slot.id === state.pickupSlotId) || slots[0];
  const schedule = isPickup ? `<fieldset><legend>Pickup time</legend>${state.menu?.pickup?.asapEnabled ? `<label class="guest-radio"><input type="radio" name="pickupMode" value="ASAP" ${state.pickupMode==='ASAP'?'checked':''}/> ASAP · next available${selected?` (${new Date(selected.startsAt).toLocaleTimeString('en-GH',{hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'})})`:''}</label>`:''}${state.menu?.pickup?.scheduledEnabled ? `<label class="guest-radio"><input type="radio" name="pickupMode" value="SCHEDULED" ${state.pickupMode==='SCHEDULED'?'checked':''}/> Schedule a pickup</label><select name="slotId" ${state.pickupMode!=='SCHEDULED'?'disabled':''}>${slots.map(slot=>`<option value="${escape(slot.id)}" ${slot.id===(state.pickupSlotId||slots[0]?.id)?'selected':''}>${new Date(slot.startsAt).toLocaleString('en-GH',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'})} · ${slot.remaining} left</option>`).join('')}</select>`:''}</fieldset>` : '';
  return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close">×</button><span class="guest-eyebrow">YOUR ORDER</span><h2>Review and send</h2><div class="guest-checkout-lines">${cartRows().map(row=>`<div><span>${row.quantity} × ${escape(row.item.name)}</span><strong>${money(row.quantity*row.item.pricePesewas)}</strong></div>`).join('')}</div><div class="guest-total"><span>Total</span><strong>${money(total())}</strong></div>${state.error?`<div class="guest-inline-error">${escape(state.error)}</div>`:''}<form data-guest-form="order">${schedule}<label>Your name<input name="guestName" autocomplete="name" required maxlength="80" placeholder="Name for the order" /></label><label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="e.g. 024 000 0000" /></label><label>Email for Paystack receipt <span>Required for Mobile Money</span><input name="email" type="email" autocomplete="email" required placeholder="you@example.com" /></label><label>Note for the kitchen <span>Optional</span><textarea name="note" maxlength="400" placeholder="Allergies or preparation requests"></textarea></label><fieldset><legend>Payment</legend><label class="guest-radio"><input type="radio" name="paymentMethod" value="MOMO" checked /> Pay with Paystack Mobile Money</label><label class="guest-radio"><input type="radio" name="paymentMethod" value="CASH" /> Pay manually at the counter</label></fieldset><label>Mobile Money network<select name="provider"><option value="mtn">MTN Mobile Money</option><option value="vod">Telecel Cash</option><option value="atl">AirtelTigo Money</option></select></label><label class="guest-consent"><input type="checkbox" name="smsOptIn" /> I agree to receive SMS updates about this order. Message and data rates may apply.</label><button class="guest-button guest-submit" type="submit" ${state.busy?'disabled':''}>${state.busy?'Sending order…':'Place order · '+money(total())}</button><p class="guest-legal">Paystack sends an approval prompt to your phone. The order reaches the kitchen after payment is verified.</p></form></section></div>`;
}
function renderOrder() {
  const order = state.order;
  const paid = order.paymentStatus === 'succeeded' || order.paymentStatus === 'due';
  const pickupTime = order.pickupAt ? new Date(order.pickupAt).toLocaleString('en-GH',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'}) : '';
  return `<section class="guest-order-status"><span class="guest-eyebrow">${paid?'ORDER RECEIVED':'PAYMENT STATUS'}</span><h2>${escape(order.orderNumber || 'Your order')}</h2><p>${paid?'The restaurant has received your order. Keep this screen open for updates.':escape(order.paymentPromptText || 'Approve the Mobile Money prompt on your phone. We’re checking the payment status.')}</p>${isPickup&&pickupTime?`<p><strong>Pickup time:</strong> ${escape(pickupTime)}</p>`:''}<div class="guest-order-total"><span>${escape(order.status || 'pending_payment').replaceAll('_',' ')}</span><strong>${money(order.totalPesewas)}</strong></div>${!paid?`<button class="guest-button" data-guest="check-status">Check payment status</button>`:''}<button class="guest-text-button" data-guest="new-order">Back to menu</button></section>`;
}
async function loadMenu() {
  if (isPickup) {
    if (!pickupSlug) throw new Error('This pickup link is incomplete.');
    state.menu = await command('getPickupMenu', { slug: pickupSlug });
    if (state.menu.pickup?.asapEnabled === false) state.pickupMode = 'SCHEDULED';
    if (state.menu.pickup?.scheduledEnabled === false) state.pickupMode = 'ASAP';
    state.pickupSlotId ||= state.menu.pickup?.slots?.[0]?.id || '';
    if (!state.menu.pickup?.slots?.length) throw new Error('There are no pickup times currently available. Please contact the restaurant.');
  } else {
    if (!token) throw new Error('This table link is incomplete. Scan the QR code again.');
    state.menu = await command('getGuestMenu', { tableToken: token });
  }
  state.error = '';
  render();
}
async function checkStatus() {
  if (!state.order?.orderId) return;
  const status = await command('getGuestOrderStatus', isPickup ? { orderToken: state.order.orderToken, orderId: state.order.orderId } : { tableToken: token, orderId: state.order.orderId });
  state.order = { ...state.order, ...status };
  render();
}
app.addEventListener('submit', async event => {
  const form = event.target.closest('[data-guest-form="order"]');
  if (!form) return;
  event.preventDefault();
  state.busy = true; state.error = ''; render();
  const data = Object.fromEntries(new FormData(form).entries());
  try {
    const payload = { guestName: data.guestName, phone: data.phone, email: data.email, note: data.note, paymentMethod: data.paymentMethod, smsOptIn: data.smsOptIn === 'on', items: cartRows().map(row=>({itemId:row.item.id,quantity:row.quantity})) };
    const created = isPickup ? await command('submitPickupOrder', { ...payload, slug: pickupSlug, mode: data.pickupMode || 'ASAP', slotId: data.slotId || state.pickupSlotId }) : await command('submitGuestOrder', { ...payload, tableToken: token });
    state.order = { ...created, status: created.status, paymentStatus: created.paymentMethod === 'CASH' ? 'due' : 'pending' };
    state.cart.clear(); state.checkoutOpen = false; state.busy = false; render();
    if (created.paymentMethod === 'MOMO') {
      try { const payment = await command('initializePaystackMomo', isPickup ? { orderToken: created.orderToken, orderId: created.orderId, provider: data.provider } : { tableToken: token, orderId: created.orderId, provider: data.provider }); state.order.paymentPromptText = payment.message || ''; }
      catch (error) { state.error = error.message || 'We could not start the Mobile Money prompt. Ask staff for help.'; }
      await checkStatus().catch(() => {});
      state.timer = setInterval(() => checkStatus().catch(() => {}), 6000);
      render();
    }
  } catch (error) { state.busy = false; state.error = error.message || 'We could not send your order.'; render(); }
});
app.addEventListener('change', event => {
  if (event.target?.name === 'pickupMode') { state.pickupMode = event.target.value; render(); return; }
  if (event.target?.name === 'slotId') { state.pickupSlotId = event.target.value; return; }
  if (event.target?.name !== 'paymentMethod') return;
  const form = event.target.form;
  const email = form?.elements.namedItem('email');
  const provider = form?.elements.namedItem('provider');
  if (email) email.required = event.target.value === 'MOMO';
  if (provider) provider.disabled = event.target.value !== 'MOMO';
});
app.addEventListener('click', async event => {
  const category = event.target.closest('[data-category]');
  if (category) { state.category = category.dataset.category; render(); return; }
  const cart = event.target.closest('[data-cart]');
  if (cart) { const id=cart.dataset.item, current=state.cart.get(id)||0; if(cart.dataset.cart==='plus')state.cart.set(id,Math.min(20,current+1));else if(current<=1)state.cart.delete(id);else state.cart.set(id,current-1);render();return; }
  const request = event.target.closest('[data-request]');
  if (request) { state.requestBusy=true; render(); try { await command('submitGuestServiceRequest',{tableToken:token,requestType:request.dataset.request}); state.error='Your request was sent to the restaurant team.'; } catch(error){state.error=error.message||'Request could not be sent.';} state.requestBusy=false;render();return; }
  const action = event.target.closest('[data-guest]')?.dataset.guest;
  if (action==='checkout') {state.checkoutOpen=true;state.error='';render();}
  if (action==='close') {state.checkoutOpen=false;state.error='';render();}
  if (action==='reload') {state.error='';render();loadMenu().catch(error=>{state.error=error.message;render();});}
  if (action==='check-status') {try{await checkStatus();}catch(error){state.error=error.message;render();}}
  if (action==='new-order') {if(state.timer)clearInterval(state.timer);state.timer=null;state.order=null;state.error='';render();}
});

export function startGuest() {
  render();
  loadMenu().catch(error=>{state.error=error.message||'Unable to load this restaurant menu.';render();});
}

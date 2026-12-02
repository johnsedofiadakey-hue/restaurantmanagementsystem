import { hasFirebaseConfig, command } from './firebase-client.js';

const app = document.querySelector('#app');
const token = new URLSearchParams(location.search).get('table') || '';
const pickupSlug = new URLSearchParams(location.search).get('pickup') || '';
const billToken = new URLSearchParams(location.search).get('bill') || '';
const isPickup = Boolean(pickupSlug);
const isBillShare = Boolean(billToken);
const state = { menu: null, bill: null, session: null, cart: new Map(), category: 'All', extraItemId: '', animateMenu: true, menuChanged: false, checkoutDraft: {}, pendingCheckout: null, busy: false, order: null, requestBusy: false, error: '', timer: null, pickupMode: 'ASAP', pickupSlotId: '', splitOpen: false, splitMode: 'EQUAL', splitCount: 2, splitShares: null, tableBillOpen: false, tableBill: null, tableBillMode: 'EQUAL', tableBillPeople: 2, tableBillDraft: {}, copiedBillToken: '', gameOpen: false, game: null, gameTimer: null };
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const money = value => `GH₵ ${(Number(value || 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const diningSessionStorageKey = `kora-dining-session:${token.slice(0, 16)}`;
const cartKey = (itemId, extraIds = []) => JSON.stringify([itemId, [...extraIds].sort()]);
const cartRows = () => [...state.cart.entries()].flatMap(([key, quantity]) => {
  const [itemId, extraIds] = JSON.parse(key);
  const item = state.menu?.menuItems.find(row => row.id === itemId);
  if (!item) return [];
  const extras = extraIds.map(id => item.extras?.find(extra => extra.id === id));
  if (extras.some(extra => !extra)) return [];
  const unitPricePesewas = item.pricePesewas + extras.reduce((sum, extra) => sum + extra.pricePesewas, 0);
  return [{ key, item, quantity, extraIds, extras, unitPricePesewas }];
});
const total = () => cartRows().reduce((sum, row) => sum + row.unitPricePesewas * row.quantity, 0);
function changeCart(key, amount) {
  if (state.pendingCheckout || state.busy) return;
  if (amount > 0 && !state.cart.has(key) && state.cart.size >= 30) {
    state.error = 'You can add up to 30 different selections to one order.';
    return;
  }
  const quantity = Math.min(20, (state.cart.get(key) || 0) + amount);
  if (quantity > 0) state.cart.set(key, quantity);
  else state.cart.delete(key);
}

function renderFoodCard(item, index, animate, inCart) {
  const key = cartKey(item.id);
  const plainQuantity = state.cart.get(key) || 0;
  const hasExtras = Boolean(item.extras?.length);
  const palette = [...(item.category || item.name)].reduce((sum, value) => sum + value.codePointAt(0), 0) % 4;
  return `<article class="guest-item menu-tone-${palette}${animate ? ' menu-enter' : ''}" style="--dish-delay:${Math.min(index, 7) * 36}ms">
    ${item.imageUrl?.startsWith('https://') ? `<img src="${escape(item.imageUrl)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : `<div class="guest-item-placeholder" aria-hidden="true"><span>${escape(item.name.slice(0, 1))}</span></div>`}
    <div class="guest-item-copy">
      <span>${escape(item.category || 'Menu')}</span>
      <h2>${escape(item.name)}</h2>
      ${item.description ? `<p>${escape(item.description)}</p>` : ''}
      <strong>${money(item.pricePesewas)}</strong>
    </div>
    <div class="guest-quantity">
      ${hasExtras ? `${inCart ? `<span class="menu-count">${inCart} in cart</span>` : ''}
        <button class="menu-customize" data-customize="${escape(item.id)}" aria-label="Customize ${escape(item.name)}">Customize</button>`
        : `${plainQuantity ? `<button data-cart="minus" data-item="${escape(item.id)}" aria-label="Remove one ${escape(item.name)}">−</button><b>${plainQuantity}</b>` : ''}
          <button data-cart="plus" data-item="${escape(item.id)}" aria-label="Add ${escape(item.name)}">+</button>`}
    </div>
  </article>`;
}

function renderExtras() {
  const item = state.menu?.menuItems.find(row => row.id === state.extraItemId);
  if (!item) return '';
  return `<div class="guest-modal-backdrop"><dialog class="guest-checkout menu-extras-dialog" aria-labelledby="extras-title">
    <button class="guest-close" type="button" data-guest="close-extras" aria-label="Close customization">×</button>
    <h2 id="extras-title">${escape(item.name)}</h2>
    <p class="extras-base">Base price ${money(item.pricePesewas)}</p>
    <form data-guest-form="extras">
      <fieldset><legend>Optional extras</legend>
      ${(item.extras || []).map(extra => `<label class="guest-extra-option"><input type="checkbox" name="extraId" value="${escape(extra.id)}"><span>${escape(extra.name)}</span><strong>${extra.pricePesewas ? `+ ${money(extra.pricePesewas)}` : 'Free'}</strong></label>`).join('')}
      </fieldset>
      <button class="guest-button guest-submit" type="submit">Add to order · <span data-extras-total>${money(item.pricePesewas)}</span></button>
    </form>
  </dialog></div>`;
}

function closeExtras() {
  const id = state.extraItemId;
  state.extraItemId = '';
  render();
  [...app.querySelectorAll('[data-customize]')].find(button => button.dataset.customize === id)?.focus();
}

function render() {
  if (!hasFirebaseConfig()) {
    app.innerHTML = `<main class="guest-page"><section class="guest-empty"><span class="guest-brand">kora<span>table</span></span><h1>Restaurant ordering is not connected yet</h1><p>The restaurant needs to connect its live Firebase workspace before guests can place an order.</p></section></main>`;
    return;
  }
  if (isBillShare && !state.bill && !state.error) { app.innerHTML = `<main class="guest-page"><section class="guest-empty"><span class="guest-brand">kora<span>table</span></span><p>Loading your bill share…</p></section></main>`; return; }
  if (state.error && !state.menu && !state.bill) {
    app.innerHTML = `<main class="guest-page"><section class="guest-empty"><span class="guest-brand">kora<span>table</span></span><h1>We couldn’t load this menu</h1><p>${escape(state.error)}</p><button class="guest-button" data-guest="reload">Try again</button></section></main>`;
    return;
  }
  if (isBillShare) { app.innerHTML = renderBillShare(); return; }
  const categories = ['All', ...new Set((state.menu?.menuItems || []).map(item => item.category).filter(Boolean))];
  const items = (state.menu?.menuItems || []).filter(item => state.category === 'All' || item.category === state.category);
  if (!state.menu) {
    app.innerHTML = '<main class="guest-page"><section class="guest-empty"><p role="status">Loading the menu…</p></section></main>';
    return;
  }
  const counts = new Map();
  for (const row of cartRows()) counts.set(row.item.id, (counts.get(row.item.id) || 0) + row.quantity);
  const animate = state.animateMenu;
  if (animate) state.animateMenu = false;
  app.innerHTML = `<main class="guest-page lively-menu"><header class="guest-header"><div class="guest-brand">kora<span>table</span></div><span class="guest-table">${escape(isPickup ? 'Pickup order' : state.session ? `${state.session.guestName} · Table ${state.menu?.table.label||''}` : state.menu?.table.label ? `Table ${state.menu.table.label}` : 'Restaurant menu')}</span>${state.session&&!state.order?`<button class="guest-text-button" data-guest="switch-guest">Switch guest</button>`:''}</header><section class="guest-welcome menu-hero"><div class="menu-hero-art" aria-hidden="true"><i></i><i></i><i></i></div><div class="menu-hero-copy"><span class="guest-eyebrow">${escape(state.menu?.branchName || 'Restaurant')}</span><h1>${escape(state.menu?.restaurantName || 'Menu')}</h1><p>${isPickup ? 'Choose your meal and pickup time. Your order goes straight to the kitchen.' : state.session ? `Ordering as ${escape(state.session.guestName)}. Add items to place another order under your name.` : 'Browse the menu and send your order straight to the restaurant team.'}</p></div></section>${state.error ? `<div class="guest-inline-error">${escape(state.error)}</div>` : ''}
    ${state.order ? renderOrder() : `${!isPickup ? `<section class="guest-actions"><span>Need anything?</span><div>${[['WAITER','Call waiter'],['BILL','Request bill'],['WATER','Water'],['CUTLERY','Cutlery']].map(([type,label]) => `<button data-request="${type}" ${state.requestBusy?'disabled':''}>${label}</button>`).join('')}</div></section>` : ''}
    ${state.session&&!state.order&&state.session.orders?.length?`<section class="guest-session-orders"><strong>Your orders at Table ${escape(state.session.tableLabel||'')}</strong>${state.session.orders.map(row=>`<div><span>${escape(row.orderNumber)} · ${escape(row.status||'placed').replaceAll('_',' ')}</span><b>${money(row.totalPesewas)}</b></div>`).join('')}</section>`:''}<nav class="guest-categories" aria-label="Menu categories">${categories.map(category => `<button class="${state.category===category?'selected':''}" data-category="${escape(category)}" aria-pressed="${state.category===category}">${escape(category)}</button>`).join('')}</nav>
    <section class="guest-menu" aria-label="Menu items">${items.length ? items.map((item,index) => renderFoodCard(item,index,animate,counts.get(item.id) || 0)).join('') : '<div class="guest-empty"><h2>Menu is being updated</h2><p>There are no published items in this category yet.</p></div>'}</section>
    ${cartRows().length ? `<aside class="guest-cart"><div><strong>${cartRows().reduce((sum,row)=>sum+row.quantity,0)} items</strong><small>${money(total())}</small></div><button class="guest-button" data-guest="checkout">Review order</button></aside>` : ''}`}
    <footer class="guest-footer">Powered by Kora Table · GH₵ · Ghana</footer></main>${state.checkoutOpen ? renderCheckout() : ''}${renderExtras()}${state.splitOpen ? renderSplitDialog() : ''}${state.tableBillOpen ? renderTableBillDialog() : ''}${state.gameOpen ? renderGame() : ''}`;
  const checkout = app.querySelector('dialog.guest-checkout');
  if (checkout && !checkout.open) {
    if (typeof checkout.showModal === 'function') checkout.showModal();
    else checkout.setAttribute('open', '');
  }
}
function closeCheckout() {
  if (state.busy) return;
  const form = app.querySelector('[data-guest-form="order"]');
  if (form) state.checkoutDraft = Object.fromEntries(new FormData(form).entries());
  state.checkoutOpen = false;
  state.error = '';
  render();
  app.querySelector('[data-guest="checkout"]')?.focus();
}
app.addEventListener('cancel', event => {
  if (!event.target.matches('dialog.guest-checkout')) return;
  event.preventDefault();
  if (event.target.matches('.menu-extras-dialog')) closeExtras();
  else closeCheckout();
}, true);
function renderCheckout() {
  const { momo = false, sms = false } = state.menu?.paymentOptions || {};
  const draft = state.checkoutDraft;
  const slots = state.menu?.pickup?.slots || [];
  const selected = slots[0];
  const schedule = isPickup ? `<fieldset><legend>Pickup time</legend>${state.menu?.pickup?.asapEnabled ? `<label class="guest-radio"><input type="radio" name="pickupMode" value="ASAP" ${state.pickupMode==='ASAP'?'checked':''}/> ASAP · next available${selected?` (${new Date(selected.startsAt).toLocaleTimeString('en-GH',{hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'})})`:''}</label>`:''}${state.menu?.pickup?.scheduledEnabled ? `<label class="guest-radio"><input type="radio" name="pickupMode" value="SCHEDULED" ${state.pickupMode==='SCHEDULED'?'checked':''}/> Schedule a pickup</label><select name="slotId" aria-label="Scheduled pickup time" ${state.pickupMode!=='SCHEDULED'?'disabled':''}>${slots.map(slot=>`<option value="${escape(slot.id)}" ${slot.id===(state.pickupSlotId||slots[0]?.id)?'selected':''}>${new Date(slot.startsAt).toLocaleString('en-GH',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'})} · ${slot.remaining} left</option>`).join('')}</select>`:''}</fieldset>` : '';
  return `<div class="guest-modal-backdrop"><dialog class="guest-checkout" aria-labelledby="checkout-title"><button class="guest-close" data-guest="close" aria-label="Close checkout">×</button><span class="guest-eyebrow">YOUR ORDER</span><h2 id="checkout-title">Review and send</h2><div class="guest-checkout-lines">${cartRows().map(row=>`<div><span>${row.quantity} × ${escape(row.item.name)}${row.extras.length ? `<small>${escape(row.extras.map(extra => extra.name).join(', '))}</small>` : ''}</span><strong>${money(row.quantity * row.unitPricePesewas)}</strong><button type="button" class="review-remove" data-remove-cart="${escape(row.key)}" aria-label="Remove one ${escape(row.item.name)}" ${state.pendingCheckout || state.busy ? 'disabled' : ''}>−</button></div>`).join('')}</div><div class="guest-total"><span>Total</span><strong>${money(total())}</strong></div>${state.error?`<div class="guest-inline-error">${escape(state.error)}</div>`:''}${state.menuChanged ? '<button class="guest-button" type="button" data-guest="refresh-order-menu">Refresh menu and prices</button>' : ''}<form data-guest-form="order">${schedule}<label>Your name<input name="guestName" autocomplete="name" required maxlength="80" value="${escape(draft.guestName ?? state.session?.guestName ?? '')}" ${state.session?'readonly':''} placeholder="Name for the order" /></label><label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required value="${escape(draft.phone ?? state.session?.phone ?? '')}" ${state.session?'readonly':''} placeholder="e.g. 024 000 0000" /></label><label>Email for Paystack receipt <span>Required for Mobile Money</span><input name="email" type="email" autocomplete="email" required value="${escape(draft.email ?? state.session?.email ?? '')}" placeholder="you@example.com" /></label><label>Note for the kitchen <span>Optional</span><textarea name="note" maxlength="400" placeholder="Allergies or preparation requests"></textarea></label><fieldset><legend>Payment</legend>${momo?'<label class="guest-radio"><input type="radio" name="paymentMethod" value="MOMO" checked /> Pay with Paystack Mobile Money</label>':''}<label class="guest-radio"><input type="radio" name="paymentMethod" value="CASH" ${momo?'':'checked'} /> Pay manually at the counter</label></fieldset>${momo&&!isPickup?'<p class="guest-legal">To split unpaid table orders together, choose pay manually. After everyone has ordered, open the table bill and create personal payment links.</p>':''}${momo?`<label>Mobile Money network<select name="provider"><option value="mtn">MTN Mobile Money</option><option value="vod">Telecel Cash</option><option value="atl">AirtelTigo Money</option></select></label>`:''}${sms?`<label class="guest-consent"><input type="checkbox" name="smsOptIn" /> I agree to receive SMS updates about this order. Message and data rates may apply.</label>`:''}<button class="guest-button guest-submit" type="submit" ${state.busy || state.menuChanged ? 'disabled' : ''}>${state.busy?'Sending order…':state.pendingCheckout?'Retry order':'Place order · '+money(total())}</button>${momo?'<p class="guest-legal">Paystack sends an approval prompt to your phone. The order reaches the kitchen after payment is verified.</p>':''}</form></dialog></div>`;
}
function renderOrder() {
  const order = state.order;
  const paid = order.paymentStatus === 'succeeded' || order.paymentStatus === 'due';
  const splitPending = ['split_pending','partially_paid'].includes(order.paymentStatus);
  const pickupTime = order.pickupAt ? new Date(order.pickupAt).toLocaleString('en-GH',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Africa/Accra'}) : '';
  const sessionOrders = state.session?.orders || [];
  return `<section class="guest-order-status"><span class="guest-eyebrow">${paid?'ORDER RECEIVED':splitPending?'BILL SPLIT':'PAYMENT STATUS'}</span><h2>${escape(order.orderNumber || 'Your order')}</h2><p>${paid?'The restaurant has received your order. Keep this screen open for updates.':splitPending?'Share the payment links with your group. Each person can approve their own MoMo prompt.':escape(order.paymentPromptText || 'Approve the Mobile Money prompt on your phone. We’re checking the payment status.')}</p>${isPickup&&pickupTime?`<p><strong>Pickup time:</strong> ${escape(pickupTime)}</p>`:''}<div class="guest-order-total"><span>${escape(order.status || 'pending_payment').replaceAll('_',' ')}</span><strong>${money(order.totalPesewas)}</strong></div>${sessionOrders.length?`<div class="guest-session-orders"><strong>Your table orders (${sessionOrders.length})</strong>${sessionOrders.map(row=>`<div><span>${escape(row.orderNumber)} · ${escape(row.status||'placed').replaceAll('_',' ')}</span><b>${money(row.totalPesewas)}</b></div>`).join('')}</div>`:''}<button class="guest-button game-launch" data-guest="play-game">${state.game?.completed?'Play another quick game':'Play while you wait'}</button>${!paid&&!splitPending?`<button class="guest-button" data-guest="check-status">Check payment status</button>`:''}${!isPickup&&state.menu?.paymentOptions?.momo&&order.paymentStatus==='due'?`<button class="guest-button" data-guest="open-split">Split this order</button>`:''}${!isPickup&&state.session?.sessionToken?`<button class="guest-button" data-guest="open-table-bill">${state.menu?.paymentOptions?.momo?'View / split table bill':'View table bill'}</button>`:''}${!isPickup?`<button class="guest-button" data-guest="add-more">Add more to this table</button><button class="guest-text-button" data-guest="switch-guest">Switch guest</button>`:`<button class="guest-text-button" data-guest="new-order">Back to menu</button>`}</section>`;
}
function makePlateGame() {
  const symbols = ['🍕','🍔','🍰','🥤'];
  const cards = [...symbols, ...symbols].map((symbol,id)=>({id,symbol}));
  for(let i=cards.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[cards[i],cards[j]]=[cards[j],cards[i]];}
  state.game={cards,flipped:[],matched:[],moves:0,seconds:0,completed:false,newBest:false,best:Number(localStorage.getItem(`kora-game-best:${state.session?.sessionId||state.order?.orderId}`)||0)};
  startGameTimer();
}
function startGameTimer(){if(!state.gameOpen||state.game?.completed||state.gameTimer)return;state.gameTimer=setInterval(()=>{if(state.game){state.game.seconds++;render();}},1000);}
function renderGame(){
  const game=state.game;
  if(!game)return '';
  return `<div class="guest-modal-backdrop game-backdrop"><section class="plate-game"><button class="guest-close" data-game="close" aria-label="Close game">×</button><span class="guest-eyebrow">WHILE YOU WAIT</span><h2>Plate Match</h2><p>Find all four pairs. Your order keeps cooking while you play.</p><div class="game-stats"><span>${game.moves} moves</span><span>${Math.floor(game.seconds/60)}:${String(game.seconds%60).padStart(2,'0')}</span>${game.best?`<span>Best: ${game.best} moves</span>`:''}</div><div class="plate-grid">${game.cards.map((card,index)=>{const shown=game.flipped.includes(index)||game.matched.includes(index);return `<button class="plate-card ${shown?'revealed':''} ${game.matched.includes(index)?'matched':''}" data-game-card="${index}" aria-label="${shown?`Card ${index+1} ${card.symbol}`:`Hidden card ${index+1}`}" ${game.matched.includes(index)||game.flipped.includes(index)||game.completed?'disabled':''}>${shown?card.symbol:'?'}</button>`;}).join('')}</div>${game.completed?`<div class="game-win"><strong>All pairs matched!</strong><span>${game.moves} moves · ${Math.floor(game.seconds/60)}:${String(game.seconds%60).padStart(2,'0')}</span>${game.newBest?'<small>New personal best</small>':''}<button class="guest-button" data-game="again">Play again</button></div>`:`<small class="game-footnote">Just for fun. No points affect your bill or order.</small>`}</section></div>`;
}
function renderSplitDialog() {
  if (state.splitShares) return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close-split">×</button><span class="guest-eyebrow">BILL SPLIT CREATED</span><h2>Share the payment links</h2><p>Send each person their own secure link. They can open it without creating an account and pay their share with MoMo.</p>${state.splitShares.map((share,index)=>`<div class="bill-share-link"><div><strong>${escape(share.guestName)} · ${money(share.amountPesewas)}</strong><small>Order ${escape(state.order?.orderNumber||'')}</small></div><div class="bill-share-actions"><button class="secondary-button" data-share-bill="${escape(share.token)}">WhatsApp</button><button class="secondary-button" data-copy-bill="${escape(share.token)}">${state.copiedBillToken===share.token?'Copied':'Copy link '+(index+1)}</button></div></div>`).join('')}<button class="guest-text-button" data-guest="close-split">Done</button></section></div>`;
  const fields = Array.from({length:state.splitCount},(_,index)=>`<fieldset class="bill-person"><legend>Person ${index+1}</legend><label>Name<input name="guestName${index}" required maxlength="80" value="${index===0?escape(state.order?.guestName||''):''}" placeholder="Name" /></label><label>Phone<input name="phone${index}" required type="tel" inputmode="tel" value="${index===0?escape(state.order?.phone||''):''}" placeholder="024 000 0000" /></label><label>Email<input name="email${index}" required type="email" value="${index===0?escape(state.order?.email||''):''}" placeholder="you@example.com" /></label>${state.splitMode==='CUSTOM'?`<label>Share amount (GH₵)<input name="amount${index}" required type="number" min="0.01" step="0.01" placeholder="0.00" /></label>`:''}</fieldset>`).join('');
  return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close-split">×</button><span class="guest-eyebrow">SPLIT ORDER ${escape(state.order?.orderNumber||'')}</span><h2>${money(state.order?.totalPesewas)} bill</h2>${state.error?`<div class="guest-inline-error">${escape(state.error)}</div>`:''}<form data-bill-split-form><label>Split style<select name="mode"><option value="EQUAL" ${state.splitMode==='EQUAL'?'selected':''}>Split equally</option><option value="CUSTOM" ${state.splitMode==='CUSTOM'?'selected':''}>Set each share amount</option></select></label><label>Number of people<select name="count">${Array.from({length:9},(_,i)=>i+2).map(n=>`<option value="${n}" ${n===state.splitCount?'selected':''}>${n} people</option>`).join('')}</select></label>${fields}<button class="guest-button guest-submit" type="submit" ${state.busy?'disabled':''}>${state.busy?'Creating share links…':'Create bill links'}</button><p class="guest-legal">Equal amounts are calculated by the server. Custom amounts must total exactly ${money(state.order?.totalPesewas)}. Each person pays by Ghana Mobile Money.</p></form></section></div>`;
}
function renderTableBillDialog() {
  if(state.busy&&!state.tableBill)return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close-table-bill">×</button><span class="guest-eyebrow">TABLE SESSION BILL</span><h2>Loading the table bill…</h2><p>Checking unpaid orders from this table.</p></section></div>`;
  const bill=state.tableBill||{};
  if(state.splitShares)return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close-table-bill">×</button><span class="guest-eyebrow">TABLE BILL LINKS CREATED</span><h2>${escape(bill.tableLabel||'Table')} · ${money(bill.totalPesewas)}</h2><p>Send each person their own link. Each link is limited to that person’s share.</p>${state.splitShares.map((share,index)=>`<div class="bill-share-link"><div><strong>${escape(share.guestName)} · ${money(share.amountPesewas)}</strong><small>${escape(bill.tableLabel||'Table')} bill</small></div><div class="bill-share-actions"><button class="secondary-button" data-share-bill="${escape(share.token)}">WhatsApp</button><button class="secondary-button" data-copy-bill="${escape(share.token)}">${state.copiedBillToken===share.token?'Copied':'Copy link '+(index+1)}</button></div></div>`).join('')}<button class="guest-text-button" data-guest="close-table-bill">Done</button></section></div>`;
  const blocked=Boolean(bill.blockedOrders?.length);
  const people=state.tableBillPeople;
  const val=name=>escape(state.tableBillDraft?.[name]||'');
  const participantFields=Array.from({length:people},(_,i)=>`<fieldset class="bill-person"><legend>Person ${i+1}</legend><label>Name<input name="guestName${i}" required maxlength="80" value="${val(`guestName${i}`)||escape(i===0?state.order?.guestName||'':'')}" placeholder="Name" /></label><label>Phone<input name="phone${i}" required type="tel" inputmode="tel" value="${val(`phone${i}`)||escape(i===0?state.order?.phone||'':'')}" placeholder="024 000 0000" /></label><label>Email<input name="email${i}" required type="email" value="${val(`email${i}`)||escape(i===0?state.order?.email||'':'')}" placeholder="Email for Paystack" /></label>${state.tableBillMode==='CUSTOM'?`<label>Share amount (GH₵)<input name="amount${i}" required type="number" min="0.01" step="0.01" value="${val(`amount${i}`)}" placeholder="0.00" /></label>`:''}</fieldset>`).join('');
  const itemAssignments=state.tableBillMode==='ITEMS'?`<section class="table-bill-items"><h3>Assign each order line</h3><p>Every unpaid line must go to one person. Quantities on a line stay together.</p>${(bill.items||[]).map((item,index)=>`<label class="table-bill-item"><span><strong>${Number(item.quantity)} × ${escape(item.name)}${item.modifierText ? ` · ${escape(item.modifierText)}` : ''}</strong><small>${escape(item.guestName)} · ${escape(item.orderNumber)} · ${money(item.lineTotalPesewas)}</small></span><select name="owner${index}">${Array.from({length:people},(_,i)=>`<option value="${i}" ${String(state.tableBillDraft?.[`owner${index}`]||'0')===String(i)?'selected':''}>Person ${i+1}</option>`).join('')}</select></label>`).join('')}</section>`:'';
  const orderRows=(bill.orders||[]).map(order=>`<div class="table-bill-order"><span>${escape(order.orderNumber)} · ${escape(order.guestName)}</span><strong>${money(order.totalPesewas)}</strong></div>`).join('');
  return `<div class="guest-modal-backdrop"><section class="guest-checkout"><button class="guest-close" data-guest="close-table-bill">×</button><span class="guest-eyebrow">TABLE SESSION BILL</span><h2>${escape(bill.tableLabel||'Table')} · ${money(bill.totalPesewas||0)} due</h2><p>Unpaid counter orders from everyone’s named session are combined here.</p>${orderRows?`<div class="table-bill-order-list">${orderRows}</div>`:''}${blocked?`<div class="guest-inline-error">Some table orders already have a payment in progress (${bill.blockedOrders.map(escape).join(', ')}). Complete or cancel those payments before splitting this bill.</div>`:''}${!bill.hasOpenSession?'<div class="guest-inline-error">There is no active table session with unpaid orders.</div>':''}${state.error?`<div class="guest-inline-error">${escape(state.error)}</div>`:''}${state.menu?.paymentOptions?.momo?`<form data-table-bill-form><label>Split style<select name="tableBillMode"><option value="EQUAL" ${state.tableBillMode==='EQUAL'?'selected':''}>Split equally</option><option value="CUSTOM" ${state.tableBillMode==='CUSTOM'?'selected':''}>Custom amounts</option><option value="ITEMS" ${state.tableBillMode==='ITEMS'?'selected':''}>Assign whole order lines</option></select></label><label>Number of people<select name="tableBillPeople">${Array.from({length:9},(_,i)=>i+2).map(n=>`<option value="${n}" ${n===people?'selected':''}>${n} people</option>`).join('')}</select></label>${participantFields}${itemAssignments}<button class="guest-button guest-submit" type="submit" ${state.busy||blocked||!bill.hasOpenSession||!(bill.totalPesewas>0)?'disabled':''}>${state.busy?'Preparing links…':'Create personal payment links'}</button><p class="guest-legal">Each person gets a private link and pays only their share by Ghana Mobile Money. Custom shares must total ${money(bill.totalPesewas||0)}. Item assignment gives each whole order line to one person.</p></form>`:'<p>Settle this bill with staff at the counter.</p>'}</section></div>`;
}
function renderBillShare() {
  const bill = state.bill;
  if (!bill) return '';
  const paid = bill.paymentStatus === 'succeeded';
  const { momo = false, sms = false } = bill.paymentOptions || {};
  return `<main class="guest-page"><header class="guest-header"><div class="guest-brand">kora<span>table</span></div><span class="guest-table">Bill share</span></header><section class="guest-welcome"><span class="guest-eyebrow">${escape(bill.restaurantName||'Restaurant')}</span><h1>Pay your share</h1><p>Order ${escape(bill.orderNumber||'')}</p></section><section class="guest-order-status"><span class="guest-eyebrow">${paid?'PAYMENT COMPLETE':'YOUR SHARE'}</span><h2>${escape(bill.guestName)}</h2><div class="guest-order-total"><span>${paid?'Paid':'Amount due'}</span><strong>${money(bill.amountPesewas)}</strong></div>${bill.items?.length?`<div class="guest-checkout-lines">${bill.items.map(item=>`<div><span>${Number(item.quantity)} × ${escape(item.name)}${item.modifierText ? ` · ${escape(item.modifierText)}` : ''}</span><strong>${money(item.lineTotalPesewas)}</strong></div>`).join('')}</div>`:''}${paid?'<p>Your payment is confirmed. The restaurant has the payment update.</p>':!momo?'<p>Mobile Money is currently unavailable. Ask restaurant staff for help with this share.</p>':`<form data-bill-share-form><label>Mobile Money network<select name="provider"><option value="mtn">MTN Mobile Money</option><option value="vod">Telecel Cash</option><option value="atl">AirtelTigo Money</option></select></label>${sms?'<label class="guest-consent"><input type="checkbox" name="smsOptIn" /> Send me an SMS receipt for this payment.</label>':''}<button class="guest-button guest-submit" type="submit" ${state.busy?'disabled':''}>${state.busy?'Starting payment…':'Pay '+money(bill.amountPesewas)+' with MoMo'}</button><p class="guest-legal">An approval prompt will be sent to the phone number assigned to this share. Confirm the amount before approving.</p></form>`}${state.error?`<div class="guest-inline-error">${escape(state.error)}</div>`:''}${state.paymentPromptText?`<p>${escape(state.paymentPromptText)}</p>`:''}</section><footer class="guest-footer">Powered by Kora Table · Paystack Ghana</footer></main>`;
}
async function loadMenu() {
  if (isBillShare) {
    state.bill = await command('getBillShare', { billToken });
  } else if (isPickup) {
    if (!pickupSlug) throw new Error('This pickup link is incomplete.');
    state.menu = await command('getPickupMenu', { slug: pickupSlug });
    if (state.menu.pickup?.asapEnabled === false) state.pickupMode = 'SCHEDULED';
    if (state.menu.pickup?.scheduledEnabled === false) state.pickupMode = 'ASAP';
    state.pickupSlotId ||= state.menu.pickup?.slots?.[0]?.id || '';
    if (!state.menu.pickup?.slots?.length) throw new Error('There are no pickup times currently available. Please contact the restaurant.');
  } else {
    if (!token) throw new Error('This table link is incomplete. Scan the QR code again.');
    state.menu = await command('getGuestMenu', { tableToken: token });
    const saved = localStorage.getItem(diningSessionStorageKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const session = await command('getDiningSession', { sessionToken: parsed.sessionToken });
        state.session = { ...session, sessionToken: parsed.sessionToken };
      } catch { localStorage.removeItem(diningSessionStorageKey); state.session = null; }
    }
  }
  state.error = '';
  render();
}
async function checkStatus() {
  if (!state.order?.orderId) return;
  const status = await command('getGuestOrderStatus', isPickup ? { orderToken: state.order.orderToken, orderId: state.order.orderId } : { tableToken: token, orderId: state.order.orderId });
  state.order = { ...state.order, ...status };
  if (state.session?.sessionToken) state.session = { ...await command('getDiningSession', { sessionToken: state.session.sessionToken }), sessionToken: state.session.sessionToken };
  render();
}
app.addEventListener('submit', async event => {
  const extrasForm = event.target.closest('[data-guest-form="extras"]');
  if (extrasForm) {
    event.preventDefault();
    const item = state.menu?.menuItems.find(row => row.id === state.extraItemId);
    if (item) changeCart(cartKey(item.id, new FormData(extrasForm).getAll('extraId')), 1);
    closeExtras();
    return;
  }
  const tableBillForm = event.target.closest('[data-table-bill-form]');
  if (tableBillForm) {
    event.preventDefault();state.busy=true;state.error='';const data=Object.fromEntries(new FormData(tableBillForm).entries());render();
    try {
      const participants=Array.from({length:state.tableBillPeople},(_,index)=>({guestName:data[`guestName${index}`],phone:data[`phone${index}`],email:data[`email${index}`],...(data.tableBillMode==='CUSTOM'?{amountPesewas:Math.round(Number(data[`amount${index}`])*100)}:{})}));
      const itemAssignments=data.tableBillMode==='ITEMS'?(state.tableBill.items||[]).map((item,index)=>({orderId:item.orderId,itemIndex:item.itemIndex,participantIndex:Number(data[`owner${index}`])})):[];
      const result=await command('createTableBillShares',{tableToken:token,tableSessionId:state.tableBill.tableSessionId,mode:data.tableBillMode,participants,itemAssignments});
      state.tableBill={...state.tableBill,...result};state.splitShares=result.shares;state.tableBillDraft={};state.busy=false;render();
    } catch(error){state.busy=false;state.error=error.message||'Could not create table bill links.';render();}
    return;
  }
  const shareForm = event.target.closest('[data-bill-share-form]');
  if (shareForm) {
    event.preventDefault(); state.busy = true; state.error = ''; render();
    const data = Object.fromEntries(new FormData(shareForm).entries());
    try {
      const payment = await command('initializeBillShareMomo', { billToken, provider: data.provider, smsOptIn: data.smsOptIn === 'on' });
      state.paymentPromptText = payment.message || 'Approve the Mobile Money prompt on your phone.';
      state.busy = false; render();
      state.timer = setInterval(async () => { try { state.bill = await command('getBillShare', { billToken }); render(); if (state.bill.paymentStatus === 'succeeded') clearInterval(state.timer); } catch {} }, 6000);
    } catch (error) { state.busy = false; state.error = error.message || 'Could not start payment.'; render(); }
    return;
  }
  const splitForm = event.target.closest('[data-bill-split-form]');
  if (splitForm) {
    event.preventDefault(); state.busy = true; state.error = ''; render();
    const data = Object.fromEntries(new FormData(splitForm).entries());
    try {
      const participants = Array.from({length:state.splitCount},(_,index)=>({guestName:data[`guestName${index}`],phone:data[`phone${index}`],email:data[`email${index}`],...(data.mode==='CUSTOM'?{amountPesewas:Math.round(Number(data[`amount${index}`])*100)}:{})}));
      const result = await command('createBillShares', { tableToken: token, orderId: state.order.orderId, mode: data.mode, participants });
      state.splitShares = result.shares; state.order.paymentStatus = 'split_pending'; state.busy = false; render();
    } catch (error) { state.busy = false; state.error = error.message || 'Could not create bill shares.'; render(); }
    return;
  }
  const form = event.target.closest('[data-guest-form="order"]');
  if (!form) return;
  event.preventDefault();
  if (state.busy || state.menuChanged) return;
  const data = Object.fromEntries(new FormData(form).entries());
  if (!state.pendingCheckout) state.checkoutDraft = data;
  state.busy = true;
  state.error = '';
  render();
  try {
    if (!state.pendingCheckout) {
      const payload = { guestName: data.guestName, phone: data.phone, email: data.email, note: data.note, paymentMethod: data.paymentMethod, smsOptIn: data.smsOptIn === 'on', items: cartRows().map(row => ({ itemId: row.item.id, quantity: row.quantity, extraIds: row.extraIds, unitPricePesewas: row.unitPricePesewas })) };
      let guestSessionToken = state.session?.sessionToken || '';
      if (!isPickup && !guestSessionToken) {
        const joined = await command('joinDiningSession', { tableToken: token, guestName: data.guestName, phone: data.phone, email: data.email });
        guestSessionToken = joined.sessionToken;
        state.session = { ...joined };
        localStorage.setItem(diningSessionStorageKey, JSON.stringify({ sessionToken: guestSessionToken }));
      }
      state.pendingCheckout = {
        payload: {
          ...payload,
          checkoutId: crypto.randomUUID(),
          ...(isPickup ? { slug: pickupSlug, mode: data.pickupMode || 'ASAP', slotId: data.slotId || state.pickupSlotId } : { tableToken: token, guestSessionToken }),
        },
        provider: data.provider,
      };
    }
    const { payload, provider } = state.pendingCheckout;
    const created = await command(isPickup ? 'submitPickupOrder' : 'submitGuestOrder', payload);
    state.order = { ...created, status: created.status, paymentStatus: created.paymentMethod === 'CASH' ? 'due' : 'pending' };
    state.pendingCheckout = null;
    state.checkoutDraft = {};
    state.cart.clear();
    state.checkoutOpen = false;
    state.busy = false;
    render();
    if (payload.guestSessionToken) {
      command('getDiningSession', { sessionToken: payload.guestSessionToken }).then(session => {
        if (state.session?.sessionToken !== payload.guestSessionToken) return;
        state.session = { ...session, sessionToken: payload.guestSessionToken };
        render();
      }).catch(() => {});
    }
    if (created.paymentMethod === 'MOMO') {
      try {
        const lookup = isPickup ? { orderToken: created.orderToken } : { tableToken: token };
        const payment = await command('initializePaystackMomo', { ...lookup, orderId: created.orderId, provider });
        if (state.order?.orderId === created.orderId) state.order.paymentPromptText = payment.message || '';
      } catch (error) {
        state.error = error.message || 'We could not start the Mobile Money prompt. Ask staff for help.';
      }
      await checkStatus().catch(() => {});
      if (state.timer) clearInterval(state.timer);
      state.timer = setInterval(() => checkStatus().catch(() => {}), 6000);
      render();
    }
  } catch (error) {
    state.busy = false;
    const code = String(error.code || '').replace('functions/', '');
    if (['invalid-argument', 'permission-denied', 'not-found', 'failed-precondition'].includes(code)) {
      state.pendingCheckout = null;
    }
    if (error.details?.reason === 'MENU_CHANGED') state.menuChanged = true;
    if (error.details?.reason === 'TABLE_SESSION_CLOSED') {
      state.session = null;
      localStorage.removeItem(diningSessionStorageKey);
    }
    state.error = state.pendingCheckout
      ? 'We couldn’t confirm your order. Retry to check or resend the original order.'
      : error.message || 'We could not send your order.';
    render();
  }
});
app.addEventListener('change', event => {
  if (event.target.form?.matches('[data-guest-form="extras"]')) {
    const item = state.menu?.menuItems.find(row => row.id === state.extraItemId);
    const selected = new Set(new FormData(event.target.form).getAll('extraId'));
    const result = app.querySelector('[data-extras-total]');
    if (item && result) result.textContent = money(item.pricePesewas + item.extras.filter(extra => selected.has(extra.id)).reduce((sum, extra) => sum + extra.pricePesewas, 0));
    return;
  }
  if (event.target?.form?.matches('[data-table-bill-form]')) {
    state.tableBillDraft=Object.fromEntries(new FormData(event.target.form).entries());
    if(event.target.name==='tableBillMode')state.tableBillMode=event.target.value;
    if(event.target.name==='tableBillPeople')state.tableBillPeople=Number(event.target.value);
    render();return;
  }
  if (event.target?.name === 'mode' && event.target.form?.matches('[data-bill-split-form]')) { state.splitMode = event.target.value; render(); return; }
  if (event.target?.name === 'count' && event.target.form?.matches('[data-bill-split-form]')) { state.splitCount = Number(event.target.value); render(); return; }
  if (event.target?.name === 'pickupMode') {
    state.pickupMode = event.target.value;
    const slot = event.target.form?.elements.namedItem('slotId');
    if (slot) slot.disabled = state.pickupMode !== 'SCHEDULED';
    return;
  }
  if (event.target?.name === 'slotId') { state.pickupSlotId = event.target.value; return; }
  if (event.target?.name !== 'paymentMethod') return;
  const form = event.target.form;
  const email = form?.elements.namedItem('email');
  const provider = form?.elements.namedItem('provider');
  if (email) email.required = event.target.value === 'MOMO';
  if (provider) provider.disabled = event.target.value !== 'MOMO';
});
app.addEventListener('click', async event => {
  const gameControl=event.target.closest('[data-game]')?.dataset.game;
  if(gameControl==='close'){state.gameOpen=false;if(state.gameTimer)clearInterval(state.gameTimer);state.gameTimer=null;render();return;}
  if(gameControl==='again'){makePlateGame();render();return;}
  const gameCard=event.target.closest('[data-game-card]');
  if(gameCard&&state.game&&!state.game.completed){
    const index=Number(gameCard.dataset.gameCard),game=state.game;
    if(game.flipped.includes(index)||game.matched.includes(index)||game.flipped.length>=2)return;
    game.flipped.push(index);
    if(game.flipped.length===2){
      game.moves++;
      const [first,second]=game.flipped;
      if(game.cards[first].symbol===game.cards[second].symbol){
        game.matched.push(first,second);game.flipped=[];
        if(game.matched.length===game.cards.length){game.completed=true;if(state.gameTimer)clearInterval(state.gameTimer);state.gameTimer=null;const key=`kora-game-best:${state.session?.sessionId||state.order?.orderId}`;if(!game.best||game.moves<game.best){game.best=game.moves;game.newBest=true;localStorage.setItem(key,String(game.moves));}}
      }else{const activeGame=game;render();setTimeout(()=>{if(state.game===activeGame){state.game.flipped=[];render();}},700);return;}
    }
    render();return;
  }
  const copyBill = event.target.closest('[data-copy-bill]');
  if (copyBill) { try { await navigator.clipboard.writeText(`${location.origin}/?bill=${encodeURIComponent(copyBill.dataset.copyBill)}`); state.copiedBillToken=copyBill.dataset.copyBill; render(); } catch { state.error='Could not copy the link. Try again or copy it from the browser address bar.'; render(); } return; }
  const shareBill = event.target.closest('[data-share-bill]');
  if (shareBill) {
    const share=state.splitShares?.find(row=>row.token===shareBill.dataset.shareBill);if(!share)return;
    const link=`${location.origin}/?bill=${encodeURIComponent(share.token)}`;
    const billName=state.tableBillOpen?`${state.tableBill?.tableLabel||'table'} bill`:`order ${state.order?.orderNumber||''}`;
    const message=`Hi ${share.guestName}, your share for the ${billName} is ${money(share.amountPesewas)}. Pay securely with Mobile Money here: ${link}`;
    const digits=String(share.phone||'').replace(/\D/g,'');
    const waPhone=digits.startsWith('0')&&digits.length===10?`233${digits.slice(1)}`:digits;
    const popup=window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`,'_blank');
    if(popup)popup.opener=null;else toast('WhatsApp was blocked. Copy the link and send it to the guest.');
    return;
  }
  const category = event.target.closest('[data-category]');
  if (category) {
    if (state.category === category.dataset.category) return;
    state.category = category.dataset.category;
    state.animateMenu = true;
    render();
    [...app.querySelectorAll('[data-category]')].find(button => button.dataset.category === state.category)?.focus({ preventScroll: true });
    return;
  }
  const customize = event.target.closest('[data-customize]');
  if (customize && !state.pendingCheckout) { state.extraItemId = customize.dataset.customize; render(); return; }
  const remove = event.target.closest('[data-remove-cart]');
  if (remove && !state.pendingCheckout) {
    const form = app.querySelector('[data-guest-form="order"]');
    if (form) state.checkoutDraft = Object.fromEntries(new FormData(form));
    changeCart(remove.dataset.removeCart, -1);
    if (!cartRows().length) state.checkoutOpen = false;
    render();
    return;
  }
  const cart = event.target.closest('[data-cart]');
  if (cart && !state.pendingCheckout) {
    changeCart(cartKey(cart.dataset.item), cart.dataset.cart === 'plus' ? 1 : -1);
    render();
    [...app.querySelectorAll('[data-cart]')].find(button => button.dataset.item === cart.dataset.item && button.dataset.cart === cart.dataset.cart)?.focus({ preventScroll: true });
    return;
  }
  const request = event.target.closest('[data-request]');
  if (request) { state.requestBusy=true; render(); try { await command('submitGuestServiceRequest',{tableToken:token,guestSessionToken:state.session?.sessionToken,requestType:request.dataset.request}); state.error='Your request was sent to the restaurant team.'; } catch(error){state.error=error.message||'Request could not be sent.';} state.requestBusy=false;render();return; }
  const action = event.target.closest('[data-guest]')?.dataset.guest;
  if (action === 'refresh-order-menu') {
    if (state.busy) return;
    const form = app.querySelector('[data-guest-form="order"]');
    if (form) state.checkoutDraft = Object.fromEntries(new FormData(form));
    state.busy = true;
    try {
      await loadMenu();
      const available = new Set(cartRows().map(row => row.key));
      const removed = [...state.cart.keys()].filter(key => !available.has(key));
      removed.forEach(key => state.cart.delete(key));
      state.menuChanged = false;
      state.checkoutOpen = Boolean(state.cart.size);
      state.error = removed.length ? 'Unavailable selections were removed. Review your cart before ordering.' : 'Menu prices refreshed. Review the total before ordering.';
    } catch {
      state.error = 'Couldn’t refresh the menu. Please try again.';
    } finally {
      state.busy = false;
      render();
    }
    return;
  }
  if (action === 'close-extras') { closeExtras(); return; }
  if(action==='play-game'){state.gameOpen=true;if(!state.game||state.game.completed)makePlateGame();else startGameTimer();render();return;}
  if(action==='open-table-bill'){
    state.busy=true;state.error='';state.tableBill=null;state.tableBillOpen=true;render();
    try{state.tableBill=await command('getTableSessionBill',{tableToken:token});state.tableBillOpen=true;state.tableBillMode='EQUAL';state.tableBillPeople=2;state.tableBillDraft={};state.splitShares=null;state.copiedBillToken='';state.busy=false;render();}
    catch(error){state.busy=false;state.error=error.message||'Could not load the table bill.';render();}
    return;
  }
  if(action==='close-table-bill'){state.tableBillOpen=false;state.tableBill=null;state.tableBillDraft={};state.splitShares=null;state.error='';render();return;}
  if (action==='open-split') {state.splitOpen=true;state.splitShares=null;state.splitMode='EQUAL';state.splitCount=2;state.copiedBillToken='';state.error='';render();}
  if (action==='close-split') {state.splitOpen=false;state.splitShares=null;state.error='';render();}
  if (action==='add-more') {state.order=null;state.cart.clear();state.error='';render();}
  if (action==='switch-guest' && !state.pendingCheckout) {localStorage.removeItem(diningSessionStorageKey);state.session=null;state.order=null;state.cart.clear();state.error='';render();}
  if (action==='checkout') {state.checkoutOpen=true;state.error='';render();}
  if (action==='close') closeCheckout();
  if (action==='reload') {state.error='';render();loadMenu().catch(error=>{state.error=error.message;render();});}
  if (action==='check-status') {try{await checkStatus();}catch(error){state.error=error.message;render();}}
  if (action==='new-order') {if(state.timer)clearInterval(state.timer);state.timer=null;state.order=null;state.error='';render();}
});

export function startGuest() {
  render();
  loadMenu().catch(error=>{state.error=error.message||'Unable to load this restaurant menu.';render();});
}

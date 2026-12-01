import { hasFirebaseConfig, observeAuth, signIn, createAccount, resendVerification, signOut, watchMemberships, watchBranch, command } from './firebase-client.js';

const icons = {
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  floor: '<path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"/>',
  receipt: '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2z"/><path d="M8 8h8M8 12h8M8 16h4"/>',
  chef: '<path d="M6 12a4 4 0 0 1 .2-8A5 5 0 0 1 16 5a3.5 3.5 0 0 1 2 6.4V20H6z"/><path d="M6 14h12"/>',
  bag: '<path d="M5 8h14l1 12H4z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m19 14 2 1-2 4-2-1a8 8 0 0 1-2 1l-.4 2h-4L10 19a8 8 0 0 1-2-1l-2 1-2-4 2-1a8 8 0 0 1 0-2l-2-1 2-4 2 1a8 8 0 0 1 2-1l.4-2h4l.4 2a8 8 0 0 1 2 1l2-1 2 4-2 1a8 8 0 0 1 0 2z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m18 6-12 12M6 6l12 12"/>',
  logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 9h18M16 14h2"/>',
  wifi: '<path d="M5 9a11 11 0 0 1 14 0M8 12a6.5 6.5 0 0 1 8 0m-5 4h.01"/>',
  message: '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>',
  edit: '<path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15z"/>',
};
const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.grid}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const app = document.querySelector('#app');
const money = pesewas => `GH₵ ${(Number(pesewas || 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dateTime = value => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  return date && !Number.isNaN(date.valueOf()) ? new Intl.DateTimeFormat('en-GH', { hour: 'numeric', minute: '2-digit' }).format(date) : '—';
};
const dateAge = value => {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.valueOf())) return '—';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  return minutes < 1 ? 'Just now' : `${minutes} min ago`;
};

const state = {
  phase: 'loading', page: 'overview', authMode: 'signin', user: null, memberships: [], activeMembership: null,
  tenantId: null, branchId: null, branch: null, tables: [], orders: [], kitchenTickets: [],
  serviceRequests: [], menuItems: [], requestsLoaded: false, firebaseError: '', uiError: '', busy: false, soundEnabled: true,
  showNotifications: false, tableQr: null, unsubAuth: null, unsubMemberships: null, unsubBranch: null,
};
const navGroups = [
  { label: 'SERVICE', items: [['overview', 'Overview', 'grid'], ['floor', 'Floor & tables', 'floor'], ['orders', 'Orders', 'receipt'], ['kitchen', 'Kitchen display', 'chef'], ['pickup', 'Pickup orders', 'bag']] },
  { label: 'MANAGE', items: [['menu', 'Menu & availability', 'menu'], ['team', 'Team & reports', 'users'], ['settings', 'Settings', 'settings']] },
];
const pageTitles = { overview: 'Overview', floor: 'Floor & tables', orders: 'Orders', kitchen: 'Kitchen display', pickup: 'Pickup orders', menu: 'Menu & availability', team: 'Team & reports', settings: 'Settings' };

function toast(message, error = false) {
  const root = document.querySelector('#toast-root');
  const item = document.createElement('div');
  item.className = `toast ${error ? 'toast-error' : ''}`;
  item.innerHTML = `${icon(error ? 'close' : 'check', 16)}<span>${esc(message)}</span>`;
  root.append(item);
  setTimeout(() => item.classList.add('toast-out'), 2800);
  setTimeout(() => item.remove(), 3200);
}
function setError(message) { state.uiError = message || ''; render(); }
function clearError() { state.uiError = ''; }
function renderSetup() {
  return `<main class="auth-shell"><div class="auth-brand"><div class="brand-mark">${icon('chef', 19)}</div><div><strong>kora<span>table</span></strong><small>RESTAURANT OPERATIONS</small></div></div><section class="auth-card"><span class="eyebrow">WORKSPACE SETUP</span><h1>Connect your Firebase project</h1><p class="auth-copy">This workspace has no Firebase Web App configuration yet. Add the real project values to <code>public/firebase-config.js</code> to enable staff sign-in and live restaurant data.</p><div class="setup-checklist"><div><span>1</span><div><strong>Register a Firebase Web App</strong><small>Use the Firebase project that will own this restaurant platform.</small></div></div><div><span>2</span><div><strong>Enable Authentication and Firestore</strong><small>Email/password sign-in is used for restaurant staff.</small></div></div><div><span>3</span><div><strong>Deploy rules and backend functions</strong><small>Client writes are blocked; orders and staff actions must use trusted functions.</small></div></div></div><div class="auth-alert">No sample orders or restaurant records are loaded. Once connected, this app reads the real Firebase workspace.</div></section><p class="auth-foot">Kora Table · Firebase-backed restaurant operations</p></main>`;
}
function renderAuth() {
  const verify = state.phase === 'verify';
  const title = verify ? 'Verify your email' : state.authMode === 'signup' ? 'Create your owner account' : 'Sign in to your restaurant';
  const copy = verify ? `We sent a verification link to ${esc(state.user?.email || '')}. Verify it, then return here and sign in.` : state.authMode === 'signup' ? 'Set up the first owner account for your restaurant workspace.' : 'Access your branch, floor, orders, and kitchen screens.';
  return `<main class="auth-shell"><div class="auth-brand"><div class="brand-mark">${icon('chef', 19)}</div><div><strong>kora<span>table</span></strong><small>RESTAURANT OPERATIONS</small></div></div><section class="auth-card"><span class="eyebrow">SECURE STAFF ACCESS</span><h1>${title}</h1><p class="auth-copy">${copy}</p>${state.uiError ? `<div class="auth-error">${esc(state.uiError)}</div>` : ''}${verify ? `<button class="primary-button auth-submit" data-action="resend-verification" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Sending…' : 'Resend verification email'}</button><button class="text-action auth-switch" data-action="signout">Use another account</button>` : `<form data-form="auth" class="auth-form"><label>Email address<input type="email" name="email" autocomplete="email" required placeholder="you@restaurant.com" /></label><label>Password<input type="password" name="password" autocomplete="${state.authMode === 'signup' ? 'new-password' : 'current-password'}" minlength="8" required placeholder="At least 8 characters" /></label>${state.authMode === 'signup' ? '<label>Confirm password<input type="password" name="confirmPassword" autocomplete="new-password" minlength="8" required placeholder="Re-enter your password" /></label>' : ''}<button class="primary-button auth-submit" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Please wait…' : state.authMode === 'signup' ? 'Create account' : 'Sign in'} ${icon('arrow', 15)}</button></form><div class="auth-switch">${state.authMode === 'signup' ? 'Already have an account?' : 'Setting up a new restaurant?'} <button data-action="toggle-auth">${state.authMode === 'signup' ? 'Sign in' : 'Create owner account'}</button></div>`}</section><p class="auth-foot">Your restaurant data is isolated by tenant and branch membership.</p></main>`;
}
function renderOnboarding() {
  return `<main class="auth-shell"><div class="auth-brand"><div class="brand-mark">${icon('chef', 19)}</div><div><strong>kora<span>table</span></strong><small>RESTAURANT OPERATIONS</small></div></div><section class="auth-card"><span class="eyebrow">FIRST-TIME SETUP</span><h1>Create your restaurant workspace</h1><p class="auth-copy">This creates a real tenant, first branch, and owner membership in Firestore. No sample menu or sales records are added.</p>${state.uiError ? `<div class="auth-error">${esc(state.uiError)}</div>` : ''}<form data-form="onboarding" class="auth-form"><label>Restaurant or group name<input name="restaurantName" required maxlength="100" placeholder="e.g. Kora House" /></label><label>First branch name<input name="branchName" required maxlength="80" placeholder="e.g. Osu" /></label><label>Branch address <span class="optional-label">Optional</span><input name="address" maxlength="180" placeholder="Area, city" /></label><button class="primary-button auth-submit" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Creating workspace…' : 'Create workspace'} ${icon('arrow', 15)}</button></form><button class="text-action auth-switch" data-action="signout">${icon('logout', 14)} Sign out</button></section><p class="auth-foot">You’ll be the owner. Invite staff after setup.</p></main>`;
}
function statusPill(status, label) {
  const classes = { available: 'status-available', occupied: 'status-occupied', new: 'status-new', acknowledged: 'status-ack', preparing: 'status-preparing', ready: 'status-ready', collected: 'status-collected', paid: 'status-available', pending: 'status-request', cancelled: 'status-neutral' };
  return `<span class="status-pill ${classes[status] || 'status-neutral'}"><i></i>${esc(label || status || '—')}</span>`;
}
function pageHeader(title, subtitle, actions = '') {
  return `<div class="page-head"><div><div class="eyebrow">${esc(state.branch?.name || 'Branch')}</div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="page-actions">${actions}</div></div>`;
}
function liveEmpty(title, copy, action = '') { return `<div class="live-empty"><div class="empty-live-icon">${icon('grid', 20)}</div><strong>${esc(title)}</strong><p>${esc(copy)}</p>${action}</div>`; }
function renderRequests() {
  const requests = state.serviceRequests.filter(row => ['new', 'acknowledged', 'in_progress', 'escalated'].includes(row.status));
  return `<section class="panel"><div class="panel-head"><div><h2>Guest requests & order alerts</h2><p>Live table requests, new orders, and escalations for this branch.</p></div><span class="live-label"><i></i>Firestore live</span></div>${requests.length ? `<div class="request-list">${requests.map(row => `<article class="request-card ${['new','escalated'].includes(row.status) ? 'request-unseen' : ''}"><div class="request-avatar">${esc((row.guestName || 'G').slice(0,1))}</div><div class="request-body"><div class="request-title"><strong>${esc(row.guestName || (row.requestType==='NEW_ORDER'?'New order':'Guest'))}</strong><span>Table ${esc(row.tableLabel || '—')}</span></div><div class="request-text">${esc(row.note || row.requestType || 'Service request')}</div><div class="request-meta">${icon('clock', 12)} ${dateAge(row.createdAt)} · ${esc(row.requestType || 'Request')}</div></div><div class="request-action">${['new','escalated'].includes(row.status) ? `<button class="ack-button" data-ack="${esc(row.id)}">${icon('check', 14)} ${row.status==='escalated'?'Take over':'Seen'}</button>` : statusPill(row.status, row.status === 'acknowledged' ? 'Seen' : 'In progress')}</div></article>`).join('')}</div>` : liveEmpty('No open guest requests', 'New calls, paid orders, and requests will appear here when guests send them.')}</section>`;
}
function renderOverview() {
  const sales = state.orders.filter(row => row.paymentStatus === 'succeeded' || row.paymentStatus === 'paid').reduce((sum, row) => sum + Number(row.totalPesewas || 0), 0);
  const openTables = state.tables.filter(row => !['available', 'closed'].includes(row.status)).length;
  const todayOrders = state.orders.length;
  const ready = state.kitchenTickets.filter(row => row.status === 'ready').length;
  return `${pageHeader('Branch overview', 'Live operations from this restaurant branch.', `<button class="secondary-button" data-nav="floor">${icon('floor',15)} Open floor</button>`)}<div class="metric-grid"><article class="metric-card"><div class="metric-top"><span>Paid sales · loaded orders</span><span class="metric-icon icon-lime">${icon('wallet',17)}</span></div><div class="metric-value">${money(sales)}</div><div class="metric-foot"><span class="subtle">Up to 100 most recent orders</span></div></article><article class="metric-card"><div class="metric-top"><span>Orders · loaded feed</span><span class="metric-icon icon-peach">${icon('receipt',17)}</span></div><div class="metric-value">${todayOrders}</div><div class="metric-foot"><span class="subtle">Up to 100 most recent orders</span></div></article><article class="metric-card"><div class="metric-top"><span>Tables in service</span><span class="metric-icon icon-blue">${icon('floor',17)}</span></div><div class="metric-value">${openTables} / ${state.tables.length}</div><div class="metric-foot"><span class="subtle">From live floor state</span></div></article><article class="metric-card"><div class="metric-top"><span>Kitchen ready</span><span class="metric-icon icon-purple">${icon('chef',17)}</span></div><div class="metric-value">${ready}</div><div class="metric-foot"><span class="subtle">Awaiting service/collection</span></div></article></div><div class="dashboard-grid"><div class="main-column">${renderFloorPreview()}${renderOrdersTable(state.orders.slice(0,8))}</div><div class="side-column">${renderRequests()}<section class="panel live-panel"><div class="panel-head"><div><h2>Connection health</h2><p>Data comes from your Firebase branch.</p></div><span class="live-label"><i></i>Connected</span></div><div class="health-row"><span>Firestore listeners</span><b>Active</b></div><div class="health-row"><span>Kitchen tickets</span><b>${state.kitchenTickets.length} loaded</b></div><div class="health-row"><span>Last update</span><b>Live</b></div></section></div></div>`;
}
function renderFloorPreview() {
  const tables = state.tables.slice(0, 12);
  return `<section class="panel floor-preview"><div class="floor-map-head"><div><strong>Floor status</strong><span> · ${state.tables.length} configured tables</span></div><button class="text-action" data-nav="floor">Open floor ${icon('arrow',14)}</button></div>${tables.length ? `<div class="floor-map-grid">${tables.map(tableTile).join('')}</div><div class="floor-legend"><span><i class="dot dot-available"></i>Available</span><span><i class="dot dot-occupied"></i>Occupied</span><span><i class="dot dot-ready"></i>Request/ready</span></div>` : liveEmpty('No tables configured', 'Add the real tables in this branch to start managing dine-in service.', '<button class="primary-button" data-action="add-table">Add first table</button>')}</section>`;
}
function tableTile(table) {
  const shape = ['round','square','rectangle'].includes(table.shape) ? table.shape : 'square';
  return `<button class="table-tile table-small shape-${shape} ${table.status === 'available' ? 'status-available' : table.status === 'request' ? 'status-request' : table.status === 'ready' ? 'status-ready' : 'status-occupied'}" data-table="${esc(table.id)}"><span class="tile-seats">${Number(table.seatCount || 0)} seats</span><span class="tile-number">${esc(table.label || '—')}</span></button>`;
}
function renderFloor() {
  const actions = `<button class="primary-button" data-action="add-table">${icon('plus',15)} Add table</button>`;
  return `${pageHeader('Floor & tables', 'Manage physical tables and active service sessions.', actions)}<div class="floor-toolbar"><div class="area-tabs">${[...new Set(state.tables.map(row=>row.area).filter(Boolean))].map((area,index)=>`<button class="area-tab ${index===0?'selected':''}" data-area="${esc(area)}">${esc(area)} <span>${state.tables.filter(row=>row.area===area).length}</span></button>`).join('') || '<span class="muted-label">No areas configured</span>'}</div><div class="floor-toolbar-right"><span class="live-label"><i></i>Firestore live</span><span class="toolbar-divider"></span><span class="sound-toggle">${icon('bell',14)} Waiter alert sound <button class="switch ${state.soundEnabled?'on':''}" data-action="toggle-sound"><i></i></button></span></div></div><div class="floor-workspace"><section class="panel floor-canvas-panel"><div class="floor-canvas-title"><div><h2>${esc(state.branch?.name || 'Dining area')}</h2><p>Select a table to view current service state.</p></div></div>${state.tables.length ? `<div class="floor-canvas"><div class="canvas-tables">${state.tables.map((row,index)=>`<div class="canvas-table-wrap">…5713 tokens truncated…t.closest('[data-ticket-status]');if(ticket){try{await command('updateKitchenTicket',{tenantId:state.tenantId,branchId:state.branchId,ticketId:ticket.dataset.ticketStatus,status:ticket.dataset.next});toast('Kitchen ticket updated.');}catch(error){toast(error.message||'Unable to update ticket.',true);}return;}
  const menuToggle=event.target.closest('[data-menu-toggle]');if(menuToggle){const item=state.menuItems.find(row=>row.id===menuToggle.dataset.menuToggle);if(!item)return;try{await command('setMenuAvailability',{tenantId:state.tenantId,branchId:state.branchId,itemId:item.id,available:!item.available});toast(`${item.name} availability updated.`);}catch(error){toast(error.message||'Unable to update menu.',true);}return;}
  const menuPublish=event.target.closest('[data-menu-publish]');if(menuPublish){const item=state.menuItems.find(row=>row.id===menuPublish.dataset.menuPublish);if(!item)return;try{await command('publishMenuItem',{tenantId:state.tenantId,branchId:state.branchId,itemId:item.id,published:!item.published});toast(`${item.name} ${item.published?'removed from':'published to'} the guest menu.`);}catch(error){toast(error.message||'Unable to publish menu item.',true);}return;}
  const action=event.target.closest('[data-action]');if(action){await handleAction(action.dataset.action,action);return;}
  const area=event.target.closest('[data-area]');if(area){document.querySelectorAll('.area-tab').forEach(row=>row.classList.remove('selected'));area.classList.add('selected');return;}
  const table=event.target.closest('[data-table]');if(table){toast(`Table ${table.dataset.table} selected.`);return;}
});

if (new URLSearchParams(location.search).has('table')) {
  import('./guest.js').then(module => module.startGuest());
} else {
  start();
}

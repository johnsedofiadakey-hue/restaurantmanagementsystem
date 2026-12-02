import { hasFirebaseConfig, observeAuth, signIn, createAccount, resendVerification, sendPasswordReset, refreshVerification, signOut, watchMemberships, watchBranch, command } from './firebase-client.js';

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
const staffInviteToken = new URLSearchParams(location.search).get('invite') || '';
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
  phase: 'loading', page: 'overview', authMode: 'signin', authEmail: '', authNotice: '', user: null, memberships: [], activeMembership: null,
  tenantId: null, branchId: null, branch: null, tables: [], orders: [], kitchenTickets: [],
  serviceRequests: [], menuItems: [], requestsLoaded: false, firebaseError: '', uiError: '', busy: false, soundEnabled: true,
  showNotifications: false, staffInviteUrl: '', staffInviteDraft: {}, menuEditor: false, menuDraft: {}, tableQr: null, newTable: null, tableEditor: null, floorArea: '', floorEdit: false, selectedFloorTables: [], selectedTableId: '', unsubAuth: null, unsubMemberships: null, unsubBranch: null,
};
const navGroups = [
  { label: 'SERVICE', items: [['overview', 'Overview', 'grid'], ['floor', 'Floor & tables', 'floor'], ['orders', 'Orders', 'receipt'], ['kitchen', 'Kitchen display', 'chef'], ['pickup', 'Pickup orders', 'bag']] },
  { label: 'MANAGE', items: [['menu', 'Menu & availability', 'menu'], ['team', 'Team', 'users'], ['settings', 'Settings', 'settings']] },
];
const pageTitles = { overview: 'Overview', floor: 'Floor & tables', orders: 'Orders', kitchen: 'Kitchen display', pickup: 'Pickup orders', menu: 'Menu & availability', team: 'Team', settings: 'Settings' };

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
  const signup = state.authMode === 'signup';
  const reset = state.authMode === 'reset';
  const disabled = state.busy ? 'disabled' : '';
  const title = verify ? 'Verify your email' : reset ? 'Reset your password' : signup ? (staffInviteToken ? 'Create your staff account' : 'Create your owner account') : 'Sign in to your restaurant';
  const copy = verify
    ? `Verify ${esc(state.user?.email || '')} to continue. Send a new verification email if you need one.`
    : reset ? 'Enter the email address you sign in with.'
    : signup ? (staffInviteToken ? 'Use the email address the restaurant owner invited.' : 'Set up the first owner account for your restaurant workspace.')
    : 'Access your branch, floor, orders, and kitchen screens.';
  const emailField = `<label>Email address<input type="email" name="email" autocomplete="email" required placeholder="you@restaurant.com" value="${esc(state.authEmail)}" /></label>`;
  const passwordField = `<label>Password<input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8"' : ''} required /></label>`;
  const confirmPassword = signup ? '<label>Confirm password<input type="password" name="confirmPassword" autocomplete="new-password" minlength="8" required /></label>' : '';
  const submitLabel = state.busy ? 'Please wait…' : reset ? 'Send reset link' : signup ? 'Create account' : 'Sign in';
  const verificationActions = `
    <button class="primary-button auth-submit" data-action="check-verification" ${disabled}>I’ve verified my email</button>
    <div class="auth-switch"><button data-action="resend-verification" ${disabled}>Resend verification email</button></div>
    <div class="auth-switch"><button data-action="signout" ${disabled}>Use another account</button></div>`;
  const form = `
    <form data-form="auth" class="auth-form">
      ${emailField}${reset ? '' : passwordField + confirmPassword}
      <button class="primary-button auth-submit" type="submit" ${disabled}>${submitLabel} ${icon('arrow', 15)}</button>
    </form>
    ${!reset && !signup ? '<div class="auth-switch"><button data-action="reset-auth">Forgot password?</button></div>' : ''}
    <div class="auth-switch">${signup ? 'Already have an account?' : reset ? '' : staffInviteToken ? 'New to Kora Table?' : 'Setting up a new restaurant?'}
      <button data-action="toggle-auth">${reset ? 'Back to sign in' : signup ? 'Sign in' : staffInviteToken ? 'Create staff account' : 'Create owner account'}</button>
    </div>`;
  return `<main class="auth-shell"><div class="auth-brand"><div class="brand-mark">${icon('chef', 19)}</div><div><strong>kora<span>table</span></strong><small>RESTAURANT OPERATIONS</small></div></div>
    <section class="auth-card"><span class="eyebrow">SECURE STAFF ACCESS</span><h1>${title}</h1><p class="auth-copy">${copy}</p>
    ${state.uiError ? `<div class="auth-error" role="alert">${esc(state.uiError)}</div>` : ''}
    ${state.authNotice ? `<p class="auth-copy" role="status">${esc(state.authNotice)}</p>` : ''}
    ${verify ? verificationActions : form}</section>
    <p class="auth-foot">Your restaurant data is isolated by tenant and branch membership.</p></main>`;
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
  return `<section class="panel"><div class="panel-head"><div><h2>Guest requests & order alerts</h2><p>Live table requests, new orders, and escalations for this branch.</p></div><span class="live-label"><i></i>Firestore live</span></div>${requests.length ? `<div class="request-list">${requests.map(row => `<article class="request-card ${['new','escalated'].includes(row.status) ? 'request-unseen' : ''}"><div class="request-avatar">${esc((row.guestName || 'G').slice(0,1))}</div><div class="request-body"><div class="request-title"><strong>${esc(row.guestName || (row.requestType==='NEW_ORDER'?'New order':'Guest'))}</strong><span>${row.pickupNumber?`Pickup ${esc(row.pickupNumber)}`:`Table ${esc(row.tableLabel || '—')}`}</span></div><div class="request-text">${esc(row.note || row.requestType || 'Service request')}</div><div class="request-meta">${icon('clock', 12)} ${dateAge(row.createdAt)} · ${esc(row.requestType || 'Request')}</div></div><div class="request-action">${['new','escalated'].includes(row.status) ? `<button class="ack-button" data-ack="${esc(row.id)}">${icon('check', 14)} ${row.status==='escalated'?'Take over':'Seen'}</button>` : statusPill(row.status, row.status === 'acknowledged' ? 'Seen' : 'In progress')}</div></article>`).join('')}</div>` : liveEmpty('No open guest requests', 'New calls, paid orders, and requests will appear here when guests send them.')}</section>`;
}
function renderLaunchChecklist() {
  if (!['OWNER', 'MANAGER'].includes(state.activeMembership?.role) || !state.branch || state.orders.length) return '';
  const publishedItems = state.menuItems.some(item => item.available && item.published);
  const steps = [
    ['menu', 'Add and publish a menu item', publishedItems],
    ['floor', 'Add a table for dine-in', state.tables.length > 0],
    ['settings', 'Publish the guest menu', state.branch.publicMenuPublished === true],
    ['settings', 'Open the pickup link and place an order', false],
  ];
  return `<section class="panel launch-checklist" aria-labelledby="launch-heading">
    <h2 id="launch-heading">Get ready to take orders</h2>
    <p>Pickup only? You can skip the table step.</p>
    <ol>${steps.map(([page, title, done]) => `<li>
      <button class="secondary-button" data-nav="${page}">${done ? '✓ ' : ''}${title}</button>
    </li>`).join('')}</ol>
  </section>`;
}

function renderOverview() {
  const sales = state.orders.reduce((sum, row) => sum + (row.paymentStatus === 'partially_paid' ? Number(row.splitPaidPesewas || 0) : ['succeeded','paid'].includes(row.paymentStatus) ? Number(row.totalPesewas || 0) : 0), 0);
  const openTables = state.tables.filter(row => !['available', 'closed'].includes(row.status)).length;
  const todayOrders = state.orders.length;
  const ready = state.kitchenTickets.filter(row => row.status === 'ready').length;
  return `${pageHeader('Branch overview', 'Live operations from this restaurant branch.', `<button class="secondary-button" data-nav="floor">${icon('floor',15)} Open floor</button>`)}${renderLaunchChecklist()}<div class="metric-grid"><article class="metric-card"><div class="metric-top"><span>Paid sales · loaded orders</span><span class="metric-icon icon-lime">${icon('wallet',17)}</span></div><div class="metric-value">${money(sales)}</div><div class="metric-foot"><span class="subtle">Up to 100 most recent orders</span></div></article><article class="metric-card"><div class="metric-top"><span>Orders · loaded feed</span><span class="metric-icon icon-peach">${icon('receipt',17)}</span></div><div class="metric-value">${todayOrders}</div><div class="metric-foot"><span class="subtle">Up to 100 most recent orders</span></div></article><article class="metric-card"><div class="metric-top"><span>Tables in service</span><span class="metric-icon icon-blue">${icon('floor',17)}</span></div><div class="metric-value">${openTables} / ${state.tables.length}</div><div class="metric-foot"><span class="subtle">From live floor state</span></div></article><article class="metric-card"><div class="metric-top"><span>Kitchen ready</span><span class="metric-icon icon-purple">${icon('chef',17)}</span></div><div class="metric-value">${ready}</div><div class="metric-foot"><span class="subtle">Awaiting service/collection</span></div></article></div><div class="dashboard-grid"><div class="main-column">${renderFloorPreview()}${renderOrdersTable(state.orders.slice(0,8))}</div><div class="side-column">${renderRequests()}<section class="panel live-panel"><div class="panel-head"><div><h2>Connection health</h2><p>Data comes from your Firebase branch.</p></div><span class="live-label"><i></i>Connected</span></div><div class="health-row"><span>Firestore listeners</span><b>Active</b></div><div class="health-row"><span>Kitchen tickets</span><b>${state.kitchenTickets.length} loaded</b></div><div class="health-row"><span>Last update</span><b>Live</b></div></section></div></div>`;
}
function renderFloorPreview() {
  const tables = state.tables.slice(0, 12);
  return `<section class="panel floor-preview"><div class="floor-map-head"><div><strong>Floor status</strong><span> · ${state.tables.length} configured tables</span></div><button class="text-action" data-nav="floor">Open floor ${icon('arrow',14)}</button></div>${tables.length ? `<div class="floor-map-grid">${tables.map(tableTile).join('')}</div><div class="floor-legend"><span><i class="dot dot-available"></i>Available</span><span><i class="dot dot-occupied"></i>Occupied</span><span><i class="dot dot-ready"></i>Request/ready</span></div>` : liveEmpty('No tables configured', 'Add the real tables in this branch to start managing dine-in service.', '<button class="primary-button" data-action="add-table">Add first table</button>')}</section>`;
}
function tableTile(table) {
  const shape = ['round','square','rectangle'].includes(table.shape) ? table.shape : 'square';
  return `<button class="table-tile table-small shape-${shape} ${table.status === 'available' ? 'status-available' : table.status === 'request' ? 'status-request' : table.status === 'ready' ? 'status-ready' : 'status-occupied'}" data-table="${esc(table.id)}"><span class="tile-seats">${Number(table.seatCount || 0)} seats</span><span class="tile-number">${esc(table.label || '—')}</span></button>`;
}
const TABLE_PRESETS = [
  { seats: 2, shape: 'round', label: '2 seats · Round' },
  { seats: 4, shape: 'square', label: '4 seats · Square' },
  { seats: 6, shape: 'rectangle', label: '6 seats · Rectangle' },
];

function tableAreas() {
  return [...new Set(state.tables.map(table => table.area || 'Main room'))].sort();
}

function currentFloorArea() {
  return state.floorArea || tableAreas()[0] || 'Main room';
}

function nextTableLabel() {
  const labels = new Set(state.tables.map(table => String(table.label).trim().toLowerCase()));
  if (state.newTable) labels.add(state.newTable.label.toLowerCase());
  let number = 1;
  while (labels.has(`table ${number}`) || labels.has(`t${number}`) || labels.has(String(number))) number++;
  return `Table ${number}`;
}

function tablePosition(index) {
  return { x: 12 + (index % 5) * 18, y: 14 + (Math.floor(index / 5) % 5) * 17 };
}

function nextTablePosition(area) {
  const tables = state.tables.filter(table => (table.area || 'Main room') === area);
  if (state.newTable?.area === area && !tables.some(table => table.id === state.newTable.id)) tables.push(state.newTable);
  for (let i = 0; i < 25; i++) {
    const candidate = tablePosition(i);
    const used = tables.some((table, index) => {
      const position = Number(table.position?.x) > 0 && Number(table.position?.y) > 0 ? table.position : tablePosition(index);
      return Math.abs(position.x - candidate.x) < 12 && Math.abs(position.y - candidate.y) < 12;
    });
    if (!used) return candidate;
  }
  return tablePosition(tables.length);
}

function canManageTables() {
  return ['OWNER', 'MANAGER'].includes(state.activeMembership?.role);
}

function renderTableEditor() {
  if (!state.tableEditor) return '';
  const { id, label, area, seatCount, shape } = state.tableEditor;
  return `<section class="panel menu-editor table-editor" aria-labelledby="table-editor-title">
    <h2 id="table-editor-title">${id ? 'Edit table' : 'Add table'}</h2>
    ${state.uiError ? `<div class="auth-error" role="alert">${esc(state.uiError)}</div>` : ''}
    <form class="auth-form" data-form="table-editor">
      ${id ? '' : `<div class="table-presets" aria-label="Common table sizes">${TABLE_PRESETS.map(({seats,shape:kind,label:text},i) =>
        `<button type="button" class="secondary-button" data-action="table-preset" data-preset="${i}" aria-pressed="${Number(seatCount) === seats && shape === kind}" ${state.busy ? 'disabled' : ''}>${esc(text)}</button>`).join('')}</div>`}
      <label>Table name<input name="label" maxlength="24" value="${esc(label)}" required /></label>
      <div class="table-editor-fields">
        <label>Seats<input name="seatCount" type="number" inputmode="numeric" min="1" max="24" value="${esc(seatCount)}" required /></label>
        <label>Shape<select name="shape">${[['round','Round'],['square','Square'],['rectangle','Rectangle']].map(([key,text]) =>
          `<option value="${key}" ${key === shape ? 'selected' : ''}>${text}</option>`).join('')}</select></label>
      </div>
      <label>Dining area<input name="area" list="table-area-options" maxlength="60" value="${esc(area)}" required /></label>
      <datalist id="table-area-options">${[...new Set(['Main room', ...tableAreas()])].map(value => `<option value="${esc(value)}"></option>`).join('')}</datalist>
      <div class="menu-editor-actions">
        <button class="primary-button" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Saving…' : id ? 'Save changes' : 'Add table'}</button>
        <button class="secondary-button" type="button" data-action="cancel-table-editor" ${state.busy ? 'disabled' : ''}>Cancel</button>
      </div>
    </form>
  </section>`;
}

function renderFloor() {
  const canManage = canManageTables();
  const area = currentFloorArea();
  const areas = [...new Set([...tableAreas(), area])].sort();
  const tables = state.tables.filter(row => (row.area || 'Main room') === area);
  const actions = canManage ? `<button class="secondary-button" data-action="toggle-floor-edit">${state.floorEdit ? 'Done arranging' : 'Arrange tables'}</button><button class="primary-button" data-action="add-table">${icon('plus',15)} Add table</button>` : '';
  const selected = tables.filter(row => state.selectedFloorTables.includes(row.id));
  const groupIds = [...new Set(selected.map(row => row.tableGroupId).filter(Boolean))];
  const canJoin = selected.length >= 2 && selected.length <= 8 && groupIds.length === 0;
  const controls = state.floorEdit ? `<div class="floor-edit-tools">
    <span>${selected.length ? `${selected.length} selected` : 'Drag to move, or tap tables to select.'}</span>
    ${selected.length === 1 ? '<button class="secondary-button" data-action="edit-floor-table">Edit details</button>' : ''}
    ${canJoin ? '<button class="secondary-button" data-action="join-floor-tables">Join tables</button>' : ''}
    ${groupIds.length === 1 && selected.every(row => row.tableGroupId === groupIds[0]) ? '<button class="secondary-button" data-action="separate-floor-tables">Separate group</button>' : ''}
  </div>` : '';
  const positioned = tables.map((row,index) => {
    const base = tablePosition(index);
    const x = Number(row.position?.x) > 0 ? Number(row.position.x) : base.x;
    const y = Number(row.position?.y) > 0 ? Number(row.position.y) : base.y;
    const selectedClass = state.selectedFloorTables.includes(row.id) ? ' floor-selected' : '';
    const groupClass = row.tableGroupId ? ' floor-joined' : '';
    return `<div class="canvas-table-wrap${selectedClass}${groupClass}" data-floor-drag="${esc(row.id)}" style="left:${Math.min(96,Math.max(4,x))}%;top:${Math.min(92,Math.max(8,y))}%">${tableTile(row)}${row.tableGroupId ? '<span class="joined-badge">Joined</span>' : ''}</div>`;
  }).join('');
  const activeTable = !state.floorEdit && (tables.find(row => row.id === state.selectedTableId) ||
    (state.newTable?.id === state.selectedTableId && state.newTable.area === area ? state.newTable : null));
  const canClose = ['OWNER','MANAGER','CASHIER','WAITER'].includes(state.activeMembership?.role);
  const tableActions = activeTable ? `<div class="table-session-actions"><div>
    <strong>${esc(activeTable.label)}</strong><small>${Number(activeTable.seatCount)} seats · ${esc(activeTable.shape)}${activeTable.tableGroupId ? ' · Joined table' : ''}</small></div>
    <div class="menu-editor-actions">
      ${canManage ? `<button class="secondary-button" data-action="open-table-qr" data-table-id="${esc(activeTable.id)}">Guest QR / NFC</button>
      <button class="secondary-button" data-action="edit-floor-table" data-table-id="${esc(activeTable.id)}">Edit details</button>` : ''}
      ${canClose ? `<button class="secondary-button" data-action="close-table-session" data-table-id="${esc(activeTable.id)}">Close table session</button>` : ''}
    </div>
  </div>` : '';
  return `${pageHeader('Floor & tables', 'Tap a table to see its details and actions.', actions)}
    <div class="floor-toolbar"><div class="area-tabs" aria-label="Dining areas">${areas.map(name =>
      `<button class="area-tab ${name===area ? 'selected' : ''}" data-area="${esc(name)}" aria-pressed="${name===area}">${esc(name)} <span>${state.tables.filter(row => (row.area || 'Main room') === name).length}</span></button>`).join('')}</div>
      <div class="floor-toolbar-right"><span class="sound-toggle">${icon('bell',14)} Waiter alert sound <button class="switch ${state.soundEnabled ? 'on' : ''}" data-action="toggle-sound" aria-label="Waiter alert sound" aria-pressed="${state.soundEnabled}"><i></i></button></span></div>
    </div>
    ${renderTableEditor()}
    <div class="floor-workspace"><section class="panel floor-canvas-panel"><div class="floor-canvas-title"><h2>${esc(area)}</h2></div>
      ${controls}${tableActions}
      ${tables.length ? `<div class="table-canvas-scroll"><div class="floor-canvas ${state.floorEdit ? 'floor-canvas-edit' : ''}"><div class="floor-grid-lines"></div>${positioned}<span class="floor-entry-label">ENTRY</span></div></div>` :
        liveEmpty('No tables in this area', 'Tables you add will appear here.', canManage && !state.tableEditor ? '<button class="primary-button" data-action="add-table">Add first table</button>' : '')}
    </section><aside class="floor-side">${renderRequests()}</aside></div>`;
}

function renderOrdersTable(rows) {
  return `<section class="panel recent-panel"><div class="panel-head"><div><h2>Orders</h2><p>Orders persisted in this branch.</p></div><button class="text-action" data-nav="orders">View all ${icon('arrow',14)}</button></div>${rows.length ? `<div class="table-wrap"><table class="orders-table"><thead><tr><th>ORDER</th><th>GUEST / TABLE</th><th>FULFILMENT</th><th>STATUS / PAYMENT</th><th class="align-right">TOTAL</th></tr></thead><tbody>${rows.map(order=>`<tr><td><strong class="order-id">${esc(order.orderNumber || order.id)}</strong><small>${dateTime(order.createdAt)}</small></td><td>${esc(order.guestName || 'Guest')}<small>${esc(order.tableLabel || '')}${order.source==='SESSION_ADD_ON'?' · Add-on':''}</small></td><td>${esc(order.fulfillmentType || 'DINE_IN')}</td><td>${statusPill(order.status,order.status)}<small>${esc(order.paymentStatus||'unpaid')}${order.billSplitMode?` · ${money(order.splitPaidPesewas||0)} paid of ${money(order.totalPesewas)}`:''}</small>${order.paymentMethod==='CASH'&&order.paymentStatus==='due'&&['OWNER','MANAGER','CASHIER'].includes(state.activeMembership?.role)?`<button class="text-action cash-received-action" data-cash-paid="${esc(order.id)}">Confirm cash received</button>`:''}</td><td class="align-right amount">${money(order.totalPesewas)}</td></tr>`).join('')}</tbody></table></div>`:liveEmpty('No orders received', 'Real guest and staff orders will appear here.')}</section>`;
}
function renderOrders() { return `${pageHeader('Orders', 'Dine-in and pickup orders from this branch.', `<span class="live-label"><i></i>Firestore live</span>`)}${renderOrdersTable(state.orders)}`; }
function renderKitchen() {
  return `${pageHeader('Kitchen display', 'Tickets routed to this branch’s preparation stations.', `<span class="live-label"><i></i>Firestore live</span>`)}<div class="kds-banner"><span class="kds-check">${icon('wifi',15)}</span><div><strong>Kitchen ticket feed</strong><small>Only server-accepted tickets appear here.</small></div><span class="kds-mode">LIVE DATA</span></div>${state.kitchenTickets.length ? `<div class="kds-columns">${['new','preparing','ready'].map(status=>`<section class="kds-column"><div class="kds-column-head"><div><span class="kds-dot ${status}"></span><h2>${status==='new'?'New tickets':status==='preparing'?'Preparing':'Ready'}</h2></div><span class="kds-count">${state.kitchenTickets.filter(t=>t.status===status).length}</span></div>${state.kitchenTickets.filter(t=>t.status===status).map(ticket=>`<article class="ticket-card ticket-${status}"><div class="ticket-top"><div><strong>${esc(ticket.orderNumber||ticket.id)}</strong><small>${esc(ticket.tableLabel||ticket.pickupNumber||'Pickup')} · ${esc(ticket.stationId||'Kitchen')}</small></div><span class="ticket-age">${dateAge(ticket.createdAt)}</span></div><div class="ticket-origin">${esc(ticket.guestName||'Guest')} · ${esc(ticket.source||'Order')}</div><div class="ticket-items">${(ticket.items||[]).map(line=>`<div class="ticket-item"><span class="qty-badge">${Number(line.quantity||1)}×</span><div><strong>${esc(line.name)}</strong><small>${esc([line.modifierText,line.note].filter(Boolean).join(' · '))}</small></div></div>`).join('')}</div>${status!=='ready'?`<button class="primary-button full-button" data-ticket-status="${esc(ticket.id)}" data-next="${status==='new'?'preparing':'ready'}">${icon('check',15)} ${status==='new'?'Accept & start':'Mark ready'}</button>`:`<button class="secondary-button full-button" data-ticket-status="${esc(ticket.id)}" data-next="collected">${icon('check',15)} Mark collected</button>`}</article>`).join('')||liveEmpty('No tickets','Tickets in this state will appear here.')}</section>`).join('')}</div>`:liveEmpty('Kitchen queue is empty','Accepted dine-in and pickup orders will generate station tickets here.')}`;
}
function renderPickup() {
  const pickups=state.orders.filter(row=>row.fulfillmentType==='PICKUP');
  return `${pageHeader('Pickup orders','Guest pickup orders and handoff status.',`<span class="live-label"><i></i>Firestore live</span>`)}${pickups.length?`<section class="panel pickup-panel"><div class="table-wrap"><table class="orders-table"><thead><tr><th>ORDER</th><th>PICKUP TIME</th><th>CUSTOMER</th><th>ITEMS</th><th>PAYMENT</th><th>STATUS</th></tr></thead><tbody>${pickups.map(order=>`<tr><td><strong class="order-id">${esc(order.orderNumber||order.id)}</strong><small>${dateTime(order.createdAt)}</small></td><td>${order.pickupMode==='ASAP'?'ASAP':dateTime(order.pickupAt)}<small>${order.pickupMode==='SCHEDULED'?'Scheduled':'Next available'}</small></td><td>${esc(order.guestName||'Guest')}<small>${esc(order.phone||'')}</small></td><td>${(order.items||[]).map(line=>`${Number(line.quantity||1)}× ${esc(line.name)}${line.modifierText ? ` (${esc(line.modifierText)})` : ''}`).join(', ')}</td><td>${statusPill(order.paymentStatus,order.paymentStatus||'unpaid')}</td><td>${statusPill(order.status,order.status)}</td></tr>`).join('')}</tbody></table></div></section>`:liveEmpty('No pickup orders yet','Share the restaurant pickup link after publishing the menu. Pickup orders will appear here and route to the kitchen.')}`;
}
function captureMenuDraft(form) {
  const data = Object.fromEntries(new FormData(form));
  const extras = (state.menuDraft.extras || []).map((extra,index) => ({
    id: extra.id, name: data[`extraName${index}`] || '', price: data[`extraPrice${index}`] || '',
    available: data[`extraAvailable${index}`] === 'on',
  }));
  const { name, price, category, stationId, description, imageUrl, publish } = data;
  return { ...state.menuDraft, name, price, category, stationId, description, imageUrl, publish: publish || 'off', extras };
}
function renderMenuEditor() {
  if (!state.menuEditor) return '';
  const draft = state.menuDraft;
  const station = draft.stationId || 'hot-kitchen';
  const stations = [['hot-kitchen', 'Hot kitchen'], ['cold-kitchen', 'Cold kitchen'], ['bar', 'Bar'], ['dessert', 'Dessert']];
  if (!stations.some(([id]) => id === station)) stations.push([station, station]);
  const extras = draft.extras || [];
  const yes = draft.publish !== 'off';
  return `<section class="panel menu-editor" aria-labelledby="menu-editor-heading">
    <h2 id="menu-editor-heading">${draft.itemId ? 'Edit menu item' : 'Add menu item'}</h2>
    ${state.uiError ? `<div class="auth-error" role="alert">${esc(state.uiError)}</div>` : ''}
    <form class="auth-form" data-form="menu-item">
      <label>Item name<input name="name" maxlength="100" required value="${esc(draft.name || '')}" /></label>
      <label>Price (GH₵)<input name="price" type="number" min="0.01" step="0.01" inputmode="decimal" required value="${esc(draft.price || '')}" /></label>
      <label>Category<input name="category" maxlength="60" required value="${esc(draft.category || '')}" placeholder="e.g. Rice & mains" /></label>
      <label>Kitchen station<select name="stationId">${stations.map(([id, text]) => `<option value="${id}" ${station === id ? 'selected' : ''}>${text}</option>`).join('')}</select></label>
      <label>Description<textarea name="description" maxlength="300" rows="2" placeholder="What comes with this dish?">${esc(draft.description || '')}</textarea></label>
      <label>Photo URL<input name="imageUrl" type="url" maxlength="1000" value="${esc(draft.imageUrl || '')}" placeholder="https://…" /></label>
      <fieldset class="menu-editor-extras">
        <legend>Toppings and extras</legend>
        ${extras.map((extra,index) => `<div class="menu-extra-row">
          <label>Extra name<input name="extraName${index}" maxlength="60" value="${esc(extra.name || '')}" required placeholder="e.g. Extra egg" /></label>
          <label>Price (GH₵)<input name="extraPrice${index}" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(extra.price ?? '0.00')}" required /></label>
          <label class="menu-editor-publish"><input name="extraAvailable${index}" type="checkbox" ${extra.available !== false ? 'checked' : ''} /> Available</label>
          <button type="button" class="secondary-button" data-action="remove-menu-extra" data-index="${index}" aria-label="Remove extra ${index+1}" ${state.busy ? 'disabled' : ''}>Remove</button>
        </div>`).join('')}
        <button type="button" class="secondary-button" data-action="add-menu-extra" ${state.busy || extras.length >= 12 ? 'disabled' : ''}>+ Add extra</button>
      </fieldset>
      <label class="menu-editor-publish"><input name="publish" type="checkbox" ${yes ? 'checked' : ''} /> Show on the guest menu once the restaurant is published</label>
      <div class="menu-editor-actions">
        <button class="primary-button" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Saving…' : 'Save item'}</button>
        <button class="secondary-button" type="button" data-action="cancel-menu-item" ${state.busy ? 'disabled' : ''}>Cancel</button>
      </div>
    </form>
  </section>`;
}
function renderMenu() {
  return `${pageHeader('Menu & availability','Live menu items for this branch.',`<button class="primary-button" data-action="create-menu-item">${icon('plus',15)} Add item</button>`)}${renderMenuEditor()}${state.menuItems.length?`<section class="panel menu-panel"><div class="table-wrap"><table class="orders-table"><thead><tr><th>ITEM</th><th>CATEGORY</th><th>PRICE</th><th>STATION</th><th>GUEST MENU</th><th>AVAILABILITY</th></tr></thead><tbody>${state.menuItems.map(item=>`<tr><td><strong>${esc(item.name)}</strong>${item.extras?.length ? `<small>${item.extras.length} extras</small>` : ''}<br/><button class="text-action" data-action="edit-menu-item" data-item-id="${esc(item.id)}">Edit</button></td><td>${esc(item.category||'—')}</td><td class="amount">${money(item.pricePesewas)}</td><td>${esc(item.stationId||'—')}</td><td><button class="publish-item ${item.published?'published':''}" data-menu-publish="${esc(item.id)}">${item.published?'Published':'Publish'}</button></td><td><button class="switch ${item.available?'on':''}" data-menu-toggle="${esc(item.id)}"><i></i></button><span class="availability-text">${item.available?'Available':'Sold out'}</span></td></tr>`).join('')}</tbody></table></div></section>`:liveEmpty('No menu items yet','Add the restaurant’s real menu. Prices are stored and validated by the backend before an order is accepted.','<button class="primary-button" data-action="create-menu-item">Add first menu item</button>')}`;
}
function renderTeam() {
  const draft = state.staffInviteDraft;
  const roles = [['MANAGER', 'Manager'], ['KITCHEN', 'Kitchen'], ['WAITER', 'Waiter'], ['CASHIER', 'Cashier'], ['MENU_EDITOR', 'Menu editor']];
  return `${pageHeader('Team', 'Give staff access to this branch.')}
    ${state.activeMembership?.role !== 'OWNER' ? liveEmpty('Ask the owner to invite staff', 'Only the restaurant owner can create an invitation.') : `
    <section class="panel menu-editor" aria-labelledby="invite-staff-title">
      <h2 id="invite-staff-title">Invite staff</h2>
      <p class="auth-copy">Create a link for one staff member. They must sign in with the email you enter. The link expires after seven days.</p>
      ${state.uiError ? `<div class="auth-error" role="alert">${esc(state.uiError)}</div>` : ''}
      <form class="auth-form" data-form="create-invite">
        <label>Staff email<input type="email" name="email" autocomplete="off" value="${esc(draft.email || '')}" required /></label>
        <label>Role<select name="role">${roles.map(([id, label]) => `<option value="${id}" ${draft.role === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <div><button class="primary-button" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Creating…' : 'Create invitation link'}</button></div>
      </form>
      ${state.staffInviteUrl ? `<div class="auth-form staff-invite-share">
        <label>Invitation link<input type="url" value="${esc(state.staffInviteUrl)}" readonly /></label>
        <div><button class="secondary-button" data-action="copy-staff-invite">Copy invitation</button></div>
      </div>` : ''}
    </section>`}`;
}
function renderStaffInvite() {
  return `<main class="auth-shell"><section class="auth-card"><h1>Accept staff invitation</h1>
    <p class="auth-copy">You’re signed in as ${esc(state.user?.email || '')}. Accept to open the restaurant branch you were invited to.</p>
    ${state.uiError ? `<div class="auth-error" role="alert">${esc(state.uiError)}</div>` : ''}
    <form class="auth-form" data-form="accept-invite">
      <button class="primary-button auth-submit" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Accepting…' : 'Accept invitation'}</button>
    </form>
    <div class="auth-switch"><button data-action="signout">Use another account</button> · <a href="/">Return to Kora Table</a></div>
  </section></main>`;
}
function renderSettings() {
  const pickupUrl=state.branch?.publicSlug?`${location.origin}/?pickup=${encodeURIComponent(state.branch.publicSlug)}`:'';
  const pickup=state.branch?.pickupSettings||{};
  const shareReady = state.branch?.publicMenuPublished && state.menuItems.some(item => item.published && item.available);
  const shareHint = shareReady ? 'Ready to share' : state.branch?.publicMenuPublished ? 'Publish and enable at least one menu item before sharing' : 'Publish the menu before sharing this link';
  return `${pageHeader('Settings','Branch identity and channel configuration.',`<span class="live-label"><i></i>Live branch</span>`)}<div class="settings-layout"><nav class="settings-nav"><button class="active">Branch profile</button><button>Order channels</button><button>Payments</button><button>Alerts</button><button>Devices</button></nav><section class="panel settings-panel"><div class="settings-title"><h2>${esc(state.branch?.name||'Branch')}</h2><p>${esc(state.branch?.address||'No address added')} · ${esc(state.branch?.currency||'GHS')} · ${esc(state.branch?.timezone||'Africa/Accra')}</p></div><div class="setting-row"><div><strong>Dine-in</strong><small>Table ordering configuration</small></div>${statusPill(state.branch?.serviceChannels?.dineIn?'available':'cancelled',state.branch?.serviceChannels?.dineIn?'Enabled':'Disabled')}</div><form class="setting-row pickup-settings-form" data-form="pickup-settings"><div><strong>Pickup</strong><small>Enable ASAP or scheduled orders and set kitchen capacity by time slot.</small><div class="pickup-settings-fields"><label><input type="checkbox" name="asapEnabled" ${pickup.asapEnabled!==false?'checked':''}/> ASAP orders</label><label><input type="checkbox" name="scheduledEnabled" ${pickup.scheduledEnabled!==false?'checked':''}/> Scheduled orders</label><label>Opens<input type="time" name="openingTime" value="${esc(pickup.openingTime||'09:00')}" required /></label><label>Closes<input type="time" name="closingTime" value="${esc(pickup.closingTime||'22:00')}" required /></label><label>Slot length<select name="slotMinutes">${[10,15,20,30,45,60].map(n=>`<option value="${n}" ${Number(pickup.slotMinutes||15)===n?'selected':''}>${n} minutes</option>`).join('')}</select></label><label>Orders per slot<input type="number" name="capacityPerSlot" min="1" max="200" value="${Number(pickup.capacityPerSlot||10)}" required /></label><label>Lead time<input type="number" name="leadMinutes" min="0" max="240" value="${Number(pickup.leadMinutes??20)}" required /></label><label>Schedule up to<input type="number" name="horizonDays" min="1" max="14" value="${Number(pickup.horizonDays||7)}" required /></label></div></div><button class="primary-button" type="submit">Save pickup settings</button></form>${pickupUrl?`<div class="setting-row"><div><strong>Guest pickup link</strong><small>${shareHint}</small><code>${esc(pickupUrl)}</code></div>${shareReady ? `<div class="menu-editor-actions"><a class="secondary-button" href="${esc(pickupUrl)}" target="_blank" rel="noopener">Open pickup menu</a><button class="secondary-button" data-action="copy-pickup-link" data-url="${esc(pickupUrl)}">Copy link</button></div>` : ''}</div>`:''}<div class="setting-row"><div><strong>Guest QR / NFC menu</strong><small>${state.branch?.publicMenuPublished?'Published and accepting orders':'Unpublished; guests cannot open this menu yet'}</small></div><button class="${state.branch?.publicMenuPublished?'secondary-button':'primary-button'}" data-action="publish-restaurant" data-published="${state.branch?.publicMenuPublished?'false':'true'}">${state.branch?.publicMenuPublished?'Unpublish menu':'Publish guest menu'}</button></div><div class="setting-row"><div><strong>Signed in as</strong><small>${esc(state.user?.email||'')}</small></div><button class="secondary-button" data-action="signout">${icon('logout',14)} Sign out</button></div><div class="auth-alert settings-alert">Paystack and SMS credentials are configured server-side. This page never stores provider secret keys in the browser.</div></section></div>`;
}
function renderContent() {
  switch(state.page){case'floor':return renderFloor();case'orders':return renderOrders();case'kitchen':return renderKitchen();case'pickup':return renderPickup();case'menu':return renderMenu();case'team':return renderTeam();case'settings':return renderSettings();default:return renderOverview();}
}
function navMarkup(){return navGroups.map(group=>`<div class="nav-group"><div class="nav-label">${group.label}</div>${group.items.map(([key,label,glyph])=>`<button class="nav-item ${state.page===key?'active':''}" data-nav="${key}">${icon(glyph,17)}<span>${label}</span></button>`).join('')}</div>`).join('');}
function renderShell() {
  const name=state.activeMembership?.tenantName||'Restaurant workspace';
  const person=state.activeMembership?.displayName||state.user?.displayName||state.user?.email||'Staff member';
  const branchName=state.branch?.name||'Loading branch…';
  return `<div class="app-shell"><aside class="sidebar"><div class="brand-lockup"><div class="brand-mark">${icon('chef',18)}</div><div><strong>kora<span>table</span></strong><small>RESTAURANT OPERATIONS</small></div></div><div class="branch-switcher"><span class="branch-logo">${esc(name.slice(0,1).toUpperCase())}</span><div><strong>${esc(name)}</strong><small>${esc(branchName)}</small></div></div><div class="sidebar-nav">${navMarkup()}</div><div class="sidebar-bottom"><div class="profile-card"><div class="profile-avatar">${esc(person.slice(0,1).toUpperCase())}</div><div><strong>${esc(person)}</strong><small>${esc(state.activeMembership?.role||'Staff')}</small></div><button class="icon-button profile-more" data-action="signout">${icon('logout',16)}</button></div></div></aside><main class="main-shell"><header class="topbar"><div class="breadcrumbs"><span>${esc(name)}</span>${icon('chevron',13)}<strong>${esc(pageTitles[state.page])}</strong></div><div class="topbar-right"><span class="live-status"><i></i>${state.firebaseError?'Firebase needs attention':'Live Firebase data'}</span><button class="icon-button notification-button" data-action="notifications" aria-label="Notifications">${icon('bell',18)}${state.serviceRequests.filter(row=>['new','escalated'].includes(row.status)).length?`<i>${state.serviceRequests.filter(row=>['new','escalated'].includes(row.status)).length}</i>`:''}</button><div class="topbar-divider"></div><span class="current-shift"><span class="online-dot"></span>${state.firebaseError?'Check connection':'Branch connected'}</span><button class="mobile-menu icon-button" data-action="mobile-menu">${icon('menu',19)}</button></div></header>${state.firebaseError?`<div class="connection-error">${icon('close',15)}${esc(state.firebaseError)}</div>`:''}<section class="content-area">${renderContent()}</section><footer class="app-footer"><span>Kora Table · ${esc(branchName)}</span><span>Live branch workspace</span><span class="footer-version">FIRESTORE <i></i> ${state.firebaseError?'ATTENTION':'CONNECTED'}</span></footer></main>${state.showNotifications?`<div class="notification-popover"><div class="notification-head"><strong>Service requests</strong><button class="text-action" data-action="close-notifications">Close</button></div>${state.serviceRequests.filter(row=>['new','escalated'].includes(row.status)).map(row=>`<div class="notification-item">${icon('bell',15)}<div><strong>${esc(row.requestType||'Guest request')} · Table ${esc(row.tableLabel||'—')}</strong><small>${esc(row.note||'')} · ${dateAge(row.createdAt)}</small></div></div>`).join('')||'<div class="empty-state">No new requests.</div>'}</div>`:''}</div>`;
}
function render() {
  if(state.phase==='setup'){app.innerHTML=renderSetup();return;}
  if(state.phase==='loading'){app.innerHTML='<main class="auth-shell"><div class="loader-mark">'+icon('chef',20)+'</div><p class="auth-copy">Connecting to Firebase…</p></main>';return;}
  if(state.phase==='auth'||state.phase==='verify'){app.innerHTML=renderAuth();return;}
  if(state.phase==='invite'){app.innerHTML=renderStaffInvite();return;}
  if(state.phase==='onboarding'){app.innerHTML=renderOnboarding();return;}
  if(state.phase==='no-membership'){app.innerHTML=`<main class="auth-shell"><section class="auth-card"><span class="eyebrow">ACCESS REQUIRED</span><h1>No restaurant workspace assigned</h1><p class="auth-copy">Your account is verified, but it has no active restaurant membership. Ask the restaurant owner to invite you, or sign in with the owner account.</p><button class="secondary-button" data-action="signout">${icon('logout',15)} Sign out</button></section></main>`;return;}
  const focused = document.activeElement;
  const fieldName = focused?.form?.matches('[data-form="table-editor"], [data-form="menu-item"]') ? focused.name : '';
  const focusedForm = fieldName ? focused.form.dataset.form : '';
  const selection = fieldName && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null;
  app.innerHTML=renderShell();
  if (fieldName) {
    const field = app.querySelector(`[data-form="${focusedForm}"]`)?.elements.namedItem(fieldName);
    field?.focus({ preventScroll: true });
    if (field && selection) field.setSelectionRange(...selection);
  }
  if(state.tableQr){app.insertAdjacentHTML('beforeend',`<div class="modal-backdrop"><section class="table-qr-modal"><button class="guest-close" data-action="close-table-qr" aria-label="Close QR code">×</button><span class="eyebrow">${esc(state.tableQr.label)}</span><h2>Guest QR and NFC link</h2><p>Print this QR code or copy the same secure link to program an NFC tag.</p><canvas id="table-qr-canvas"></canvas><div id="table-qr-error" class="muted-label"></div><small class="qr-link">${esc(state.tableQr.url)}</small><div class="page-actions"><button class="secondary-button" data-action="copy-table-link">Copy NFC link</button><button class="primary-button" data-action="print-table-qr">Print QR</button></div></section></div>`);drawTableQr();}
}
async function drawTableQr(){
  const canvas=document.querySelector('#table-qr-canvas');if(!canvas||canvas.dataset.ready)return;
  try{const qr=await import('https://esm.sh/qrcode@1.5.4');await qr.toCanvas(canvas,state.tableQr.url,{width:220,margin:1,color:{dark:'#10231e',light:'#ffffff'}});canvas.dataset.ready='true';}
  catch{const note=document.querySelector('#table-qr-error');if(note)note.textContent='QR could not be rendered. Copy the guest link and print it through the restaurant.';}
}
function onData(key,value){
  if(key==='branch')state.branch=value;
  else if(key==='tables')state.tables=value;
  else if(key==='orders')state.orders=value;
  else if(key==='kitchenTickets')state.kitchenTickets=value;
  else if(key==='serviceRequests'){
    const previous=new Set(state.serviceRequests.map(row=>row.id));
    if(state.requestsLoaded&&value.some(row=>!previous.has(row.id)&&['new','escalated'].includes(row.status)))requestTone();
    if(state.requestsLoaded&&value.some(row=>state.serviceRequests.some(old=>old.id===row.id&&old.status!=='escalated'&&row.status==='escalated')))requestTone();
    state.serviceRequests=value;state.requestsLoaded=true;
  }
  else if(key==='menuItems')state.menuItems=value;
  render();
}
function onFirebaseError(error){
  console.error(error);
  state.firebaseError=error?.code==='permission-denied'?'Your account is not authorized for this branch. Ask an owner to review your membership.':(error?.message||'Firebase connection error.');
  render();
}
async function chooseMemberships(memberships){
  state.memberships=memberships.filter(item=>item.active!==false);
  if(!state.memberships.length){state.phase='onboarding';render();return;}
  const remembered=localStorage.getItem('kora-active-membership');
  state.activeMembership=state.memberships.find(item=>item.id===remembered)||state.memberships[0];
  state.tenantId=state.activeMembership.tenantId||state.activeMembership.id;
  const allowed=state.activeMembership.branchIds||[];
  if(!allowed.length){state.phase='no-membership';render();return;}
  const storedBranch=localStorage.getItem('kora-active-branch');
  state.branchId=allowed.includes(storedBranch)?storedBranch:allowed[0];
  localStorage.setItem('kora-active-membership',state.activeMembership.id);
  localStorage.setItem('kora-active-branch',state.branchId);
  state.phase='app';
  if(state.unsubBranch)state.unsubBranch();
  state.unsubBranch=await watchBranch(state.tenantId,state.branchId,onData,onFirebaseError);
  render();
}
async function start() {
  if(!hasFirebaseConfig()){state.phase='setup';render();return;}
  try {
    state.unsubAuth=await observeAuth(async user=>{
      if(state.unsubMemberships){state.unsubMemberships();state.unsubMemberships=null;}
      if(state.unsubBranch){state.unsubBranch();state.unsubBranch=null;}
      state.user=user||null;
      state.firebaseError='';
      if(!user){state.phase='auth';render();return;}
      if(!user.emailVerified){state.phase='verify';render();return;}
      if(staffInviteToken){state.phase='invite';render();return;}
      state.phase='loading';render();
      state.unsubMemberships=await watchMemberships(user.uid,chooseMemberships,onFirebaseError);
    },onFirebaseError);
  } catch(error){onFirebaseError(error);state.phase='setup';render();}
}

function requestTone(){
  if(!state.soundEnabled)return;
  try{const A=window.AudioContext||window.webkitAudioContext;const c=new A();[660,880].forEach((f,i)=>{const o=c.createOscillator(),g=c.createGain();o.frequency.value=f;g.gain.setValueAtTime(.0001,c.currentTime+i*.12);g.gain.exponentialRampToValueAtTime(.11,c.currentTime+i*.12+.02);g.gain.exponentialRampToValueAtTime(.0001,c.currentTime+i*.12+.18);o.connect(g).connect(c.destination);o.start(c.currentTime+i*.12);o.stop(c.currentTime+i*.12+.2);});setTimeout(()=>c.close(),500);}catch{}
  if(navigator.vibrate)navigator.vibrate([80,45,80]);
}
async function handleAction(action,target){
  clearError();
  try{
    if (action === 'toggle-auth' || action === 'reset-auth') {
      if (state.busy) return;
      state.authEmail = document.querySelector('[data-form="auth"] [name="email"]')?.value.trim() || state.authEmail;
      state.authNotice = '';
      state.authMode = action === 'reset-auth' ? 'reset' : state.authMode === 'signin' ? 'signup' : 'signin';
      render();
      return;
    }
    if (action === 'resend-verification') {
      state.busy = true;
      state.authNotice = '';
      render();
      await resendVerification(state.user);
      state.busy = false;
      state.authNotice = 'Verification email requested. Check your inbox and spam folder.';
      render();
      return;
    }
    if (action === 'check-verification') {
      state.busy = true;
      state.authNotice = '';
      render();
      if (await refreshVerification(state.user)) {
        location.reload();
        return;
      }
      state.busy = false;
      setError('Email verification is still pending. Open the verification email first.');
      return;
    }
    if (action === 'signout') {
      state.authNotice = '';
      state.authMode = 'signin';
      await signOut();
      state.page = 'overview';
      return;
    }
    if(action==='notifications'){state.showNotifications=!state.showNotifications;render();return;}
    if(action==='close-notifications'){state.showNotifications=false;render();return;}
    if(action==='close-table-qr'){state.tableQr=null;render();return;}
    if(action==='copy-table-link'){await navigator.clipboard.writeText(state.tableQr.url);toast('Guest link copied. Write this URL to the NFC tag.');return;}
    if (action === 'copy-staff-invite') {
      try {
        await navigator.clipboard.writeText(state.staffInviteUrl);
        toast('Invitation copied. Send it to the staff member you invited.');
      } catch {
        toast('Clipboard unavailable. Select and copy the invitation link.', true);
      }
      return;
    }
    if (action === 'copy-pickup-link') {
      if (!state.branch?.publicMenuPublished || !state.menuItems.some(item => item.published && item.available)) return;
      try {
        await navigator.clipboard.writeText(target.dataset.url);
        toast('Pickup link copied.');
      } catch {
        toast('Clipboard unavailable. Select and copy the link shown in Settings.', true);
      }
      return;
    }
    if(action==='print-table-qr'){
      const canvas=document.querySelector('#table-qr-canvas');if(!canvas?.dataset.ready)return toast('QR is still generating. Try again shortly.',true);
      const popup=window.open('','_blank','width=460,height=560');if(!popup)return toast('Allow pop-ups to print this QR code.',true);
      popup.document.write(`<html><head><title>Table ${esc(state.tableQr.label)} QR</title><style>body{font:16px Arial,sans-serif;text-align:center;padding:30px;color:#10231e}img{width:260px;height:260px}small{word-break:break-all;color:#556}</style></head><body><h1>${esc(state.tableQr.label)}</h1><p>Scan to open the restaurant menu</p><img src="${canvas.toDataURL('image/png')}"/><p>Tap NFC or scan QR to order</p><small>${esc(state.tableQr.url)}</small><script>window.onload=()=>window.print()<\/script></body></html>`);popup.document.close();return;
    }
    if(action==='toggle-sound'){state.soundEnabled=!state.soundEnabled;render();return;}
    if(action==='toggle-floor-edit'){if(!canManageTables())return;state.floorEdit=!state.floorEdit;state.selectedFloorTables=[];render();return;}
    if(action==='close-table-session'){
      const tableId=target.dataset.tableId;if(!tableId)return;
      if(!confirm('Close this table session? It can only close after all its orders are paid or cancelled.'))return;
      await command('closeTableSession',{tenantId:state.tenantId,branchId:state.branchId,tableId});state.selectedTableId='';toast('Table session closed. The table is ready for the next party.');return;
    }
    if (['add-table', 'edit-floor-table', 'cancel-table-editor', 'table-preset'].includes(action)) {
      if (!canManageTables() || state.busy) return;
      if (action === 'cancel-table-editor') {
        state.tableEditor = null;
        render();
        return;
      }
      if (action === 'table-preset') {
        const preset = TABLE_PRESETS[Number(target.dataset.preset)];
        if (!preset || !state.tableEditor) return;
        state.tableEditor = { ...state.tableEditor, seatCount: preset.seats, shape: preset.shape };
        render();
        app.querySelector(`[data-preset="${target.dataset.preset}"]`)?.focus();
        return;
      }
      if (action === 'edit-floor-table') {
        const id = target.dataset.tableId || state.selectedFloorTables[0];
        const table = state.tables.find(row => row.id === id) || (state.newTable?.id === id ? state.newTable : null);
        if (!table) return;
        state.tableEditor = { id, label: table.label, seatCount: table.seatCount || 2, shape: table.shape || 'round', area: table.area || 'Main room' };
      } else {
        state.tableEditor = { label: nextTableLabel(), seatCount: 2, shape: 'round', area: currentFloorArea() };
      }
      state.page = 'floor';
      render();
      app.querySelector('[data-form="table-editor"] [name="label"]')?.focus();
      return;
    }
    if (action === 'open-table-qr') {
      const tableId = target.dataset.tableId;
      if (!canManageTables() || !tableId) return;
      if (state.newTable?.id === tableId && state.newTable.url) {
        state.tableQr = { label: state.newTable.label, url: state.newTable.url };
      } else {
        const result = await command('getTableGuestLink', { tenantId:state.tenantId, branchId:state.branchId, tableId });
        state.tableQr = { label: result.label, url: `${location.origin}/?table=${encodeURIComponent(result.tableToken)}` };
      }
      render();
      return;
    }
    if(action==='join-floor-tables'){
      await command('joinTables',{tenantId:state.tenantId,branchId:state.branchId,tableIds:state.selectedFloorTables});state.selectedFloorTables=[];toast('Tables joined.');return;
    }
    if(action==='separate-floor-tables'){
      const groupId=state.tables.find(row=>state.selectedFloorTables.includes(row.id) && row.tableGroupId)?.tableGroupId;if(!groupId)return;
      await command('separateTables',{tenantId:state.tenantId,branchId:state.branchId,groupId});state.selectedFloorTables=[];toast('Tables separated.');return;
    }
    if(action==='publish-restaurant'){
      const published=target.dataset.published==='true';
      await command('publishRestaurant',{tenantId:state.tenantId,branchId:state.branchId,published});
      toast(published?'Guest menu is published.':'Guest menu is unpublished.');return;
    }
    if (['create-menu-item', 'edit-menu-item', 'cancel-menu-item', 'add-menu-extra', 'remove-menu-extra'].includes(action)) {
      if (state.busy) return;
      if (action === 'add-menu-extra' || action === 'remove-menu-extra') {
        const form = app.querySelector('[data-form="menu-item"]');
        if (!form) return;
        state.menuDraft = captureMenuDraft(form);
        if (action === 'add-menu-extra') {
          if (state.menuDraft.extras.length >= 12) return;
          state.menuDraft.extras.push({ name: '', price: '0.00', available: true });
        } else {
          const index = Number(target.dataset.index);
          if (!Number.isInteger(index) || index < 0 || index >= state.menuDraft.extras.length) return;
          state.menuDraft.extras.splice(index, 1);
        }
        render();
        if (action === 'add-menu-extra') app.querySelector(`[name="extraName${state.menuDraft.extras.length - 1}"]`)?.focus();
        return;
      }
      state.menuEditor = action !== 'cancel-menu-item';
      state.menuDraft = {};
      if (action === 'edit-menu-item') {
        const item = state.menuItems.find(row => row.id === target.dataset.itemId);
        if (!item) { state.menuEditor = false; return; }
        state.menuDraft = {
          itemId: item.id, name: item.name, category: item.category, stationId: item.stationId, price: (item.pricePesewas / 100).toFixed(2),
          description: item.description, imageUrl: item.imageUrl, publish: item.published ? 'on' : 'off', wasPublished: Boolean(item.published),
          extras: (item.extras || []).map(extra => ({ ...extra, price: (extra.pricePesewas / 100).toFixed(2) })),
        };
      }
      render();
      if (state.menuEditor) app.querySelector('[data-form="menu-item"] [name="name"]')?.focus();
      return;
    }
  }catch(error){state.busy=false;toast(error.message||'Action failed.',true);}
}

app.addEventListener('input', event => {
  if (event.target.form?.matches('[data-form="menu-item"]')) {
    state.menuDraft = captureMenuDraft(event.target.form);
    return;
  }
  if (!state.tableEditor || !event.target.form?.matches('[data-form="table-editor"]')) return;
  Object.assign(state.tableEditor, Object.fromEntries(new FormData(event.target.form)));
  for (const button of app.querySelectorAll('[data-preset]')) {
    const preset = TABLE_PRESETS[Number(button.dataset.preset)];
    button.setAttribute('aria-pressed', String(Number(state.tableEditor.seatCount) === preset.seats && state.tableEditor.shape === preset.shape));
  }
});

app.addEventListener('submit',async event=>{
  const form=event.target.closest('form[data-form]');if(!form)return;
  event.preventDefault();
  if (state.busy) return;
  const data = Object.fromEntries(new FormData(form).entries());
  clearError();
  state.authNotice = '';
  if (form.dataset.form === 'auth') state.authEmail = data.email.trim();
  if (form.dataset.form === 'table-editor') state.tableEditor = { ...state.tableEditor, ...data };
  if (form.dataset.form === 'create-invite') { state.staffInviteDraft = data; state.staffInviteUrl = ''; }
  if (form.dataset.form === 'menu-item') state.menuDraft = captureMenuDraft(form);
  state.busy = true;
  render();
  try{
    if (form.dataset.form === 'table-editor') {
      if (!canManageTables() || !state.tableEditor) throw new Error('You do not have permission to manage tables.');
      const { id } = state.tableEditor;
      const label = data.label.trim();
      const area = data.area.trim();
      const seatCount = Number(data.seatCount);
      if (!label || !area || !Number.isInteger(seatCount) || seatCount < 1 || seatCount > 24) throw new Error('Enter a table name, dining area, and 1–24 seats.');
      if (state.tables.some(row => row.id !== id && String(row.label).trim().toLowerCase() === label.toLowerCase())) throw new Error('That table name is already in use. Choose another name.');
      const details = { tenantId: state.tenantId, branchId: state.branchId, label, area, seatCount, shape: data.shape };
      if (id) {
        const previous = state.tables.find(table => table.id === id) || state.newTable;
        const position = (previous?.area || 'Main room') === area ? undefined : { ...nextTablePosition(area), rotation: previous?.position?.rotation || 0 };
        await command('updateTableLayout', { ...details, tableId: id, ...(position ? { position } : {}) });
        if (state.newTable?.id === id) Object.assign(state.newTable, { label, area, seatCount, shape: data.shape });
        state.selectedTableId = id;
      } else {
        const position = nextTablePosition(area);
        const result = await command('createTable', { ...details, ...position, guestBaseUrl: location.origin });
        state.newTable = { id: result.tableId, label, area, seatCount, shape: data.shape, position, url: result.guestUrl };
        state.selectedTableId = result.tableId;
      }
      state.floorArea = area;
      state.floorEdit = false;
      state.selectedFloorTables = [];
      state.tableEditor = null;
      toast(id ? 'Table details saved.' : `${label} added.`);
    }
    if (form.dataset.form === 'create-invite') {
      const invite = await command('createStaffInvite', { tenantId: state.tenantId, branchId: state.branchId, email: data.email, role: data.role });
      state.staffInviteUrl = `${location.origin}/?invite=${encodeURIComponent(invite.token)}`;
    }
    if (form.dataset.form === 'accept-invite') {
      await command('acceptStaffInvite', { inviteToken: staffInviteToken });
      location.assign('/');
      return;
    }
    if (form.dataset.form === 'menu-item') {
      const draft = state.menuDraft;
      const pricePesewas = Math.round(Number(draft.price) * 100);
      if (!Number.isSafeInteger(pricePesewas) || pricePesewas < 1) throw new Error('Enter a valid item price.');
      const extras = draft.extras.map(extra => {
        const price = Math.round(Number(extra.price) * 100);
        if (!extra.name.trim() || extra.price === '' || !Number.isSafeInteger(price) || price < 0) throw new Error('Give every extra a name and a valid price.');
        return { ...(extra.id ? { id: extra.id } : {}), name: extra.name.trim(), pricePesewas: price, available: extra.available };
      });
      const payload = { tenantId: state.tenantId, branchId: state.branchId, name: draft.name.trim(), category: draft.category.trim(), stationId: draft.stationId, pricePesewas,
        description: draft.description.trim(), imageUrl: draft.imageUrl.trim(), extras };
      const { itemId } = draft.itemId
        ? await command('updateMenuItem', { ...payload, itemId: draft.itemId })
        : await command('createMenuItem', payload);
      state.menuEditor = false;
      state.menuDraft = {};
      const published = draft.publish === 'on';
      if (Boolean(draft.wasPublished) !== published) {
        try {
          await command('publishMenuItem', { tenantId: state.tenantId, branchId: state.branchId, itemId, published });
        } catch {
          toast('Item saved. Change its publication status on the menu row.', true);
          state.busy = false;
          render();
          return;
        }
      }
      toast('Menu item saved.');
    }
    if(form.dataset.form==='pickup-settings'){
      await command('setPickupSettings',{tenantId:state.tenantId,branchId:state.branchId,settings:{asapEnabled:form.elements.namedItem('asapEnabled').checked,scheduledEnabled:form.elements.namedItem('scheduledEnabled').checked,openingTime:data.openingTime,closingTime:data.closingTime,slotMinutes:Number(data.slotMinutes),capacityPerSlot:Number(data.capacityPerSlot),leadMinutes:Number(data.leadMinutes),horizonDays:Number(data.horizonDays)}});
      toast('Pickup settings saved.');state.busy=false;render();return;
    }
    if(form.dataset.form==='auth'){
      if (state.authMode === 'reset') {
        try {
          await sendPasswordReset(state.authEmail);
        } catch (error) {
          if (error.code !== 'auth/user-not-found') throw error;
        }
        state.authMode = 'signin';
        state.authNotice = 'If an account exists, check your inbox and spam folder for a reset link. Then sign in here with your new password.';
      } else if (state.authMode === 'signup') {
        if (data.password !== data.confirmPassword) throw new Error('Passwords do not match.');
        await createAccount(state.authEmail, data.password);
      } else {
        await signIn(state.authEmail, data.password);
      }
    }
    if(form.dataset.form==='onboarding'){
      await command('bootstrapRestaurant',{restaurantName:data.restaurantName,branchName:data.branchName,address:data.address||''});
      toast('Restaurant workspace created. Loading its live branch…');
    }
  } catch (error) {
    state.busy = false;
    if (error.code === 'auth/email-already-in-use') {
      state.authMode = 'reset';
      state.uiError = 'This email already has an account. Send a reset link below.';
    } else if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(error.code)) {
      state.uiError = 'Email or password didn’t match. Try again or choose Forgot password.';
    } else {
      state.uiError = error.message || 'Unable to complete the request.';
    }
    render();
    return;
  }
  state.busy=false;render();
});
app.addEventListener('click',async event=>{
  const nav=event.target.closest('[data-nav]');if(nav){state.page=nav.dataset.nav;render();return;}
  const ack=event.target.closest('[data-ack]');if(ack){try{await command('acknowledgeServiceRequest',{tenantId:state.tenantId,branchId:state.branchId,requestId:ack.dataset.ack});toast('Request acknowledged.');}catch(error){toast(error.message||'Unable to acknowledge request.',true);}return;}
  const ticket=event.target.closest('[data-ticket-status]');if(ticket){try{await command('updateKitchenTicket',{tenantId:state.tenantId,branchId:state.branchId,ticketId:ticket.dataset.ticketStatus,status:ticket.dataset.next});toast('Kitchen ticket updated.');}catch(error){toast(error.message||'Unable to update ticket.',true);}return;}
  const menuToggle=event.target.closest('[data-menu-toggle]');if(menuToggle){const item=state.menuItems.find(row=>row.id===menuToggle.dataset.menuToggle);if(!item)return;try{await command('setMenuAvailability',{tenantId:state.tenantId,branchId:state.branchId,itemId:item.id,available:!item.available});toast(`${item.name} availability updated.`);}catch(error){toast(error.message||'Unable to update menu.',true);}return;}
  const menuPublish=event.target.closest('[data-menu-publish]');if(menuPublish){const item=state.menuItems.find(row=>row.id===menuPublish.dataset.menuPublish);if(!item)return;try{await command('publishMenuItem',{tenantId:state.tenantId,branchId:state.branchId,itemId:item.id,published:!item.published});toast(`${item.name} ${item.published?'removed from':'published to'} the guest menu.`);}catch(error){toast(error.message||'Unable to publish menu item.',true);}return;}
  const action=event.target.closest('[data-action]');if(action){await handleAction(action.dataset.action,action);return;}
  const area = event.target.closest('[data-area]');
  if (area) {
    state.floorArea = area.dataset.area;
    state.selectedFloorTables = [];
    state.selectedTableId = '';
    render();
    return;
  }
  const floorTable=event.target.closest('[data-floor-drag]');if(floorTable&&state.floorEdit){if(floorTable.dataset.dragged){delete floorTable.dataset.dragged;return;}const id=floorTable.dataset.floorDrag;state.selectedFloorTables=state.selectedFloorTables.includes(id)?state.selectedFloorTables.filter(value=>value!==id):[...state.selectedFloorTables,id];render();return;}
  const cashPaid=event.target.closest('[data-cash-paid]');if(cashPaid){try{await command('recordCashPayment',{tenantId:state.tenantId,branchId:state.branchId,orderId:cashPaid.dataset.cashPaid});toast('Cash payment recorded.');}catch(error){toast(error.message||'Could not record cash payment.',true);}return;}
  const table=event.target.closest('[data-table]');if(table){state.selectedTableId=table.dataset.table; const row=state.tables.find(item=>item.id===state.selectedTableId); if(row)state.floorArea=row.area||'Main room'; state.page='floor';render();return;}
});

let floorDrag=null;
app.addEventListener('pointerdown',event=>{
  const node=event.target.closest('[data-floor-drag]');if(!state.floorEdit||!node)return;
  const canvas=node.closest('.floor-canvas');if(!canvas)return;
  floorDrag={id:node.dataset.floorDrag,node,canvas,startX:event.clientX,startY:event.clientY,left:node.offsetLeft,top:node.offsetTop,moved:false};node.setPointerCapture?.(event.pointerId);
});
app.addEventListener('pointermove',event=>{
  if(!floorDrag)return;const dx=event.clientX-floorDrag.startX,dy=event.clientY-floorDrag.startY;if(Math.abs(dx)+Math.abs(dy)>4)floorDrag.moved=true;
  if(!floorDrag.moved)return;const node=floorDrag.node,canvas=floorDrag.canvas;const x=Math.max(4,Math.min(96,(floorDrag.left+dx)/canvas.clientWidth*100));const y=Math.max(8,Math.min(92,(floorDrag.top+dy)/canvas.clientHeight*100));node.style.left=`${x}%`;node.style.top=`${y}%`;
});
app.addEventListener('pointerup',async()=>{
  if(!floorDrag)return;const drag=floorDrag;floorDrag=null;if(!drag.moved)return;
  drag.node.dataset.dragged='true';const x=parseFloat(drag.node.style.left),y=parseFloat(drag.node.style.top);
  try{await command('updateTableLayout',{tenantId:state.tenantId,branchId:state.branchId,tableId:drag.id,position:{x,y,rotation:0}});toast('Table position saved for the whole team.');}
  catch(error){toast(error.message||'Unable to save table position.',true);render();}
});

if (new URLSearchParams(location.search).has('table') || new URLSearchParams(location.search).has('pickup') || new URLSearchParams(location.search).has('bill')) {
  import('./guest.js').then(module => module.startGuest());
} else {
  start();
}

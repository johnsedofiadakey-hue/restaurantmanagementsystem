'use strict';

const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');

admin.initializeApp();
const db = admin.firestore();
const REGION = 'europe-west4';
const ROLE = Object.freeze({ OWNER: 'OWNER', MANAGER: 'MANAGER', CASHIER: 'CASHIER', WAITER: 'WAITER', KITCHEN: 'KITCHEN', MENU_EDITOR: 'MENU_EDITOR' });
const PAYSTACK_SECRET_KEY = defineSecret('PAYSTACK_SECRET_KEY');
const PAYSTACK_WEBHOOK_SECRET = defineSecret('PAYSTACK_WEBHOOK_SECRET');
const MNOTIFY_API_KEY = defineSecret('MNOTIFY_API_KEY');
const MNOTIFY_SENDER_ID = defineString('MNOTIFY_SENDER_ID', { default: '' });
const paystackEnabled = () => process.env.KORA_PAYSTACK_ENABLED === 'true';
const smsEnabled = () => process.env.KORA_SMS_ENABLED === 'true';

function requirePaystack() {
  if (!paystackEnabled()) {
    throw new HttpsError('failed-precondition', 'Mobile Money is currently unavailable. Please pay at the counter.');
  }
}

function requireUser(request) {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Sign in to continue.');
  return request.auth.uid;
}
function cleanText(value, field, max = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new HttpsError('invalid-argument', `${field} is required and must be under ${max} characters.`);
  }
  return value.trim();
}
function branchRef(tenantId, branchId) {
  if (![tenantId, branchId].every(value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value))) {
    throw new HttpsError('invalid-argument', 'Invalid restaurant or branch identifier.');
  }
  return db.doc(`tenants/${tenantId}/branches/${branchId}`);
}
function safeId(value, field) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new HttpsError('invalid-argument', `${field} is invalid.`);
  return value;
}
async function requireMembership(uid, tenantId, branchId, allowedRoles = []) {
  const ref = db.doc(`tenants/${tenantId}/memberships/${uid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('active') !== true || !snap.get('branchIds')?.includes(branchId)) {
    throw new HttpsError('permission-denied', 'You do not have access to this branch.');
  }
  const role = snap.get('role');
  if (allowedRoles.length && !allowedRoles.includes(role)) {
    throw new HttpsError('permission-denied', 'Your role cannot perform this action.');
  }
  return { ref, data: snap.data(), role };
}
function newId() { return db.collection('_ids').doc().id; }
function slugify(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'restaurant';
}

exports.bootstrapRestaurant = onCall({ region: REGION, maxInstances: 10 }, async request => {
  const uid = requireUser(request);
  const emailVerified = request.auth.token.email_verified === true;
  if (!emailVerified) throw new HttpsError('failed-precondition', 'Verify your email before creating a restaurant workspace.');
  const restaurantName = cleanText(request.data?.restaurantName, 'Restaurant name', 100);
  const branchName = cleanText(request.data?.branchName, 'Branch name', 80);
  const address = typeof request.data?.address === 'string' ? request.data.address.trim().slice(0, 180) : '';
  const tenantId = newId();
  const branchId = newId();
  const publicSlug = `${slugify(restaurantName)}-${tenantId.slice(0, 6)}`;
  const now = admin.firestore.FieldValue.serverTimestamp();
  const batch = db.batch();
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const branch = branchRef(tenantId, branchId);
  const membership = db.doc(`tenants/${tenantId}/memberships/${uid}`);
  const userMembership = db.doc(`users/${uid}/memberships/${tenantId}`);
  const publicProfile = db.doc(`publicRestaurants/${publicSlug}`);
  batch.create(tenantRef, { name: restaurantName, slug: publicSlug, status: 'active', createdAt: now, createdBy: uid, currency: 'GHS' });
  batch.create(branch, { name: branchName, address, publicSlug, timezone: 'Africa/Accra', currency: 'GHS', status: 'active', serviceChannels: { dineIn: true, pickup: true }, pickupSettings: { enabled: true, asapEnabled: true, scheduledEnabled: true, slotMinutes: 15, leadMinutes: 20, horizonDays: 7, capacityPerSlot: 10, openingTime: '09:00', closingTime: '22:00' }, createdAt: now, updatedAt: now });
  batch.create(membership, { uid, email: request.auth.token.email || '', displayName: request.auth.token.name || '', role: ROLE.OWNER, branchIds: [branchId], active: true, createdAt: now });
  batch.create(userMembership, { tenantId, tenantName: restaurantName, role: ROLE.OWNER, branchIds: [branchId], active: true, createdAt: now });
  batch.create(publicProfile, { tenantId, branchId, name: restaurantName, branchName, published: false, createdAt: now });
  await batch.commit();
  return { tenantId, branchId, tenantName: restaurantName, branchName, publicSlug };
});

const STAFF_INVITE_ROLES = new Set([ROLE.MANAGER, ROLE.CASHIER, ROLE.WAITER, ROLE.KITCHEN, ROLE.MENU_EDITOR]);

exports.createStaffInvite = onCall({ region: REGION, maxInstances: 15 }, async request => {
  const uid = requireUser(request);
  const tenantId = safeId(request.data?.tenantId, 'Restaurant ID');
  const branchId = safeId(request.data?.branchId, 'Branch ID');
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER]);
  const email = cleanText(request.data?.email, 'Staff email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid staff email address.');
  const role = request.data?.role;
  if (!STAFF_INVITE_ROLES.has(role)) throw new HttpsError('invalid-argument', 'Choose one of the staff roles.');
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = admin.firestore.Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.collection('staffInvites').doc(hash).create({
    tenantId, branchId, email, role, expiresAt, status: 'pending', createdBy: uid, createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return { token, expiresAt: expiresAt.toDate().toISOString() };
});

exports.acceptStaffInvite = onCall({ region: REGION, maxInstances: 25 }, async request => {
  const uid = requireUser(request);
  const email = String(request.auth.token.email || '').trim().toLowerCase();
  if (!email || request.auth.token.email_verified !== true) throw new HttpsError('failed-precondition', 'Verify your email before accepting this invitation.');
  const token = request.data?.inviteToken;
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpsError('invalid-argument', 'This invitation link is invalid.');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const inviteRef = db.collection('staffInvites').doc(hash);
  return db.runTransaction(async transaction => {
    const invite = await transaction.get(inviteRef);
    if (!invite.exists) throw new HttpsError('not-found', 'This invitation was not found. Ask the restaurant owner for a new one.');
    const details = invite.data();
    if (details.email !== email) throw new HttpsError('permission-denied', 'Sign in with the email address that received this invitation.');
    if (details.status === 'accepted' && details.acceptedBy === uid) return { ok: true };
    if (details.status !== 'pending' || details.expiresAt.toMillis() <= Date.now() || !STAFF_INVITE_ROLES.has(details.role)) {
      throw new HttpsError('failed-precondition', 'This invitation is no longer valid. Ask the restaurant owner for a new one.');
    }
    const branch = branchRef(details.tenantId, details.branchId);
    const tenantRef = branch.parent.parent;
    const membershipRef = tenantRef.collection('memberships').doc(uid);
    const inviterRef = tenantRef.collection('memberships').doc(safeId(details.createdBy, 'Inviter ID'));
    const [tenant, branchSnap, membership, inviter] = await transaction.getAll(tenantRef, branch, membershipRef, inviterRef);
    if (!tenant.exists || tenant.get('status') !== 'active' || !branchSnap.exists || branchSnap.get('status') !== 'active' ||
        !inviter.exists || inviter.get('active') !== true || inviter.get('role') !== ROLE.OWNER || !inviter.get('branchIds')?.includes(branch.id)) {
      throw new HttpsError('failed-precondition', 'This invitation is no longer valid. Ask the restaurant owner for a new one.');
    }
    if (membership.exists) throw new HttpsError('already-exists', 'You already have a membership with this restaurant. Ask its owner to update your access.');
    const now = admin.firestore.FieldValue.serverTimestamp();
    const access = { active: true, role: details.role, branchIds: [branch.id], createdAt: now };
    transaction.create(membershipRef, { ...access, uid, email, displayName: request.auth.token.name || '', createdBy: details.createdBy });
    transaction.create(db.doc(`users/${uid}/memberships/${tenantRef.id}`), { ...access, tenantId: tenantRef.id, tenantName: tenant.get('name') });
    transaction.update(inviteRef, { status: 'accepted', acceptedBy: uid, acceptedAt: now });
    return { ok: true };
  });
});

exports.createTable = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  const label = cleanText(request.data?.label, 'Table label', 24);
  const shape = ['round', 'square', 'rectangle'].includes(request.data?.shape) ? request.data.shape : 'round';
  const seatCount = Math.max(1, Math.min(24, Number(request.data?.seatCount) || 2));
  const area = cleanText(request.data?.area || 'Main room', 'Area', 60);
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const tableId = newId();
  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const now = admin.firestore.FieldValue.serverTimestamp();
  const clamp = value => Math.max(0, Math.min(100, Number(value) || 0));
  const batch = db.batch();
  batch.create(branchRef(tenantId, branchId).collection('tables').doc(tableId), {
    label, shape, seatCount, area, status: 'available', enabled: true,
    position: { x: clamp(request.data?.x), y: clamp(request.data?.y), rotation: 0 },
    createdAt: now, updatedAt: now, createdBy: uid,
  });
  batch.create(db.doc(`publicTableTokens/${tokenHash}`), { tenantId, branchId, tableId, active: true, createdAt: now });
  batch.create(db.collection('privateTableLinks').doc(tableId), { tenantId, branchId, token, createdAt: now });
  await batch.commit();
  return { tableId, tableToken: token, guestUrl: `${request.data?.guestBaseUrl || ''}/?table=${encodeURIComponent(token)}` };
});

exports.getTableGuestLink = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  const branch = branchRef(tenantId, branchId);
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const tableId = safeId(request.data?.tableId, 'Table ID');
  const tableRef = branch.collection('tables').doc(tableId);
  const linkRef = db.collection('privateTableLinks').doc(tableId);

  return db.runTransaction(async transaction => {
    const [table, link] = await transaction.getAll(tableRef, linkRef);
    if (!table.exists || table.get('enabled') !== true) throw new HttpsError('not-found', 'This table is unavailable.');
    if (link.exists) {
      if (link.get('tenantId') !== tenantId || link.get('branchId') !== branchId) throw new HttpsError('permission-denied', 'This link belongs to another branch.');
      return { tableToken: link.get('token'), label: table.get('label') };
    }
    // Older tables stored only a hash, so create one reusable link without retiring their printed codes.
    const token = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const createdAt = admin.firestore.FieldValue.serverTimestamp();
    transaction.create(linkRef, { tenantId, branchId, token, createdAt });
    transaction.create(db.collection('publicTableTokens').doc(hash), { tenantId, branchId, tableId, active: true, createdAt });
    return { tableToken: token, label: table.get('label') };
  });
});

exports.updateTableLayout = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const tableId = safeId(request.data?.tableId, 'Table ID');
  const tableRef = branchRef(tenantId, branchId).collection('tables').doc(tableId);
  const update = { updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: uid };
  if (request.data?.position) {
    const { x, y, rotation = 0 } = request.data.position;
    if (![x, y, rotation].every(value => Number.isFinite(Number(value))) || Number(x) < 0 || Number(x) > 100 || Number(y) < 0 || Number(y) > 100 || Number(rotation) < 0 || Number(rotation) >= 360) throw new HttpsError('invalid-argument', 'Table position or rotation is invalid.');
    update.position = { x: Number(x), y: Number(y), rotation: Number(rotation) };
  }
  if (request.data?.shape !== undefined) {
    if (!['round', 'square', 'rectangle'].includes(request.data.shape)) throw new HttpsError('invalid-argument', 'Choose a round, square, or rectangle table.');
    update.shape = request.data.shape;
  }
  if (request.data?.seatCount !== undefined) {
    const seats = Number(request.data.seatCount);
    if (!Number.isInteger(seats) || seats < 1 || seats > 24) throw new HttpsError('invalid-argument', 'Seat count must be between 1 and 24.');
    update.seatCount = seats;
  }
  if (request.data?.label !== undefined) update.label = cleanText(request.data.label, 'Table label', 24);
  if (request.data?.area !== undefined) update.area = cleanText(request.data.area, 'Dining area', 60);
  await db.runTransaction(async transaction => {
    const snap = await transaction.get(tableRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Table not found in this branch.');
    transaction.update(tableRef, update);
  });
  return { ok: true };
});

exports.joinTables = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const ids = [...new Set(Array.isArray(request.data?.tableIds) ? request.data.tableIds.map(id => safeId(id, 'Table ID')) : [])];
  if (ids.length < 2 || ids.length > 8) throw new HttpsError('invalid-argument', 'Select between 2 and 8 tables to join.');
  const refs = ids.map(id => branchRef(tenantId, branchId).collection('tables').doc(id));
  const groupId = newId();
  const branch = branchRef(tenantId, branchId);
  await db.runTransaction(async transaction => {
    const snapshots = await transaction.getAll(...refs);
    if (snapshots.some(snap => !snap.exists)) throw new HttpsError('not-found', 'One or more tables were not found in this branch.');
    if (snapshots.some(snap => snap.get('tableGroupId'))) throw new HttpsError('failed-precondition', 'Separate existing joined tables before creating another group.');
    const activeRefs = ids.map(id => branch.collection('activeTableSessions').doc(id));
    const activeSnaps = await transaction.getAll(...activeRefs);
    if (activeSnaps.some(snap => snap.exists && ['open', 'billing'].includes(snap.get('status')))) throw new HttpsError('failed-precondition', 'Close or settle each selected table session before joining tables.');
    const now = admin.firestore.FieldValue.serverTimestamp();
    refs.forEach(ref => transaction.update(ref, { tableGroupId: groupId, updatedAt: now, updatedBy: uid }));
  });
  return { groupId };
});

exports.separateTables = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const groupId = safeId(request.data?.groupId, 'Table group ID');
  const branch = branchRef(tenantId, branchId);
  const groupActiveRef = branch.collection('activeTableSessions').doc(`g_${groupId}`);
  await db.runTransaction(async transaction => {
    const tables = await transaction.get(branch.collection('tables').where('tableGroupId', '==', groupId));
    if (tables.empty) throw new HttpsError('not-found', 'Joined table group not found.');
    const activeSnap = await transaction.get(groupActiveRef);
    if (activeSnap.exists && ['open', 'billing'].includes(activeSnap.get('status'))) throw new HttpsError('failed-precondition', 'Close or settle the joined table session before separating these tables.');
    const now = admin.firestore.FieldValue.serverTimestamp();
    tables.docs.forEach(doc => transaction.update(doc.ref, { tableGroupId: admin.firestore.FieldValue.delete(), updatedAt: now, updatedBy: uid }));
  });
  return { ok: true };
});

exports.acknowledgeServiceRequest = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, requestId } = request.data || {};
  const membership = await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.WAITER]);
  const ref = branchRef(tenantId, branchId).collection('serviceRequests').doc(cleanText(requestId, 'Request ID', 100));
  await db.runTransaction(async transaction => {
    const snap = await transaction.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Request not found.');
    if (!['new', 'escalated'].includes(snap.get('status'))) return;
    transaction.update(ref, { status: 'acknowledged', acknowledgedBy: uid, acknowledgedByName: membership.data.displayName || request.auth.token.name || 'Staff', acknowledgedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.set(branchRef(tenantId, branchId).collection('supervisorAlerts').doc(ref.id), { requestId: ref.id, status: 'acknowledged', acknowledgedBy: uid, acknowledgedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  });
  return { ok: true };
});

exports.updateKitchenTicket = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, ticketId, status } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.KITCHEN, ROLE.WAITER]);
  if (!['acknowledged', 'preparing', 'ready', 'collected', 'recalled'].includes(status)) {
    throw new HttpsError('invalid-argument', 'Unsupported kitchen ticket status.');
  }
  const branch = branchRef(tenantId, branchId);
  const ticketRef = branch.collection('kitchenTickets').doc(cleanText(ticketId, 'Ticket ID', 100));
  await db.runTransaction(async transaction => {
    const ticket = await transaction.get(ticketRef);
    if (!ticket.exists) throw new HttpsError('not-found', 'Kitchen ticket not found.');
    const orderId = safeId(ticket.get('orderId'), 'Order ID');
    const orderRef = branch.collection('orders').doc(orderId);
    const order = await transaction.get(orderRef);
    if (!order.exists) throw new HttpsError('not-found', 'The order for this ticket was not found.');
    if (['cancelled', 'refunded', 'payment_review'].includes(order.get('status'))) {
      throw new HttpsError('failed-precondition', 'This order is no longer in the kitchen queue.');
    }
    const stations = new Set((order.get('items') || []).map(item => item.stationId || 'hot-kitchen'));
    const siblings = [...stations].map(station => branch.collection('kitchenTickets').doc(`${orderId}_${station}`))
      .filter(ref => ref.id !== ticketRef.id);
    const siblingTickets = siblings.length ? await transaction.getAll(...siblings) : [];
    const statuses = [status, ...siblingTickets.map(sibling => sibling.get('status') || 'new')];
    const allCollected = statuses.every(value => value === 'collected');
    const allReady = statuses.every(value => ['ready', 'collected'].includes(value));
    const anyStarted = statuses.some(value => ['preparing', 'ready', 'collected', 'recalled'].includes(value));
    const orderStatus = allCollected ? 'collected' : allReady ? 'ready' : anyStarted ? 'preparing' : 'placed';
    const now = admin.firestore.FieldValue.serverTimestamp();
    const remove = admin.firestore.FieldValue.delete();
    transaction.update(ticketRef, { status, updatedAt: now, updatedBy: uid, ...(status === 'ready' ? { readyAt: now } : {}) });
    if (order.get('status') !== orderStatus) {
      transaction.update(orderRef, {
        status: orderStatus,
        updatedAt: now,
        readyAt: allReady ? order.get('readyAt') || now : remove,
        collectedAt: allCollected ? now : remove,
      });
    }
  });
  return { ok: true };
});

exports.setMenuAvailability = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, itemId, available } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.MENU_EDITOR]);
  if (typeof available !== 'boolean') throw new HttpsError('invalid-argument', 'Availability must be true or false.');
  const ref = branchRef(tenantId, branchId).collection('menuItems').doc(cleanText(itemId, 'Menu item ID', 100));
  await ref.update({ available, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: uid });
  return { ok: true };
});

exports.setPickupSettings = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  const input = request.data?.settings || {};
  const slotMinutes = Number(input.slotMinutes);
  const leadMinutes = Number(input.leadMinutes);
  const capacityPerSlot = Number(input.capacityPerSlot);
  const horizonDays = Number(input.horizonDays);
  const openingTime = String(input.openingTime || '');
  const closingTime = String(input.closingTime || '');
  const minutes = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : -1;
  if (!Number.isInteger(slotMinutes) || slotMinutes < 10 || slotMinutes > 60 || !Number.isInteger(leadMinutes) || leadMinutes < 0 || leadMinutes > 240 || !Number.isInteger(capacityPerSlot) || capacityPerSlot < 1 || capacityPerSlot > 200 || !Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 14 || minutes(openingTime) < 0 || minutes(closingTime) <= minutes(openingTime) || minutes(closingTime) - minutes(openingTime) < slotMinutes) throw new HttpsError('invalid-argument', 'Check pickup hours, lead time, slot size, capacity, and scheduling window.');
  if (typeof input.asapEnabled !== 'boolean' || typeof input.scheduledEnabled !== 'boolean' || (!input.asapEnabled && !input.scheduledEnabled)) throw new HttpsError('invalid-argument', 'Enable at least one pickup timing option.');
  const publicProfile = await db.collection('publicRestaurants').where('tenantId', '==', tenantId).where('branchId', '==', branchId).limit(1).get();
  const slug = publicProfile.empty ? '' : publicProfile.docs[0].id;
  await branchRef(tenantId, branchId).update({ serviceChannels: { dineIn: true, pickup: true }, ...(slug ? { publicSlug: slug } : {}), pickupSettings: { enabled: true, asapEnabled: input.asapEnabled, scheduledEnabled: input.scheduledEnabled, slotMinutes, leadMinutes, horizonDays, capacityPerSlot, openingTime, closingTime, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: uid }, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { ok: true };
});

function menuDetails(data) {
  const name = cleanText(data.name, 'Item name', 100);
  const category = cleanText(data.category, 'Category', 60);
  const stationId = cleanText(data.stationId || 'hot-kitchen', 'Kitchen station', 60);
  if (stationId.includes('/')) throw new HttpsError('invalid-argument', 'Choose a valid kitchen station.');
  const pricePesewas = Number(data.pricePesewas);
  if (!Number.isSafeInteger(pricePesewas) || pricePesewas < 0 || pricePesewas > 10000000) throw new HttpsError('invalid-argument', 'Enter a valid price in pesewas.');
  const description = data.description ? cleanText(data.description, 'Description', 300) : '';
  let imageUrl = '';
  if (data.imageUrl) {
    try {
      const url = new URL(cleanText(data.imageUrl, 'Photo URL', 1000));
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid photo URL');
      imageUrl = url.href;
    } catch {
      throw new HttpsError('invalid-argument', 'Enter a photo URL that starts with https://.');
    }
  }
  const options = data.extras ?? [];
  if (!Array.isArray(options) || options.length > 12) throw new HttpsError('invalid-argument', 'Add up to 12 extras per menu item.');
  const ids = new Set();
  const names = new Set();
  const extras = options.map(option => {
    const id = option?.id ? safeId(option.id, 'Extra ID') : newId();
    const extraName = cleanText(option?.name, 'Extra name', 60);
    const extraPrice = Number(option?.pricePesewas);
    if (ids.has(id) || names.has(extraName.toLowerCase()) || !Number.isSafeInteger(extraPrice) || extraPrice < 0 || extraPrice > 10000000) {
      throw new HttpsError('invalid-argument', 'Use a unique name and a valid price for each extra.');
    }
    ids.add(id);
    names.add(extraName.toLowerCase());
    return { id, name: extraName, pricePesewas: extraPrice, available: option.available !== false };
  });
  return { name, category, stationId, pricePesewas, description, imageUrl, extras };
}

exports.createMenuItem = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  const branch = branchRef(tenantId, branchId);
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.MENU_EDITOR]);
  const itemId = newId();
  await branch.collection('menuItems').doc(itemId).create({
    ...menuDetails(request.data), currency: 'GHS', available: true, published: false,
    modifierGroupIds: [], dietaryTags: [], createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(), createdBy: uid,
  });
  return { itemId };
});

exports.updateMenuItem = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, itemId } = request.data || {};
  const branch = branchRef(tenantId, branchId);
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.MENU_EDITOR]);
  const ref = branch.collection('menuItems').doc(safeId(itemId, 'Menu item ID'));
  const fields = menuDetails(request.data);
  await db.runTransaction(async transaction => {
    const current = await transaction.get(ref);
    if (!current.exists) throw new HttpsError('not-found', 'Menu item not found.');
    transaction.update(ref, { ...fields, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: uid });
  });
  return { itemId };
});

function publicMenuItem(doc) {
  const data = doc.data();
  const extras = Array.isArray(data.extras) ? data.extras.filter(extra => extra.available !== false)
    .map(({ id, name, pricePesewas }) => ({ id, name, pricePesewas })) : [];
  return { id: doc.id, name: data.name, description: data.description || '', category: data.category, pricePesewas: data.pricePesewas, imageUrl: data.imageUrl || '', dietaryTags: data.dietaryTags || [], extras };
}

async function resolveGuestTable(tableToken) {
  if (typeof tableToken !== 'string' || tableToken.length < 32 || tableToken.length > 100) throw new HttpsError('invalid-argument', 'The table QR/NFC code is invalid.');
  const tokenHash = crypto.createHash('sha256').update(tableToken).digest('hex');
  const tokenSnap = await db.doc(`publicTableTokens/${tokenHash}`).get();
  if (!tokenSnap.exists || tokenSnap.get('active') !== true) throw new HttpsError('not-found', 'This table code is inactive. Ask a staff member for help.');
  const token = tokenSnap.data();
  const ref = branchRef(token.tenantId, token.branchId);
  const [branchSnap, tableSnap, restaurantQuery] = await Promise.all([
    ref.get(), ref.collection('tables').doc(safeId(token.tableId, 'Table ID')).get(),
    db.collection('publicRestaurants').where('tenantId', '==', token.tenantId).where('branchId', '==', token.branchId).where('published', '==', true).limit(1).get(),
  ]);
  if (!branchSnap.exists || branchSnap.get('status') !== 'active' || !tableSnap.exists || tableSnap.get('enabled') !== true || restaurantQuery.empty) {
    throw new HttpsError('failed-precondition', 'This restaurant is not accepting digital orders right now.');
  }
  return { token, branch: branchSnap.data(), table: { id: tableSnap.id, ...tableSnap.data() }, restaurant: restaurantQuery.docs[0].data() };
}

exports.getGuestMenu = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveGuestTable(request.data?.tableToken);
  const menuSnap = await branchRef(resolved.token.tenantId, resolved.token.branchId).collection('menuItems').where('published', '==', true).where('available', '==', true).get();
  const menuItems = menuSnap.docs.map(publicMenuItem);
  return { restaurantName: resolved.restaurant.name, branchName: resolved.branch.name, table: { id: resolved.table.id, label: resolved.table.label, seatCount: resolved.table.seatCount }, currency: 'GHS', paymentOptions: { momo: paystackEnabled(), sms: smsEnabled() }, menuItems };
});

function closedGuestSession() {
  return new HttpsError('failed-precondition', 'This guest session is closed. Start a new guest session.', { reason: 'TABLE_SESSION_CLOSED' });
}

async function resolveDiningSession(rawToken) {
  if (typeof rawToken !== 'string' || rawToken.length < 32 || rawToken.length > 100) throw new HttpsError('invalid-argument', 'Guest session link is invalid.');
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const accessSnap = await db.doc(`publicDiningSessionTokens/${hash}`).get();
  if (!accessSnap.exists || accessSnap.get('active') !== true) throw new HttpsError('not-found', 'This guest session is no longer active.');
  const access = accessSnap.data();
  const sessionRef = branchRef(access.tenantId, access.branchId).collection('diningSessions').doc(safeId(access.sessionId, 'Dining session ID'));
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists || sessionSnap.get('status') !== 'open') throw closedGuestSession();
  const tableSessionId = sessionSnap.get('tableSessionId');
  if (!tableSessionId) throw closedGuestSession();
  const tableSession = await sessionRef.parent.parent.collection('tableSessions').doc(safeId(tableSessionId, 'Table session ID')).get();
  if (!tableSession.exists || !['open', 'billing'].includes(tableSession.get('status'))) throw closedGuestSession();
  return { access, sessionRef, session: sessionSnap.data() };
}

function tableSessionKey(table) {
  return table.tableGroupId ? `g_${safeId(table.tableGroupId, 'Table group ID')}` : safeId(table.id, 'Table ID');
}

async function reserveActiveTableSession(transaction, branch, table) {
  const fresh = await transaction.get(branch.collection('tables').doc(table.id));
  if (!fresh.exists || fresh.get('enabled') !== true) throw new HttpsError('failed-precondition', 'This table is no longer accepting orders.');
  table = { ...fresh.data(), id: fresh.id };
  const activeSessionKey = tableSessionKey(table);
  const activeRef = branch.collection('activeTableSessions').doc(activeSessionKey);
  const activeSnap = await transaction.get(activeRef);
  if (activeSnap.exists && activeSnap.get('tableSessionId')) {
    const tableSessionId = safeId(activeSnap.get('tableSessionId'), 'Table session ID');
    const sessionRef = branch.collection('tableSessions').doc(tableSessionId);
    const sessionSnap = await transaction.get(sessionRef);
    if (sessionSnap.exists && sessionSnap.get('status') === 'billing') throw new HttpsError('failed-precondition', 'This table is settling its bill. Ask staff for help before adding another order.');
    if (sessionSnap.exists && sessionSnap.get('status') === 'open') return { id: tableSessionId, ref: sessionRef, activeRef, isNew: false, data: sessionSnap.data() };
  }
  return { id: newId(), ref: null, activeRef, isNew: true, data: { tableId: table.id, tableLabel: table.label, activeSessionKey, tableGroupId: table.tableGroupId || '', status: 'open', orderCount: 0, totalOrderPesewas: 0 } };
}

function writeNewTableSession(transaction, branch, tableSession, uid = '', orderTotalPesewas = 0) {
  if (!tableSession.isNew) return;
  const now = admin.firestore.FieldValue.serverTimestamp();
  const sessionRef = branch.collection('tableSessions').doc(tableSession.id);
  transaction.create(sessionRef, { tableId: tableSession.data.tableId, tableLabel: tableSession.data.tableLabel, activeSessionKey: tableSession.data.activeSessionKey, tableGroupId: tableSession.data.tableGroupId || '', status: 'open', orderCount: orderTotalPesewas ? 1 : 0, totalOrderPesewas: orderTotalPesewas, createdAt: now, updatedAt: now, ...(uid ? { createdBy: uid } : {}) });
  transaction.set(tableSession.activeRef, { tableSessionId: tableSession.id, status: 'open', updatedAt: now });
}

exports.joinDiningSession = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveGuestTable(request.data?.tableToken);
  const guestName = cleanText(request.data?.guestName, 'Your name', 80);
  const phone = cleanText(request.data?.phone, 'Phone number', 20).replace(/[\s()-]/g, '');
  if (!/^[+]?[0-9]{9,15}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number.');
  const email = typeof request.data?.email === 'string' ? request.data.email.trim().toLowerCase() : '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  const sessionId = newId();
  const sessionToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');
  const branch = branchRef(resolved.token.tenantId, resolved.token.branchId);
  const sessionRef = branch.collection('diningSessions').doc(sessionId);
  await db.runTransaction(async transaction => {
    const tableSession = await reserveActiveTableSession(transaction, branch, resolved.table);
    writeNewTableSession(transaction, branch, tableSession);
    transaction.create(sessionRef, { tableId: resolved.table.id, tableLabel: resolved.table.label, tableSessionId: tableSession.id, guestName, phone, email, status: 'open', orderCount: 0, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.create(db.doc(`publicDiningSessionTokens/${tokenHash}`), { tenantId: resolved.token.tenantId, branchId: resolved.token.branchId, tableId: resolved.table.id, tableSessionId: tableSession.id, sessionId, active: true, createdAt: admin.firestore.FieldValue.serverTimestamp() });
  });
  return { sessionId, sessionToken, guestName, phone, email, tableLabel: resolved.table.label, orderCount: 0, orders: [] };
});

exports.getDiningSession = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveDiningSession(request.data?.sessionToken);
  const ordersSnap = await branchRef(resolved.access.tenantId, resolved.access.branchId).collection('orders').where('diningSessionId', '==', resolved.access.sessionId).limit(30).get();
  const orders = ordersSnap.docs.map(doc => ({ id: doc.id, orderNumber: doc.get('orderNumber'), status: doc.get('status'), paymentStatus: doc.get('paymentStatus'), totalPesewas: doc.get('totalPesewas'), items: doc.get('items') || [], createdAt: doc.get('createdAt')?.toDate?.()?.toISOString?.() || null }));
  orders.sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  return { sessionId: resolved.access.sessionId, guestName: resolved.session.guestName, phone: resolved.session.phone, email: resolved.session.email || '', tableLabel: resolved.session.tableLabel, orderCount: resolved.session.orderCount || 0, orders };
});

async function resolvePickupRestaurant(slug) {
  const cleanSlug = safeId(slug, 'Restaurant link');
  const profileSnap = await db.doc(`publicRestaurants/${cleanSlug}`).get();
  if (!profileSnap.exists || profileSnap.get('published') !== true) throw new HttpsError('not-found', 'This restaurant is not accepting online orders right now.');
  const profile = profileSnap.data();
  const ref = branchRef(profile.tenantId, profile.branchId);
  const branchSnap = await ref.get();
  if (!branchSnap.exists || branchSnap.get('status') !== 'active' || branchSnap.get('serviceChannels.pickup') !== true) throw new HttpsError('failed-precondition', 'Pickup ordering is currently unavailable.');
  return { slug: cleanSlug, profile, branchRef: ref, branch: branchSnap.data() };
}

function pickupSlotStarts(branch, now = Date.now()) {
  const settings = branch.pickupSettings || {};
  const interval = Math.max(10, Math.min(60, Number(settings.slotMinutes) || 15));
  const leadMs = Math.max(0, Number(settings.leadMinutes) || 20) * 60_000;
  const days = Math.max(1, Math.min(14, Number(settings.horizonDays) || 7));
  const capacity = Math.max(1, Math.min(200, Number(settings.capacityPerSlot) || 10));
  const [openHour, openMinute] = String(settings.openingTime || '09:00').split(':').map(Number);
  const [closeHour, closeMinute] = String(settings.closingTime || '22:00').split(':').map(Number);
  const opening = (openHour * 60) + (openMinute || 0);
  const closing = (closeHour * 60) + (closeMinute || 0);
  const earliest = now + leadMs;
  const occupied = new Map();
  return { interval, capacity, days, opening, closing, earliest, occupied };
}

async function listPickupSlots(resolved) {
  const settings = pickupSlotStarts(resolved.branch);
  const start = admin.firestore.Timestamp.fromMillis(settings.earliest);
  const end = admin.firestore.Timestamp.fromMillis(Date.now() + settings.days * 86_400_000);
  const occupiedSnap = await resolved.branchRef.collection('pickupSlots').where('startsAt', '>=', start).where('startsAt', '<=', end).get();
  for (const doc of occupiedSnap.docs) settings.occupied.set(doc.id, Number(doc.get('occupied') || 0));
  const slots = [];
  const firstDay = new Date(settings.earliest);
  firstDay.setUTCHours(0, 0, 0, 0);
  for (let day = 0; day < settings.days; day++) {
    const date = new Date(firstDay.getTime() + day * 86_400_000);
    for (let minute = settings.opening; minute + settings.interval <= settings.closing; minute += settings.interval) {
      const startsAt = date.getTime() + minute * 60_000;
      if (startsAt < settings.earliest) continue;
      const id = `s${startsAt}`;
      const remaining = Math.max(0, settings.capacity - (settings.occupied.get(id) || 0));
      if (remaining) slots.push({ id, startsAt: new Date(startsAt).toISOString(), remaining });
    }
  }
  return { settings, slots };
}

exports.getPickupMenu = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolvePickupRestaurant(request.data?.slug);
  const [menuSnap, slotData] = await Promise.all([
    resolved.branchRef.collection('menuItems').where('published', '==', true).where('available', '==', true).get(),
    listPickupSlots(resolved),
  ]);
  const menuItems = menuSnap.docs.map(publicMenuItem);
  return { restaurantName: resolved.profile.name, branchName: resolved.branch.name, currency: 'GHS', paymentOptions: { momo: paystackEnabled(), sms: smsEnabled() }, menuItems, pickup: { asapEnabled: resolved.branch.pickupSettings?.asapEnabled !== false, scheduledEnabled: resolved.branch.pickupSettings?.scheduledEnabled !== false, slots: slotData.slots } };
});

function checkoutReceipt(data, scope) {
  if (data.checkoutId === undefined) return null;
  if (typeof data.checkoutId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.checkoutId)) {
    throw new HttpsError('invalid-argument', 'Invalid checkout reference. Reopen checkout and try again.');
  }
  const key = crypto.createHash('sha256').update(JSON.stringify([scope, data.checkoutId])).digest('hex');
  const payload = Object.fromEntries(Object.entries(data).sort(([a], [b]) => a.localeCompare(b)));
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  return { ref: db.collection('checkoutReceipts').doc(key), fingerprint };
}

function checkoutReplay(receipt, snapshot) {
  if (!snapshot?.exists) return null;
  if (snapshot.get('fingerprint') !== receipt.fingerprint) {
    throw new HttpsError('already-exists', 'This checkout reference already has a different order.');
  }
  return snapshot.get('response');
}

async function orderTransaction(action) {
  try {
    return await db.runTransaction(action);
  } catch (error) {
    if ([4, 10, 14].includes(error.code)) {
      throw new HttpsError('unavailable', 'The restaurant is busy. Retry this checkout in a moment.', { reason: 'RETRY_CHECKOUT' });
    }
    throw error;
  }
}

async function priceOrderItems(menu, items) {
  const requests = new Map();
  for (const line of items) {
    const itemId = safeId(line?.itemId, 'Menu item ID');
    const quantity = Number(line?.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new HttpsError('invalid-argument', 'Item quantity must be between 1 and 20.');
    const ids = line.extraIds ?? [];
    if (!Array.isArray(ids) || ids.length > 12) throw new HttpsError('invalid-argument', 'Choose valid extras for each item.');
    const extraIds = ids.map(id => safeId(id, 'Extra ID')).sort();
    if (new Set(extraIds).size !== extraIds.length) throw new HttpsError('invalid-argument', 'Each extra can be chosen once per item.');
    const quote = line.unitPricePesewas;
    if (quote !== undefined && (!Number.isSafeInteger(quote) || quote < 0)) throw new HttpsError('invalid-argument', 'The item price quote is invalid.');
    const key = JSON.stringify([itemId, extraIds, quote]);
    requests.set(key, { itemId, extraIds, quote, quantity: (requests.get(key)?.quantity || 0) + quantity });
  }
  const ids = [...new Set([...requests.values()].map(line => line.itemId))];
  const docs = await Promise.all(ids.map(id => menu.doc(id).get()));
  const lookup = new Map(docs.map(doc => [doc.id, doc]));
  const lineItems = [...requests.values()].map(line => {
    if (line.quantity > 20) throw new HttpsError('invalid-argument', 'Order up to 20 of each item with the same extras.');
    const snap = lookup.get(line.itemId);
    if (!snap.exists || snap.get('published') !== true || snap.get('available') !== true) throw new HttpsError('failed-precondition', 'An item is no longer available. Refresh the menu and try again.', { reason: 'MENU_CHANGED' });
    const basePrice = snap.get('pricePesewas');
    if (!Number.isSafeInteger(basePrice) || basePrice < 0) throw new HttpsError('failed-precondition', 'A menu item has an invalid price. Contact the restaurant.');
    const configured = new Map((snap.get('extras') || []).map(extra => [extra.id, extra]));
    const extras = line.extraIds.map(id => {
      const extra = configured.get(id);
      if (!extra || extra.available === false || !Number.isSafeInteger(extra.pricePesewas) || extra.pricePesewas < 0) {
        throw new HttpsError('failed-precondition', 'An extra is no longer available. Refresh the menu and try again.', { reason: 'MENU_CHANGED' });
      }
      return { id: extra.id, name: extra.name, pricePesewas: extra.pricePesewas };
    });
    const unitPricePesewas = basePrice + extras.reduce((sum, extra) => sum + extra.pricePesewas, 0);
    if (line.quote !== undefined && line.quote !== unitPricePesewas) throw new HttpsError('failed-precondition', 'An item price changed. Refresh the menu to review the new total.', { reason: 'MENU_CHANGED' });
    return {
      itemId: line.itemId, name: snap.get('name'), category: snap.get('category') || '', stationId: snap.get('stationId') || 'hot-kitchen',
      quantity: line.quantity, unitPricePesewas, lineTotalPesewas: line.quantity * unitPricePesewas,
      extras, modifierText: extras.map(extra => extra.name).join(', '),
    };
  });
  const totalPesewas = lineItems.reduce((sum, line) => sum + line.lineTotalPesewas, 0);
  if (!Number.isSafeInteger(totalPesewas) || totalPesewas < 1) throw new HttpsError('failed-precondition', 'Order total is invalid.');
  return { lineItems, totalPesewas };
}

exports.submitPickupOrder = onCall({ region: REGION, maxInstances: 40 }, async request => {
  const guestName = cleanText(request.data?.guestName, 'Your name', 80);
  const phone = cleanText(request.data?.phone, 'Phone number', 20).replace(/[\s()-]/g, '');
  const email = typeof request.data?.email === 'string' ? request.data.email.trim().toLowerCase() : '';
  if (!/^[+]?[0-9]{9,15}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number.');
  const paymentMethod = request.data?.paymentMethod;
  if (paymentMethod === 'MOMO') requirePaystack();
  if (!['CASH', 'MOMO'].includes(paymentMethod)) throw new HttpsError('invalid-argument', 'Choose Paystack Mobile Money or payment at the counter.');
  if (paymentMethod === 'MOMO' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email address is required for Paystack Mobile Money.');
  const mode = request.data?.mode;
  if (!['ASAP', 'SCHEDULED'].includes(mode)) throw new HttpsError('invalid-argument', 'Choose ASAP or a scheduled pickup time.');
  const note = typeof request.data?.note === 'string' ? request.data.note.trim().slice(0, 400) : '';
  const smsOptIn = smsEnabled() && request.data?.smsOptIn === true;
  const items = request.data?.items;
  if (!Array.isArray(items) || !items.length || items.length > 30) throw new HttpsError('invalid-argument', 'Add at least one item to your order.');
  const resolved = await resolvePickupRestaurant(request.data?.slug);
  const receipt = checkoutReceipt(request.data, ['pickup', resolved.profile.tenantId, resolved.profile.branchId]);
  const saved = receipt && checkoutReplay(receipt, await receipt.ref.get());
  if (saved) return saved;
  const pickupSettings = resolved.branch.pickupSettings || {};
  if (mode === 'ASAP' && pickupSettings.asapEnabled === false) throw new HttpsError('failed-precondition', 'ASAP pickup is currently unavailable.');
  if (mode === 'SCHEDULED' && pickupSettings.scheduledEnabled === false) throw new HttpsError('failed-precondition', 'Scheduled pickup is currently unavailable.');
  const { settings, slots } = await listPickupSlots(resolved);
  const requestedSlotId = mode === 'ASAP' ? slots[0]?.id : safeId(request.data?.slotId, 'Pickup time');
  const selectedSlot = slots.find(slot => slot.id === requestedSlotId);
  if (!selectedSlot) throw new HttpsError('failed-precondition', 'That pickup time is full or has passed. Choose another time.');
  const menuRef = resolved.branchRef.collection('menuItems');
  const { lineItems, totalPesewas } = await priceOrderItems(menuRef, items);
  const orderId = newId();
  const orderNumber = `PK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const orderToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(orderToken).digest('hex');
  const orderRef = resolved.branchRef.collection('orders').doc(orderId);
  const slotRef = resolved.branchRef.collection('pickupSlots').doc(requestedSlotId);
  const status = paymentMethod === 'CASH' ? 'placed' : 'pending_payment';
  const startsAt = admin.firestore.Timestamp.fromDate(new Date(selectedSlot.startsAt));
  const response = { orderId, orderToken, orderNumber, totalPesewas, currency: 'GHS', paymentMethod, status, pickupAt: selectedSlot.startsAt };
  return orderTransaction(async transaction => {
    const replay = receipt && checkoutReplay(receipt, await transaction.get(receipt.ref));
    if (replay) return replay;
    const slotSnap = await transaction.get(slotRef);
    const occupied = Number(slotSnap.get('occupied') || 0);
    if (occupied >= settings.capacity) throw new HttpsError('failed-precondition', 'That pickup time just filled up. Choose another time.');
    if (receipt) transaction.create(receipt.ref, { fingerprint: receipt.fingerprint, response, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.set(slotRef, { startsAt, occupied: occupied + 1, capacity: settings.capacity, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    transaction.create(db.doc(`publicOrderTokens/${tokenHash}`), { tenantId: resolved.profile.tenantId, branchId: resolved.profile.branchId, orderId, active: true, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.create(orderRef, { orderNumber, fulfillmentType: 'PICKUP', pickupMode: mode, pickupSlotId: requestedSlotId, pickupAt: startsAt, guestName, phone, email, guestNote: note, smsOptIn, items: lineItems, totalPesewas, currency: 'GHS', paymentMethod, paymentStatus: paymentMethod === 'CASH' ? 'due' : 'pending', status, source: 'PICKUP_WEB', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    if (paymentMethod === 'CASH') {
      const grouped = new Map();
      for (const item of lineItems) grouped.set(item.stationId, [...(grouped.get(item.stationId) || []), item]);
      for (const [stationId, ticketItems] of grouped) transaction.create(resolved.branchRef.collection('kitchenTickets').doc(`${orderId}_${stationId}`), { orderId, orderNumber, fulfillmentType: 'PICKUP', pickupAt: startsAt, guestName, phone, stationId, items: ticketItems, status: 'new', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.create(resolved.branchRef.collection('serviceRequests').doc(`${orderId}_waiter`), { requestType: 'NEW_ORDER', note: `New pickup order ${orderNumber} was sent to the kitchen.`, guestName, phone, pickupAt: startsAt, pickupNumber: orderNumber, status: 'new', source: 'ORDER', orderId, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      if (smsOptIn) transaction.create(resolved.branchRef.collection('smsOutbox').doc(`${orderId}_received`), { phone, message: `Hi ${guestName}, pickup order ${orderNumber} is received at ${resolved.profile.name}. Pickup: ${startsAt.toDate().toLocaleString('en-GH', { timeZone: 'Africa/Accra' })}. Total: GH₵ ${(totalPesewas / 100).toFixed(2)}.`, status: 'queued', purpose: 'ORDER_RECEIVED', createdAt: admin.firestore.FieldValue.serverTimestamp() });
    }
    return response;
  });
});

exports.submitGuestOrder = onCall({ region: REGION, maxInstances: 40 }, async request => {
  const tableToken = request.data?.tableToken;
  let guestName = cleanText(request.data?.guestName, 'Your name', 80);
  let phone = cleanText(request.data?.phone, 'Phone number', 20).replace(/[\s()-]/g, '');
  const requestedEmail = typeof request.data?.email === 'string' ? request.data.email.trim().toLowerCase() : '';
  let email = requestedEmail;
  if (!/^\+?[0-9]{9,15}$/.test(phone)) throw new HttpsError('invalid-argument', 'Enter a valid phone number.');
  const paymentMethod = request.data?.paymentMethod;
  if (paymentMethod === 'MOMO') requirePaystack();
  if (!['CASH', 'MOMO'].includes(paymentMethod)) throw new HttpsError('invalid-argument', 'Choose cash or Mobile Money.');
  if (paymentMethod === 'MOMO' && !request.data?.guestSessionToken && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'A valid email address is required to start the Paystack Mobile Money payment.');
  const note = typeof request.data?.note === 'string' ? request.data.note.trim().slice(0, 400) : '';
  const smsOptIn = smsEnabled() && request.data?.smsOptIn === true;
  const items = request.data?.items;
  if (!Array.isArray(items) || !items.length || items.length > 30) throw new HttpsError('invalid-argument', 'Add at least one item to your order.');
  const resolved = await resolveGuestTable(tableToken);
  const receipt = checkoutReceipt(request.data, ['table', resolved.token.tenantId, resolved.token.branchId, resolved.table.id]);
  const saved = receipt && checkoutReplay(receipt, await receipt.ref.get());
  if (saved) return saved;
  let guestSession = null;
  if (request.data?.guestSessionToken) {
    guestSession = await resolveDiningSession(request.data.guestSessionToken);
    if (guestSession.access.tenantId !== resolved.token.tenantId || guestSession.access.branchId !== resolved.token.branchId || guestSession.access.tableId !== resolved.table.id) throw new HttpsError('permission-denied', 'This guest session belongs to a different table.');
    guestName = guestSession.session.guestName;
    phone = guestSession.session.phone;
    email = guestSession.session.email || requestedEmail;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
    if (paymentMethod === 'MOMO' && !email) throw new HttpsError('invalid-argument', 'A valid email address is required to start the Paystack Mobile Money payment.');
  }
  const menuRef = branchRef(resolved.token.tenantId, resolved.token.branchId).collection('menuItems');
  const { lineItems, totalPesewas } = await priceOrderItems(menuRef, items);
  const orderId = newId();
  const orderNumber = `KT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const status = paymentMethod === 'CASH' ? 'placed' : 'pending_payment';
  const order = {
    orderNumber, fulfillmentType: 'DINE_IN', guestName, phone, email, tableId: resolved.table.id, tableLabel: resolved.table.label,
    ...(guestSession ? { diningSessionId: guestSession.access.sessionId, guestSessionId: guestSession.access.sessionId } : {}),
    guestNote: note, smsOptIn, items: lineItems, totalPesewas, currency: 'GHS', paymentMethod, paymentStatus: paymentMethod === 'CASH' ? 'due' : 'pending',
    status, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  };
  const orderRef = branchRef(resolved.token.tenantId, resolved.token.branchId).collection('orders').doc(orderId);
  const branch = branchRef(resolved.token.tenantId, resolved.token.branchId);
  const response = { orderId, orderNumber, totalPesewas, currency: 'GHS', paymentMethod, status, guestName, phone, email };
  return orderTransaction(async transaction => {
    const replay = receipt && checkoutReplay(receipt, await transaction.get(receipt.ref));
    if (replay) return replay;
    let isAddOn = false;
    let guestSessionSnap = null;
    if (guestSession) {
      guestSessionSnap = await transaction.get(guestSession.sessionRef);
      if (!guestSessionSnap.exists || guestSessionSnap.get('status') !== 'open') throw closedGuestSession();
      isAddOn = Number(guestSessionSnap.get('orderCount') || 0) > 0;
    }
    const tableSession = await reserveActiveTableSession(transaction, branch, resolved.table);
    if (guestSessionSnap && (tableSession.isNew || guestSessionSnap.get('tableSessionId') !== tableSession.id)) throw closedGuestSession();
    writeNewTableSession(transaction, branch, tableSession, '', totalPesewas);
    if (!tableSession.isNew) transaction.update(tableSession.ref || branch.collection('tableSessions').doc(tableSession.id), { orderCount: admin.firestore.FieldValue.increment(1), totalOrderPesewas: admin.firestore.FieldValue.increment(totalPesewas), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    if (guestSessionSnap) transaction.update(guestSession.sessionRef, { orderCount: admin.firestore.FieldValue.increment(1), tableSessionId: tableSession.id, ...(guestSessionSnap.get('email') ? {} : email ? { email } : {}), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    if (receipt) transaction.create(receipt.ref, { fingerprint: receipt.fingerprint, response, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.create(orderRef, { ...order, tableSessionId: tableSession.id, source: isAddOn ? 'SESSION_ADD_ON' : 'TABLE_QR_NFC' });
    if (paymentMethod === 'CASH') {
      const grouped = new Map();
      for (const item of lineItems) grouped.set(item.stationId, [...(grouped.get(item.stationId) || []), item]);
      for (const [stationId, ticketItems] of grouped) transaction.create(branch.collection('kitchenTickets').doc(`${orderId}_${stationId}`), {
        orderId, orderNumber, fulfillmentType: 'DINE_IN', tableId: resolved.table.id, tableLabel: resolved.table.label,
        diningSessionId: guestSession?.access.sessionId || '', guestName, stationId, source: isAddOn ? 'SESSION_ADD_ON' : 'GUEST_QR_NFC', items: ticketItems, status: 'new', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.create(branch.collection('serviceRequests').doc(`${orderId}_waiter`), {
        requestType: 'NEW_ORDER', note: `${isAddOn ? 'Additional' : 'New'} QR order ${orderNumber} was sent to the kitchen.`, guestName, tableId: resolved.table.id, tableLabel: resolved.table.label, diningSessionId: guestSession?.access.sessionId || '', status: 'new', source: isAddOn ? 'SESSION_ADD_ON' : 'ORDER', orderId, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      if (smsOptIn) transaction.create(branch.collection('smsOutbox').doc(`${orderId}_received`), { phone, message: `Hi ${guestName}, we received order ${orderNumber} at ${resolved.restaurant.name}. Total: GH₵ ${(totalPesewas/100).toFixed(2)}.`, status: 'queued', purpose: 'ORDER_RECEIVED', createdAt: admin.firestore.FieldValue.serverTimestamp() });
    }
    return response;
  });
});

exports.createBillShares = onCall({ region: REGION, maxInstances: 20 }, async request => {
  requirePaystack();
  const resolved = await resolveGuestTable(request.data?.tableToken);
  const orderId = safeId(request.data?.orderId, 'Order ID');
  const mode = request.data?.mode;
  const allocations = request.data?.participants;
  if (!['EQUAL', 'CUSTOM'].includes(mode) || !Array.isArray(allocations) || allocations.length < 2 || allocations.length > 10) throw new HttpsError('invalid-argument', 'Split the bill between 2 and 10 people.');
  const normalized = allocations.map(person => ({
    guestName: cleanText(person?.guestName, 'Participant name', 80),
    phone: cleanText(person?.phone, 'Participant phone', 20).replace(/[\s()-]/g, ''),
    email: cleanText(person?.email, 'Participant email', 180).toLowerCase(),
    amountPesewas: Number(person?.amountPesewas),
  }));
  for (const person of normalized) {
    if (!/^[+]?[0-9]{9,15}$/.test(person.phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) throw new HttpsError('invalid-argument', 'Each person needs a valid phone number and email for Paystack Mobile Money.');
  }
  const orderRef = branchRef(resolved.token.tenantId, resolved.token.branchId).collection('orders').doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists || orderSnap.get('tableId') !== resolved.table.id) throw new HttpsError('not-found', 'Order not found for this table.');
  const totalPesewas = orderSnap.get('totalPesewas');
  if (!Number.isSafeInteger(totalPesewas) || totalPesewas < normalized.length) throw new HttpsError('failed-precondition', 'This bill is too small to split between that many people.');
  if (mode === 'EQUAL') {
    const each = Math.floor(totalPesewas / normalized.length);
    let remainder = totalPesewas - each * normalized.length;
    normalized.forEach(person => { person.amountPesewas = each + (remainder-- > 0 ? 1 : 0); });
  }
  if (normalized.some(person => !Number.isSafeInteger(person.amountPesewas) || person.amountPesewas < 1) || normalized.reduce((sum, person) => sum + person.amountPesewas, 0) !== totalPesewas) throw new HttpsError('invalid-argument', 'Custom share amounts must add up exactly to the bill total.');
  const shares = normalized.map(person => {
    const shareId = newId();
    const token = crypto.randomBytes(32).toString('base64url');
    return { ...person, shareId, token, tokenHash: crypto.createHash('sha256').update(token).digest('hex') };
  });
  await db.runTransaction(async transaction => {
    const fresh = await transaction.get(orderRef);
    if (!fresh.exists || fresh.get('tableId') !== resolved.table.id || fresh.get('paymentStatus') !== 'due' || fresh.get('status') === 'cancelled') throw new HttpsError('failed-precondition', 'Bill sharing is available for an unpaid dine-in order only.');
    if (fresh.get('tableSessionId')) {
      const tableSessionRef = branchRef(resolved.token.tenantId, resolved.token.branchId).collection('tableSessions').doc(safeId(fresh.get('tableSessionId'), 'Table session ID'));
      const tableSessionSnap = await transaction.get(tableSessionRef);
      if (tableSessionSnap.exists && tableSessionSnap.get('status') === 'billing') throw new HttpsError('failed-precondition', 'A shared table bill is already in progress.');
    }
    if (fresh.get('paymentReference') || fresh.get('splitPaidPesewas') || fresh.get('billSplitMode')) throw new HttpsError('failed-precondition', 'This order already has a payment or bill split in progress.');
    transaction.update(orderRef, { paymentMethod: 'SPLIT', paymentStatus: 'split_pending', billSplitMode: mode, billShareCount: shares.length, splitPaidPesewas: 0, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    for (const share of shares) {
      transaction.create(orderRef.collection('billShares').doc(share.shareId), { guestName: share.guestName, phone: share.phone, email: share.email, amountPesewas: share.amountPesewas, paymentStatus: 'pending', status: 'pending', smsOptIn: false, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.create(db.doc(`publicBillTokens/${share.tokenHash}`), { tenantId: resolved.token.tenantId, branchId: resolved.token.branchId, orderId, shareId: share.shareId, active: true, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    }
  });
  return { orderId, orderNumber: orderSnap.get('orderNumber'), shares: shares.map(share => ({ guestName: share.guestName, phone: share.phone, amountPesewas: share.amountPesewas, token: share.token })) };
});

exports.getTableSessionBill = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveGuestTable(request.data?.tableToken);
  const branch = branchRef(resolved.token.tenantId, resolved.token.branchId);
  const activeSnap = await branch.collection('activeTableSessions').doc(tableSessionKey(resolved.table)).get();
  if (!activeSnap.exists || !['open','billing'].includes(activeSnap.get('status'))) return { hasOpenSession: false, tableLabel: resolved.table.label, items: [], orders: [], totalPesewas: 0 };
  const tableSessionId = safeId(activeSnap.get('tableSessionId'), 'Table session ID');
  const sessionRef = branch.collection('tableSessions').doc(tableSessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists || !['open','billing'].includes(sessionSnap.get('status'))) return { hasOpenSession: false, tableLabel: resolved.table.label, items: [], orders: [], totalPesewas: 0 };
  if (sessionSnap.get('status') === 'billing') return { hasOpenSession: true, tableSessionId, status: 'billing', tableLabel: sessionSnap.get('tableLabel') || resolved.table.label, orders: [], items: [], totalPesewas: Number(sessionSnap.get('billTotalPesewas') || 0), blockedOrders: ['A table bill is already being paid'] };
  const ordersSnap = await branch.collection('orders').where('tableSessionId', '==', tableSessionId).limit(100).get();
  const orders = ordersSnap.docs.filter(doc => doc.get('paymentStatus') === 'due' && doc.get('status') !== 'cancelled').map(doc => ({ id: doc.id, orderNumber: doc.get('orderNumber'), guestName: doc.get('guestName') || 'Guest', totalPesewas: Number(doc.get('totalPesewas') || 0), items: doc.get('items') || [] }));
  const blockedOrders = ordersSnap.docs.filter(doc => ['pending', 'split_pending', 'partially_paid'].includes(doc.get('paymentStatus'))).map(doc => doc.get('orderNumber') || doc.id);
  if (ordersSnap.size === 100) blockedOrders.push('Order limit reached; ask staff to settle this table bill');
  const items = orders.flatMap(order => order.items.map((item,index) => ({ orderId: order.id, orderNumber: order.orderNumber, guestName: order.guestName, itemIndex: index, itemId: item.itemId, name: item.name, modifierText: item.modifierText || '', quantity: item.quantity, unitPricePesewas: item.unitPricePesewas, lineTotalPesewas: Number(item.lineTotalPesewas || Number(item.quantity || 0) * Number(item.unitPricePesewas || 0)) })));
  if (items.length > 300) blockedOrders.push('Item limit reached; ask staff to settle this table bill');
  return { hasOpenSession: true, tableSessionId, status: blockedOrders.length ? 'payment_pending' : sessionSnap.get('status'), tableLabel: sessionSnap.get('tableLabel') || resolved.table.label, orders: orders.map(({ items: _items, ...order }) => order), items, totalPesewas: orders.reduce((sum,order) => sum + order.totalPesewas, 0), blockedOrders };
});

exports.createTableBillShares = onCall({ region: REGION, maxInstances: 20 }, async request => {
  requirePaystack();
  const resolved = await resolveGuestTable(request.data?.tableToken);
  const tableSessionId = safeId(request.data?.tableSessionId, 'Table session ID');
  const mode = request.data?.mode;
  const allocations = request.data?.participants;
  if (!['EQUAL', 'CUSTOM', 'ITEMS'].includes(mode) || !Array.isArray(allocations) || allocations.length < 2 || allocations.length > 10) throw new HttpsError('invalid-argument', 'Split the table bill between 2 and 10 people.');
  const participants = allocations.map(person => ({
    guestName: cleanText(person?.guestName, 'Participant name', 80),
    phone: cleanText(person?.phone, 'Participant phone', 20).replace(/[\s()-]/g, ''),
    email: cleanText(person?.email, 'Participant email', 180).toLowerCase(),
    amountPesewas: Number(person?.amountPesewas || 0),
  }));
  for (const person of participants) if (!/^[+]?[0-9]{9,15}$/.test(person.phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(person.email)) throw new HttpsError('invalid-argument', 'Each person needs a valid phone number and email for Paystack Mobile Money.');
  const assignments = Array.isArray(request.data?.itemAssignments) ? request.data.itemAssignments : [];
  const shares = participants.map(person => ({ ...person, shareId: newId(), token: crypto.randomBytes(32).toString('base64url'), items: [] }));
  const branch = branchRef(resolved.token.tenantId, resolved.token.branchId);
  let response;
  await db.runTransaction(async transaction => {
    const activeRef = branch.collection('activeTableSessions').doc(tableSessionKey(resolved.table));
    const activeSnap = await transaction.get(activeRef);
    if (!activeSnap.exists || activeSnap.get('status') !== 'open' || activeSnap.get('tableSessionId') !== tableSessionId) throw new HttpsError('failed-precondition', 'This table session is no longer active. Refresh the table bill.');
    const sessionRef = branch.collection('tableSessions').doc(tableSessionId);
    const sessionSnap = await transaction.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.get('status') !== 'open' || (sessionSnap.get('activeSessionKey') || sessionSnap.get('tableId')) !== tableSessionKey(resolved.table)) throw new HttpsError('failed-precondition', 'This table session is already being settled.');
    const orderQuery = branch.collection('orders').where('tableSessionId', '==', tableSessionId).limit(100);
    const ordersSnap = await transaction.get(orderQuery);
    if (ordersSnap.size === 100) throw new HttpsError('resource-exhausted', 'This table session has reached the order limit for one bill. Ask staff to settle the table.');
    const unsettled = ordersSnap.docs.filter(doc => ['pending','split_pending','partially_paid'].includes(doc.get('paymentStatus')));
    if (unsettled.length) throw new HttpsError('failed-precondition', 'Finish or cancel orders with a payment already in progress before splitting the table bill.');
    const dueOrders = ordersSnap.docs.filter(doc => doc.get('paymentStatus') === 'due' && doc.get('status') !== 'cancelled').sort((a,b) => (a.get('createdAt')?.toMillis?.() || 0) - (b.get('createdAt')?.toMillis?.() || 0));
    if (!dueOrders.length) throw new HttpsError('failed-precondition', 'There are no unpaid counter orders in this table session to split.');
    const billItems = dueOrders.flatMap(doc => (doc.get('items') || []).map((item,index) => ({ orderId: doc.id, orderNumber: doc.get('orderNumber'), guestName: doc.get('guestName') || 'Guest', itemIndex: index, itemId: item.itemId, name: item.name, modifierText: item.modifierText || '', quantity: Number(item.quantity || 0), unitPricePesewas: Number(item.unitPricePesewas || 0), lineTotalPesewas: Number(item.lineTotalPesewas || Number(item.quantity || 0) * Number(item.unitPricePesewas || 0)) })));
    if (billItems.length > 300) throw new HttpsError('resource-exhausted', 'This table session has too many order lines for one bill split. Ask staff to settle it.');
    const totalPesewas = dueOrders.reduce((sum,doc) => sum + Number(doc.get('totalPesewas') || 0), 0);
    if (!Number.isSafeInteger(totalPesewas) || totalPesewas < participants.length) throw new HttpsError('failed-precondition', 'The unpaid table bill is too small to split between that many people.');
    if (mode === 'EQUAL') {
      const each = Math.floor(totalPesewas / participants.length); let remainder = totalPesewas - each * participants.length;
      shares.forEach(share => { share.amountPesewas = each + (remainder-- > 0 ? 1 : 0); });
    } else if (mode === 'ITEMS') {
      const byKey = new Map(billItems.map(item => [`${item.orderId}:${item.itemIndex}`, item]));
      const seen = new Set();
      for (const assignment of assignments) {
        const key = `${safeId(assignment?.orderId, 'Order ID')}:${Number(assignment?.itemIndex)}`;
        const participantIndex = Number(assignment?.participantIndex);
        const item = byKey.get(key);
        if (!item || !Number.isInteger(participantIndex) || participantIndex < 0 || participantIndex >= shares.length || seen.has(key)) throw new HttpsError('invalid-argument', 'Assign each bill line to exactly one participant.');
        seen.add(key); shares[participantIndex].amountPesewas += item.lineTotalPesewas; shares[participantIndex].items.push(item);
      }
      if (seen.size !== billItems.length) throw new HttpsError('invalid-argument', 'Assign every unpaid item to a participant before creating links.');
    }
    if (shares.some(share => !Number.isSafeInteger(share.amountPesewas) || share.amountPesewas < 1) || shares.reduce((sum,share) => sum + share.amountPesewas, 0) !== totalPesewas) throw new HttpsError('invalid-argument', mode === 'CUSTOM' ? 'Custom shares must add up exactly to the unpaid table bill.' : 'Each person must receive a share of the bill.');
    const now = admin.firestore.FieldValue.serverTimestamp();
    transaction.update(sessionRef, { status: 'billing', billMode: mode, billTotalPesewas: totalPesewas, billPaidPesewas: 0, billShareCount: shares.length, billOrderIds: dueOrders.map(doc => doc.id), updatedAt: now });
    transaction.update(activeRef, { status: 'billing', updatedAt: now });
    dueOrders.forEach(doc => transaction.update(doc.ref, { paymentMethod: 'SPLIT', paymentStatus: 'split_pending', billSplitMode: mode, billShareCount: shares.length, splitPaidPesewas: 0, tableBillSessionId, updatedAt: now }));
    for (const share of shares) {
      const tokenHash = crypto.createHash('sha256').update(share.token).digest('hex');
      const shareRef = sessionRef.collection('billShares').doc(share.shareId);
      transaction.create(shareRef, { guestName: share.guestName, phone: share.phone, email: share.email, amountPesewas: share.amountPesewas, items: share.items, paymentStatus: 'pending', status: 'pending', smsOptIn: false, createdAt: now, updatedAt: now });
      transaction.create(db.doc(`publicBillTokens/${tokenHash}`), { tenantId: resolved.token.tenantId, branchId: resolved.token.branchId, tableSessionId, shareId: share.shareId, active: true, createdAt: now });
    }
    response = { tableSessionId, tableLabel: sessionSnap.get('tableLabel') || resolved.table.label, totalPesewas, items: billItems, shares: shares.map(({ guestName, phone, amountPesewas, token, shareId }) => ({ guestName, phone, amountPesewas, token, shareId })) };
  });
  return response;
});

exports.recordCashPayment = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, orderId } = request.data || {};
  const membership = await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.CASHIER]);
  const ref = branchRef(tenantId, branchId).collection('orders').doc(safeId(orderId, 'Order ID'));
  await db.runTransaction(async transaction => {
    const snap = await transaction.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Order not found.');
    if (snap.get('paymentMethod') !== 'CASH' || snap.get('paymentStatus') !== 'due' || snap.get('status') === 'cancelled') throw new HttpsError('failed-precondition', 'Only an unpaid counter order can be recorded as paid.');
    if (snap.get('tableSessionId')) {
      const tableSessionRef = branchRef(tenantId, branchId).collection('tableSessions').doc(safeId(snap.get('tableSessionId'), 'Table session ID'));
      const tableSessionSnap = await transaction.get(tableSessionRef);
      if (tableSessionSnap.exists && tableSessionSnap.get('status') === 'billing') throw new HttpsError('failed-precondition', 'A shared table bill is in progress. Do not record this order separately.');
    }
    transaction.update(ref, { paymentStatus: 'succeeded', paidAt: admin.firestore.FieldValue.serverTimestamp(), cashReceivedBy: uid, cashReceivedByName: membership.data.displayName || request.auth.token.name || '', updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

exports.closeTableSession = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.CASHIER, ROLE.WAITER]);
  const tableId = safeId(request.data?.tableId, 'Table ID');
  const branch = branchRef(tenantId, branchId);
  const tableRef = branch.collection('tables').doc(tableId);
  await db.runTransaction(async transaction => {
    const tableSnap = await transaction.get(tableRef);
    if (!tableSnap.exists) throw new HttpsError('not-found', 'Table not found in this branch.');
    const table = { id: tableSnap.id, ...tableSnap.data() };
    const activeRef = branch.collection('activeTableSessions').doc(tableSessionKey(table));
    const activeSnap = await transaction.get(activeRef);
    if (!activeSnap.exists || activeSnap.get('status') !== 'open') throw new HttpsError('not-found', 'This table has no open service session.');
    const tableSessionId = safeId(activeSnap.get('tableSessionId'), 'Table session ID');
    const sessionRef = branch.collection('tableSessions').doc(tableSessionId);
    const sessionSnap = await transaction.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.get('status') !== 'open') throw new HttpsError('failed-precondition', 'This table session is being settled or has already closed.');
    const ordersSnap = await transaction.get(branch.collection('orders').where('tableSessionId', '==', tableSessionId).limit(100));
    if (ordersSnap.size === 100) throw new HttpsError('resource-exhausted', 'This table session has reached the order limit; ask a manager to review it.');
    const unpaid = ordersSnap.docs.filter(doc => !['succeeded','paid','cancelled','refunded'].includes(doc.get('paymentStatus')));
    if (unpaid.length) throw new HttpsError('failed-precondition', `Record payment or resolve ${unpaid.length} unsettled table order(s) before closing this session.`);
    const now = admin.firestore.FieldValue.serverTimestamp();
    transaction.update(sessionRef, { status: 'closed', closedAt: now, closedBy: uid, updatedAt: now });
    transaction.update(activeRef, { status: 'closed', updatedAt: now });
  });
  return { ok: true };
});

async function resolveBillToken(rawToken) {
  if (typeof rawToken !== 'string' || rawToken.length < 32 || rawToken.length > 100) throw new HttpsError('invalid-argument', 'This bill link is invalid.');
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const access = await db.doc(`publicBillTokens/${hash}`).get();
  if (!access.exists || access.get('active') !== true) throw new HttpsError('not-found', 'This bill share is unavailable.');
  const data = access.data();
  if (data.tableSessionId) {
    const sessionRef = branchRef(data.tenantId, data.branchId).collection('tableSessions').doc(safeId(data.tableSessionId, 'Table session ID'));
    const shareRef = sessionRef.collection('billShares').doc(safeId(data.shareId, 'Bill share ID'));
    const [sessionSnap, shareSnap] = await Promise.all([sessionRef.get(), shareRef.get()]);
    if (!sessionSnap.exists || !shareSnap.exists) throw new HttpsError('not-found', 'This table bill share was not found.');
    return { data, orderRef: sessionRef, shareRef, order: { ...sessionSnap.data(), orderNumber: `${sessionSnap.get('tableLabel') || 'Table'} table bill`, totalPesewas: sessionSnap.get('billTotalPesewas'), currency: 'GHS' }, share: shareSnap.data(), isTableSession: true };
  }
  const orderRef = branchRef(data.tenantId, data.branchId).collection('orders').doc(safeId(data.orderId, 'Order ID'));
  const shareRef = orderRef.collection('billShares').doc(safeId(data.shareId, 'Bill share ID'));
  const [orderSnap, shareSnap] = await Promise.all([orderRef.get(), shareRef.get()]);
  if (!orderSnap.exists || !shareSnap.exists) throw new HttpsError('not-found', 'This bill share was not found.');
  return { data, orderRef, shareRef, order: orderSnap.data(), share: shareSnap.data() };
}

exports.getBillShare = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveBillToken(request.data?.billToken);
  const branch = await branchRef(resolved.data.tenantId, resolved.data.branchId).get();
  return { restaurantName: branch.get('name') || 'Restaurant', branchName: branch.get('name') || 'Branch', orderNumber: resolved.order.orderNumber, guestName: resolved.share.guestName, amountPesewas: resolved.share.amountPesewas, items: resolved.share.items || [], paymentStatus: resolved.share.paymentStatus, status: resolved.share.status, currency: resolved.order.currency || 'GHS', paymentOptions: { momo: paystackEnabled(), sms: smsEnabled() } };
});

exports.submitGuestServiceRequest = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const resolved = await resolveGuestTable(request.data?.tableToken);
  let guestName = '';
  let diningSessionId = '';
  if (request.data?.guestSessionToken) {
    const session = await resolveDiningSession(request.data.guestSessionToken);
    if (session.access.tenantId !== resolved.token.tenantId || session.access.branchId !== resolved.token.branchId || session.access.tableId !== resolved.table.id) throw new HttpsError('permission-denied', 'This guest session belongs to a different table.');
    guestName = session.session.guestName;
    diningSessionId = session.access.sessionId;
  }
  const requestType = cleanText(request.data?.requestType, 'Request type', 40);
  if (!['WAITER', 'BILL', 'WATER', 'CUTLERY', 'CLEANING', 'OTHER'].includes(requestType)) throw new HttpsError('invalid-argument', 'Unsupported request type.');
  const note = typeof request.data?.note === 'string' ? request.data.note.trim().slice(0, 240) : '';
  const ref = branchRef(resolved.token.tenantId, resolved.token.branchId).collection('serviceRequests').doc();
  await ref.create({ requestType, note, guestName, diningSessionId, tableId: resolved.table.id, tableLabel: resolved.table.label, status: 'new', source: 'GUEST_QR_NFC', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { requestId: ref.id };
});

exports.getGuestOrderStatus = onCall({ region: REGION, maxInstances: 30 }, async request => {
  const orderId = safeId(request.data?.orderId, 'Order ID');
  let tenantId, branchId, orderAccess;
  if (request.data?.orderToken) {
    const hash = crypto.createHash('sha256').update(String(request.data.orderToken)).digest('hex');
    const accessSnap = await db.doc(`publicOrderTokens/${hash}`).get();
    if (!accessSnap.exists || accessSnap.get('active') !== true || accessSnap.get('orderId') !== orderId) throw new HttpsError('permission-denied', 'This order link is invalid.');
    ({ tenantId, branchId } = accessSnap.data());
    orderAccess = snap => snap.get('fulfillmentType') === 'PICKUP';
  } else {
    const resolved = await resolveGuestTable(request.data?.tableToken);
    tenantId = resolved.token.tenantId; branchId = resolved.token.branchId;
    orderAccess = snap => snap.get('fulfillmentType') === 'DINE_IN' && snap.get('tableId') === resolved.table.id;
  }
  const snap = await branchRef(tenantId, branchId).collection('orders').doc(orderId).get();
  if (!snap.exists || !orderAccess(snap)) throw new HttpsError('not-found', 'Order not found.');
  return { orderNumber: snap.get('orderNumber'), status: snap.get('status'), paymentStatus: snap.get('paymentStatus'), totalPesewas: snap.get('totalPesewas'), pickupAt: snap.get('pickupAt')?.toDate?.()?.toISOString?.() || null, updatedAt: snap.get('updatedAt')?.toDate?.()?.toISOString?.() || null };
});

exports.publishMenuItem = onCall({ region: REGION, maxInstances: 20 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, itemId, published } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER, ROLE.MENU_EDITOR]);
  if (typeof published !== 'boolean') throw new HttpsError('invalid-argument', 'Published must be true or false.');
  await branchRef(tenantId, branchId).collection('menuItems').doc(safeId(itemId, 'Menu item ID')).update({ published, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedBy: uid });
  return { ok: true };
});

exports.publishRestaurant = onCall({ region: REGION, maxInstances: 10 }, async request => {
  const uid = requireUser(request);
  const { tenantId, branchId, published } = request.data || {};
  await requireMembership(uid, tenantId, branchId, [ROLE.OWNER, ROLE.MANAGER]);
  if (typeof published !== 'boolean') throw new HttpsError('invalid-argument', 'Published must be true or false.');
  const profile = await db.collection('publicRestaurants').where('tenantId', '==', tenantId).where('branchId', '==', branchId).limit(1).get();
  if (profile.empty) throw new HttpsError('not-found', 'Restaurant public profile is missing.');
  const batch = db.batch();
  batch.update(profile.docs[0].ref, { published, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  batch.update(branchRef(tenantId, branchId), { publicMenuPublished: published, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  await batch.commit();
  return { published };
});

exports.initializePaystackMomo = onCall({ region: REGION, maxInstances: 20, secrets: [PAYSTACK_SECRET_KEY] }, async request => {
  requirePaystack();
  const orderId = safeId(request.data?.orderId, 'Order ID');
  let tenantId, branchId;
  if (request.data?.orderToken) {
    const hash = crypto.createHash('sha256').update(String(request.data.orderToken)).digest('hex');
    const tokenSnap = await db.doc(`publicOrderTokens/${hash}`).get();
    if (!tokenSnap.exists || tokenSnap.get('active') !== true || tokenSnap.get('orderId') !== orderId) throw new HttpsError('permission-denied', 'This order link is invalid.');
    ({ tenantId, branchId } = tokenSnap.data());
  } else {
    const resolved = await resolveGuestTable(request.data?.tableToken);
    tenantId = resolved.token.tenantId; branchId = resolved.token.branchId;
  }
  const orderRef = branchRef(tenantId, branchId).collection('orders').doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists || orderSnap.get('paymentMethod') !== 'MOMO' || orderSnap.get('paymentStatus') !== 'pending') throw new HttpsError('failed-precondition', 'This order is not awaiting Mobile Money payment.');
  const order = orderSnap.data();
  if (!['mtn', 'atl', 'vod'].includes(request.data?.provider || 'mtn')) throw new HttpsError('invalid-argument', 'Choose a supported Ghana Mobile Money network.');
  const reference = `kt_${orderId}_${crypto.randomBytes(4).toString('hex')}`;
  const response = await fetch('https://api.paystack.co/charge', {
    method: 'POST', headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY.value()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: order.email, amount: order.totalPesewas, currency: 'GHS', reference, mobile_money: { phone: order.phone, provider: request.data?.provider || 'mtn' }, metadata: { orderId, tenantId, branchId, source: 'kora_table' } }),
  });
  const result = await response.json();
  if (!response.ok || !result.status) throw new HttpsError('unavailable', result.message || 'Paystack could not start the Mobile Money prompt.');
  await orderRef.update({ paymentReference: reference, paymentPromptText: result.data.display_text || '', paymentPromptStartedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { reference, status: result.data.status || 'pay_offline', message: result.data.display_text || result.message || 'Approve the prompt on your phone.' };
});

exports.initializeBillShareMomo = onCall({ region: REGION, maxInstances: 20, secrets: [PAYSTACK_SECRET_KEY] }, async request => {
  requirePaystack();
  const resolved = await resolveBillToken(request.data?.billToken);
  if (resolved.share.paymentStatus !== 'pending' || resolved.order.paymentStatus === 'succeeded') throw new HttpsError('failed-precondition', 'This share has already been paid or is no longer payable.');
  if (!['mtn', 'atl', 'vod'].includes(request.data?.provider || 'mtn')) throw new HttpsError('invalid-argument', 'Choose a supported Ghana Mobile Money network.');
  const reference = `kt_${resolved.data.orderId || resolved.data.tableSessionId}_${crypto.randomBytes(6).toString('hex')}`;
  const paymentMetadata = { ...(resolved.isTableSession ? { tableSessionId: resolved.data.tableSessionId, source: 'kora_table_session_bill' } : { orderId: resolved.data.orderId, source: 'kora_bill_split' }), billShareId: resolved.data.shareId, tenantId: resolved.data.tenantId, branchId: resolved.data.branchId };
  const response = await fetch('https://api.paystack.co/charge', {
    method: 'POST', headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY.value()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: resolved.share.email, amount: resolved.share.amountPesewas, currency: 'GHS', reference, mobile_money: { phone: resolved.share.phone, provider: request.data?.provider || 'mtn' }, metadata: paymentMetadata }),
  });
  const result = await response.json();
  if (!response.ok || !result.status) throw new HttpsError('unavailable', result.message || 'Paystack could not start the Mobile Money prompt.');
  await resolved.shareRef.update({ paymentReference: reference, smsOptIn: smsEnabled() && request.data?.smsOptIn === true, paymentPromptStartedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  return { reference, status: result.data.status || 'pay_offline', message: result.data.display_text || result.message || 'Approve the prompt on your phone.' };
});

exports.paystackWebhook = onRequest({ region: REGION, maxInstances: 10, secrets: [PAYSTACK_SECRET_KEY, PAYSTACK_WEBHOOK_SECRET] }, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method not allowed');
  const signature = req.get('paystack-signature') || '';
  let validSignature = false;
  if (signature.startsWith('t=')) {
    const parts = Object.fromEntries(signature.split(',').map(part => part.trim().split(/=(.*)/s).slice(0, 2)));
    const timestamp = Number(parts.t);
    if (Number.isFinite(timestamp) && Math.abs(Date.now() / 1000 - timestamp) <= 300) {
      const expected = crypto.createHmac('sha512', PAYSTACK_WEBHOOK_SECRET.value()).update(`${parts.t}.${req.rawBody.toString('utf8')}`).digest();
      const candidates = signature.split(',').map(part => part.trim()).filter(part => part.startsWith('v1=')).map(part => part.slice(3).split(':').at(-1));
      validSignature = candidates.some(candidate => {
        if (!/^[0-9a-f]{128}$/i.test(candidate)) return false;
        const provided = Buffer.from(candidate, 'hex');
        return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
      });
    }
  } else {
    const legacy = req.get('x-paystack-signature') || '';
    if (/^[0-9a-f]{128}$/i.test(legacy)) {
      const expected = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY.value()).update(req.rawBody).digest();
      const provided = Buffer.from(legacy, 'hex');
      validSignature = provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
    }
  }
  if (!validSignature) return res.status(401).send('Invalid signature');
  const event = req.body;
  const meta = event?.data?.metadata || {};
  if (event?.event !== 'charge.success' || !event?.data?.reference?.startsWith('kt_') || (!meta.orderId && !(meta.tableSessionId && meta.billShareId))) return res.status(200).send('Ignored');
  const orderId = meta.orderId || '';
  try {
    const ref = branchRef(safeId(meta.tenantId, 'Tenant ID'), safeId(meta.branchId, 'Branch ID'));
    if (meta.tableSessionId && meta.billShareId) {
      const tableSessionId = safeId(meta.tableSessionId, 'Table session ID');
      const sessionRef = ref.collection('tableSessions').doc(tableSessionId);
      await db.runTransaction(async transaction => {
        const sessionSnap = await transaction.get(sessionRef);
        if (!sessionSnap.exists || sessionSnap.get('status') !== 'billing') return;
        const shareRef = sessionRef.collection('billShares').doc(safeId(meta.billShareId, 'Bill share ID'));
        const shareSnap = await transaction.get(shareRef);
        if (!shareSnap.exists || shareSnap.get('paymentReference') !== event.data.reference || shareSnap.get('paymentStatus') === 'succeeded') return;
        if (Number(event.data.amount) !== shareSnap.get('amountPesewas') || event.data.currency !== 'GHS') throw new Error('Table bill share amount/currency mismatch');
        const paidTotal = Number(sessionSnap.get('billPaidPesewas') || 0) + Number(shareSnap.get('amountPesewas'));
        const billPaid = paidTotal >= Number(sessionSnap.get('billTotalPesewas') || 0);
        const orderIds = (sessionSnap.get('billOrderIds') || []).map(id => safeId(id, 'Order ID'));
        const orderRefs = orderIds.map(id => ref.collection('orders').doc(id));
        const orderSnaps = orderRefs.length ? await transaction.getAll(...orderRefs) : [];
        const activeRef = ref.collection('activeTableSessions').doc(safeId(sessionSnap.get('activeSessionKey') || sessionSnap.get('tableId'), 'Table session key'));
        if (billPaid) await transaction.get(activeRef);
        const now = admin.firestore.FieldValue.serverTimestamp();
        transaction.update(shareRef, { paymentStatus: 'succeeded', status: 'paid', paidAt: now, paystackTransactionId: String(event.data.id), updatedAt: now });
        transaction.update(sessionRef, { billPaidPesewas: paidTotal, status: billPaid ? 'closed' : 'billing', ...(billPaid ? { paidAt: now, closedAt: now } : {}), updatedAt: now });
        let outstandingPaid = paidTotal;
        orderRefs.forEach((orderRef,index) => {
          const orderSnap=orderSnaps[index];if(!orderSnap?.exists)return;
          const orderTotal=Number(orderSnap.get('totalPesewas')||0);
          const orderPaid=Math.min(orderTotal,Math.max(0,outstandingPaid));outstandingPaid-=orderPaid;
          const orderSettled=orderPaid>=orderTotal;
          transaction.update(orderRef,{paymentMethod:'SPLIT',paymentStatus:orderSettled?'succeeded':orderPaid>0?'partially_paid':'due',splitPaidPesewas:orderPaid,...(orderSettled?{paidAt:now}:{}),updatedAt:now});
        });
        if (billPaid) {
          transaction.update(activeRef, { status: 'closed', updatedAt: now });
          transaction.create(ref.collection('serviceRequests').doc(`${tableSessionId}_bill_paid`), { requestType: 'BILL_PAID', note: `All shares for the bill at table ${sessionSnap.get('tableLabel') || ''} are paid.`, tableId: sessionSnap.get('tableId') || '', tableLabel: sessionSnap.get('tableLabel') || '', tableSessionId, status: 'new', source: 'TABLE_BILL_SPLIT', createdAt: now, updatedAt: now });
        }
        if (shareSnap.get('smsOptIn')) transaction.create(ref.collection('smsOutbox').doc(`${tableSessionId}_${shareRef.id}_paid`), { phone: shareSnap.get('phone'), message: `Hi ${shareSnap.get('guestName')}, your share of GH₵ ${(shareSnap.get('amountPesewas') / 100).toFixed(2)} for the table bill at ${sessionSnap.get('tableLabel') || 'the restaurant'} is paid.`, status: 'queued', purpose: 'BILL_SHARE_PAID', createdAt: now });
      });
      return res.status(200).send('OK');
    }
    const orderRef = ref.collection('orders').doc(safeId(orderId, 'Order ID'));
    await db.runTransaction(async transaction => {
      const snap = await transaction.get(orderRef);
      if (meta.billShareId) {
        if (!snap.exists) return;
        const shareRef = orderRef.collection('billShares').doc(safeId(meta.billShareId, 'Bill share ID'));
        const shareSnap = await transaction.get(shareRef);
        if (!shareSnap.exists || shareSnap.get('paymentReference') !== event.data.reference || shareSnap.get('paymentStatus') === 'succeeded') return;
        if (Number(event.data.amount) !== shareSnap.get('amountPesewas') || event.data.currency !== 'GHS') throw new Error('Bill share amount/currency mismatch');
        if (!['split_pending', 'partially_paid'].includes(snap.get('paymentStatus'))) return;
        const paidTotal = Number(snap.get('splitPaidPesewas') || 0) + Number(shareSnap.get('amountPesewas'));
        const billPaid = paidTotal >= Number(snap.get('totalPesewas'));
        transaction.update(shareRef, { paymentStatus: 'succeeded', status: 'paid', paidAt: admin.firestore.FieldValue.serverTimestamp(), paystackTransactionId: String(event.data.id), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        transaction.update(orderRef, { splitPaidPesewas: paidTotal, paymentStatus: billPaid ? 'succeeded' : 'partially_paid', ...(billPaid ? { paidAt: admin.firestore.FieldValue.serverTimestamp() } : {}), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        if (billPaid) transaction.create(ref.collection('serviceRequests').doc(`${orderId}_bill_paid`), { requestType: 'BILL_PAID', note: `All shares for order ${snap.get('orderNumber')} are paid.`, guestName: snap.get('guestName') || '', tableId: snap.get('tableId') || '', tableLabel: snap.get('tableLabel') || '', status: 'new', source: 'BILL_SPLIT', orderId, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        if (shareSnap.get('smsOptIn')) transaction.create(ref.collection('smsOutbox').doc(`${orderId}_${shareRef.id}_paid`), { phone: shareSnap.get('phone'), message: `Hi ${shareSnap.get('guestName')}, your share of GH₵ ${(shareSnap.get('amountPesewas') / 100).toFixed(2)} for order ${snap.get('orderNumber')} is paid.`, status: 'queued', purpose: 'BILL_SHARE_PAID', createdAt: admin.firestore.FieldValue.serverTimestamp() });
        return;
      }
      if (!snap.exists || snap.get('paymentReference') !== event.data.reference) return;
      if (Number(event.data.amount) !== snap.get('totalPesewas') || event.data.currency !== 'GHS') throw new Error('Payment amount/currency mismatch');
      if (snap.get('paymentStatus') === 'succeeded') return;
      if (snap.get('status') === 'cancelled' || snap.get('paymentStatus') === 'expired') {
        transaction.update(orderRef, { paymentStatus: 'succeeded', status: 'payment_review', paidAt: admin.firestore.FieldValue.serverTimestamp(), paystackTransactionId: String(event.data.id), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        transaction.create(ref.collection('serviceRequests').doc(`${orderId}_payment_review`), { requestType: 'PAYMENT_REVIEW', note: `Late Paystack success for expired pickup order ${snap.get('orderNumber')}. Review payment and arrange refund or fulfillment.`, guestName: snap.get('guestName') || '', phone: snap.get('phone') || '', pickupAt: snap.get('pickupAt') || null, pickupNumber: snap.get('orderNumber') || '', status: 'new', source: 'PAYMENT_REVIEW', orderId, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        return;
      }
      transaction.update(orderRef, { paymentStatus: 'succeeded', status: 'placed', paidAt: admin.firestore.FieldValue.serverTimestamp(), paystackTransactionId: String(event.data.id), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      const order = snap.data();
      const grouped = new Map();
      for (const item of order.items || []) grouped.set(item.stationId || 'hot-kitchen', [...(grouped.get(item.stationId || 'hot-kitchen') || []), item]);
      for (const [stationId, ticketItems] of grouped) {
        const ticketRef = ref.collection('kitchenTickets').doc(`${orderId}_${stationId}`);
        transaction.create(ticketRef, { orderId, orderNumber: order.orderNumber, fulfillmentType: order.fulfillmentType, tableId: order.tableId, tableLabel: order.tableLabel, diningSessionId: order.diningSessionId || '', pickupAt: order.pickupAt || null, pickupNumber: order.fulfillmentType === 'PICKUP' ? order.orderNumber : '', guestName: order.guestName, phone: order.phone || '', stationId, source: order.source || 'ORDER', items: ticketItems, status: 'new', createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      }
      const pickup = order.fulfillmentType === 'PICKUP';
      const pickupTime = order.pickupAt?.toDate?.()?.toLocaleString('en-GH', { timeZone: 'Africa/Accra' }) || '';
      transaction.create(ref.collection('serviceRequests').doc(`${orderId}_waiter`), { requestType: 'NEW_ORDER', note: pickup ? `Paid pickup order ${order.orderNumber} is ready in the kitchen for ${pickupTime}.` : `${order.source === 'SESSION_ADD_ON' ? 'Additional' : 'New'} QR order ${order.orderNumber} is paid and was sent to the kitchen.`, guestName: order.guestName, phone: order.phone || '', tableId: order.tableId || '', tableLabel: order.tableLabel || '', diningSessionId: order.diningSessionId || '', pickupAt: order.pickupAt || null, pickupNumber: pickup ? order.orderNumber : '', status: 'new', source: order.source || 'ORDER', orderId, createdAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      if (order.smsOptIn) transaction.create(ref.collection('smsOutbox').doc(`${orderId}_received`), { phone: order.phone, message: pickup ? `Hi ${order.guestName}, pickup order ${order.orderNumber} is received. Pickup: ${pickupTime}. Total: GH₵ ${(order.totalPesewas/100).toFixed(2)}.` : `Hi ${order.guestName}, we received order ${order.orderNumber}. Total: GH₵ ${(order.totalPesewas/100).toFixed(2)}.`, status: 'queued', purpose: 'ORDER_RECEIVED', createdAt: admin.firestore.FieldValue.serverTimestamp() });
    });
    return res.status(200).send('OK');
  } catch (error) {
    console.error('Paystack webhook processing failed', error);
    return res.status(500).send('Webhook processing failed');
  }
});

exports.sendMnotifySms = onDocumentCreated({ document: 'tenants/{tenantId}/branches/{branchId}/smsOutbox/{messageId}', region: REGION, maxInstances: 10, secrets: [MNOTIFY_API_KEY] }, async event => {
  const ref = event.data.ref;
  const data = event.data.data();
  if (data.status !== 'queued' || !data.phone || !data.message) return;
  const sender = MNOTIFY_SENDER_ID.value().trim();
  if (!sender || sender.length > 11) throw new Error('Set an approved mNotify sender ID (maximum 11 characters).');
  const recipient = String(data.phone).replace(/[\s()-]/g, '');
  const url = new URL('https://api.mnotify.com/api/sms/quick');
  url.searchParams.set('key', MNOTIFY_API_KEY.value());
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient: [recipient], sender, message: String(data.message).slice(0, 600), is_schedule: false, schedule_date: '' }) });
  const result = await response.json();
  if (!response.ok || result.status !== 'success') {
    await ref.update({ status: 'failed', errorCode: String(result.code || response.status), failedAt: admin.firestore.FieldValue.serverTimestamp() });
    console.error('mNotify rejected an SMS outbox message', { messageId: event.params.messageId, code: result.code || response.status });
    return;
  }
  await ref.update({ status: 'sent', providerCampaignId: result.summary?._id || '', sentAt: admin.firestore.FieldValue.serverTimestamp() });
});

exports.escalateUnansweredRequests = onSchedule({ schedule: 'every 1 minutes', timeZone: 'Africa/Accra', region: REGION, maxInstances: 1 }, async () => {
  const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - 4 * 60 * 1000);
  const pending = await db.collectionGroup('serviceRequests').where('status', '==', 'new').where('createdAt', '<=', cutoff).limit(250).get();
  for (const snap of pending.docs) {
    await db.runTransaction(async transaction => {
      const fresh = await transaction.get(snap.ref);
      if (!fresh.exists || fresh.get('status') !== 'new') return;
      const branch = snap.ref.parent.parent;
      transaction.update(snap.ref, { status: 'escalated', escalatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      transaction.set(branch.collection('supervisorAlerts').doc(snap.id), { requestId: snap.id, tableLabel: fresh.get('tableLabel') || '', requestType: fresh.get('requestType') || 'REQUEST', status: 'unacknowledged', createdAt: admin.firestore.FieldValue.serverTimestamp() });
    });
  }
});

exports.expireUnpaidPickupOrders = onSchedule({ schedule: 'every 2 minutes', timeZone: 'Africa/Accra', region: REGION, maxInstances: 1 }, async () => {
  const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - 10 * 60 * 1000);
  const pending = await db.collectionGroup('orders').where('fulfillmentType', '==', 'PICKUP').where('status', '==', 'pending_payment').where('createdAt', '<=', cutoff).limit(500).get();
  for (const snap of pending.docs) {
    const data = snap.data();
    if (!data.createdAt || data.createdAt.toMillis() > cutoff.toMillis()) continue;
    const branch = snap.ref.parent.parent;
    if (!branch) continue;
    const slotRef = branch.collection('pickupSlots').doc(data.pickupSlotId);
    await db.runTransaction(async transaction => {
      const fresh = await transaction.get(snap.ref);
      if (!fresh.exists || fresh.get('status') !== 'pending_payment' || fresh.get('paymentStatus') !== 'pending') return;
      const slotSnap = await transaction.get(slotRef);
      transaction.update(snap.ref, { status: 'cancelled', paymentStatus: 'expired', expiredAt: admin.firestore.FieldValue.serverTimestamp(), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
      if (slotSnap.exists) transaction.update(slotRef, { occupied: Math.max(0, Number(slotSnap.get('occupied') || 0) - 1), updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    });
  }
});

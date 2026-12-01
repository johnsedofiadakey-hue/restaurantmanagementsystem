# Ghana Restaurant Management Platform
## Product and Technical Blueprint — Draft 1.0

**Purpose:** A Ghana-ready, mobile-first restaurant operating system that connects the guest website to dine-in service, pickup, kitchen production, staff alerts, Paystack payments, and restaurant reporting.

**Product principle:** One platform, one order engine, multiple fulfillment paths. Dine-in and pickup share menu, item, payment, and reporting rules while retaining their own operational queues.

---

## 1. Product goals

### Guest outcomes
- Find the restaurant's current menu and prices quickly.
- Order without installing an app or creating an account.
- Use QR or optional NFC at a table.
- Add items later and attribute each item to a guest name or seat.
- Call a waiter, request the bill, share the bill, and pay.
- Place pickup orders and receive clear status updates.
- Have something light to do while waiting.

### Restaurant outcomes
- Orders reach the right kitchen station without being lost or misread.
- Waiters see requests and ready tickets for their assigned tables.
- Pickup orders are paced to the kitchen's capacity.
- Owners can configure tables, menus, staff, prices, branches, and operating rules.
- Payments, cash, discounts, voids, refunds, and adjustments are traceable.
- The system stays understandable during rush periods and reports connection problems clearly.

### Non-goals for the first live release
- Third-party delivery fleet dispatch.
- Full accounting or payroll.
- Automated recipe-level stock deductions.
- Cash prizes or complex loyalty economics.
- Claiming GRA E-VAT compliance before approved integration and validation.

---

## 2. Product surfaces and roles

| Surface | Users | Purpose |
|---|---|---|
| Guest web app/PWA | Dine-in guests, pickup customers | Menu, ordering, table session, bill, payment, game, order tracking |
| Service app | Waiters, runners, floor supervisor | Floor plan, service requests, guest attribution, ready tickets, bills |
| Kitchen display (KDS) | Kitchen, bar, dessert, expo | Station queues, preparation status, timers, unavailable items |
| Admin portal | Owner, manager, menu editor, cashier | Setup, staff, menus, payments, reports, audit, device status |

Roles are tenant-scoped and branch-scoped: owner, branch manager, cashier, waiter, runner, kitchen station user, menu editor, and read-only auditor. Permissions for discounts, cancellations, refunds, table merging, and manual payment confirmation must be explicit.

---

## 3. Dine-in guest journey

1. Guest scans the table QR code or taps the optional NFC tag.
2. The branded restaurant page shows branch, table label, current menu, and any service notices. The guest confirms the displayed table before ordering.
3. Guest starts or joins the active dining session. They can use a first name/nickname and optionally choose a seat. No account or phone number is required for dine-in.
4. Guest chooses items and modifiers. The server validates current price, availability, modifier selection, and branch rules.
5. On submission, the guest gets an order number and a live status page. The order is acknowledged only after the server accepts it.
6. Items are routed into one or more kitchen tickets by station. Later additions create a new ticket linked to the same table session and bill.
7. While waiting, the guest can see status, play the restaurant quiz, add items, request help, or request the bill.
8. Guest pays by Paystack or asks staff to record cash/approved in-person payment. Bill sharing is supported.
9. The dining session closes after the full balance is settled or an authorized manager records an exception.

### Guest identity and attribution
- Create a short-lived guest identity for each device/session, not a user account.
- Store display name or fallback label such as “Guest 2,” optional seat, and session ID.
- Each order line stores who added it and who it is assigned to for billing.
- “Shared” is a valid owner for shared dishes.
- Guest names are visible only to the active session's restaurant staff and participating devices as configured.
- Collect a phone number only for an explicit purpose, such as SMS receipt or pickup updates.

### Table service requests
The guest screen offers common requests: water, cutlery, extra sauce/condiments, menu help, assistance, bill, and “something else” with a short note.

A request is a tracked record with status:
**New → Acknowledged → In progress → Resolved**
or **Cancelled**.

The guest sees “Request sent” and then “Staff acknowledged.” Duplicate taps are debounced; a guest can cancel an accidental request while it is still new.

---

## 4. Pickup journey

1. Guest selects the branch and pickup mode.
2. Guest chooses ASAP or an available scheduled slot if the branch enables scheduling.
3. Guest adds items and optional notes, supplies a pickup name, and supplies a phone number only if updates are requested or required by the branch's policy.
4. Guest chooses Paystack checkout or pay-at-pickup if allowed.
5. The platform validates the branch's order capacity and gives a pickup number and estimate.
6. Kitchen receives a pickup ticket with due time and the pickup queue receives the same order.
7. Customer gets accepted and ready messages if they opted into SMS. A tracking page remains available by order link.
8. Staff verify pickup number or short handoff code, mark collected, and close the order.

### Pickup controls
- ASAP prep estimate and scheduled pickup slots.
- Per-slot capacity and “pause pickup” control.
- Branch prep-time buffers and rush-hour settings.
- Sold-out items and substitution/refund workflow.
- Configurable cancellation deadline and no-show handling.
- Pickup completion recorded separately from payment status.

Delivery can later reuse this model with a delivery address, dispatch, and proof of handoff.

---

## 5. QR, NFC, and table layout

### QR/NFC
- Each physical table has a stable, opaque table token. QR and NFC encode the same HTTPS URL.
- QR is always available as the fallback if NFC is missing, disabled, or unsupported.
- The URL contains no name, order, or payment data.
- Tokens can be revoked or replaced from the admin portal.
- The guest confirms the table label before ordering; staff approval can be enabled per venue.
- Because a printed tag can be copied or moved, the guest URL is a convenience identifier, not proof of physical presence.

### Floor-plan editor
Each physical table stores:
- Shape: round, square, rectangle, or custom supported shape.
- Display label, seat count, area/zone, position, rotation, dimensions, waiter section.
- Optional seat markers and notes.

Managers can drag, rotate, resize, and arrange tables on a floor canvas, then group physical tables for a party. A group does not destroy or overwrite its component tables.

When tables are joined:
- One active service group/session can reference multiple physical tables.
- Scanning any member table's QR/NFC joins that same active group.
- Bills and orders can be assigned to the group or specific guests/seats.
- Manager actions to merge or separate an occupied group are permissioned and audited.

---

## 6. Game while waiting

### First version
- Short, mobile-friendly trivia rounds related to food, Ghana, music, football, or the restaurant.
- No login; optional nickname.
- Single-player first. A restaurant-wide leaderboard is optional per branch.
- A game never blocks the menu, order tracking, service request, bill, or payment.
- Game can be disabled by branch, time, or restaurant configuration.

### Later
- Multiplayer table quiz, weekly leaderboard, loyalty points, manager-issued coupons.
- Rewards must be configurable, auditable, capped, and separate from payment settlement. Do not launch cash prizes or paid entry in the first release.

---

## 7. Order and kitchen workflow

### Order state
**Draft → Submitted → Accepted → In preparation → Ready → Served/Collected → Closed**
Exceptions are represented with separate cancellation, refund, and adjustment records. Payment state is not the order state.

### Kitchen ticket state
**Queued → Acknowledged → Preparing → Ready → Collected**
A ticket remains visible in the ready queue until collected or explicitly recalled. It must not disappear just because a kitchen user tapped “Ready.”

### Routing and KDS behavior
- Menu items map to one or more prep stations: kitchen, grill, bar, dessert, or expo.
- A single guest order can create multiple station tickets.
- Tickets show order number, table or pickup number, guest/seat, source, time placed, elapsed time, items, modifiers, notes, and highlighted allergy information.
- KDS supports accept/start/ready/recall, pause, item unavailable, and clarification request.
- Station timers and overdue thresholds are configurable by restaurant.
- New-ticket audio repeats until acknowledged; visual status remains even if sound is muted.
- Expo/runner view summarizes orders whose station tickets are all ready.

### Waiter/floor view
- Shows assigned tables and live states: available, occupied, new order, preparing, ready, waiter requested, bill requested, payment pending, paid, needs cleaning.
- Shows the guest name/seat on each order line.
- Allows manual order entry, add-on order, delivered/served marking, bill split, approved payment recording, and table move/merge.
- Waiter cannot silently delete or edit a kitchen-started item. Corrections create a void/cancel event and, if needed, a replacement item.
- Manager approval is required for configured discounts, voids, refunds, and bill reopening.

---

## 8. Bill sharing and checkout

Each active table session has one bill ledger. Each line has quantity, price snapshot, modifiers, discount/tax/service-charge allocation, guest attribution, and current bill allocation.

Supported split methods:
1. One guest pays all.
2. Split equally by guest or seat.
3. Assign selected items to a guest.
4. Split a shared item between guests.
5. Pay a custom amount toward the remaining balance.
6. Cashier records mixed payment methods with references/notes.

Rules:
- Multiple guests may each start a separate Paystack payment for their share.
- The server calculates amounts; never trust a client-submitted total.
- Partial payment leaves the remaining balance open.
- Pesewa rounding residual is assigned deterministically so allocations equal the bill.
- Shared dishes can be split or assigned by the waiter.
- A paid guest's allocation is locked unless an authorized refund/reopen occurs.
- Table closes only at zero balance or a manager-authorized exception.

---

## 9. Payment integration

### Paystack
- Support Ghana MoMo providers available to the merchant, cards, and other channels enabled for that account.
- Create payment attempts server-side with a unique reference and order/session association.
- Keep states distinct: **Created → Awaiting customer → Succeeded / Failed / Expired / Reversed / Refunded**.
- Treat browser return as informational only. Verify the webhook signature and transaction status before marking paid.
- Make webhook processing idempotent; repeated callbacks must not create duplicate ledger entries.
- Preserve each attempt and its final result for reconciliation.
- Store no card numbers or CVV.
- Never block order submission on SMS delivery or analytics.

### Settlement model decision
**Pilot default:** restaurant uses its own Paystack account and receives its own settlements. The platform charges a software subscription/setup fee. A platform account with split settlements is a separate business, technical, and approval decision before production rollout.

### In-person payments
Cash or approved manual MoMo can be recorded by cashier/waiter with method, amount, reference/last digits if needed, timestamp, and staff ID. Manager permissions control reversals and corrections.

---

## 10. Alerts, push, and SMS

### Event-to-alert routing

| Event | Primary alert | Escalation |
|---|---|---|
| Dine-in order submitted | KDS sound + waiter badge/floor card | Floor supervisor if not acknowledged within configured interval |
| Pickup order submitted | Pickup queue + relevant kitchen station | Manager if capacity/acceptance timeout is exceeded |
| Guest calls waiter | Assigned waiter app/tablet dings with table, guest, request | Floor supervisor if unacknowledged |
| Kitchen marks ready | Waiter/runner app and floor table state | Expo/manager sees overdue ready ticket |
| Guest asks for bill | Waiter and cashier view | Supervisor if request remains open |
| Paystack pending/success/failure | Guest status page and cashier/waiter view | Reconciliation alert on unresolved callback |
| Device goes stale/offline | Device banner and manager dashboard | Optional SMS to on-call manager |
| Pickup ready | Customer web status + optional SMS | Retry SMS asynchronously |

### Waiter “ding”
- Route to the waiter assigned to the table's section; if there is no assignment, route to the floor queue.
- Notification includes request type, table/group, guest/seat, time, and optional note.
- Acknowledge stops repeat alert and tells the guest staff saw it.
- If unacknowledged, repeat in-app alert, then escalate to supervisor. Thresholds are configurable.
- Tablet setup includes audio permission, volume, screen-wake/kiosk policy, and test alert before shift.

### SMS policy
- Customer SMS is opt-in and transactional: pickup accepted/ready, requested receipt, reservation confirmation later.
- Do not SMS for every dine-in item or ordinary kitchen event.
- SMS is queued, deduplicated, retried with backoff, and tracked by provider status.
- Templates are branch/tenant configurable; no payment secrets or full wallet numbers.
- Provider adapter allows switching between SMS vendors without changing order workflows.
- SMS failure never blocks order, kitchen, or payment state changes.

---

## 11. Firebase architecture

### Initial platform shape
- **Firebase Hosting:** guest PWA, staff app, KDS, admin portal.
- **Firebase Authentication:** staff sign-in. Use tenant and branch memberships for authorization.
- **Cloud Firestore:** operational source of truth and real-time read projections.
- **Cloud Functions or Cloud Run:** trusted commands, order creation, Paystack initialization/webhooks, privileged staff actions, scheduled cleanup, and reporting jobs.
- **Cloud Tasks or Pub/Sub:** durable asynchronous SMS/push and other background work.
- **Firebase Cloud Messaging:** staff/manager push notifications where supported.
- **Cloud Storage:** menu imagery, logos, receipt assets.
- **Secret Manager/KMS:** server-only payment and provider secrets.
- **Cloud Logging/Monitoring:** errors, webhook delivery, queue lag, stale devices, latency, and cost monitoring.

Use one shared multi-tenant platform deployment per environment, not one Firebase project per restaurant. Keep development and production isolated; choose database region close to users and backend compute.

### Firestore hierarchy (logical)
```
tenants/{tenantId}
  memberships/{userId}
  branches/{branchId}
    settings/{settingsId}
    menus/{menuId}
    menuItems/{itemId}
    modifierGroups/{groupId}
    tables/{tableId}
    floorPlans/{planId}
    tableGroups/{groupId}
    diningSessions/{sessionId}
      participants/{guestId}
      billAllocations/{allocationId}
    orders/{orderId}
      lines/{lineId}
      tickets/{ticketId}
    serviceRequests/{requestId}
    payments/{paymentId}
    notificationJobs/{jobId}
    outbox/{eventId}
    auditEvents/{eventId}
    dailyRollups/{dateKey}
```

Keep large menu descriptions/images out of frequently updated live-state documents. Orders and tickets are separate records. Use random document IDs, indexed branch/station/time fields, paginated queries, and narrowly scoped real-time listeners.

### Trusted-write model
- Guest and staff clients read only what their session/role needs.
- All important state changes go through server commands.
- Commands validate tenant, branch, active session, item availability, price, permissions, and idempotency key.
- The backend writes the order/ticket/state and an outbox event atomically where feasible.
- A background worker delivers alerts and SMS, then records delivery state.
- Webhook endpoints are server-side only; secrets never reach the browser.
- Firestore security rules are defense in depth, not a replacement for server authorization.

### Suggested commands
`startOrJoinDiningSession`, `submitOrder`, `addOrderItems`, `requestService`, `acknowledgeRequest`, `acceptTicket`, `markTicketReady`, `markServed`, `requestBill`, `createBillAllocation`, `initializePayment`, `recordCashPayment`, `confirmPickup`, `cancelLine`, `approveRefund`, `mergeTables`, `splitTableGroup`.

---

## 12. Core data entities

- **Tenant / Branch:** ownership, timezone, currency, business hours, channels, settings.
- **Membership:** user ID, role, branch assignments, permissions, status.
- **Menu / MenuItem / ModifierGroup:** versioned price, availability, prep station, dietary tags, image, schedule.
- **PhysicalTable / FloorPlan / TableGroup:** geometry, capacity, sections, group membership.
- **DiningSession / GuestParticipant:** table group, opened/closed times, guest aliases/seats.
- **Order / OrderLine:** fulfillment type, source, session/pickup details, item price snapshot, modifier snapshot, guest attribution, status.
- **KitchenTicket / TicketLine:** station, sequence, timing, state, acknowledgements.
- **ServiceRequest:** category, note, guest/seat, assignment, acknowledgement and resolution times.
- **Payment / BillAllocation / Refund:** attempt reference, amount, method, provider state, guest share, staff action.
- **NotificationJob / OutboxEvent:** durable event and delivery/retry state.
- **AuditEvent:** actor, branch, action, target, before/after summary, reason, timestamp.
- **GameSession / GameAnswer:** guest alias, table session, score, configured reward state.
- **Device:** branch, station/role, heartbeat, software version, last sync, alert health.

Prices, item names, modifiers, and tax/service rules are snapshotted onto the order line at purchase time so menu edits do not rewrite old receipts.

---

## 13. Ghana localization and restaurant controls

- Default display currency: GHS; store money as integer pesewas.
- Phone normalization supports Ghana numbers; phone is optional for dine-in.
- Menu options support local preparation language and configurable names such as extra shito, no pepper, or side choice.
- Menus support English first, with French/more languages enabled per tenant later.
- Payment channels are configurable per merchant account.
- Tax, levy, service-charge, and receipt settings are branch configurable; do not hard-code rates.
- Maintain an item availability toggle and “86 item” action visible to kitchen and owner.
- Set default pickup and kitchen capacity per branch.
- E-VAT should be a planned integration, not a marketing claim, until the approved connection and receipt requirements are confirmed.

---

## 14. Reliability, security, and high-pressure behavior

### Connectivity and hardware
- Cache public menu assets on guest devices.
- Do not confirm a guest order until the server has accepted it.
- Show a clear stale/offline banner on KDS and staff screens.
- Staff need a documented manual order/ticket fallback if internet is unavailable.
- KDS tablet requires stable power, reliable Wi-Fi, audible alerts, and screen-wake configuration. Optional kitchen printer is a fallback.
- Device heartbeat warns managers when a station stops receiving updates.

### Concurrency and duplicate protection
- Every command has a unique idempotency key.
- Repeat guest taps, network retries, and repeated payment webhooks cannot duplicate an order, ticket, or ledger payment.
- Use per-session/per-table documents only for small operational state; do not update one global restaurant document for every event.
- Queue notifications after the durable order write; provider outages must not hold up the kitchen.
- Keep a server-generated order number separate from random document IDs.

### Security and privacy
- Enforce tenant and branch boundaries on every backend command and query.
- Staff roles are least-privilege; refunds, voids, discounts, and manager actions are auditable.
- QR/NFC tokens are opaque and revocable; no customer information is encoded in them.
- Collect only the personal data needed for an order and the updates the guest requests.
- Protect API keys in server-side secret storage; never bundle them in front-end code.
- Apply rate limits and abuse controls to public order, game, and service-request endpoints.

### Monitoring targets to validate
Initial goals for load testing:
- Order accepted by server within 2 seconds at the 95th percentile under the agreed pilot load.
- New kitchen ticket appears on the correct station within 3 seconds at the 95th percentile.
- No duplicate order or payment when requests/webhooks are retried.
- Alert queue age, SMS failure rate, stale KDS devices, payment callback delays, and error rate visible to operators.

Test scenarios should include dinner rush, multiple guests adding items to one table, table merging, simultaneous bill payments, delayed/duplicate MoMo callbacks, SMS outage, a disconnected kitchen tablet, menu item becoming unavailable mid-order, and a manager refund.

---

## 15. Reporting and owner dashboard

First release:
- Sales by day, branch, channel, and payment method.
- Open bills, partially paid bills, refunds, discounts, and voids.
- Best-selling and unavailable items.
- Average ticket value and order count.
- Average order-to-kitchen, kitchen-to-ready, and ready-to-served times.
- Pickup accepted/ready/on-time rates.
- Table occupancy and table-turn time.
- Staff action/audit history.
- Payment reconciliation between recorded order totals and Paystack outcomes.

Later: ingredient stock, recipe margins, waste, purchasing, loyalty, customer retention, multi-branch comparisons.

---

## 16. Build and rollout phases

### Phase 0 — Pilot specification
Interview owners, waiters, kitchen staff, and cashiers at two candidate venues. Confirm their current POS, printer, Wi-Fi, Paystack ownership, bill policies, taxes/receipts, table layout, and busiest service period.

### Phase 1 — Platform foundation
Tenant/branch setup, Auth/memberships, menu, availability, table/floor layout, audit trail, and device roles. Production workspaces start empty; no seeded/demo restaurant or sample transactions are loaded.

### Phase 2 — Dine-in operations
QR/NFC links, guest sessions, named participants, add-on orders, kitchen tickets/KDS, waiter floor view, service requests and escalation, bill ledger.

### Phase 3 — Pickup and payment
Pickup capacity/slots, handoff code, Paystack payment attempts/webhooks, cash recording, bill sharing, reconciliation, customer SMS.

### Phase 4 — Guest engagement
Quiz game, leaderboard controls, branded loyalty/coupons, feedback/reviews.

### Phase 5 — Scale and operations depth
Multi-branch reporting, inventory/recipe costing, reservations, delivery, print/e-VAT integrations, and expanded analytics.

Launch first in one branch with a small table group, then expand after staff can handle a full service period without the system losing or duplicating work.

---

## 17. Confirmed pilot decisions

1. **QR/NFC order routing:** Valid orders using published, available menu items go directly to the kitchen. The waiter receives a parallel alert. Payment-pending orders do not reach the kitchen until payment succeeds.
2. **Payments:** Paystack is the primary online payment route. Guests may choose Paystack or manual payment. Pilot settlement should be connected to the restaurant’s own merchant account unless the commercial model is deliberately changed.
3. **Pickup:** Support both ASAP and scheduled pickup windows, with capacity controls.
4. **Waiter request escalation:** Escalate after five minutes or sooner. The pilot implementation targets an alert at approximately five minutes.
5. **SMS:** Use mNotify. Transactional SMS requires explicit guest opt-in and approved sender ID; no marketing messages are included by default.
6. **Devices:** Support phones, tablets, and POS-sized browser screens; final printer, network, and pilot-venue details remain to be confirmed.
7. **Receipts and tax:** Make e-VAT integration an optional, administrator-controlled setting. Confirm the venue’s process and GRA integration requirements before enabling it.
8. **Bill sharing and venue policy:** Support equal, custom-amount, and selected-item split calculations. Service charge, refunds, and cancellation rules are configurable per restaurant; the owner must confirm actual policy before production use.
9. **Capacity goal:** Design and validate for 100 concurrent users at the pilot goal, including retry and intermittent-network scenarios.

## 18. Remaining production decisions

- Select the first pilot venue and its real Paystack merchant account.
- Confirm menu, service-charge/tax policy, refund authority, cancellation window, and SMS sender ID with that venue.
- Confirm whether the first pilot wants a receipt printer, kitchen printer, or display-only KDS.
- Agree how pickup slots handle late arrivals, capacity changes, and no-shows.
- Agree the exact load profile for the 100-user goal: concurrent browsers, orders/minute, and tablet listeners.

---

## 19. Reference documentation

- [Firebase transactions and batched writes](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Cloud Firestore best practices](https://firebase.google.com/docs/firestore/best-practices)
- [Paystack Ghana Mobile Money](https://paystack.com/docs/v2/gh/payments/channels/mobile-money)
- [Paystack Ghana payment channels](https://paystack.com/docs/v2/gh/payments/channels)
- [GRA E-VAT](https://gra.gov.gh/e-services/e-vat/)

## 20. Current build status — pickup ordering

The current codebase includes the first working pickup slice: a public restaurant pickup link, published/available menu loading, ASAP and scheduled pickup choices, Africa/Accra slot display, per-slot capacity, and owner controls for opening hours, lead time, interval, capacity, and scheduling horizon. A server-side Firestore transaction rechecks slot capacity while creating the order. Paystack MoMo orders reserve capacity while payment is pending; unpaid reservations expire after ten minutes and free the slot. A late successful payment is sent to a staff payment-review alert instead of silently creating an over-capacity kitchen ticket.

Pay-at-counter pickup orders create kitchen station tickets and waiter alerts on submission. Paystack pickup orders create those records only after the signed webhook confirms payment. SMS receipt remains opt-in. The current implementation does not yet include prep-time estimation, pickup-ready SMS, refunds, order cancellation, collection-code verification, or staged release of future scheduled tickets to the kitchen. Those controls remain pilot follow-up work.

## 21. Current build status — bill sharing

The guest flow supports equal or custom-amount shares for one unpaid dine-in order, with 2–10 named participants. The server validates the amounts against the order total and creates random, hashed bearer-token links for each participant. The organizer can open a prefilled WhatsApp chat to each participant or copy that person’s secure link. The organizer still confirms sending each WhatsApp message; the platform does not message guests automatically. Each participant opens their own link without signing into Kora Table, then pays their allocated amount through Ghana Mobile Money on Paystack using the participant phone and email entered by the organizer. Signed webhook confirmations update each share and the parent order’s partial or full paid amount; the waiter queue is alerted when all shares are paid. Each participant can opt into an SMS payment receipt.

The separate order-level bill split remains available. Table-wide billing across all guests and orders at one table is described in the following build-status section.

## 22. Current build status — named guest sessions and add-on orders

Guests who order from a table QR/NFC link can create a named dining session. The browser stores an opaque session token; Firestore stores only its hash in the public token lookup. Server functions validate both the session token and the table token, bind the guest name and phone to that session, and attach orders to the session. Further orders from that guest are labeled as add-ons and appear in that guest's session order list. Waiter requests made during the session include the guest name.

Other people at the same table can start separate named guest sessions. The table-session bill links those guest sessions together for table-wide settlement. Personal guest sessions do not yet have guest-facing close or seat-assignment controls.

## 23. Current build status — customer waiting game

The guest order status screen includes Plate Match, a short four-pair memory game available while a dine-in or pickup customer waits. It tracks moves and elapsed time, remembers the guest's best move count locally for the current session/order, and lets them replay. The game is optional and has no prize, discount, or effect on the order or bill. Scores are not sent to Firebase.

## 24. Current build status — editable floor plan and joined tables

Owners and managers can switch the floor screen into edit mode, drag tables to normalized positions on a responsive floor canvas, and select multiple tables. The edit control updates the table label, seat count, round/square/rectangle shape, and dining area. Selected tables can be joined into a branch-scoped group or separated. Position and detail changes use membership-checked Firebase callable functions; group creation validates that 2–8 existing tables in the same branch are selected and that none already belongs to another group. Firestore listeners distribute updates to the other staff screens.

The joined group is currently a floor-plan seating label and visual grouping. A later reservation or active dining-session workflow must use that group to treat joined tables as one party or combined bill; this build does not yet merge table orders, capacity, or bills.

## 25. Current build status — table-session billing

When a guest opens a named dine-in session, the backend associates it with the active service session for that physical table. Every later QR/NFC order from guests at that table joins the same table session, while each person’s own order history remains attributed to their name. A guest can view the unpaid counter orders from the table and create a shared bill for 2–10 people.

The shared total can be divided equally, by custom participant amounts, or by assigning each whole order line to one participant. The server validates that custom amounts total exactly to the unpaid balance or that every line is assigned once. Each person receives a unique payment link and pays their share through Paystack MoMo. Paystack webhooks aggregate payments, mark the underlying orders paid when the full table bill is settled, alert staff, and close the active table session. Further orders are blocked while a table bill is being settled.

This flow includes unpaid counter orders only. Orders already paid by Paystack are excluded; orders with a payment in progress must be resolved first. Cashier or manager can record an individual counter order as paid, and authorized staff can close a table session once all its orders are settled. Cash payment of an individual bill share, combined billing across visually joined tables, refunds, and recovery/cancellation of a partially paid table split remain follow-up work.


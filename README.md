# Kora Table — Restaurant Operations

Kora Table is being built as a real Firebase-backed restaurant operations product for Ghana. It does not ship seeded restaurants, sample orders, or fake dashboard metrics. The app requires a Firebase project before the staff workspace can be used.

## Implemented in this workspace

- Firebase Authentication for restaurant owners and staff sign-in, email verification, and first-restaurant setup. Owners can create branch-scoped invitations under Team for a manager, kitchen worker, waiter, cashier, or menu editor. Share the link privately with the invited address; the recipient must verify that address before accepting.
- Tenant and branch-scoped Firestore reads. Browser writes are blocked by Firestore Security Rules; privileged changes go through authenticated Cloud Functions.
- Live branch dashboard, floor table list, guest request queue, kitchen ticket board, menu availability and publication controls.
- Table creation with unique opaque guest tokens. QR opens the guest menu; the same secure URL can be written to an NFC tag.
- Guest ordering for dine-in. The backend re-reads published prices, calculates totals, saves orders, creates kitchen tickets for manual payment, and adds an alert to the waiter queue.
- Guest pickup ordering through a restaurant-specific link. Customers can choose ASAP or scheduled pickup windows; Firestore transactions enforce per-slot order capacity. Restaurant owners configure opening hours, lead time, slot length, capacity, and scheduling horizon.
- Pickup checkout supports Paystack Mobile Money or pay-at-counter. Payment-authorized orders route to kitchen stations and the waiter alert queue; opt-in order SMS uses mNotify. Unpaid MoMo pickup reservations expire after ten minutes and release slot capacity.
- Dine-in bill sharing for one unpaid order or a full table session: equal splits, custom amounts, or assignment of whole order lines; personal secure links; WhatsApp handoff; individual Paystack MoMo payments; and payment aggregation across the session.
- Table sessions group orders from all named guest sessions at one table. Staff can record counter cash and close the table session after all orders are settled; a fully paid shared table bill closes it automatically.
- Named dine-in guest sessions use an opaque, hashed session token. A guest’s later orders are recorded against the same session and marked as add-ons; the guest can review their own orders and call a waiter by their session name.
- Optional Plate Match memory game on the guest order screen while waiting. Personal best is stored locally for that session/order; the game has no prizes or impact on the bill.
- Owner/manager floor-plan editor: drag tables into position, edit labels/shape/seats/area, select multiple tables, join them into a group, and separate the group. Layout and group changes are validated by Firebase callable functions and sync through Firestore.
- Paystack Ghana Mobile Money charge initiation. The kitchen receives a Paystack order only after a valid signed success webhook; Ghana providers are MTN (`mtn`), AirtelTigo (`atl`), and Telecel (`vod`).
- Optional, consent-based order SMS through mNotify BMS v2.
- A scheduled escalation job marks unanswered table requests for supervisor attention after approximately five minutes.

## Not implemented yet

Cashier-recorded individual cash shares, guest controls for closing personal sessions, existing staff role updates and revocation, background push alerts, refunds/cancellations, and optional GRA e-VAT integration still need implementation. Table-session sharing currently combines unpaid counter orders from a table or joined table group; each participant pays by Paystack MoMo, while the cashier can record a full counter order as cash received. SMS covers opted-in order and bill-share receipts; pickup-ready notifications are not implemented. Capacity and pickup settings need venue-specific configuration before a live pilot.

## Connect a real Firebase project

1. This workspace is configured for Firebase project `restaurantmanagementsyst`. Confirm that is the intended production project before deploying. Its web app configuration is already in `public/firebase-config.js`.
2. Enable Email/Password Authentication, create Firestore in production mode, and set up Firebase Hosting and Cloud Functions.
3. The Firebase Web App values in `public/firebase-config.js` are public. Keep Paystack and mNotify credentials in Cloud Functions secrets, never in this file.
4. Install the Firebase CLI and authenticate it. `.firebaserc` selects `restaurantmanagementsyst` as the default project; verify the target with `firebase use` before deployment.
5. Install the Functions packages with `npm --prefix functions install`.
6. Counter payment is available by default. To enable Mobile Money and SMS, add the corresponding server secrets:

   ```sh
   firebase functions:secrets:set PAYSTACK_SECRET_KEY
   firebase functions:secrets:set PAYSTACK_WEBHOOK_SECRET
   firebase functions:secrets:set MNOTIFY_API_KEY
   ```

   Configure `KORA_PAYSTACK_ENABLED=true` in `functions/.env.restaurantmanagementsyst` when the Paystack functions and webhook are ready. Set `KORA_SMS_ENABLED=true` and `MNOTIFY_SENDER_ID` when mNotify is ready. Omit either flag to keep that integration disabled in guest checkout and on the server.

7. Deploy the backend, rules, indexes, and site:

   ```sh
   firebase deploy --only firestore:rules,firestore:indexes,functions,hosting
   ```

8. Add the deployed `paystackWebhook` HTTPS URL to the Paystack dashboard. Configure the current webhook signing secret and use test credentials until end-to-end payment verification is complete. `MNOTIFY_SENDER_ID` is requested as a deployment parameter and must be an approved sender ID (maximum 11 characters).
9. Create and verify an owner account, sign in, and create the restaurant workspace. Follow the Overview checklist to add menu items and any dine-in tables, publish the guest menu, and open the pickup link in Settings. Copy the pickup link only after a published, available item exists.
10. Run a staff/guest walkthrough with Paystack test mode and a test mNotify message before switching any provider to live mode.

Cloud Functions, scheduled escalation, Paystack, and mNotify need a correctly configured Firebase/Google Cloud billing project. No Firebase credentials, Paystack keys, mNotify key, or provider deployment are present in this workspace.

## Local development

The client is a static web app using the Firebase modular browser SDK. Serve `public/` with any local web server, and add the local origin to Firebase Authentication authorized domains. The callable backend requires Functions deployment or Firebase emulators; the UI will not create local fake data when those services are unavailable.

`firebase.json` targets Cloud Functions Node.js 22 and Functions in `europe-west4`. Confirm the selected Firebase project before any deployment.

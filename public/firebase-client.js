const SDK_VERSION = '13.4.0';
const SDK = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
let runtimePromise;

export function hasFirebaseConfig(config = window.RESTAURANT_FIREBASE_CONFIG) {
  return Boolean(config?.apiKey && config?.projectId && config?.appId && config?.authDomain);
}

export async function firebaseRuntime() {
  if (runtimePromise) return runtimePromise;
  runtimePromise = (async () => {
    const config = window.RESTAURANT_FIREBASE_CONFIG;
    if (!hasFirebaseConfig(config)) throw new Error('Firebase web configuration is incomplete.');
    const [appSdk, authSdk, firestoreSdk, functionsSdk] = await Promise.all([
      import(`${SDK}/firebase-app.js`),
      import(`${SDK}/firebase-auth.js`),
      import(`${SDK}/firebase-firestore.js`),
      import(`${SDK}/firebase-functions.js`),
    ]);
    const app = appSdk.initializeApp(config);
    const auth = authSdk.getAuth(app);
    const db = firestoreSdk.getFirestore(app);
    const functions = functionsSdk.getFunctions(app, config.functionsRegion || 'europe-west4');
    return { app, auth, db, functions, authSdk, firestoreSdk, functionsSdk };
  })();
  return runtimePromise;
}

export async function observeAuth(callback, onError) {
  const runtime = await firebaseRuntime();
  return runtime.authSdk.onAuthStateChanged(runtime.auth, callback, onError);
}

export async function signIn(email, password) {
  const runtime = await firebaseRuntime();
  return runtime.authSdk.signInWithEmailAndPassword(runtime.auth, email.trim(), password);
}

export async function sendPasswordReset(email) {
  const runtime = await firebaseRuntime();
  return runtime.authSdk.sendPasswordResetEmail(runtime.auth, email.trim());
}

export async function refreshVerification(user) {
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true);
  return true;
}

export async function createAccount(email, password) {
  const runtime = await firebaseRuntime();
  const result = await runtime.authSdk.createUserWithEmailAndPassword(runtime.auth, email.trim(), password);
  await runtime.authSdk.sendEmailVerification(result.user);
  return result;
}

export async function resendVerification(user) {
  const runtime = await firebaseRuntime();
  return runtime.authSdk.sendEmailVerification(user);
}

export async function signOut() {
  const runtime = await firebaseRuntime();
  return runtime.authSdk.signOut(runtime.auth);
}

export async function watchMemberships(userId, onData, onError) {
  const runtime = await firebaseRuntime();
  const path = runtime.firestoreSdk.collection(runtime.db, 'users', userId, 'memberships');
  return runtime.firestoreSdk.onSnapshot(path, snapshot => {
    onData(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
  }, onError);
}

export async function watchCollection(tenantId, branchId, collectionName, onData, onError) {
  const runtime = await firebaseRuntime();
  const ref = runtime.firestoreSdk.collection(runtime.db, 'tenants', tenantId, 'branches', branchId, collectionName);
  const q = runtime.firestoreSdk.query(ref, runtime.firestoreSdk.orderBy('createdAt', 'desc'), runtime.firestoreSdk.limit(100));
  return runtime.firestoreSdk.onSnapshot(q, snapshot => {
    onData(snapshot.docs.map(item => ({ id: item.id, ...item.data() })));
  }, onError);
}

export async function watchBranch(tenantId, branchId, onUpdate, onError) {
  const runtime = await firebaseRuntime();
  const branchRef = runtime.firestoreSdk.doc(runtime.db, 'tenants', tenantId, 'branches', branchId);
  const stopBranch = runtime.firestoreSdk.onSnapshot(branchRef, snap => onUpdate('branch', snap.exists() ? { id: snap.id, ...snap.data() } : null), onError);
  const names = ['tables', 'orders', 'kitchenTickets', 'serviceRequests', 'menuItems'];
  const stops = await Promise.all(names.map(name => watchCollection(tenantId, branchId, name, rows => onUpdate(name, rows), onError)));
  return () => { stopBranch(); stops.forEach(stop => stop()); };
}

export async function command(name, payload) {
  const runtime = await firebaseRuntime();
  const callable = runtime.functionsSdk.httpsCallable(runtime.functions, name);
  const response = await callable(payload);
  return response.data;
}

export async function currentUser() {
  const runtime = await firebaseRuntime();
  return runtime.auth.currentUser;
}

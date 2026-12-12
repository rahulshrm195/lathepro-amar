// Firestore access for the LathePro MCP server. Signs in as a dedicated bot login
// (created in LathePro → B2B Admin → AI Assistant Access), never as the owner.
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, connectAuthEmulator } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, updateDoc,
  query, orderBy, limit as qLimit, runTransaction,
} from 'firebase/firestore';
import { quoteNoNum, formatQuoteNo, todayIST, DEFAULT_TERMS } from './calc.js';

// Public web config of the amar-furniture-e4782 project (same as the app; not a secret).
const DEFAULT_CONFIG = {
  apiKey: 'AIzaSyARVv1P0ssuKzfpS1M59AB-rG3riIWh-2c',
  authDomain: 'amar-furniture-e4782.firebaseapp.com',
  projectId: 'amar-furniture-e4782',
  storageBucket: 'amar-furniture-e4782.firebasestorage.app',
  messagingSenderId: '1084205045390',
  appId: '1:1084205045390:web:e3c782b318e872629c5bdf',
};

const QUOTES = 'lathepro_quotes';
const CUSTOMERS = 'lathepro_customers';

export class AccessError extends Error {}

let _db = null, _auth = null, _ready = null;

/** Sign in once (lazily, on the first tool call). */
export function connect() {
  if (_ready) return _ready;
  _ready = (async () => {
    const email = process.env.LATHEPRO_EMAIL, password = process.env.LATHEPRO_PASSWORD;
    if (!email || !password) throw new AccessError('LATHEPRO_EMAIL and LATHEPRO_PASSWORD must be set (the bot login from LathePro → B2B Admin → AI Assistant Access).');
    const cfg = { ...DEFAULT_CONFIG, ...(process.env.LATHEPRO_PROJECT_ID ? { projectId: process.env.LATHEPRO_PROJECT_ID } : {}) };
    const app = initializeApp(cfg, 'lathepro-mcp');
    _auth = getAuth(app);
    _db = getFirestore(app);
    // Local testing only
    if (process.env.FIREBASE_AUTH_EMULATOR_HOST) connectAuthEmulator(_auth, 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST, { disableWarnings: true });
    if (process.env.FIRESTORE_EMULATOR_HOST) {
      const [h, p] = process.env.FIRESTORE_EMULATOR_HOST.split(':');
      connectFirestoreEmulator(_db, h, parseInt(p, 10));
    }
    try {
      await signInWithEmailAndPassword(_auth, email, password);
    } catch (e) {
      throw new AccessError(`Sign-in failed for ${email} (${e.code || e.message}). Check LATHEPRO_EMAIL / LATHEPRO_PASSWORD.`);
    }
  })();
  _ready.catch(() => { _ready = null; }); // allow a retry after fixing the env
  return _ready;
}

/** Turn Firestore permission errors into a message the agent can relay. */
async function guard(fn) {
  await connect();
  try {
    return await fn();
  } catch (e) {
    if (e && e.code === 'permission-denied') {
      throw new AccessError(`Firestore refused access for ${_auth.currentUser && _auth.currentUser.email}. In LathePro → B2B Admin → AI Assistant Access, make sure this login exists and is active, and that the latest firestore.rules are published.`);
    }
    throw e;
  }
}

export function getRates() {
  return guard(async () => {
    const snap = await getDoc(doc(_db, 'lathepro_settings', 'rates'));
    const d = snap.exists() ? snap.data() : {};
    return { wood: d.wood || {}, lathe: typeof d.lathe === 'number' ? d.lathe : undefined, updatedAt: d.updatedAt || null };
  });
}

async function allQuotes() {
  const snap = await getDocs(query(collection(_db, QUOTES), orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export function listQuotes({ search = '', limit = 10 } = {}) {
  return guard(async () => {
    const s = search.trim().toLowerCase();
    let list;
    if (!s) {
      const snap = await getDocs(query(collection(_db, QUOTES), orderBy('createdAt', 'desc'), qLimit(limit)));
      list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else {
      list = (await allQuotes()).filter((q) =>
        [q.quoteNo, q.customerName, q.phone].some((f) => String(f || '').toLowerCase().includes(s))).slice(0, limit);
    }
    return list;
  });
}

/** Find a quote by its number ("LP-012", "12") or Firestore id. */
export function getQuote(ref) {
  return guard(async () => {
    const r = String(ref || '').trim();
    if (!r) return null;
    if (/^[A-Za-z0-9]{15,}$/.test(r) && !/^LP/i.test(r)) {
      const snap = await getDoc(doc(_db, QUOTES, r));
      if (snap.exists()) return { id: snap.id, ...snap.data() };
    }
    const n = quoteNoNum(r);
    if (!n) return null;
    return (await allQuotes()).find((q) => quoteNoNum(q.quoteNo) === n) || null;
  });
}

/** Same allocation as the app: counter transaction, never below the highest existing number. */
async function allocateQuoteNo() {
  const maxExisting = (await allQuotes()).reduce((m, q) => Math.max(m, quoteNoNum(q.quoteNo)), 0);
  try {
    const ref = doc(_db, 'lathepro_meta', 'counters');
    const n = await runTransaction(_db, async (tx) => {
      const snap = await tx.get(ref);
      const next = Math.max(snap.exists() ? snap.data().quoteSeq || 0 : 0, maxExisting) + 1;
      tx.set(ref, { quoteSeq: next }, { merge: true });
      return next;
    });
    return formatQuoteNo(n);
  } catch (e) {
    if (e && e.code === 'permission-denied') throw e;
    return formatQuoteNo(maxExisting + 1);
  }
}

/** Save or refresh the customer record, keyed like the app (phone digits, else name slug). */
async function upsertCustomer(name, phone, address) {
  if (!name) return;
  const id = phone && phone.trim() ? phone.trim().replace(/[^0-9+]/g, '') : name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
  if (!id) return;
  await setDoc(doc(_db, CUSTOMERS, id), { name: name.trim(), phone: (phone || '').trim(), address: (address || '').trim(), updatedAt: new Date().toISOString() }, { merge: true });
}

/** fields: customerName, phone, address, date, deliveryDate, terms + calcQuote() output */
export function createQuote(fields) {
  return guard(async () => {
    const now = new Date().toISOString();
    const quoteNo = await allocateQuoteNo();
    const data = {
      quoteNo,
      customerName: fields.customerName.trim(),
      phone: (fields.phone || '').trim(),
      address: (fields.address || '').trim(),
      date: fields.date || todayIST(),
      deliveryDate: fields.deliveryDate || '',
      terms: fields.terms || DEFAULT_TERMS,
      discountType: fields.discountType, discountVal: fields.discountVal, discountAmount: fields.discountAmount,
      subtotalWood: fields.subtotalWood, subtotalLathe: fields.subtotalLathe, subtotal: fields.subtotal, grandTotal: fields.grandTotal,
      items: fields.items,
      createdBy: process.env.LATHEPRO_BOT_NAME || 'hermes',
      createdAt: now, updatedAt: now,
    };
    const ref = doc(collection(_db, QUOTES));
    await setDoc(ref, data);
    await upsertCustomer(data.customerName, data.phone, data.address).catch(() => {});
    return { id: ref.id, ...data };
  });
}

export function updateQuote(id, patch) {
  return guard(async () => {
    const data = { ...patch, updatedAt: new Date().toISOString() };
    await updateDoc(doc(_db, QUOTES, id), data);
    const snap = await getDoc(doc(_db, QUOTES, id));
    const q = { id: snap.id, ...snap.data() };
    if (patch.customerName || patch.phone !== undefined || patch.address !== undefined) await upsertCustomer(q.customerName, q.phone, q.address).catch(() => {});
    return q;
  });
}

export function findCustomers(text, limit = 10) {
  return guard(async () => {
    const s = String(text || '').trim().toLowerCase();
    const snap = await getDocs(collection(_db, CUSTOMERS));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .filter((c) => !s || [c.name, c.phone, c.address].some((f) => String(f || '').toLowerCase().includes(s)))
      .slice(0, limit);
  });
}

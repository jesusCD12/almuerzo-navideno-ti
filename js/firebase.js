/**
 * CONEXIÓN CON FIREBASE (Authentication + Firestore) — plan gratuito Spark.
 * SDK modular cargado desde la CDN oficial de Google (sin servidor propio).
 *
 * Se usan DOS instancias independientes de Firebase en el navegador:
 *  - "[DEFAULT]" para participantes (sesión anónima).
 *  - "admin" para el organizador (correo y contraseña).
 * Así, si el organizador también hace su pedido desde el mismo navegador,
 * su sesión de participante no se pierde al entrar al panel.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword, signOut, connectAuthEmulator,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot,
  collection, query, orderBy, serverTimestamp, Timestamp, connectFirestoreEmulator,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

export { Timestamp };

/**
 * MODO EMULADOR (solo para pruebas locales): se activa únicamente al abrir
 * http://localhost:8080/?emulador con `firebase emulators:start` corriendo.
 * En GitHub Pages nunca se activa.
 */
export const USING_EMULATOR = ['localhost', '127.0.0.1'].includes(location.hostname)
  && new URLSearchParams(location.search).has('emulador');

const config = USING_EMULATOR
  ? { apiKey: 'demo-key', authDomain: 'demo-almuerzo.firebaseapp.com', projectId: 'demo-almuerzo', appId: 'demo-app' }
  : firebaseConfig;

export function isFirebaseConfigured() {
  const c = config || {};
  return ['apiKey', 'authDomain', 'projectId', 'appId'].every(
    (k) => typeof c[k] === 'string' && c[k].length > 0 && !c[k].includes('REEMPLAZAR')
  );
}

function services(appName) {
  const app = appName ? initializeApp(config, appName) : initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (USING_EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8085);
  }
  return { auth, db };
}

const settingsRef = (db) => doc(db, 'config', 'settings');
const catalogRef = (db) => doc(db, 'config', 'catalog');
const orderRef = (db, uid) => doc(db, 'orders', uid);

function watchDoc(ref, onData, onError) {
  return onSnapshot(ref, (snap) => onData(snap.exists() ? snap.data() : null), onError);
}

/* ===================== API PARTICIPANTE ===================== */

export function connectParticipant() {
  const { auth, db } = services();

  /** Devuelve el usuario anónimo actual o crea uno (persistente en el navegador). */
  function ensureUser() {
    return new Promise((resolve, reject) => {
      const stop = onAuthStateChanged(auth, async (user) => {
        stop();
        try { resolve(user || (await signInAnonymously(auth)).user); } catch (e) { reject(e); }
      }, reject);
    });
  }

  return {
    ensureUser,
    watchSettings: (cb, err) => watchDoc(settingsRef(db), cb, err),
    watchCatalog: (cb, err) => watchDoc(catalogRef(db), cb, err),
    watchMyOrder: (uid, cb, err) => watchDoc(orderRef(db, uid), cb, err),
    /** Crea el pedido. El ID del documento es el UID: un pedido por persona. */
    createOrder: (uid, payload) => setDoc(orderRef(db, uid), {
      ...payload, uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }),
    /** Reemplaza items/notas/total/nombre del pedido existente. */
    updateOrder: (uid, payload) => updateDoc(orderRef(db, uid), {
      name: payload.name, items: payload.items, notes: payload.notes,
      totalCents: payload.totalCents, updatedAt: serverTimestamp(),
    }),
    deleteOrder: (uid) => deleteDoc(orderRef(db, uid)),
  };
}

/* ===================== API ADMINISTRADOR ===================== */

export function connectAdmin() {
  const { auth, db } = services('admin');
  return {
    onAuth: (cb) => onAuthStateChanged(auth, cb),
    signIn: (email, password) => signInWithEmailAndPassword(auth, email, password),
    signOut: () => signOut(auth),
    /** El rol se verifica en Firestore (colección admins), no en el navegador. */
    isAdmin: async (uid) => (await getDoc(doc(db, 'admins', uid))).exists(),
    watchSettings: (cb, err) => watchDoc(settingsRef(db), cb, err),
    watchCatalog: (cb, err) => watchDoc(catalogRef(db), cb, err),
    watchOrders: (cb, err) => onSnapshot(
      query(collection(db, 'orders'), orderBy('updatedAt', 'desc')),
      (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      err
    ),
    saveSettings: (s) => setDoc(settingsRef(db), {
      isOpen: !!s.isOpen,
      deadline: s.deadline || null,
      eventDate: s.eventDate || '',
      eventTime: s.eventTime || '',
      place: s.place || '',
      restaurant: s.restaurant || 'GALLO',
      expectedParticipants: Number.isInteger(s.expectedParticipants) ? s.expectedParticipants : 0,
      updatedAt: serverTimestamp(),
    }),
    publishCatalog: (prices) => setDoc(catalogRef(db), { prices, updatedAt: serverTimestamp() }),
    deleteOrder: (uid) => deleteDoc(orderRef(db, uid)),
  };
}

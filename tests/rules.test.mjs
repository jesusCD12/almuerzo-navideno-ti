// Pruebas de las REGLAS DE SEGURIDAD contra el emulador oficial de Firestore.
// Ejecutar: npm run test:rules   (requiere Java 21+; no usa tu proyecto real)
import { test, before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { defaultPrices } from '../js/catalog.js';

const PRICES = defaultPrices();
let env;

const order = (uid, over = {}) => ({
  uid,
  name: 'Ana Torres',
  items: { mostrito_pierna: 2, inca_kola_normal: 1 },
  notes: 'Sin ensalada',
  totalCents: 2 * 3290 + 790,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});

const settings = (over = {}) => ({
  isOpen: true, deadline: null, eventDate: '2026-12-23', eventTime: '13:00', place: 'Sede',
  restaurant: 'GALLO', expectedParticipants: 10, updatedAt: serverTimestamp(), ...over,
});

const db = (uid) => (uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());

async function seed({ open = true, deadline = null, prices = PRICES } = {}) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'admins/admin1'), { role: 'organizer' });
    await setDoc(doc(f, 'config/settings'), { ...settings({ isOpen: open, deadline }), updatedAt: Timestamp.now() });
    await setDoc(doc(f, 'config/catalog'), { prices, updatedAt: Timestamp.now() });
  });
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-almuerzo',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 },
  });
});
beforeEach(async () => { await env.clearFirestore(); await seed(); });
after(async () => { await env?.cleanup(); });

/* ------------------------- Participantes ------------------------- */

test('participante crea su propio pedido válido', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
});

test('sin sesión no se puede crear ni leer', async () => {
  await assertFails(setDoc(doc(db(null), 'orders/alice'), order('alice')));
  await assertFails(getDoc(doc(db(null), 'orders/alice')));
});

test('no puede crear pedido a nombre de otro UID', async () => {
  await assertFails(setDoc(doc(db('mallory'), 'orders/alice'), order('alice')));
  await assertFails(setDoc(doc(db('mallory'), 'orders/mallory'), order('alice')));
});

test('no puede leer, listar, modificar ni eliminar pedidos ajenos', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
  const m = db('mallory');
  await assertFails(getDoc(doc(m, 'orders/alice')));
  await assertFails(getDocs(collection(m, 'orders')));
  await assertFails(updateDoc(doc(m, 'orders/alice'), { notes: 'hack', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(m, 'orders/alice')));
});

test('puede leer, editar y anular su propio pedido mientras está abierto', async () => {
  const a = db('alice');
  await assertSucceeds(setDoc(doc(a, 'orders/alice'), order('alice')));
  await assertSucceeds(getDoc(doc(a, 'orders/alice')));
  await assertSucceeds(updateDoc(doc(a, 'orders/alice'), {
    name: 'Ana Torres', items: { lomo_saltado: 1 }, notes: '', totalCents: 3990, updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(deleteDoc(doc(a, 'orders/alice')));
});

test('precio/total manipulado es rechazado', async () => {
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { totalCents: 100 })));
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { totalCents: 2 * 3290 + 790 + 1 })));
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { totalCents: 7370.5 })));
});

test('no se pueden agregar campos extra (p. ej. un precio propio)', async () => {
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { unitPrice: 1 })));
});

test('pedido vacío, cantidades inválidas y productos inexistentes son rechazados', async () => {
  const a = db('alice');
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: {}, totalCents: 0 })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: { lomo_saltado: -1 }, totalCents: -3990 })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: { lomo_saltado: 0 }, totalCents: 0 })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: { lomo_saltado: 21 }, totalCents: 21 * 3990 })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: { lomo_saltado: 1.5 }, totalCents: 5985 })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { items: { caviar: 1 }, totalCents: 0 })));
});

test('CAUSA DEL PROBLEMA: con la carta antigua (sin Zero) las reglas rechazan Zero', async () => {
  const { inca_kola_zero, coca_cola_zero, ...cartaAntigua } = PRICES;   // 19 productos, como estaba en Firestore
  await seed({ prices: cartaAntigua });
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { items: { inca_kola_zero: 1 }, totalCents: 790 })));
});

test('pruebas solicitadas: pedidos con Zero aceptados con el total correcto', async () => {
  const casos = [
    [{ mostrito_broaster: 1, inca_kola_zero: 1 }, 4380],
    [{ pollo_broaster: 1, coca_cola_zero: 1 }, 3780],
    [{ inca_kola_normal: 1, inca_kola_zero: 1, coca_cola_normal: 1, coca_cola_zero: 1 }, 3160],
  ];
  for (const [i, [items, total]] of casos.entries()) {
    const uid = 'zero' + i;
    await assertSucceeds(setDoc(doc(db(uid), 'orders/' + uid), order(uid, { items, totalCents: total })));
    // un céntimo de diferencia: rechazado
    await assertFails(setDoc(doc(db('x' + uid), 'orders/x' + uid), order('x' + uid, { items, totalCents: total - 1 })));
  }
  // Zero con precio 0 o distinto también se rechaza
  await assertFails(setDoc(doc(db('z9'), 'orders/z9'), order('z9', { items: { coca_cola_zero: 1 }, totalCents: 0 })));
});

test('nombre y observaciones con límites', async () => {
  const a = db('alice');
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { name: 'A' })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { name: 'x'.repeat(61) })));
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { notes: 'x'.repeat(301) })));
});

test('fechas: createdAt/updatedAt las pone el servidor y createdAt no se altera', async () => {
  const a = db('alice');
  await assertFails(setDoc(doc(a, 'orders/alice'), order('alice', { createdAt: Timestamp.fromDate(new Date('2020-01-01')) })));
  await assertSucceeds(setDoc(doc(a, 'orders/alice'), order('alice')));
  await assertFails(updateDoc(doc(a, 'orders/alice'), { createdAt: Timestamp.now(), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(a, 'orders/alice'), { uid: 'otro', updatedAt: serverTimestamp() }));
});

test('recepción cerrada: no crear, no editar, no anular', async () => {
  const a = db('alice');
  await assertSucceeds(setDoc(doc(a, 'orders/alice'), order('alice')));
  await seed({ open: false });
  await assertFails(setDoc(doc(a, 'orders/bob'), order('bob')));
  await assertFails(setDoc(doc(db('bob'), 'orders/bob'), order('bob')));
  await assertFails(updateDoc(doc(a, 'orders/alice'), { notes: 'cambio', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(a, 'orders/alice')));
  await assertSucceeds(getDoc(doc(a, 'orders/alice')));   // pero sí puede consultarlo
});

test('fecha límite vencida (hora del servidor) bloquea aunque isOpen=true', async () => {
  await seed({ open: true, deadline: Timestamp.fromDate(new Date(Date.now() - 60_000)) });
  await assertFails(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
  await seed({ open: true, deadline: Timestamp.fromDate(new Date(Date.now() + 3_600_000)) });
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
});

test('participante no puede tocar configuración, catálogo ni admins', async () => {
  const m = db('mallory');
  await assertSucceeds(getDoc(doc(m, 'config/catalog')));   // la carta es pública
  await assertFails(setDoc(doc(m, 'config/catalog'), { prices: { lomo_saltado: 1 }, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(m, 'config/settings'), settings({ isOpen: true })));
  await assertFails(setDoc(doc(m, 'admins/mallory'), { role: 'organizer' }));
  await assertFails(getDoc(doc(m, 'admins/admin1')));
  await assertFails(setDoc(doc(m, 'otra/cosa'), { x: 1 }));
});

/* ------------------------- Organizador ------------------------- */

test('admin lista todos los pedidos y puede eliminar', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
  const ad = db('admin1');
  await assertSucceeds(getDocs(collection(ad, 'orders')));
  await assertSucceeds(getDoc(doc(ad, 'orders/alice')));
  await assertSucceeds(getDoc(doc(ad, 'admins/admin1')));
  await assertSucceeds(deleteDoc(doc(ad, 'orders/alice')));
});

test('admin no puede falsificar pedidos de participantes', async () => {
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice')));
  await assertFails(updateDoc(doc(db('admin1'), 'orders/alice'), { notes: 'x', updatedAt: serverTimestamp() }));
});

test('admin cierra/reabre y configura fecha límite y catálogo', async () => {
  const ad = db('admin1');
  await assertSucceeds(setDoc(doc(ad, 'config/settings'), settings({ isOpen: false })));
  await assertSucceeds(setDoc(doc(ad, 'config/settings'), settings({ isOpen: true, deadline: Timestamp.fromDate(new Date(Date.now() + 86_400_000)) })));
  await assertFails(setDoc(doc(ad, 'config/settings'), settings({ isOpen: 'si' })));
  await assertFails(setDoc(doc(ad, 'config/settings'), { ...settings(), extra: 1 }));
  await assertSucceeds(setDoc(doc(ad, 'config/catalog'), { prices: PRICES, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(ad, 'config/catalog'), { prices: { caviar: 100 }, updatedAt: serverTimestamp() }));
});

test('pedido con todos los productos a la vez (suma completa en reglas)', async () => {
  const items = Object.fromEntries(Object.keys(PRICES).map((k) => [k, 3]));
  assert.equal(Object.keys(items).length, 21);
  const total = Object.keys(items).reduce((a, k) => a + PRICES[k] * 3, 0);
  await assertSucceeds(setDoc(doc(db('alice'), 'orders/alice'), order('alice', { items, totalCents: total })));
});

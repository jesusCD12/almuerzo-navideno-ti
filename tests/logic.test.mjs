// Pruebas de la lógica pura (sin Firebase). Ejecutar: npm run test:logic
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRODUCTS, PRODUCT_IDS, defaultPrices, productLabel } from '../js/catalog.js';
import { formatPEN, parsePENToCents, centsToInput } from '../js/money.js';
import { validateName, validateItems, computeTotalCents, sanitizeNotes, nameKey } from '../js/validation.js';
import { Cart, buildOrderPayload, OrderValidationError } from '../js/orders.js';
import { aggregate, restaurantSummaryText, ordersCSV, csvCell, duplicateNameKeys, orderDetail } from '../js/summary.js';

const prices = defaultPrices();

test('catálogo: precios exactos de la carta (en céntimos)', () => {
  const expected = {
    pollo_entero: 8990, pollo_medio: 4990, cuarto_pecho: 2890, cuarto_pierna: 2590,
    chaufa_pecho: 2990, chaufa_pierna: 2690, pollo_broaster: 2990,
    mostrito_pecho: 3490, mostrito_pierna: 3290, mostrito_broaster: 3590,
    lomo_saltado: 3990, filete_pechuga: 3390, filete_pierna: 3290,
    vaso_personal: 690, jarra_litro: 1790,
    inca_kola_normal: 790, inca_kola_zero: 790, coca_cola_normal: 790, coca_cola_zero: 790,
    torta_chocolate: 1100, tres_leches: 1100,
  };
  assert.deepEqual(prices, expected);
  assert.equal(PRODUCTS.length, 21);
  // Todos los productos tienen precio oficial publicado (incluidas las Zero)
  assert.equal(Object.keys(prices).length, 21);
  assert.equal(productLabel('coca_cola_zero'), 'Coca-Cola personal Zero');
});

test('catálogo y firestore.rules usan exactamente los mismos IDs', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
  const listBlock = rules.match(/function allProductIds\(\) \{([\s\S]*?)\}/)[1];
  const listed = [...listBlock.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...listed].sort(), [...PRODUCT_IDS].sort());
  const totalBlock = rules.match(/function orderTotal\(items, p\) \{([\s\S]*?)\}/)[1];
  const summed = [...totalBlock.matchAll(/line\(items, p, '([a-z_]+)'\)/g)].map((m) => m[1]);
  assert.deepEqual([...summed].sort(), [...PRODUCT_IDS].sort());
});

test('dinero: formato PEN y parseo sin errores de coma flotante', () => {
  assert.equal(formatPEN(8990), 'S/ 89.90');
  assert.equal(formatPEN(5), 'S/ 0.05');
  assert.equal(formatPEN(123450), 'S/ 1,234.50');
  assert.equal(parsePENToCents('7.90'), 790);
  assert.equal(parsePENToCents('7,9'), 790);
  assert.equal(parsePENToCents('11'), 1100);
  assert.equal(parsePENToCents('-1'), null);
  assert.equal(parsePENToCents('abc'), null);
  assert.equal(parsePENToCents('1.999'), null);
  assert.equal(centsToInput(790), '7.90');
  // 3 × 0.10 en flotante = 0.30000000000000004; en céntimos es exacto
  assert.equal(computeTotalCents({ a: 3 }, { a: 10 }), 30);
});

test('validación de nombre', () => {
  assert.equal(validateName('  ana   torres ').value, 'ana torres');
  assert.equal(validateName('José Ñique').ok, true);
  assert.equal(validateName("María O'Connor-Pérez").ok, true);
  assert.equal(validateName('Ana').ok, false);           // falta apellido
  assert.equal(validateName('<script>x</script> y').ok, false);
  assert.equal(validateName('').ok, false);
  assert.equal(validateName('a'.repeat(61) + ' b').ok, false);
  assert.equal(nameKey('José  PÉREZ'), 'jose perez');
});

test('validación de productos y cantidades', () => {
  assert.deepEqual(validateItems({ lomo_saltado: 2 }, prices), []);
  assert.ok(validateItems({}, prices).length);                       // vacío
  assert.ok(validateItems({ lomo_saltado: -1 }, prices).length);     // negativo
  assert.ok(validateItems({ lomo_saltado: 0 }, prices).length);      // cero
  assert.ok(validateItems({ lomo_saltado: 1.5 }, prices).length);    // decimal
  assert.ok(validateItems({ lomo_saltado: 21 }, prices).length);     // excede máximo
  assert.ok(validateItems({ caviar: 1 }, prices).length);            // inexistente
  assert.deepEqual(validateItems({ inca_kola_zero: 1, coca_cola_zero: 1 }, prices), []); // Zero disponibles
  const { inca_kola_zero, ...sinZero } = prices;                     // producto retirado por el organizador
  assert.ok(validateItems({ inca_kola_zero: 1 }, sinZero).length);
});

test('carrito: agregar, modificar, eliminar y total', () => {
  const c = new Cart();
  c.inc('lomo_saltado'); c.inc('lomo_saltado'); c.inc('inca_kola_normal');
  assert.equal(c.count, 3);
  assert.equal(c.total(prices), 2 * 3990 + 790);
  c.dec('inca_kola_normal');
  assert.equal(c.qty('inca_kola_normal'), 0);
  assert.equal(c.set('lomo_saltado', 99), 20);    // tope
  c.set('lomo_saltado', -5);
  assert.ok(c.isEmpty);
  const p = new Cart({ lomo_saltado: 1, caviar: 2 });
  assert.deepEqual(p.prune(prices), ['caviar']);
});

test('armado del pedido: total con precios oficiales y rechazo de inválidos', () => {
  const payload = buildOrderPayload({ name: 'Ana Torres', items: { mostrito_pierna: 1, inca_kola_normal: 2 }, notes: ' sin ají ', prices });
  assert.deepEqual(payload, { name: 'Ana Torres', items: { mostrito_pierna: 1, inca_kola_normal: 2 }, notes: 'sin ají', totalCents: 3290 + 1580 });
  assert.throws(() => buildOrderPayload({ name: 'Ana Torres', items: {}, notes: '', prices }), OrderValidationError);
  assert.throws(() => buildOrderPayload({ name: 'X', items: { lomo_saltado: 1 }, notes: '', prices }), OrderValidationError);
  assert.equal(sanitizeNotes('a\u0000b' + 'x'.repeat(400)).length, 300);
});

const orders = [
  { id: 'u1', name: 'Ana Torres', items: { mostrito_pierna: 2, inca_kola_normal: 1 }, notes: 'Sin ensalada', totalCents: 2 * 3290 + 790 },
  { id: 'u2', name: 'Luis Rojas', items: { lomo_saltado: 1, torta_chocolate: 1, coca_cola_normal: 1 }, notes: '', totalCents: 3990 + 1100 + 790 },
  { id: 'u3', name: 'ana torres', items: { mostrito_pierna: 1 }, notes: '=HYPERLINK("x")', totalCents: 3290 },
];

test('consolidado y KPIs', () => {
  const a = aggregate(orders, prices);
  assert.equal(a.platos, 4);
  assert.equal(a.bebidas, 2);
  assert.equal(a.postres, 1);
  assert.equal(a.totalCents, 2 * 3290 + 790 + 3990 + 1100 + 790 + 3290);
  assert.equal(a.products.find((p) => p.id === 'mostrito_pierna').qty, 3);
  assert.deepEqual([...duplicateNameKeys(orders)], ['ana torres']);
  // total guardado distinto al vigente => advertencia
  assert.equal(orderDetail({ items: { lomo_saltado: 1 }, totalCents: 1 }, prices).priceMismatch, true);
});

test('resumen para restaurante', () => {
  const txt = restaurantSummaryText(orders, prices, { restaurant: 'GALLO', eventDate: '2026-12-23', eventTime: '13:00', place: 'Sede central' });
  assert.match(txt, /^PEDIDO GRUPAL - EQUIPO TI/);
  assert.match(txt, /3 x Mostrito brasa pierna/);
  assert.match(txt, /1 x Lomo saltado premium/);
  assert.match(txt, /TOTAL GENERAL: S\/ 165\.40/);
  assert.match(txt, /Ana Torres \(2 x Mostrito brasa pierna, 1 x Inca Kola personal Normal\): Sin ensalada/);
});

test('CSV: escapado y protección contra fórmulas', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('di "hola"'), '"di ""hola"""');
  assert.equal(csvCell('=1+1'), "'=1+1");
  const csv = ordersCSV(orders, prices);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.equal(csv.split('\r\n').length, 1 + 2 + 3 + 1);
});

test('pruebas solicitadas: totales con gaseosas Zero', () => {
  const casos = [
    [{ mostrito_broaster: 1, inca_kola_zero: 1 }, 4380, 'S/ 43.80'],
    [{ pollo_broaster: 1, coca_cola_zero: 1 }, 3780, 'S/ 37.80'],
    [{ inca_kola_normal: 1, inca_kola_zero: 1, coca_cola_normal: 1, coca_cola_zero: 1 }, 3160, 'S/ 31.60'],
  ];
  for (const [items, cents, texto] of casos) {
    const cart = new Cart(items);
    assert.equal(cart.total(prices), cents);
    assert.equal(formatPEN(cart.total(prices)), texto);
    const payload = buildOrderPayload({ name: 'Prueba Zero', items, notes: '', prices });
    assert.equal(payload.totalCents, cents);
  }
  const txt = restaurantSummaryText([{ id: 'z', name: 'Prueba Zero', items: { inca_kola_zero: 2, coca_cola_zero: 1 }, notes: '' }], prices);
  assert.match(txt, /2 x Inca Kola personal Zero/);
  assert.match(txt, /1 x Coca-Cola personal Zero/);
  assert.match(txt, /TOTAL GENERAL: S\/ 23\.70/);
});

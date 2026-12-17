/**
 * CATÁLOGO DE PRODUCTOS — Pollería GALLO
 * ---------------------------------------------------------------
 * Este archivo define SOLO la estructura de la carta (nombres,
 * categorías, tipo) y los precios de referencia que el organizador
 * publica la primera vez.
 *
 * La FUENTE DE VERDAD de los precios es el documento protegido
 * Firestore `config/catalog` (solo el administrador puede escribirlo).
 * Los participantes ven y pagan los precios de ese documento, y las
 * reglas de Firestore recalculan el total con esos precios.
 *
 * IMPORTANTE: los IDs de producto deben coincidir con los listados en
 * `firestore.rules` (función orderTotal y lista allProductIds).
 * La prueba automática tests/logic.test.mjs verifica esa coincidencia.
 *
 * Precios en CÉNTIMOS (PEN). Las versiones Zero cuestan lo mismo que las
 * normales (S/ 7.90), confirmado por el organizador. Si en el futuro un
 * producto no tuviera precio, usar `price: null` y no se publicará.
 */

export const CATEGORIES = [
  {
    id: 'pollo', name: 'Pollo a la brasa', icon: '🍗', kind: 'plato',
    products: [
      { id: 'pollo_entero', name: '1 pollo a la brasa', price: 8990 },
      { id: 'pollo_medio', name: '1/2 pollo a la brasa', price: 4990 },
      { id: 'cuarto_pecho', name: '1/4 pollo pecho', price: 2890 },
      { id: 'cuarto_pierna', name: '1/4 pollo pierna', price: 2590 },
    ],
  },
  {
    id: 'chaufa', name: 'Chaufa brasa', icon: '🍚', kind: 'plato',
    products: [
      { id: 'chaufa_pecho', name: '1/4 pollo pecho + chaufa', price: 2990 },
      { id: 'chaufa_pierna', name: '1/4 pollo pierna + chaufa', price: 2690 },
    ],
  },
  {
    id: 'broaster', name: 'Broaster', icon: '🍖', kind: 'plato',
    products: [
      { id: 'pollo_broaster', name: 'Pollo broaster', price: 2990 },
    ],
  },
  {
    id: 'mostritos', name: 'Mostritos', icon: '🥘', kind: 'plato',
    products: [
      { id: 'mostrito_pecho', name: 'Mostrito brasa pecho', price: 3490 },
      { id: 'mostrito_pierna', name: 'Mostrito brasa pierna', price: 3290 },
      { id: 'mostrito_broaster', name: 'Mostrito broaster', price: 3590 },
    ],
  },
  {
    id: 'wok', name: 'Del wok y parrilla', icon: '🔥', kind: 'plato',
    products: [
      { id: 'lomo_saltado', name: 'Lomo saltado premium', price: 3990 },
      { id: 'filete_pechuga', name: 'Filete de pechuga', price: 3390 },
      { id: 'filete_pierna', name: 'Filete de pierna', price: 3290 },
    ],
  },
  {
    id: 'bebidas', name: 'Bebidas', icon: '🥤', kind: 'bebida',
    products: [
      { id: 'vaso_personal', name: 'Vaso personal', price: 690 },
      { id: 'jarra_litro', name: 'Jarra de litro', price: 1790 },
    ],
  },
  {
    id: 'gaseosas', name: 'Gaseosas', icon: '🫧', kind: 'bebida',
    products: [
      { id: 'inca_kola_normal', name: 'Inca Kola personal', group: 'inca_kola', variant: 'Normal', price: 790 },
      { id: 'inca_kola_zero', name: 'Inca Kola personal', group: 'inca_kola', variant: 'Zero', price: 790 },
      { id: 'coca_cola_normal', name: 'Coca-Cola personal', group: 'coca_cola', variant: 'Normal', price: 790 },
      { id: 'coca_cola_zero', name: 'Coca-Cola personal', group: 'coca_cola', variant: 'Zero', price: 790 },
    ],
  },
  {
    id: 'postres', name: 'Postres', icon: '🍰', kind: 'postre',
    products: [
      { id: 'torta_chocolate', name: 'Torta de chocolate', price: 1100 },
      { id: 'tres_leches', name: 'Tres leches', price: 1100 },
    ],
  },
];

/** Lista plana de productos con su categoría y tipo. */
export const PRODUCTS = CATEGORIES.flatMap((c) =>
  c.products.map((p) => ({ ...p, categoryId: c.id, categoryName: c.name, kind: c.kind }))
);

export const PRODUCT_IDS = PRODUCTS.map((p) => p.id);

export const PRODUCT_BY_ID = Object.fromEntries(PRODUCTS.map((p) => [p.id, p]));

/** Nombre completo para mostrar (incluye variante Normal/Zero). */
export function productLabel(id) {
  const p = PRODUCT_BY_ID[id];
  if (!p) return `Producto desconocido (${id})`;
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

/** 'plato' | 'bebida' | 'postre' | null */
export function productKind(id) {
  return PRODUCT_BY_ID[id]?.kind ?? null;
}

/** Precios de referencia (no nulos) para la primera publicación. */
export function defaultPrices() {
  const out = {};
  for (const p of PRODUCTS) if (Number.isInteger(p.price) && p.price > 0) out[p.id] = p.price;
  return out;
}

/**
 * LÓGICA DE PEDIDOS (carrito y armado del pedido)
 * Módulo puro: no depende de Firebase ni del DOM.
 */
import { MAX_QTY, validateName, validateItems, sanitizeNotes, computeTotalCents } from './validation.js';

export class Cart {
  constructor(items = {}) {
    this.items = {};
    for (const [id, q] of Object.entries(items || {})) this.set(id, q);
  }
  qty(id) { return this.items[id] || 0; }
  set(id, qty) {
    const q = Math.max(0, Math.min(MAX_QTY, Math.trunc(Number(qty) || 0)));
    if (q === 0) delete this.items[id];
    else this.items[id] = q;
    return q;
  }
  inc(id) { return this.set(id, this.qty(id) + 1); }
  dec(id) { return this.set(id, this.qty(id) - 1); }
  remove(id) { delete this.items[id]; }
  clear() { this.items = {}; }
  /** Quita productos que ya no están en la carta oficial. Devuelve los quitados. */
  prune(prices) {
    const removed = [];
    for (const id of Object.keys(this.items)) {
      if (!prices || !Object.prototype.hasOwnProperty.call(prices, id)) { removed.push(id); delete this.items[id]; }
    }
    return removed;
  }
  get count() { return Object.values(this.items).reduce((a, b) => a + b, 0); }
  get isEmpty() { return Object.keys(this.items).length === 0; }
  total(prices) { return computeTotalCents(this.items, prices); }
  toJSON() { return { ...this.items }; }
}

export class OrderValidationError extends Error {
  constructor(errors) {
    super(errors.join(' '));
    this.errors = errors;
  }
}

/**
 * Construye el documento que se envía a Firestore.
 * El total se calcula con los precios oficiales; aun así, las reglas de
 * Firestore lo vuelven a calcular y rechazan cualquier diferencia.
 */
export function buildOrderPayload({ name, items, notes, prices }) {
  const errors = [];
  const n = validateName(name);
  if (!n.ok) errors.push(n.error);
  errors.push(...validateItems(items, prices));
  if (errors.length) throw new OrderValidationError(errors);
  const cleanItems = {};
  for (const [id, q] of Object.entries(items)) cleanItems[id] = q;
  return {
    name: n.value,
    items: cleanItems,
    notes: sanitizeNotes(notes),
    totalCents: computeTotalCents(cleanItems, prices),
  };
}

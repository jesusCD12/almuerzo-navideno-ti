/**
 * CONSOLIDADOS, RESUMEN PARA EL RESTAURANTE Y EXPORTACIÓN CSV
 * Módulo puro (sin Firebase ni DOM), usado por el panel administrativo.
 * Los importes se recalculan siempre con los precios OFICIALES vigentes.
 */
import { PRODUCTS, productLabel, productKind } from './catalog.js';
import { formatPEN, centsToInput } from './money.js';
import { nameKey } from './validation.js';

const ORDER = Object.fromEntries(PRODUCTS.map((p, i) => [p.id, i]));
const byCatalogOrder = (a, b) => (ORDER[a] ?? 999) - (ORDER[b] ?? 999);

/** Detalle de un pedido con importes oficiales. */
export function orderDetail(order, prices) {
  const lines = Object.keys(order.items || {}).sort(byCatalogOrder).map((id) => {
    const qty = order.items[id];
    const known = Number.isInteger(prices?.[id]);
    const unit = known ? prices[id] : 0;
    return { id, label: productLabel(id), kind: productKind(id), qty, unit, subtotal: unit * qty, known };
  });
  const totalCents = lines.reduce((a, l) => a + l.subtotal, 0);
  const units = lines.reduce((a, l) => a + l.qty, 0);
  const priceMismatch = Number.isInteger(order.totalCents) && order.totalCents !== totalCents;
  return { lines, totalCents, units, priceMismatch, hasUnknown: lines.some((l) => !l.known) };
}

/** Consolidado general. */
export function aggregate(orders, prices) {
  const byProduct = {};
  let totalCents = 0, platos = 0, bebidas = 0, postres = 0;
  for (const o of orders) {
    const d = orderDetail(o, prices);
    totalCents += d.totalCents;
    for (const l of d.lines) {
      const row = (byProduct[l.id] ||= { id: l.id, label: l.label, kind: l.kind, qty: 0, unit: l.unit, subtotal: 0 });
      row.qty += l.qty;
      row.subtotal += l.subtotal;
      if (l.kind === 'plato') platos += l.qty;
      else if (l.kind === 'bebida') bebidas += l.qty;
      else if (l.kind === 'postre') postres += l.qty;
    }
  }
  const products = Object.values(byProduct).sort((a, b) => byCatalogOrder(a.id, b.id));
  return { products, totalCents, platos, bebidas, postres, orders: orders.length };
}

/** Claves de nombres repetidos (posibles pedidos duplicados). */
export function duplicateNameKeys(orders) {
  const seen = {};
  for (const o of orders) { const k = nameKey(o.name); seen[k] = (seen[k] || 0) + 1; }
  return new Set(Object.keys(seen).filter((k) => seen[k] > 1));
}

/** Texto del pedido grupal para enviar manualmente al restaurante. */
export function restaurantSummaryText(orders, prices, settings = {}) {
  const agg = aggregate(orders, prices);
  const out = [];
  out.push('PEDIDO GRUPAL - EQUIPO TI');
  out.push(`Restaurante: ${settings.restaurant || 'GALLO'}`);
  const when = [settings.eventDate && formatEventDate(settings.eventDate), settings.eventTime].filter(Boolean).join(' - ');
  if (when) out.push(`Fecha: ${when}`);
  if (settings.place) out.push(`Lugar: ${settings.place}`);
  out.push(`Participantes con pedido: ${agg.orders}`);
  out.push('');
  for (const p of agg.products) out.push(`${p.qty} x ${p.label}`);
  out.push('');
  out.push(`TOTAL GENERAL: ${formatPEN(agg.totalCents)}`);

  const withNotes = orders.filter((o) => (o.notes || '').trim());
  if (withNotes.length) {
    out.push('');
    out.push('OBSERVACIONES INDIVIDUALES');
    for (const o of sortByName(withNotes)) {
      const items = orderDetail(o, prices).lines.map((l) => `${l.qty} x ${l.label}`).join(', ');
      out.push(`- ${o.name} (${items}): ${o.notes.replace(/\s*\n\s*/g, ' / ')}`);
    }
  }
  out.push('');
  out.push('DETALLE POR PARTICIPANTE');
  for (const o of sortByName(orders)) {
    const d = orderDetail(o, prices);
    out.push(`- ${o.name}: ${d.lines.map((l) => `${l.qty} x ${l.label}`).join(', ')} = ${formatPEN(d.totalCents)}`);
  }
  return out.join('\n');
}

export function sortByName(orders) {
  return [...orders].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' }));
}

export function formatEventDate(iso) {
  // iso = "YYYY-MM-DD" (sin zona horaria -> se interpreta como fecha local)
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return iso || '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const s = d.toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/* ---------------------------- CSV ---------------------------- */

/** Escapa una celda CSV y neutraliza inyección de fórmulas (=,+,-,@). */
export function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCSV(rows) {
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function fmtDate(ts) {
  const d = toDate(ts);
  if (!d) return '';
  return d.toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short' });
}

export function toDate(ts) {
  if (!ts) return null;
  if (ts instanceof Date) return ts;
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

/** Una fila por producto de cada participante. */
export function ordersCSV(orders, prices) {
  const rows = [['Participante', 'Producto', 'Cantidad', 'Precio unitario (S/)', 'Subtotal (S/)', 'Total participante (S/)', 'Observaciones', 'Fecha de confirmación', 'Última modificación']];
  for (const o of sortByName(orders)) {
    const d = orderDetail(o, prices);
    for (const l of d.lines) {
      rows.push([o.name, l.label, l.qty, centsToInput(l.unit), centsToInput(l.subtotal), centsToInput(d.totalCents), o.notes || '', fmtDate(o.createdAt), fmtDate(o.updatedAt)]);
    }
  }
  return toCSV(rows);
}

/** Consolidado por producto (para el restaurante). */
export function summaryCSV(orders, prices) {
  const agg = aggregate(orders, prices);
  const rows = [['Producto', 'Cantidad', 'Precio unitario (S/)', 'Subtotal (S/)']];
  for (const p of agg.products) rows.push([p.label, p.qty, centsToInput(p.unit), centsToInput(p.subtotal)]);
  rows.push(['TOTAL GENERAL', agg.products.reduce((a, p) => a + p.qty, 0), '', centsToInput(agg.totalCents)]);
  rows.push([]);
  rows.push(['Participante', 'Observaciones']);
  for (const o of sortByName(orders)) if ((o.notes || '').trim()) rows.push([o.name, o.notes]);
  return toCSV(rows);
}


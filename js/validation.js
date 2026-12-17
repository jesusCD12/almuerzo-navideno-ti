/**
 * VALIDACIONES DEL LADO DEL CLIENTE
 * ---------------------------------------------------------------
 * Mejoran la experiencia (mensajes claros), pero NO son la barrera de
 * seguridad: las mismas reglas se aplican en `firestore.rules`, que es
 * lo que realmente impide pedidos inválidos.
 */

export const MAX_QTY = 20;        // por producto (igual que en firestore.rules)
export const MAX_NOTES = 300;     // caracteres de observaciones
export const NAME_MIN = 3;
export const NAME_MAX = 60;

export function normalizeName(raw) {
  return String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** Clave para detectar duplicados: minúsculas y sin tildes. */
export function nameKey(raw) {
  return normalizeName(raw).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Valida "Nombre y apellido". Devuelve { ok, value } o { ok:false, error }. */
export function validateName(raw) {
  const value = normalizeName(raw);
  if (value.length < NAME_MIN) return { ok: false, error: 'Ingresa tu nombre y apellido.' };
  if (value.length > NAME_MAX) return { ok: false, error: `Máximo ${NAME_MAX} caracteres.` };
  if (!/^[\p{L}][\p{L}\p{M} '.\-]*$/u.test(value)) {
    return { ok: false, error: 'Usa solo letras, espacios, apóstrofos, puntos o guiones.' };
  }
  const words = value.split(' ').filter((w) => /\p{L}{2,}/u.test(w));
  if (words.length < 2) return { ok: false, error: 'Ingresa al menos un nombre y un apellido.' };
  return { ok: true, value };
}

/** Limpia observaciones: quita caracteres de control y recorta. */
export function sanitizeNotes(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, MAX_NOTES);
}

export function isValidQty(q) {
  return Number.isInteger(q) && q >= 1 && q <= MAX_QTY;
}

/**
 * Valida un mapa { productId: cantidad } contra los precios oficiales.
 * Devuelve una lista de errores (vacía = válido).
 */
export function validateItems(items, prices) {
  const errors = [];
  if (!items || typeof items !== 'object') return ['El pedido no es válido.'];
  const ids = Object.keys(items);
  if (ids.length === 0) errors.push('Tu pedido está vacío. Agrega al menos un producto.');
  if (!prices || typeof prices !== 'object') {
    errors.push('La carta oficial aún no está publicada.');
    return errors;
  }
  for (const id of ids) {
    if (!Object.prototype.hasOwnProperty.call(prices, id)) {
      errors.push(`El producto "${id}" no existe o no está disponible.`);
    }
    if (!isValidQty(items[id])) {
      errors.push(`Cantidad inválida para "${id}" (debe ser un entero de 1 a ${MAX_QTY}).`);
    }
  }
  return errors;
}

/** Total en céntimos usando SOLO precios oficiales. */
export function computeTotalCents(items, prices) {
  let total = 0;
  for (const [id, qty] of Object.entries(items || {})) {
    const price = prices?.[id];
    if (Number.isInteger(price) && Number.isInteger(qty)) total += price * qty;
  }
  return total;
}

/**
 * Utilidades de dinero. Todos los importes se manejan como ENTEROS
 * en céntimos de sol (PEN) para evitar errores de coma flotante.
 */

/** 8990 -> "S/ 89.90" ; 123450 -> "S/ 1,234.50" */
export function formatPEN(cents) {
  const n = Number.isFinite(cents) ? Math.round(cents) : 0;
  const neg = n < 0;
  const abs = Math.abs(n);
  const soles = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cts = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}S/ ${soles}.${cts}`;
}

/** "7.90" | "7,9" | "7" -> 790 ; inválido -> null. Máximo S/ 9999.99 */
export function parsePENToCents(input) {
  const s = String(input ?? '').trim().replace(',', '.');
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(s)) return null;
  const [intPart, decPart = ''] = s.split('.');
  return parseInt(intPart, 10) * 100 + parseInt((decPart + '00').slice(0, 2), 10);
}

/** 790 -> "7.90" (para inputs) */
export function centsToInput(cents) {
  if (!Number.isInteger(cents)) return '';
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

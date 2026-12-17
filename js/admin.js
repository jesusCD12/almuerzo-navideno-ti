/**
 * PANEL ADMINISTRATIVO (organizador)
 * Acceso: Firebase Authentication (correo/contraseña) + documento admins/{uid}.
 * Las reglas de Firestore son las que realmente protegen los datos: aunque
 * alguien abra esta página, sin ser administrador no puede leer ni escribir.
 */
import { CATEGORIES, PRODUCTS, productLabel, defaultPrices } from './catalog.js';
import { formatPEN, parsePENToCents, centsToInput } from './money.js';
import {
  orderDetail, aggregate, duplicateNameKeys, restaurantSummaryText, ordersCSV, summaryCSV,
  toDate,
} from './summary.js';
import { nameKey } from './validation.js';
import {
  installIcons, icon, esc, $, $$, toast, openModal, confirmDialog, setBusy, copyText, downloadFile, friendlyError,
} from './ui.js';
import { isFirebaseConfigured, connectAdmin, Timestamp } from './firebase.js';

const KIND_LABEL = { plato: 'Plato', bebida: 'Bebida', postre: 'Postre' };

const state = {
  api: null,
  user: null,
  settings: undefined,
  prices: undefined,
  orders: [],
  loaded: { settings: false, catalog: false, orders: false },
  unsub: [],
  pricesDirty: false,
};

/* =========================== Navegación =========================== */

function show(screen) {
  $$('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== screen; });
  state.screen = screen;
}

function isOpen() {
  const s = state.settings;
  if (!s || !s.isOpen) return false;
  const dl = toDate(s.deadline);
  return !dl || Date.now() < dl.getTime();
}

const fmt = (d, opts = { dateStyle: 'medium', timeStyle: 'short' }) => (d ? d.toLocaleString('es-PE', opts) : '—');

/* =========================== Autenticación =========================== */

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#btn-login');
  const email = $('#in-email').value.trim();
  const pass = $('#in-pass').value;
  $('#login-error').textContent = '';
  if (!email || !pass) { $('#login-error').textContent = 'Completa correo y contraseña.'; return; }
  setBusy(btn, true, 'Ingresando…');
  try {
    await state.api.signIn(email, pass);
    $('#in-pass').value = '';
  } catch (err) {
    $('#login-error').textContent = friendlyError(err);
  } finally {
    setBusy(btn, false);
  }
});

$('#btn-logout').addEventListener('click', async () => { await state.api.signOut(); toast('Sesión cerrada.'); });

$('#btn-copy-uid').addEventListener('click', async () => {
  if (await copyText($('#denied-uid').textContent)) toast('UID copiado.');
});

async function onAuthChange(user) {
  state.unsub.forEach((u) => u());
  state.unsub = [];
  state.user = user;
  state.loaded = { settings: false, catalog: false, orders: false };
  $('#btn-logout').hidden = !user;
  $('#admin-email').textContent = user?.email || '';
  $('#status-pill').innerHTML = '';
  if (!user) { show('login'); return; }
  show('loading');
  try {
    if (!(await state.api.isAdmin(user.uid))) {
      $('#denied-uid').textContent = user.uid;
      show('denied');
      return;
    }
  } catch (err) {
    toast(friendlyError(err), 'error', 6000);
    $('#denied-uid').textContent = user.uid;
    show('denied');
    return;
  }
  const onErr = (what) => (err) => { console.error(what, err); toast(`${friendlyError(err)} (${what})`, 'error', 8000); };
  state.unsub.push(
    state.api.watchSettings((s) => { state.settings = s; state.loaded.settings = true; refresh(); }, onErr('configuración')),
    state.api.watchCatalog((c) => {
      state.prices = c?.prices || null; state.loaded.catalog = true;
      if (!state.pricesDirty) renderPriceEditor();
      refresh();
    }, onErr('carta')),
    state.api.watchOrders((list) => { state.orders = list; state.loaded.orders = true; refresh(); }, onErr('pedidos')),
  );
}

/* =========================== Render =========================== */

function refresh() {
  const { settings, catalog, orders } = state.loaded;
  if (!(settings && catalog && orders)) return;
  if (!state.settings || !state.prices) { show('init'); return; }
  if (state.screen !== 'dashboard') {
    show('dashboard');
    renderEventForm();
    renderPriceEditor();
    renderFilterOptions();
  }
  renderCatalogSync();
  renderPill();
  renderReception();
  renderKPIs();
  renderOrders();
  renderProducts();
}

function renderPill() {
  $('#status-pill').innerHTML = isOpen()
    ? '<span class="pill pill-ok"><span class="dot"></span>Abierta</span>'
    : `<span class="pill pill-closed">${icon('lock')}Cerrada</span>`;
}

function renderKPIs() {
  const agg = aggregate(state.orders, state.prices);
  const expected = state.settings.expectedParticipants || 0;
  const confirmed = state.orders.length;
  const pct = expected ? Math.min(100, Math.round((confirmed / expected) * 100)) : 0;
  const k = (cls, ic, label, value, sub, extra = '') => `<div class="kpi ${cls}">
      <div class="kpi-icon">${icon(ic)}</div><small>${label}</small><strong>${value}</strong><div class="kpi-sub">${sub}</div>${extra}</div>`;
  $('#kpis').innerHTML = [
    k('', 'users', 'Total de participantes', expected || '—',
      expected ? `${Math.max(0, expected - confirmed)} pendientes de pedir` : 'Configúralo en “Datos del evento”'),
    k('gold', 'checkCircle', 'Pedidos confirmados', confirmed,
      expected ? `${pct}% del equipo` : 'En tiempo real',
      expected ? `<div class="progress"><i style="width:${pct}%"></i></div>` : ''),
    k('', 'plate', 'Cantidad de platos', agg.platos, agg.postres ? `+ ${agg.postres} postre${agg.postres === 1 ? '' : 's'}` : 'Platos de fondo'),
    k('', 'cup', 'Cantidad de bebidas', agg.bebidas, 'Bebidas y gaseosas'),
    k('red', 'money', 'Importe total', formatPEN(agg.totalCents), 'Precios oficiales vigentes'),
  ].join('');
}

function renderReception() {
  const s = state.settings;
  const dl = toDate(s.deadline);
  const open = isOpen();
  $('#rc-state').textContent = open ? 'Recepción ABIERTA' : 'Recepción CERRADA';
  let detail;
  if (open) detail = dl ? `Cierre automático: ${fmt(dl, { dateStyle: 'full', timeStyle: 'short' })}` : 'Sin fecha límite configurada.';
  else if (s.isOpen && dl) detail = `El plazo venció el ${fmt(dl)}.`;
  else detail = 'No se aceptan pedidos nuevos ni modificaciones.';
  $('#rc-detail').textContent = detail;
  const btn = $('#btn-toggle-open');
  btn.className = `btn ${open ? 'btn-danger' : 'btn-primary'}`;
  btn.innerHTML = open ? `${icon('lock')} Cerrar recepción` : `${icon('unlock')} ${s.isOpen ? 'Reabrir recepción' : 'Abrir recepción'}`;
  const input = $('#in-deadline');
  if (document.activeElement !== input) input.value = dl ? toLocalInput(dl) : '';
}

function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function renderEventForm() {
  const s = state.settings;
  $('#ev-date').value = s.eventDate || '';
  $('#ev-time').value = s.eventTime || '';
  $('#ev-place').value = s.place || '';
  $('#ev-restaurant').value = s.restaurant || 'GALLO';
  $('#ev-expected').value = s.expectedParticipants || '';
}

/* --------------------------- Tabla de pedidos --------------------------- */

function renderFilterOptions() {
  const opts = [
    ['all', 'Todos los pedidos'],
    ['notes', 'Con observaciones'],
    ['drinks', 'Con bebidas'],
    ['nodrinks', 'Sin bebidas'],
    ['dups', 'Posibles duplicados'],
    ['edited', 'Editados'],
  ];
  const sel = $('#in-filter');
  const current = sel.value || 'all';
  sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')
    + `<optgroup label="Que incluyan…">${PRODUCTS.map((p) => `<option value="p:${p.id}">${esc(productLabel(p.id))}</option>`).join('')}</optgroup>`;
  sel.value = current;
}

function filteredOrders() {
  const q = nameKey($('#in-search').value);
  const f = $('#in-filter').value || 'all';
  const dups = duplicateNameKeys(state.orders);
  return state.orders.filter((o) => {
    if (q && !nameKey(o.name).includes(q)) return false;
    const ids = Object.keys(o.items || {});
    const hasDrink = ids.some((id) => PRODUCTS.find((p) => p.id === id)?.kind === 'bebida');
    switch (f) {
      case 'notes': return !!(o.notes || '').trim();
      case 'drinks': return hasDrink;
      case 'nodrinks': return !hasDrink;
      case 'dups': return dups.has(nameKey(o.name));
      case 'edited': return isEdited(o);
      default: return f.startsWith('p:') ? ids.includes(f.slice(2)) : true;
    }
  });
}

function isEdited(o) {
  const c = toDate(o.createdAt), u = toDate(o.updatedAt);
  return !!(c && u && u.getTime() - c.getTime() > 1000);
}

function renderOrders() {
  const list = filteredOrders();
  const dups = duplicateNameKeys(state.orders);
  $('#orders-count').textContent = `${state.orders.length}`;
  if (!list.length) {
    $('#orders-body').innerHTML = `<tr><td colspan="7"><div class="empty"><div class="big">🎄</div>${state.orders.length ? 'Ningún pedido coincide con la búsqueda.' : 'Aún no hay pedidos confirmados. Aparecerán aquí automáticamente.'}</div></td></tr>`;
    $('#orders-foot').innerHTML = '';
    return;
  }
  let sumUnits = 0, sumTotal = 0;
  $('#orders-body').innerHTML = list.map((o) => {
    const d = orderDetail(o, state.prices);
    sumUnits += d.units; sumTotal += d.totalCents;
    const tags = [
      dups.has(nameKey(o.name)) ? '<span class="tag tag-dup" title="Hay otro pedido con el mismo nombre">Duplicado?</span>' : '',
      isEdited(o) ? '<span class="tag tag-edit">Editado</span>' : '',
      d.priceMismatch || d.hasUnknown ? '<span class="tag tag-warn" title="El total guardado difiere del calculado con la carta vigente">Precio actualizado</span>' : '',
    ].join('');
    return `<tr>
        <td><strong>${esc(o.name)}</strong>${tags}</td>
        <td><ul class="order-lines">${d.lines.map((l) => `<li>${l.qty} × ${esc(l.label)}</li>`).join('')}</ul></td>
        <td class="num">${d.units}</td>
        <td class="note-cell">${o.notes ? esc(o.notes) : '<span style="color:var(--muted)">—</span>'}</td>
        <td class="num"><strong>${formatPEN(d.totalCents)}</strong></td>
        <td style="white-space:nowrap">${esc(fmt(toDate(o.createdAt)))}${isEdited(o) ? `<br><small style="color:var(--muted)">Editado: ${esc(fmt(toDate(o.updatedAt)))}</small>` : ''}</td>
        <td class="actions">
          <button class="btn btn-ghost btn-icon" data-detail="${esc(o.id)}" title="Ver detalle" aria-label="Ver detalle de ${esc(o.name)}">${icon('eye')}</button>
          <button class="btn btn-danger btn-icon" data-delete="${esc(o.id)}" title="Eliminar" aria-label="Eliminar pedido de ${esc(o.name)}">${icon('trash')}</button>
        </td></tr>`;
  }).join('');
  $('#orders-foot').innerHTML = `<tr><td colspan="2">${list.length} pedido${list.length === 1 ? '' : 's'} mostrados</td><td class="num">${sumUnits}</td><td></td><td class="num">${formatPEN(sumTotal)}</td><td colspan="2"></td></tr>`;
}

$('#in-search').addEventListener('input', renderOrders);
$('#in-filter').addEventListener('change', renderOrders);

$('#orders-body').addEventListener('click', (e) => {
  const det = e.target.closest('[data-detail]');
  const del = e.target.closest('[data-delete]');
  if (det) openDetail(det.dataset.detail);
  if (del) deleteOrder(del.dataset.delete);
});

function openDetail(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const d = orderDetail(o, state.prices);
  const m = openModal(`
    <div class="modal-head"><h3>${esc(o.name)}</h3><button class="btn btn-ghost btn-icon" data-close aria-label="Cerrar">${icon('x')}</button></div>
    <div class="meta-row" style="justify-content:flex-start">
      <span>Confirmado: ${esc(fmt(toDate(o.createdAt)))}</span>
      ${isEdited(o) ? `<span>Última edición: ${esc(fmt(toDate(o.updatedAt)))}</span>` : ''}
    </div>
    <ul class="lines">${d.lines.map((l) => `<li class="line-item"><div><div class="line-name">${esc(l.label)}</div>
      <div class="line-meta">${l.known ? `${formatPEN(l.unit)} c/u` : 'Producto ya no disponible en la carta'} · Cantidad: ${l.qty}</div></div>
      <div class="line-sub">${formatPEN(l.subtotal)}</div></li>`).join('')}</ul>
    ${o.notes ? `<div class="field"><label>Observaciones</label><div class="notes-view">${esc(o.notes)}</div></div>` : ''}
    <div class="total-box"><span>Total</span><strong>${formatPEN(d.totalCents)}</strong></div>
    ${d.priceMismatch ? `<p style="font-size:.85rem;color:var(--warn)">Total guardado al confirmar: ${formatPEN(o.totalCents)} (la carta cambió después).</p>` : ''}
    <p style="font-size:.78rem;color:var(--muted)">ID de participante: <code>${esc(o.id)}</code></p>
    <div class="btn-row end">
      <button class="btn btn-danger" data-del>${icon('trash')} Eliminar pedido</button>
      <button class="btn btn-green" data-close>Cerrar</button>
    </div>`, { size: 'lg' });
  m.el.querySelector('[data-del]').addEventListener('click', async () => { m.close(); await deleteOrder(id); });
}

async function deleteOrder(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  const ok = await confirmDialog({
    title: 'Eliminar pedido',
    message: `Se eliminará definitivamente el pedido de ${o.name}. Úsalo, por ejemplo, para quitar duplicados. ¿Continuar?`,
    confirmText: 'Eliminar', danger: true,
  });
  if (!ok) return;
  try { await state.api.deleteOrder(id); toast('Pedido eliminado.'); } catch (err) { toast(friendlyError(err), 'error'); }
}

/* --------------------------- Consolidado --------------------------- */

function renderProducts() {
  const agg = aggregate(state.orders, state.prices);
  if (!agg.products.length) {
    $('#products-body').innerHTML = '<tr><td colspan="5"><div class="empty">Sin productos todavía.</div></td></tr>';
    $('#products-foot').innerHTML = '';
    return;
  }
  $('#products-body').innerHTML = agg.products.map((p) => `<tr>
      <td>${esc(p.label)}</td><td>${KIND_LABEL[p.kind] || '—'}</td>
      <td class="num"><strong>${p.qty}</strong></td><td class="num">${formatPEN(p.unit)}</td><td class="num">${formatPEN(p.subtotal)}</td></tr>`).join('');
  const units = agg.products.reduce((a, p) => a + p.qty, 0);
  $('#products-foot').innerHTML = `<tr><td colspan="2">TOTAL GENERAL</td><td class="num">${units}</td><td></td><td class="num">${formatPEN(agg.totalCents)}</td></tr>`;
}

/* --------------------------- Recepción --------------------------- */

async function saveSettings(changes, okMsg) {
  try {
    await state.api.saveSettings({ ...state.settings, ...changes });
    if (okMsg) toast(okMsg);
    return true;
  } catch (err) {
    console.error(err);
    toast(friendlyError(err), 'error', 6000);
    return false;
  }
}

$('#btn-toggle-open').addEventListener('click', async () => {
  const btn = $('#btn-toggle-open');
  if (isOpen()) {
    const ok = await confirmDialog({
      title: 'Cerrar recepción',
      message: 'Los participantes no podrán registrar ni modificar pedidos hasta que vuelvas a abrir la recepción.',
      confirmText: 'Cerrar recepción', danger: true,
    });
    if (!ok) return;
    setBusy(btn, true, 'Cerrando…');
    await saveSettings({ isOpen: false }, 'Recepción cerrada.');
    setBusy(btn, false);
    return renderReception();
  }
  const dl = toDate(state.settings.deadline);
  const expired = dl && Date.now() >= dl.getTime();
  if (expired) {
    const ok = await confirmDialog({
      title: 'Reabrir recepción',
      message: `La fecha límite (${fmt(dl)}) ya pasó. Para reabrir se quitará la fecha límite; luego puedes configurar una nueva.`,
      confirmText: 'Reabrir sin límite',
    });
    if (!ok) return;
  }
  setBusy(btn, true, 'Abriendo…');
  await saveSettings({ isOpen: true, ...(expired ? { deadline: null } : {}) }, 'Recepción abierta.');
  setBusy(btn, false);
  renderReception();
});

$('#form-deadline').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = $('#in-deadline').value;
  if (!v) return toast('Elige una fecha y hora límite.', 'error');
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return toast('Fecha inválida.', 'error');
  if (d.getTime() <= Date.now()) {
    const ok = await confirmDialog({ title: 'Fecha en el pasado', message: 'La fecha elegida ya pasó: la recepción quedará cerrada de inmediato. ¿Guardar de todos modos?', confirmText: 'Guardar' });
    if (!ok) return;
  }
  await saveSettings({ deadline: Timestamp.fromDate(d) }, `Fecha límite: ${fmt(d)}`);
});

$('#btn-clear-deadline').addEventListener('click', async () => {
  $('#in-deadline').value = '';
  await saveSettings({ deadline: null }, 'Fecha límite eliminada.');
});

$('#form-event').addEventListener('submit', async (e) => {
  e.preventDefault();
  const expectedRaw = $('#ev-expected').value.trim();
  const expected = expectedRaw === '' ? 0 : Number(expectedRaw);
  if (!Number.isInteger(expected) || expected < 0 || expected > 500) return toast('Participantes esperados: entero entre 0 y 500.', 'error');
  const restaurant = $('#ev-restaurant').value.trim() || 'GALLO';
  const ok = await saveSettings({
    eventDate: $('#ev-date').value,
    eventTime: $('#ev-time').value,
    place: $('#ev-place').value.trim().slice(0, 120),
    restaurant: restaurant.slice(0, 60),
    expectedParticipants: expected,
  }, 'Datos del evento guardados.');
  if (ok) renderEventForm();
});

/* --------------------------- Inicialización --------------------------- */

$('#btn-init').addEventListener('click', async () => {
  const btn = $('#btn-init');
  setBusy(btn, true, 'Creando…');
  try {
    if (!state.settings) {
      await state.api.saveSettings({ isOpen: false, deadline: null, eventDate: '', eventTime: '', place: '', restaurant: 'GALLO', expectedParticipants: 0 });
    }
    if (!state.prices) await state.api.publishCatalog(defaultPrices());
    toast('Evento inicializado. Revisa los datos y abre la recepción.');
  } catch (err) {
    console.error(err);
    toast(friendlyError(err), 'error', 8000);
  } finally {
    setBusy(btn, false);
  }
});

/* --------------------------- Editor de precios --------------------------- */

function renderPriceEditor() {
  if (!state.prices) return;
  state.pricesDirty = false;
  const rows = [];
  for (const c of CATEGORIES) {
    for (const p of c.products) {
      const published = Number.isInteger(state.prices[p.id]);
      const value = published ? state.prices[p.id] : null;
      rows.push(`<tr>
        <td><strong>${esc(productLabel(p.id))}</strong></td>
        <td>${esc(c.name)}</td>
        <td class="num"><input class="input" inputmode="decimal" data-price="${p.id}" value="${value !== null ? centsToInput(value) : ''}" placeholder="0.00" aria-label="Precio de ${esc(productLabel(p.id))}"></td>
        <td><label class="check"><input type="checkbox" data-avail="${p.id}" ${published ? 'checked' : ''}>
          Disponible</label></td></tr>`);
    }
  }
  $('#price-body').innerHTML = rows.join('');
}

/* ------- Sincronizar productos oficiales que faltan en la carta publicada ------- */

/** Productos con precio oficial en catalog.js que no están en config/catalog. */
function missingOfficialProducts() {
  const ref = defaultPrices();
  return Object.keys(ref).filter((id) => !Number.isInteger(state.prices?.[id]));
}

function renderCatalogSync() {
  const box = $('#catalog-sync');
  const missing = missingOfficialProducts();
  if (!missing.length) { box.innerHTML = ''; return; }
  const ref = defaultPrices();
  box.innerHTML = `<div class="notice danger" style="margin:0">${icon('alert')}<div>
      <strong>La carta publicada no incluye ${missing.length === 1 ? 'un producto oficial' : `${missing.length} productos oficiales`}</strong>
      Los participantes no pueden pedir: ${missing.map((id) => `${esc(productLabel(id))} (${formatPEN(ref[id])})`).join(', ')}.
      <div style="margin-top:10px"><button class="btn btn-primary btn-sm" data-sync>${icon('check')} Publicar precios oficiales faltantes</button></div>
    </div></div>`;
}

$('#catalog-sync').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-sync]');
  if (!btn) return;
  const ref = defaultPrices();
  const missing = missingOfficialProducts();
  if (!missing.length) return;
  const ok = await confirmDialog({
    title: 'Publicar precios oficiales faltantes',
    message: `Se agregarán a la carta: ${missing.map((id) => `${productLabel(id)} → ${formatPEN(ref[id])}`).join(' · ')}. Los demás precios no cambian.`,
    confirmText: 'Publicar',
  });
  if (!ok) return;
  const next = { ...state.prices };
  for (const id of missing) next[id] = ref[id];
  setBusy(btn, true, 'Publicando…');
  try {
    state.pricesDirty = false;
    await state.api.publishCatalog(next);
    toast('Carta actualizada con los precios oficiales.');
  } catch (err) {
    toast(friendlyError(err), 'error', 6000);
    setBusy(btn, false);
  }
});

$('#price-body').addEventListener('input', () => { state.pricesDirty = true; });
$('#btn-reset-prices').addEventListener('click', () => { renderPriceEditor(); toast('Cambios descartados.'); });

$('#btn-publish').addEventListener('click', async () => {
  const next = {};
  const errors = [];
  for (const p of PRODUCTS) {
    const avail = $(`[data-avail="${p.id}"]`).checked;
    if (!avail) continue;
    const cents = parsePENToCents($(`[data-price="${p.id}"]`).value);
    if (cents === null || cents <= 0) errors.push(productLabel(p.id));
    else next[p.id] = cents;
  }
  if (errors.length) return toast(`Precio inválido en: ${errors.join(', ')}`, 'error', 6000);
  if (!Object.keys(next).length) return toast('Debe haber al menos un producto disponible.', 'error');

  const changes = PRODUCTS.filter((p) => (state.prices?.[p.id] ?? null) !== (next[p.id] ?? null))
    .map((p) => `${productLabel(p.id)}: ${state.prices?.[p.id] ? formatPEN(state.prices[p.id]) : 'no disponible'} → ${next[p.id] ? formatPEN(next[p.id]) : 'no disponible'}`);
  if (!changes.length) return toast('No hay cambios que publicar.');
  const ok = await confirmDialog({
    title: 'Publicar carta oficial',
    message: `Cambios: ${changes.join(' · ')}. Los participantes verán estos precios de inmediato.`,
    confirmText: 'Publicar',
  });
  if (!ok) return;
  const btn = $('#btn-publish');
  setBusy(btn, true, 'Publicando…');
  try {
    state.pricesDirty = false;
    await state.api.publishCatalog(next);
    toast('Carta publicada.');
  } catch (err) {
    state.pricesDirty = true;
    toast(friendlyError(err), 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
});

/* --------------------------- Exportar y resumen --------------------------- */

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

$('#btn-csv').addEventListener('click', () => {
  if (!state.orders.length) return toast('No hay pedidos para exportar.', 'error');
  downloadFile(`pedidos-almuerzo-ti-${stamp()}.csv`, ordersCSV(state.orders, state.prices));
  toast('CSV de pedidos descargado.');
});

$('#btn-summary').addEventListener('click', () => {
  if (!state.orders.length) return toast('Aún no hay pedidos para resumir.', 'error');
  const text = restaurantSummaryText(state.orders, state.prices, state.settings);
  const m = openModal(`
    <div class="modal-head"><h3>Resumen para el restaurante</h3><button class="btn btn-ghost btn-icon" data-close aria-label="Cerrar">${icon('x')}</button></div>
    <div class="notice">${icon('alert')}<div>Este resumen <b>no se envía automáticamente</b>. Revísalo y compártelo tú mismo con el restaurante.</div></div>
    <textarea class="textarea summary-text" readonly>${esc(text)}</textarea>
    <div class="btn-row" style="margin-top:14px">
      <button class="btn btn-green" data-copy>${icon('copy')} Copiar</button>
      <a class="btn btn-green" data-wa target="_blank" rel="noopener">${icon('chat')} WhatsApp</a>
      <button class="btn btn-ghost" data-csv>${icon('download')} Descargar CSV</button>
      <button class="btn btn-ghost" data-print>${icon('print')} Imprimir</button>
    </div>`, { size: 'lg' });
  m.el.querySelector('[data-wa]').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  m.el.querySelector('[data-copy]').addEventListener('click', async () => toast((await copyText(text)) ? 'Resumen copiado.' : 'No se pudo copiar.', 'ok'));
  m.el.querySelector('[data-csv]').addEventListener('click', () => downloadFile(`resumen-restaurante-${stamp()}.csv`, summaryCSV(state.orders, state.prices)));
  m.el.querySelector('[data-print]').addEventListener('click', () => printSummary(text));
});

function printSummary(text) {
  const w = window.open('', '_blank');
  if (!w) return toast('El navegador bloqueó la ventana de impresión.', 'error');
  w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Pedido grupal - Equipo TI</title>
    <style>body{font-family:Consolas,ui-monospace,monospace;font-size:13px;line-height:1.5;margin:24px;color:#000}
    pre{white-space:pre-wrap;word-wrap:break-word}</style></head><body><pre>${esc(text)}</pre></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
}

/* =========================== Arranque =========================== */

function boot() {
  window.__appBooted = true;
  installIcons();
  if (!isFirebaseConfigured()) { show('setup'); return; }
  state.api = connectAdmin();
  state.api.onAuth(onAuthChange);
  setInterval(() => { if (state.screen === 'dashboard') { renderPill(); renderReception(); } }, 30000);
}

boot();

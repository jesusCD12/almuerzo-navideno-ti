/**
 * APLICACIÓN DEL PARTICIPANTE
 * Pantallas: bienvenida → registro → carta → carrito → confirmación → mi pedido.
 *
 * Fuente de verdad: Firestore (config/settings, config/catalog, orders/{uid}).
 * localStorage solo guarda un BORRADOR temporal (nombre, carrito, notas)
 * para no perderlo si se recarga la página antes de confirmar.
 */
import { CATEGORIES, PRODUCT_BY_ID } from './catalog.js';
import { formatPEN } from './money.js';
import { validateName, MAX_QTY, MAX_NOTES } from './validation.js';
import { Cart, buildOrderPayload, OrderValidationError } from './orders.js';
import { orderDetail, formatEventDate, toDate } from './summary.js';
import { installIcons, icon, esc, $, $$, toast, confirmDialog, setBusy, letItSnow, friendlyError } from './ui.js';
import { isFirebaseConfigured, connectParticipant } from './firebase.js';

const DRAFT_KEY = 'almuerzoTI2026.draft.v1';
const NEEDS_NAME = new Set(['menu', 'cart', 'confirm']);

const state = {
  api: null,
  uid: null,
  settings: undefined,   // undefined = cargando, null = no existe
  prices: undefined,
  order: undefined,
  loaded: { settings: false, catalog: false, order: false },
  cart: new Cart(),
  name: '',
  notes: '',
  editing: false,
  justConfirmed: false,
  screen: 'loading',
};

/* =========================== Utilidades de estado =========================== */

function catalogReady() {
  return !!state.prices && Object.keys(state.prices).length > 0;
}

function deadlineDate() {
  return toDate(state.settings?.deadline);
}

function isOpen() {
  const s = state.settings;
  if (!s || s.isOpen !== true) return false;
  const dl = deadlineDate();
  return !dl || Date.now() < dl.getTime();
}

function closedMessage() {
  const s = state.settings;
  if (!s) return 'La recepción de pedidos aún no ha sido habilitada por el organizador.';
  const dl = deadlineDate();
  if (s.isOpen && dl && Date.now() >= dl.getTime()) return `El plazo para registrar pedidos venció el ${fmtDateTime(dl)}.`;
  return 'La recepción de pedidos está cerrada. Ya no se aceptan pedidos nuevos ni modificaciones.';
}

function fmtDateTime(d) {
  return d.toLocaleString('es-PE', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

function timeLeft(d) {
  const ms = d.getTime() - Date.now();
  if (ms <= 0) return '';
  const mins = Math.floor(ms / 60000);
  const days = Math.floor(mins / 1440), hours = Math.floor((mins % 1440) / 60), m = mins % 60;
  if (days > 0) return `faltan ${days} d ${hours} h`;
  if (hours > 0) return `faltan ${hours} h ${m} min`;
  return `faltan ${m} min`;
}

function initials(name) {
  return (name || '?').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

/* =========================== Borrador local =========================== */

function loadDraft() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (!d || d.uid !== state.uid) return;
    state.name = typeof d.name === 'string' ? d.name : '';
    state.cart = new Cart(d.items || {});
    state.notes = typeof d.notes === 'string' ? d.notes.slice(0, MAX_NOTES) : '';
    state.editing = !!d.editing;
  } catch { /* borrador corrupto: se ignora */ }
}

function saveDraft() {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      uid: state.uid, name: state.name, items: state.cart.toJSON(), notes: state.notes, editing: state.editing,
    }));
  } catch { /* almacenamiento no disponible: se continúa sin borrador */ }
}

/* =========================== Navegación =========================== */

function show(screen, { push = true } = {}) {
  if (NEEDS_NAME.has(screen) && !state.name) screen = 'register';
  if (screen !== 'status') state.justConfirmed = false;
  state.screen = screen;
  $$('[data-screen]').forEach((s) => { s.hidden = s.dataset.screen !== screen; });
  // Re-dispara la animación de entrada
  const el = $(`[data-screen="${screen}"]`);
  if (el) { el.classList.remove('screen'); void el.offsetWidth; el.classList.add('screen'); }
  if (push && history.state?.screen !== screen) history.pushState({ screen }, '');
  window.scrollTo(0, 0);
  renderScreen();
  renderChrome();
}

window.addEventListener('popstate', (e) => {
  const target = e.state?.screen;
  if (target && !['loading', 'setup', 'error'].includes(state.screen)) show(target, { push: false });
});

function showError(msg) {
  $('#error-text').textContent = msg;
  show('error', { push: false });
}

function goStart() {
  if (state.order && !state.editing) return show('status');
  if (!isOpen() && !state.order) return toast(closedMessage(), 'error');
  if (!catalogReady()) return toast('La carta todavía no ha sido publicada por el organizador.', 'error');
  show(state.name ? 'menu' : 'register');
}

/* =========================== Render general =========================== */

function renderChrome() {
  const open = isOpen();
  $('#status-pill').innerHTML = state.loaded.settings
    ? (open ? '<span class="pill pill-ok"><span class="dot"></span><span class="hide-sm">Recepción </span>abierta</span>'
            : '<span class="pill pill-closed"><svg class="i" aria-hidden="true"><use href="#i-lock"/></svg><span class="hide-sm">Recepción </span>cerrada</span>')
    : '';
  $('#btn-my-order').hidden = !(state.order && state.screen !== 'status' && !['loading', 'setup', 'error'].includes(state.screen));
  const bar = $('#cart-bar');
  const showBar = state.screen === 'menu' && !state.cart.isEmpty;
  bar.classList.toggle('show', showBar);
  if (!state.cart.isEmpty) {
    $('#cb-count').textContent = plural(state.cart.count, 'producto', 'productos');
    $('#cb-total').textContent = formatPEN(state.cart.total(state.prices));
  }
}

function renderScreen() {
  switch (state.screen) {
    case 'welcome': return renderWelcome();
    case 'register': return renderRegister();
    case 'menu': return renderMenu();
    case 'cart': return renderCart();
    case 'confirm': return renderConfirm();
    case 'status': return renderStatus();
    default: return undefined;
  }
}

function closedNotice() {
  return `<div class="notice danger">${icon('lock')}<div><strong>Recepción cerrada</strong>${esc(closedMessage())}</div></div>`;
}

/* --------------------------- Bienvenida --------------------------- */

function renderWelcome() {
  const s = state.settings || {};
  $('#w-restaurant').textContent = s.restaurant || 'GALLO';
  $('#w-date').textContent = s.eventDate ? formatEventDate(s.eventDate) : 'Por confirmar';
  $('#w-time').textContent = s.eventTime || 'Por confirmar';
  $('#w-place').textContent = s.place || 'Por confirmar';

  const open = isOpen();
  const closedBox = $('#w-closed');
  const btn = $('#btn-start');
  if (state.order) {
    closedBox.hidden = true;
    btn.disabled = false;
    btn.innerHTML = `${icon('list')} Ver mi pedido`;
  } else if (!open) {
    closedBox.hidden = false;
    closedBox.innerHTML = `${icon('lock')}<div><strong>Recepción cerrada</strong>${esc(closedMessage())}</div>`;
    btn.disabled = true;
    btn.innerHTML = `${icon('gift')} Realizar mi pedido`;
  } else if (!catalogReady()) {
    closedBox.hidden = false;
    closedBox.innerHTML = `${icon('alert')}<div><strong>Carta en preparación</strong>El organizador aún no ha publicado los precios oficiales.</div>`;
    btn.disabled = true;
    btn.innerHTML = `${icon('gift')} Realizar mi pedido`;
  } else {
    closedBox.hidden = true;
    btn.disabled = false;
    btn.innerHTML = `${icon('gift')} Realizar mi pedido`;
  }

  const dl = deadlineDate();
  const chip = $('#w-deadline');
  if (dl && open) {
    chip.hidden = false;
    chip.innerHTML = `${icon('clock')} <span>Recibimos pedidos hasta el ${esc(fmtDateTime(dl))} · ${esc(timeLeft(dl))}</span>`;
  } else chip.hidden = true;
}

/* --------------------------- Registro --------------------------- */

function renderRegister() {
  const input = $('#in-name');
  if (document.activeElement !== input) input.value = state.name;
  $('#name-error').textContent = '';
  input.classList.remove('invalid');
  setTimeout(() => input.focus(), 50);
}

$('#form-register').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#in-name');
  const r = validateName(input.value);
  if (!r.ok) {
    $('#name-error').textContent = r.error;
    input.classList.add('invalid');
    input.focus();
    return;
  }
  state.name = r.value;
  saveDraft();
  if (state.order && !state.editing) {
    // Cambiar el nombre de un pedido ya confirmado = editarlo.
    state.cart = new Cart(state.order.items);
    state.notes = state.order.notes || '';
    state.editing = true;
    saveDraft();
  }
  show('menu');
});

$('#in-name').addEventListener('input', () => { $('#name-error').textContent = ''; $('#in-name').classList.remove('invalid'); });

/* --------------------------- Carta --------------------------- */

function stepperHTML(id, qty, enabled) {
  if (!enabled) return '';
  if (qty === 0) {
    return `<button class="btn btn-green add-btn" data-action="inc" data-id="${esc(id)}" aria-label="Agregar">${icon('plus')} Agregar</button>`;
  }
  return `<div class="stepper" role="group" aria-label="Cantidad">
      <button data-action="dec" data-id="${esc(id)}" aria-label="Quitar uno">${icon(qty === 1 ? 'trash' : 'minus')}</button>
      <output aria-live="polite">${qty}</output>
      <button data-action="inc" data-id="${esc(id)}" aria-label="Agregar uno" ${qty >= MAX_QTY ? 'disabled' : ''}>${icon('plus')}</button>
    </div>`;
}

function priceOf(id) {
  const p = state.prices?.[id];
  return Number.isInteger(p) ? p : null;
}

function productCardHTML(p) {
  const qty = state.cart.qty(p.id);
  const price = priceOf(p.id);
  const enabled = isOpen() && price !== null;
  return `<article class="product ${qty ? 'selected' : ''} ${price === null ? 'disabled' : ''}" data-card="${esc(p.id)}">
      ${qty ? `<span class="badge-qty">${qty}</span>` : ''}
      <h4 class="product-name">${esc(p.name)}</h4>
      <div class="product-foot">
        <span class="product-price">${price !== null ? formatPEN(price) : '<span style="font-size:.9rem;color:var(--muted)">No disponible</span>'}</span>
        ${stepperHTML(p.id, qty, enabled)}
      </div>
    </article>`;
}

function groupCardHTML(groupId, variants) {
  const total = variants.reduce((a, v) => a + state.cart.qty(v.id), 0);
  const rows = variants.map((v) => {
    const price = priceOf(v.id);
    const qty = state.cart.qty(v.id);
    const enabled = isOpen() && price !== null;
    return `<div class="variant-row">
        <div class="variant-name"><b>${esc(v.variant)}</b>${price !== null ? `<span>${formatPEN(price)}</span>` : '<em>No disponible</em>'}</div>
        ${stepperHTML(v.id, qty, enabled)}
      </div>`;
  }).join('');
  return `<article class="product ${total ? 'selected' : ''}" data-card="group:${esc(groupId)}">
      ${total ? `<span class="badge-qty">${total}</span>` : ''}
      <h4 class="product-name">${esc(variants[0].name)}</h4>
      <div>${rows}</div>
    </article>`;
}

function cardsForCategory(cat) {
  const html = [];
  const seenGroups = new Set();
  for (const p of cat.products) {
    if (p.group) {
      if (seenGroups.has(p.group)) continue;
      seenGroups.add(p.group);
      html.push(groupCardHTML(p.group, cat.products.filter((x) => x.group === p.group)));
    } else html.push(productCardHTML(p));
  }
  return html.join('');
}

let lastMenuSig = '';
function menuSignature() {
  return JSON.stringify([isOpen(), state.prices, state.editing, !!state.order, state.cart.items]);
}

function renderMenu() {
  lastMenuSig = menuSignature();
  $('#menu-name').textContent = state.name;
  $('#menu-closed').innerHTML = isOpen() ? '' : closedNotice();
  $('#menu-editing').innerHTML = state.editing && state.order
    ? `<div class="notice">${icon('edit')}<div><strong>Estás editando tu pedido confirmado</strong>Los cambios se guardarán cuando vuelvas a confirmar.
         <div style="margin-top:8px"><button class="btn btn-ghost btn-sm" data-discard>Descartar cambios</button></div></div></div>`
    : '';
  $('#cat-nav').innerHTML = CATEGORIES.map((c, i) =>
    `<button class="cat-chip ${i === 0 ? 'active' : ''}" data-cat="${c.id}"><span aria-hidden="true">${c.icon}</span>${esc(c.name)}</button>`).join('');
  $('#menu-list').innerHTML = CATEGORIES.map((c) => `
      <section class="category" id="cat-${c.id}">
        <h3 class="category-title"><span class="emoji" aria-hidden="true">${c.icon}</span>${esc(c.name)}</h3>
        ${c.id === 'bebidas' ? '<p class="product-hint" style="color:rgba(250,245,234,.7);margin:-4px 0 10px">Si deseas un sabor en particular, indícalo en las observaciones.</p>' : ''}
        <div class="products">${cardsForCategory(c)}</div>
      </section>`).join('');
  observeCategories();
}

function refreshCard(id) {
  const p = PRODUCT_BY_ID[id];
  if (!p) return;
  const key = p.group ? `group:${p.group}` : p.id;
  const old = $(`[data-card="${CSS.escape(key)}"]`);
  if (!old) return;
  const cat = CATEGORIES.find((c) => c.id === p.categoryId);
  const html = p.group ? groupCardHTML(p.group, cat.products.filter((x) => x.group === p.group)) : productCardHTML(p);
  const tpl = document.createElement('template');
  tpl.innerHTML = html.trim();
  const fresh = tpl.content.firstElementChild;
  old.replaceWith(fresh);
  return fresh;
}

$('#menu-list').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  if (!isOpen()) return toast(closedMessage(), 'error');
  if (priceOf(id) === null) return toast('Este producto no está disponible.', 'error');
  if (action === 'inc') {
    if (state.cart.qty(id) >= MAX_QTY) return toast(`Máximo ${MAX_QTY} unidades por producto.`, 'error');
    state.cart.inc(id);
  } else state.cart.dec(id);
  saveDraft();
  const card = refreshCard(id);
  lastMenuSig = menuSignature();
  // Mantiene el foco para usuarios de teclado
  const again = card?.querySelector(`[data-action="${action}"][data-id="${CSS.escape(id)}"]`) || card?.querySelector(`[data-id="${CSS.escape(id)}"]`);
  again?.focus({ preventScroll: true });
  renderChrome();
});

$('#cat-nav').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-cat]');
  if (!chip) return;
  $(`#cat-${chip.dataset.cat}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setActiveChip(chip.dataset.cat);
});

function setActiveChip(catId) {
  $$('.cat-chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === catId));
  $(`.cat-chip[data-cat="${catId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
}

let catObserver;
function observeCategories() {
  catObserver?.disconnect();
  if (!('IntersectionObserver' in window)) return;
  catObserver = new IntersectionObserver((entries) => {
    const visible = entries.filter((en) => en.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (visible) setActiveChip(visible.target.id.replace('cat-', ''));
  }, { rootMargin: '-140px 0px -55% 0px' });
  $$('.category').forEach((s) => catObserver.observe(s));
}

$('#menu-editing').addEventListener('click', (e) => {
  if (!e.target.closest('[data-discard]')) return;
  discardEdits();
});

function discardEdits() {
  state.editing = false;
  state.cart.clear();
  state.notes = '';
  if (state.order) state.name = state.order.name;
  saveDraft();
  show('status');
}

/* --------------------------- Carrito --------------------------- */

function lineHTML(id, qty, editable) {
  const p = PRODUCT_BY_ID[id];
  const unit = priceOf(id) ?? 0;
  const label = p ? (p.variant ? `${p.name} ${p.variant}` : p.name) : id;
  return `<li class="line-item">
      <div>
        <div class="line-name">${esc(label)}</div>
        <div class="line-meta">${formatPEN(unit)} c/u${editable ? '' : ` · Cantidad: ${qty}`}</div>
      </div>
      <div class="line-sub">${formatPEN(unit * qty)}</div>
      ${editable ? `<div class="line-controls" style="grid-column:1/-1">
          ${stepperHTML(id, qty, true)}
          <button class="btn btn-danger btn-sm" data-action="remove" data-id="${esc(id)}">${icon('trash')} Eliminar</button>
        </div>` : ''}
    </li>`;
}

const catalogOrder = Object.keys(PRODUCT_BY_ID);
const sortedIds = (items) => Object.keys(items).sort((a, b) => catalogOrder.indexOf(a) - catalogOrder.indexOf(b));

function renderCart() {
  const open = isOpen();
  $('#cart-closed').innerHTML = open ? '' : closedNotice();
  const ids = sortedIds(state.cart.items);
  $('#cart-lines').innerHTML = ids.length
    ? ids.map((id) => lineHTML(id, state.cart.qty(id), open)).join('')
    : `<li class="empty"><div class="big">🛒</div>Tu pedido está vacío.<div style="margin-top:12px"><button class="btn btn-green btn-sm" data-go="menu">Ver la carta</button></div></li>`;
  const notes = $('#in-notes');
  if (document.activeElement !== notes) notes.value = state.notes;
  notes.disabled = !open;
  $('#notes-count').textContent = notes.value.length;
  $('#cart-total').textContent = formatPEN(state.cart.total(state.prices));
  $('#btn-review').disabled = !open || state.cart.isEmpty;
}

$('#cart-lines').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  if (!isOpen()) return toast(closedMessage(), 'error');
  const { action, id } = btn.dataset;
  if (action === 'inc') state.cart.inc(id);
  else if (action === 'dec') state.cart.dec(id);
  else if (action === 'remove') { state.cart.remove(id); toast('Producto eliminado.'); }
  saveDraft();
  renderCart();
  renderChrome();
});

$('#in-notes').addEventListener('input', (e) => {
  state.notes = e.target.value.slice(0, MAX_NOTES);
  $('#notes-count').textContent = state.notes.length;
  saveDraft();
});

$('#btn-open-cart').addEventListener('click', () => show('cart'));

$('#btn-review').addEventListener('click', () => {
  try {
    buildOrderPayload({ name: state.name, items: state.cart.toJSON(), notes: state.notes, prices: state.prices });
    show('confirm');
  } catch (err) {
    toast(err instanceof OrderValidationError ? err.errors[0] : friendlyError(err), 'error');
  }
});

/* --------------------------- Confirmación --------------------------- */

function renderConfirm() {
  let payload;
  try {
    payload = buildOrderPayload({ name: state.name, items: state.cart.toJSON(), notes: state.notes, prices: state.prices });
  } catch (err) {
    toast(err instanceof OrderValidationError ? err.errors[0] : friendlyError(err), 'error');
    setTimeout(() => show('cart'), 0);
    return;
  }
  $('#cf-avatar').textContent = initials(payload.name);
  $('#cf-name').textContent = payload.name;
  $('#cf-lines').innerHTML = sortedIds(payload.items).map((id) => lineHTML(id, payload.items[id], false)).join('');
  $('#cf-notes-wrap').hidden = !payload.notes;
  $('#cf-notes').textContent = payload.notes;
  $('#cf-total').textContent = formatPEN(payload.totalCents);
  $('#btn-confirm').disabled = !isOpen();
}

$('#btn-confirm').addEventListener('click', async () => {
  const btn = $('#btn-confirm');
  if (!isOpen()) return toast(closedMessage(), 'error');
  let payload;
  try {
    payload = buildOrderPayload({ name: state.name, items: state.cart.toJSON(), notes: state.notes, prices: state.prices });
  } catch (err) {
    return toast(err instanceof OrderValidationError ? err.errors[0] : friendlyError(err), 'error');
  }
  setBusy(btn, true, 'Enviando…');
  try {
    if (state.order) await state.api.updateOrder(state.uid, payload);
    else await state.api.createOrder(state.uid, payload);
    state.editing = false;
    state.cart.clear();
    state.notes = '';
    saveDraft();
    state.justConfirmed = true;
    show('status');
    toast('¡Tu pedido fue guardado correctamente!');
  } catch (err) {
    console.error(err);
    toast(friendlyError(err), 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
});

/* --------------------------- Mi pedido --------------------------- */

function renderStatus() {
  const o = state.order;
  if (!o) {
    $('#st-lines').innerHTML = '<li class="empty">Aún no tienes un pedido confirmado.</li>';
    return;
  }
  const d = orderDetail(o, state.prices || {});
  $('#st-success').hidden = !state.justConfirmed;
  $('#st-header').hidden = state.justConfirmed;
  const created = toDate(o.createdAt), updated = toDate(o.updatedAt);
  const meta = ['<span class="pill pill-ok">' + icon('check') + 'Confirmado</span>'];
  if (created) meta.push(`<span>Confirmado: ${esc(created.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' }))}</span>`);
  if (updated && created && updated.getTime() - created.getTime() > 1000) meta.push(`<span>Última edición: ${esc(updated.toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' }))}</span>`);
  $('#st-meta').innerHTML = meta.join('');
  const open = isOpen();
  $('#st-closed').innerHTML = open ? '' : closedNotice();
  $('#st-avatar').textContent = initials(o.name);
  $('#st-name').textContent = o.name;
  $('#st-lines').innerHTML = d.lines.map((l) => `<li class="line-item">
      <div><div class="line-name">${esc(l.label)}</div><div class="line-meta">${formatPEN(l.unit)} c/u · Cantidad: ${l.qty}</div></div>
      <div class="line-sub">${formatPEN(l.subtotal)}</div></li>`).join('');
  $('#st-notes-wrap').hidden = !o.notes;
  $('#st-notes').textContent = o.notes || '';
  $('#st-total').textContent = formatPEN(d.totalCents);
  $('#st-actions').hidden = !open;
}

$('#btn-edit-order').addEventListener('click', () => {
  if (!state.order) return;
  if (!isOpen()) return toast(closedMessage(), 'error');
  state.cart = new Cart(state.order.items);
  const removed = state.cart.prune(state.prices);
  if (removed.length) toast('Algunos productos ya no están disponibles y se quitaron de tu pedido.', 'error');
  state.notes = state.order.notes || '';
  state.name = state.order.name;
  state.editing = true;
  state.justConfirmed = false;
  saveDraft();
  show('menu');
});

$('#btn-cancel-order').addEventListener('click', async () => {
  if (!state.order) return;
  const ok = await confirmDialog({
    title: '¿Anular tu pedido?',
    message: 'Tu pedido se eliminará y el organizador dejará de verlo. Podrás registrar uno nuevo mientras la recepción siga abierta.',
    confirmText: 'Sí, anular', cancelText: 'No, mantener', danger: true,
  });
  if (!ok) return;
  const btn = $('#btn-cancel-order');
  setBusy(btn, true, 'Anulando…');
  try {
    await state.api.deleteOrder(state.uid);
    state.cart.clear(); state.notes = ''; state.editing = false; state.justConfirmed = false;
    saveDraft();
    toast('Tu pedido fue anulado.');
    show('welcome');
  } catch (err) {
    toast(friendlyError(err), 'error', 6000);
  } finally {
    setBusy(btn, false);
  }
});

$('#btn-my-order').addEventListener('click', () => { state.justConfirmed = false; show('status'); });
$('#btn-start').addEventListener('click', goStart);

document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (!go) return;
  e.preventDefault();
  const target = go.dataset.go;
  if ((target === 'menu' || target === 'cart') && !catalogReady()) return toast('La carta todavía no está disponible.', 'error');
  show(target);
});

/* =========================== Arranque =========================== */

function onData() {
  const allLoaded = state.loaded.settings && state.loaded.catalog && state.loaded.order;
  if (!allLoaded) return;
  if (state.screen === 'loading') {
    history.replaceState({ screen: 'welcome' }, '');
    show('welcome', { push: false });
    return;
  }
  // Si el pedido fue eliminado (p. ej. por el organizador) mientras se veía
  if (state.screen === 'status' && !state.order) { state.justConfirmed = false; show('welcome'); return; }
  // Productos que dejaron de estar disponibles
  if (catalogReady() && !state.cart.isEmpty) {
    const removed = state.cart.prune(state.prices);
    if (removed.length) { saveDraft(); toast('La carta se actualizó: se quitaron productos no disponibles.', 'error'); }
  }
  // Re-render de la pantalla actual (sin pisar lo que se está escribiendo)
  if (state.screen === 'menu') {
    // Solo se redibuja la carta si cambió algo relevante (evita perder el foco).
    if (menuSignature() !== lastMenuSig) { const y = window.scrollY; renderMenu(); window.scrollTo(0, y); }
  } else if (state.screen === 'confirm' && !isOpen()) {
    show('cart');
  } else renderScreen();
  renderChrome();
}

async function boot() {
  window.__appBooted = true;
  installIcons();
  letItSnow();
  if (!isFirebaseConfigured()) { show('setup', { push: false }); return; }

  try {
    state.api = connectParticipant();
    const user = await state.api.ensureUser();
    state.uid = user.uid;
  } catch (err) {
    console.error(err);
    showError(friendlyError(err));
    return;
  }
  loadDraft();

  const onErr = (what) => (err) => { console.error(what, err); showError(`${friendlyError(err)} (${what})`); };
  state.api.watchSettings((s) => { state.settings = s; state.loaded.settings = true; onData(); }, onErr('configuración'));
  state.api.watchCatalog((c) => { state.prices = c?.prices || null; state.loaded.catalog = true; onData(); }, onErr('carta'));
  state.api.watchMyOrder(state.uid, (o) => {
    state.order = o;
    state.loaded.order = true;
    if (o && !state.editing && state.name !== o.name) { state.name = o.name; saveDraft(); }
    onData();
  }, onErr('pedido'));

  // Revisa el plazo cada 30 s para mostrar el cierre a tiempo.
  setInterval(() => { if (state.loaded.settings) onData(); }, 30000);
}

boot();

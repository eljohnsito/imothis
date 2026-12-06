import { CONFIG, money } from '../js/config.js';
import {
  normalizeCatalog, normalizeProduct, normalizeCoupon, validateProduct, uniqueId, slugify, DEFAULT_SIZES,
  discountPct, isOnSale, saleLive, applyPct, normalizeCode, couponHash, codeHint, couponExpired,
  decodeOrder, findOrderInText, findCoupon, couponDiscount, stockOf, totalStock,
  normalizeOrders, ORDERS_PATH, ORDER_STATUS,
} from '../js/data/schema.js';
import { drawFaded } from '../js/rack.js';
import { GitHub } from './github.js';
import { prepareImage } from './images.js';

// Panel de la tienda.
// Los cambios se acumulan en un borrador; "Publicar" los sube a GitHub en un
// solo commit (fotos nuevas + catálogo + respaldo de la versión anterior).

const TOKEN_KEY = 'imothis.admin.token';
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const num = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

const S = {
  gh: null,
  base: null,        // catálogo tal como está publicado
  baseRaw: '',       // texto exacto publicado (para el respaldo y detectar cambios ajenos)
  draft: null,       // lo que se está editando
  pending: new Map(),  // ruta → Blob de fotos nuevas aún no publicadas
  previews: new Map(), // ruta → URL local para mostrarlas
  view: 'products',
  filter: 'all',
  busy: false,
  backups: null,
  bulk: { cat: 'all', pct: 20 }, // descuento rápido
  couponForm: null,              // cupón en creación
  order: null,                   // pedido abierto (desde el enlace de WhatsApp o la lista)
  orderFromLink: false,
  orders: { orders: [] },        // registro de pedidos (data/pedidos.json)
  ordersFilter: 'activos',
  editing: null,                 // { id, items } mientras se edita un pedido aceptado
};

// Los códigos de cupón solo se guardan en claro en ESTE dispositivo, para que
// la tienda los reconozca en el panel. En el catálogo público va solo la huella.
const CODES_KEY = 'imothis.admin.codes';
const localCodes = () => { try { return JSON.parse(localStorage.getItem(CODES_KEY)) || {}; } catch { return {}; } };
const rememberCode = (hash, code) => { try { localStorage.setItem(CODES_KEY, JSON.stringify({ ...localCodes(), [hash]: code })); } catch {} };

// <input type="datetime-local"> trabaja en hora local; el catálogo guarda ISO.
const toLocalInput = iso => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = v => (v ? new Date(v).toISOString() : null);
const shortDate = iso => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });

const clone = o => JSON.parse(JSON.stringify(o));
const isDirty = () => !!S.draft && JSON.stringify(S.draft) !== JSON.stringify(S.base);
const imgSrc = path => (!path ? '' : S.previews.get(path) || `../${path}`);
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};

// ---------- Utilidades de DOM ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['value', 'checked', 'disabled', 'selected', 'type', 'hidden'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

const ICONS = {
  shirt: 'M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3a3 3 0 0 1-6 0Z',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  ribbon: 'M3 8h18v8H3zM7 12h.01M12 12h.01M17 12h.01',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  x: 'M6 6l12 12M18 6 6 18',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  tag: 'M3 12V4h8l10 10-8 8-10-10ZM7.5 7.5h.01',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9ZM3 7.5l9 4.5 9-4.5M12 12v9',
  store: 'M4 10v10h16V10M3 10l2-6h14l2 6ZM9 20v-5h6v5',
};
function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}

let toastTimer;
function toast(msg, ms = 2400) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('is-shown'), ms);
}

function switchEl(checked, onChange, label) {
  return h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked, onchange: e => onChange(e.target.checked) }),
    label);
}

// Campo de dinero: muestra 89.900 mientras se escribe, guarda 89900.
function moneyInput(value, onValue, placeholder = '0') {
  return h('div', { class: 'prefix' },
    h('input', {
      class: 'input', inputmode: 'numeric', autocomplete: 'off', placeholder,
      value: value ? num.format(value) : '',
      oninput: e => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 10);
        const n = digits ? Number(digits) : 0;
        e.target.value = digits ? num.format(n) : '';
        onValue(n);
      },
    }));
}

// ---------- Arranque / sesión ----------
window.addEventListener('beforeunload', e => {
  if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
});

// Enlace de pedido: .../admin/#pedido=<código>
function readOrderFromHash() {
  const m = location.hash.match(/pedido=([\w-]+)/);
  S.order = m ? decodeOrder(m[1]) : null;
  S.orderFromLink = !!S.order;
  S.editing = null;
  // tope para «+»: lo que pidió el cliente
  if (S.order) for (const it of S.order.items) it.max = it.qty;
  if (m && !S.order) toast('Este enlace de pedido está incompleto o dañado.', 4000);
}

window.addEventListener('hashchange', () => {
  readOrderFromHash();
  if (S.order && S.draft) { S.view = 'order'; window.scrollTo(0, 0); render(); }
});

boot();

async function boot() {
  readOrderFromHash();
  const token = store.get(TOKEN_KEY);
  if (!token) { renderLogin(); return; }
  await connect(token);
}

async function connect(token) {
  app.replaceChildren(h('div', { class: 'loading' }, h('span', { class: 'spinner' }), 'Conectando con GitHub…'));
  try {
    const gh = new GitHub(CONFIG.github, token.trim());
    await gh.verify();
    S.gh = gh;
    store.set(TOKEN_KEY, token.trim());
    await loadRemote();
    if (S.order) S.view = 'order';
    else if (location.hash === '#pedidos') S.view = 'orders'; // acceso directo a Pedidos
    render();
  } catch (e) {
    store.del(TOKEN_KEY);
    renderLogin(e.message);
  }
}

async function loadRemote() {
  const text = await S.gh.readText(CONFIG.catalogPath);
  S.baseRaw = text;
  S.base = normalizeCatalog(JSON.parse(text));
  S.draft = clone(S.base);
  S.pending.clear();
  S.backups = null;
  S.orders = await loadOrders();
}

async function loadOrders() {
  try {
    return normalizeOrders(JSON.parse(await S.gh.readText(ORDERS_PATH)));
  } catch (e) {
    if (e.status === 404) return normalizeOrders({});
    throw e;
  }
}

const activeOrders = () => S.orders.orders.filter(o => o.status === 'pendiente' || o.status === 'pagado');

function renderLogin(error) {
  const tokenUrl = 'https://github.com/settings/personal-access-tokens/new';
  app.replaceChildren(h('div', { class: 'login' },
    h('div', {},
      h('div', { class: 'kicker' }, 'Panel de la tienda'),
      h('h1', { class: 'display' }, 'OTH Style')),
    S.order && h('p', { class: 'notice' }, `Pedido #${S.order.id}: este enlace es solo para la tienda. Entra con tu clave para verlo.`),
    h('p', { class: 'muted' }, 'Pega tu clave de GitHub para administrar las prendas. Se guarda solo en este dispositivo.'),
    error && h('p', { class: 'error' }, error),
    h('form', {
      onsubmit: e => {
        e.preventDefault();
        const v = e.target.token.value.trim();
        if (v) connect(v);
      },
    },
    h('input', { class: 'input', name: 'token', type: 'password', placeholder: 'github_pat_…', autocomplete: 'off', required: true }),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Entrar')),
    h('details', { class: 'help', open: error ? true : null },
      h('summary', {}, '¿Cómo consigo la clave? (una sola vez)'),
      h('ol', {},
        h('li', {}, 'Abre ', h('a', { href: tokenUrl, target: '_blank', rel: 'noopener' }, 'esta página de GitHub'), ' (con tu cuenta iniciada).'),
        h('li', {}, 'En ', h('b', {}, 'Token name'), ' escribe ', h('code', {}, 'Panel OTH Style'), '. En ', h('b', {}, 'Expiration'), ' elige 1 año.'),
        h('li', {}, 'En ', h('b', {}, 'Repository access'), ' elige ', h('b', {}, 'Only select repositories'), ' → ', h('code', {}, 'imothis'), '.'),
        h('li', {}, 'En ', h('b', {}, 'Permissions → Repository permissions'), ', busca ', h('b', {}, 'Contents'), ' y ponlo en ', h('b', {}, 'Read and write'), '.'),
        h('li', {}, 'Toca ', h('b', {}, 'Generate token'), ', copia la clave (empieza con ', h('code', {}, 'github_pat_'), ') y pégala arriba.'),
      )),
  ));
}

function logout() {
  if (isDirty() && !confirm('Tienes cambios sin publicar. ¿Salir igual y perderlos?')) return;
  store.del(TOKEN_KEY);
  S.gh = null; S.draft = null; S.base = null;
  renderLogin();
}

// ---------- Estructura ----------
function render() {
  const views = {
    products: viewProducts, sales: viewSales, categories: viewCategories, store: viewStore, backups: viewBackups,
    order: viewOrder, orders: viewOrders,
  };
  if (S.view === 'order' && !S.order) S.view = 'products';
  const y = window.scrollY;
  app.replaceChildren(
    h('header', { class: 'top' },
      h('div', { class: 'brand' },
        h('small', {}, 'Panel'),
        h('b', { class: 'display' }, S.draft.settings.storeName || 'Tienda')),
      h('div', { class: 'top-actions' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '../', target: '_blank', rel: 'noopener' }, 'Ver tienda', icon('ext', 14)),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: logout }, 'Salir'))),
    h('main', { class: 'main' }, views[S.view]()),
    h('div', { id: 'pubbar' }),
    nav(),
  );
  refreshBar();
  window.scrollTo(0, y);
}

function go(view) {
  if (S.view === view) return;
  S.view = view;
  window.scrollTo(0, 0);
  render();
}

function nav() {
  const tabs = [
    ['products', 'Prendas', 'shirt'],
    ['orders', 'Pedidos', 'box'],
    ['sales', 'Ofertas', 'tag'],
    ['categories', 'Categorías', 'grid'],
    ['store', 'Tienda', 'store'],
  ];
  const current = S.view === 'order' ? 'orders' : S.view === 'backups' ? 'store' : S.view;
  const active = activeOrders().length;
  return h('nav', { class: 'nav' }, tabs.map(([id, label, ic]) =>
    h('button', { 'aria-current': current === id ? 'page' : null, onclick: () => go(id) },
      h('span', { class: 'nav-ico' }, icon(ic, 22), id === 'orders' && active ? h('i', { class: 'nav-badge' }, active) : null),
      label)));
}

function refreshBar() {
  const slot = document.getElementById('pubbar');
  if (!slot) return;
  const dirty = isDirty();
  document.body.classList.toggle('has-pubbar', dirty || S.busy);
  const key = `${dirty}|${S.busy}`;
  if (slot.dataset.state === key && slot.firstChild) return; // sin cambios: no re-animar
  slot.dataset.state = key;
  if (!dirty && !S.busy) { slot.replaceChildren(); return; }
  slot.replaceChildren(h('div', { class: 'pubbar' },
    S.busy
      ? [h('span', { class: 'spinner', style: 'border-color:rgba(255,255,255,.25);border-top-color:#fff' }),
        h('div', { class: 'txt' }, 'Publicando…', h('small', {}, 'Subiendo fotos y catálogo'))]
      : [h('div', { class: 'txt' }, 'Cambios sin publicar', h('small', {}, 'Solo los ves tú hasta publicar')),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: discard }, 'Descartar'),
        h('button', { class: 'btn btn-primary btn-sm', onclick: () => publish() }, 'Publicar')],
  ));
}

function discard() {
  if (!confirm('¿Descartar todos los cambios sin publicar?')) return;
  S.draft = clone(S.base);
  S.pending.clear();
  render();
}

// ---------- Prendas ----------
function viewProducts() {
  const { products, categories } = S.draft;
  if (S.filter !== 'all' && !categories.some(c => c.id === S.filter)) S.filter = 'all';
  const list = products.filter(p => S.filter === 'all' || p.category === S.filter);
  const visible = products.filter(p => p.published).length;

  return h('section', {},
    h('div', { class: 'view-head' },
      h('h2', { class: 'display' }, 'Prendas'),
      h('span', { class: 'count' }, `${visible} visibles · ${products.length} en total`)),
    categories.length > 1 && h('div', { class: 'chips' },
      [{ id: 'all', label: 'Todas' }, ...categories].map(c =>
        h('button', { class: 'chip', 'aria-pressed': String(S.filter === c.id), onclick: () => { S.filter = c.id; render(); } }, c.label))),
    list.length
      ? h('ul', { class: 'list' }, list.map(productItem))
      : h('div', { class: 'empty' }, 'Todavía no hay prendas aquí.', h('br'), 'Toca «Nueva prenda» para subir la primera.'),
    h('button', { class: 'fab', onclick: () => openEditor(null) }, '+ Nueva prenda'),
  );
}

function productItem(p) {
  const all = S.draft.products;
  const i = all.indexOf(p);
  const cat = S.draft.categories.find(c => c.id === p.category);
  const move = d => {
    const j = i + d;
    if (j < 0 || j >= all.length) return;
    [all[i], all[j]] = [all[j], all[i]];
    render();
  };
  return h('li', { class: `item${p.published ? '' : ' is-off'}` },
    h('button', { class: 'item-main', onclick: () => openEditor(p.id), 'aria-label': `Editar ${p.name}` },
      h('img', { class: 'thumb', src: imgSrc(p.colors[0].images.front), alt: '', loading: 'lazy' }),
      h('div', { class: 'item-text' },
        h('div', { class: 'item-name' }, p.name || 'Sin nombre'),
        h('div', { class: 'item-sub' }, `${cat?.label ?? 'Sin categoría'} · ${money.format(p.price)}`,
          isOnSale(p) && h('span', { class: 'off' }, `−${discountPct(p)}%`)),
        h('div', { class: 'item-sizes' }, p.sizes.map(s => h('span', { class: `mini${s.stock > 0 ? '' : ' is-out'}` }, s.label))))),
    h('div', { class: 'item-side' },
      switchEl(p.published, v => { p.published = v; render(); toast(v ? 'Visible en la tienda (al publicar)' : 'Oculta de la tienda (al publicar)'); }, p.published ? 'Visible' : 'Oculta'),
      h('div', { class: 'reorder' },
        h('button', { class: 'icon-btn', 'aria-label': 'Subir', disabled: i === 0, onclick: () => move(-1) }, icon('up', 18)),
        h('button', { class: 'icon-btn', 'aria-label': 'Bajar', disabled: i === all.length - 1, onclick: () => move(1) }, icon('down', 18)))),
  );
}

function createCategoryInteractive() {
  const label = (prompt('Nombre de la nueva categoría (ej. Camisetas):') || '').trim();
  if (!label) return null;
  const sizesTxt = prompt('Tallas que suele tener (separadas por coma):', DEFAULT_SIZES.join(', ')) ?? DEFAULT_SIZES.join(', ');
  const cat = {
    id: uniqueId(label, new Set(S.draft.categories.map(c => c.id))),
    label,
    sizes: parseSizes(sizesTxt),
  };
  S.draft.categories.push(cat);
  return cat;
}

const parseSizes = txt => [...new Set(String(txt).split(',').map(s => s.trim().toUpperCase()).filter(Boolean))];

// ---------- Editor de prenda ----------
function openEditor(id) {
  const original = id ? S.draft.products.find(p => p.id === id) : null;
  const firstCat = S.draft.categories.find(c => c.id === S.filter) ?? S.draft.categories[0];
  const p = original ? clone(original) : normalizeProduct({
    name: '', category: firstCat?.id ?? '', price: 0,
    sizes: (firstCat?.sizes ?? DEFAULT_SIZES).map(label => ({ label, stock: 1 })),
    tags: ['nuevo'], published: true,
  });
  const startJson = JSON.stringify(p);
  let errors = {};
  let busyFace = null;
  let colorTouched = !!original;

  const ov = h('div', { class: 'editor', role: 'dialog', 'aria-modal': 'true' });
  document.body.append(ov);
  document.body.classList.add('no-scroll');
  const close = () => { ov.remove(); document.body.classList.remove('no-scroll'); };

  const cancel = () => {
    if (JSON.stringify(p) !== startJson && !confirm('¿Salir sin guardar los cambios de esta prenda?')) return;
    close();
  };

  const save = () => {
    errors = validateProduct(p, S.draft.categories);
    if (Object.keys(errors).length) {
      draw();
      toast(Object.values(errors)[0]);
      return;
    }
    if (original) {
      Object.assign(original, p);
    } else {
      p.id = uniqueId(p.name, new Set(S.draft.products.map(x => x.id)));
      S.draft.products.unshift(p);
    }
    close();
    render();
    toast('Guardado. Toca «Publicar» para subirlo a la tienda.', 3000);
  };

  const remove = () => {
    if (!confirm(`¿Eliminar "${p.name}" del catálogo? (Puedes recuperarla desde Respaldos)`)) return;
    S.draft.products = S.draft.products.filter(x => x.id !== original.id);
    close();
    render();
    toast('Prenda eliminada (al publicar).');
  };

  // size: talla con fotos propias (otra unidad de la misma prenda); sin size, las del color.
  async function pickPhoto(face, file, size = null) {
    if (!file) return;
    busyFace = size ? `${size.label}:${face}` : face;
    draw();
    try {
      const img = await prepareImage(file);
      const folder = `PRENDAS/${slugify(p.category || 'general').toUpperCase()}`;
      const rand = Math.random().toString(36).slice(2, 7);
      const tail = size ? `-${slugify(size.label)}` : '';
      const path = `${folder}/${slugify(p.name || 'prenda')}${tail}-${face}-${rand}.${img.ext}`;
      S.pending.set(path, img.blob);
      S.previews.set(path, URL.createObjectURL(img.blob));
      if (size) {
        size.images ??= { front: null, back: null };
        size.images[face] = path;
        if (!size.images.front) toast('Sube también la foto de frente de esta talla.', 3000);
        return;
      }
      p.colors[0].images[face] = path;
      if (face === 'front' && !colorTouched) p.colors[0].hex = img.color;
      if (!img.portrait) toast('Tip: las fotos verticales (prenda colgada) se ven mejor en la tienda.', 3500);
      delete errors.images;
    } catch (e) {
      toast(e.message);
    } finally {
      busyFace = null;
      draw();
    }
  }

  function photoTile(face, label, optional) {
    const path = p.colors[0].images[face];
    const input = h('input', { type: 'file', accept: 'image/*', onchange: e => pickPhoto(face, e.target.files[0]) });
    return h('label', { class: `photo${path ? ' has-img' : ''}` },
      input,
      path
        ? [h('img', { src: imgSrc(path), alt: label }), h('span', { class: 'tag' }, `${label} · cambiar`)]
        : h('span', { class: 'ph' }, h('b', {}, '+'), label, optional && h('small', {}, '(opcional)')),
      path && optional && h('button', {
        class: 'remove', type: 'button', 'aria-label': 'Quitar foto',
        onclick: e => { e.preventDefault(); p.colors[0].images[face] = null; draw(); },
      }, icon('x', 16)),
      busyFace === face && h('span', { class: 'busy' }, h('span', { class: 'spinner' })),
    );
  }

  function field(label, control, key) {
    return h('label', { class: `field${errors[key] ? ' has-error' : ''}` },
      h('span', {}, label), control, errors[key] && h('span', { class: 'error' }, errors[key]));
  }

  // Fotos propias de una talla (mini): frente y espalda, opcionales.
  function sizePhoto(s, face, label) {
    const path = s.images?.[face];
    const input = h('input', { type: 'file', accept: 'image/*', onchange: e => pickPhoto(face, e.target.files[0], s) });
    return h('label', { class: `photo mini${path ? ' has-img' : ''}`, title: `${label} talla ${s.label}` },
      input,
      path ? h('img', { src: imgSrc(path), alt: `${label} talla ${s.label}` }) : h('span', { class: 'ph' }, h('b', {}, '+'), label),
      path && h('button', {
        class: 'remove', type: 'button', 'aria-label': `Quitar foto ${label} de la talla ${s.label}`,
        onclick: e => {
          e.preventDefault();
          s.images[face] = null;
          if (!s.images.front && !s.images.back) delete s.images;
          draw();
        },
      }, icon('x', 14)),
      busyFace === `${s.label}:${face}` && h('span', { class: 'busy' }, h('span', { class: 'spinner' })),
    );
  }

  function sizesEditor() {
    const cat = S.draft.categories.find(c => c.id === p.category);
    const addInput = h('input', { class: 'input', placeholder: 'Otra talla (ej. 32, Única)', maxlength: 10 });
    const addSize = () => {
      const label = addInput.value.trim().toUpperCase();
      if (!label) return;
      if (p.sizes.some(s => s.label === label)) { toast('Esa talla ya está'); return; }
      p.sizes.push({ label, stock: 1 });
      delete errors.sizes;
      draw();
    };
    return h('div', { class: `field${errors.sizes ? ' has-error' : ''}` },
      h('span', {}, 'Tallas y unidades'),
      h('div', { class: 'sizes-ed' },
        p.sizes.map((s, i) => h('div', { class: `size-row${s.stock > 0 ? '' : ' is-out'}` },
          h('span', { class: 'lbl' }, s.label),
          h('span', { class: 'stock-txt' }, s.stock > 0 ? `${s.stock} disponible${s.stock === 1 ? '' : 's'}` : 'Agotada'),
          h('div', { class: 'stepper' },
            h('button', { type: 'button', 'aria-label': `Menos ${s.label}`, onclick: () => { s.stock = Math.max(0, s.stock - 1); draw(); } }, '−'),
            h('output', {}, s.stock),
            h('button', { type: 'button', 'aria-label': `Más ${s.label}`, onclick: () => { s.stock += 1; draw(); } }, '+')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Quitar talla ${s.label}`, onclick: () => { p.sizes.splice(i, 1); draw(); } }, icon('x', 16)),
          p.sizes.length > 1 && h('div', { class: 'size-photos' },
            h('span', {}, s.images ? 'Fotos de esta talla' : 'Fotos propias (opcional)'),
            sizePhoto(s, 'front', 'Frente'), sizePhoto(s, 'back', 'Espalda')),
        )),
        h('div', { class: 'add-size' },
          addInput,
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: addSize }, 'Agregar')),
        cat && h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: () => {
            // conserva unidades y fotos de las tallas que ya estaban
            p.sizes = cat.sizes.map(label => p.sizes.find(s => s.label === label) ?? { label, stock: 1 });
            draw();
          },
        }, `Usar tallas de ${cat.label}: ${cat.sizes.join(' · ')}`)),
      errors.sizes && h('span', { class: 'error' }, errors.sizes),
      h('span', { class: 'photo-help' }, 'Una talla en 0 aparece tachada en la tienda. Si una talla es otra unidad (ej. el mismo jean en 34), ponle sus propias fotos: la tienda las muestra al elegir esa talla.'));
  }

  function draw() {
    const scroll = ov.scrollTop;
    const cats = S.draft.categories;
    ov.replaceChildren(
      h('div', { class: 'editor-top' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: cancel }, 'Cancelar'),
        h('h2', {}, original ? 'Editar prenda' : 'Nueva prenda'),
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: save, disabled: !!busyFace }, 'Guardar')),
      h('div', { class: 'editor-body' },
        h('div', { class: 'photos' }, photoTile('front', 'Frente', false), photoTile('back', 'Espalda', true)),
        errors.images && h('span', { class: 'error' }, errors.images),
        h('p', { class: 'photo-help' }, 'Mejor: foto vertical, prenda colgada, fondo liso. Puedes tomarla con la cámara.'),
        h('div', { class: 'frame-links' },
          p.colors[0].images.front && h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: () => frameCheck(p.colors[0].images.front, p.id),
          }, 'Revisar encuadre'),
          p.colors[0].images.back && h('button', {
            class: 'btn btn-ghost btn-sm', type: 'button',
            onclick: () => frameCheck(p.colors[0].images.back, p.id),
          }, 'Encuadre espalda'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: downloadTemplatePng }, 'Plantilla')),

        field('Nombre', h('input', {
          class: 'input', value: p.name, placeholder: 'Ej. Polo Piqué Negro', maxlength: 60,
          oninput: e => { p.name = e.target.value; },
        }), 'name'),

        field('Categoría', h('select', {
          class: 'input',
          onchange: e => {
            if (e.target.value === '__new') {
              const cat = createCategoryInteractive();
              if (cat) p.category = cat.id;
            } else {
              p.category = e.target.value;
            }
            delete errors.category;
            draw();
          },
        },
        !cats.length && h('option', { value: '' }, 'Crea una categoría…'),
        cats.map(c => h('option', { value: c.id, selected: c.id === p.category }, c.label)),
        h('option', { value: '__new' }, '+ Nueva categoría…')), 'category'),

        h('div', { class: 'row' },
          field('Precio (COP)', moneyInput(p.price, n => { p.price = n; }), 'price'),
          field('Precio antes', moneyInput(p.compareAtPrice, n => { p.compareAtPrice = n || null; }, 'Opcional'), 'compareAtPrice')),

        h('div', { class: 'color-row' },
          field('Color', h('input', {
            class: 'input', value: p.colors[0].name, placeholder: 'Ej. Negro', maxlength: 30,
            oninput: e => { p.colors[0].name = e.target.value; },
          }), 'color'),
          h('input', {
            type: 'color', value: p.colors[0].hex, 'aria-label': 'Tono del color',
            oninput: e => { p.colors[0].hex = e.target.value; colorTouched = true; },
          })),

        sizesEditor(),

        h('div', { class: 'toggles' },
          switchEl(p.published, v => { p.published = v; },
            h('span', {}, 'Visible en la tienda', h('small', {}, 'Apágalo si no está disponible: no se mostrará.'))),
          switchEl(p.tags.includes('nuevo'), v => {
            p.tags = v ? [...new Set([...p.tags, 'nuevo'])] : p.tags.filter(t => t !== 'nuevo');
          }, h('span', {}, 'Etiqueta «Nuevo»', h('small', {}, 'Muestra un sello sobre el nombre.')))),

        original && h('button', { class: 'btn btn-danger btn-block', type: 'button', onclick: remove }, icon('trash', 16), 'Eliminar prenda'),
      ),
    );
    ov.scrollTop = scroll;
  }

  draw();
}

// ---------- Revisar encuadre ----------
// Muestra la foto recortada igual que en la tienda, con la plantilla encima y
// (opcional) otra prenda en transparencia para igualar tamaños.
const TEMPLATE_SRC = 'plantilla-fotos.svg';

function drawCover(canvas, img, W = 1200) {
  const H = Math.round(W * 4 / 3);
  canvas.width = W;
  canvas.height = H;
  const r = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const dw = img.naturalWidth * r, dh = img.naturalHeight * r;
  canvas.getContext('2d').drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

function frameCheck(path, currentId) {
  const o = { guides: true, store: false, ref: '' };
  const photo = h('canvas', { class: 'frame-photo' });
  const ref = h('canvas', { class: 'frame-ref', hidden: true });
  const guides = h('img', { class: 'frame-guides', src: TEMPLATE_SRC, alt: '' });
  const img = new Image();
  const others = S.draft.products.filter(x => x.id !== currentId && x.colors[0].images.front);

  const ov = h('div', { class: 'frame', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Revisar encuadre' });
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  const paint = () => {
    if (img.naturalWidth) (o.store ? drawFaded(photo, img, 1200) : drawCover(photo, img));
    guides.hidden = !o.guides;
  };
  const loadRef = id => {
    o.ref = id;
    ref.hidden = !id;
    if (!id) return;
    const x = S.draft.products.find(p => p.id === id);
    const ri = new Image();
    ri.onload = () => drawCover(ref, ri, 900);
    ri.src = imgSrc(x.colors[0].images.front);
  };
  img.onload = paint;
  img.src = imgSrc(path);

  const toggle = (label, key) => h('button', {
    class: 'chip', type: 'button', 'aria-pressed': String(o[key]),
    onclick: e => { o[key] = !o[key]; e.currentTarget.setAttribute('aria-pressed', String(o[key])); paint(); },
  }, label);

  ov.append(
    h('div', { class: 'frame-top' },
      h('b', {}, 'Revisar encuadre'),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: close }, 'Listo')),
    h('div', { class: 'frame-stage' }, photo, ref, guides),
    h('div', { class: 'chips frame-chips' },
      toggle('Guías', 'guides'),
      toggle('Como en la tienda', 'store')),
    others.length && h('label', { class: 'field' }, h('span', {}, 'Comparar con otra prenda'),
      h('select', { class: 'input', onchange: e => loadRef(e.target.value) },
        h('option', { value: '' }, 'Ninguna'),
        others.map(x => h('option', { value: x.id }, x.name)))),
    h('ul', { class: 'frame-tips' },
      h('li', {}, 'Gancho en el eje central, con la punta en la línea de arriba.'),
      h('li', {}, 'Hombros sobre la línea del 18% y el cuerpo dentro del recuadro punteado.'),
      h('li', {}, 'Borde de abajo en la franja verde: así se difumina igual que las demás.'),
      h('li', {}, 'Lo que cae en rojo se desvanece en la tienda.')),
  );
  document.body.append(ov);
}

async function downloadTemplatePng() {
  try {
    const img = new Image();
    img.src = TEMPLATE_SRC;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 1600;
    c.getContext('2d').drawImage(img, 0, 0, 1200, 1600);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    download('plantilla-fotos-oth-style.png', blob, 'image/png');
    toast('Plantilla descargada (1200 × 1600, fondo transparente)', 3000);
  } catch {
    window.open(TEMPLATE_SRC, '_blank', 'noopener');
  }
}

// ---------- Categorías ----------
function viewCategories() {
  const cats = S.draft.categories;
  const count = id => S.draft.products.filter(p => p.category === id).length;
  return h('section', {},
    h('div', { class: 'view-head' }, h('h2', { class: 'display' }, 'Categorías'), h('span', { class: 'count' }, cats.length)),
    h('p', { class: 'intro' }, 'Son las pestañas de la tienda. Solo se muestran las que tienen prendas visibles. Las tallas de aquí se usan como punto de partida al crear una prenda.'),
    h('div', { class: 'stack' }, cats.map((c, i) => h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('span', { class: 'meta' }, `${count(c.id)} prenda${count(c.id) === 1 ? '' : 's'}`),
        h('div', { class: 'card-actions' },
          h('button', { class: 'icon-btn', 'aria-label': 'Subir', disabled: i === 0, onclick: () => { [cats[i - 1], cats[i]] = [cats[i], cats[i - 1]]; render(); } }, icon('up', 18)),
          h('button', { class: 'icon-btn', 'aria-label': 'Bajar', disabled: i === cats.length - 1, onclick: () => { [cats[i + 1], cats[i]] = [cats[i], cats[i + 1]]; render(); } }, icon('down', 18)),
          h('button', {
            class: 'icon-btn', 'aria-label': 'Eliminar categoría',
            onclick: () => {
              if (count(c.id)) { toast('Primero mueve o elimina sus prendas.'); return; }
              if (!confirm(`¿Eliminar la categoría "${c.label}"?`)) return;
              S.draft.categories.splice(i, 1);
              render();
            },
          }, icon('trash', 18)))),
      h('label', { class: 'field' }, h('span', {}, 'Nombre'),
        h('input', { class: 'input', value: c.label, maxlength: 30, oninput: e => { c.label = e.target.value; refreshBar(); } })),
      h('label', { class: 'field' }, h('span', {}, 'Tallas (separadas por coma)'),
        h('input', {
          class: 'input', value: c.sizes.join(', '), autocapitalize: 'characters',
          onchange: e => { c.sizes = parseSizes(e.target.value); e.target.value = c.sizes.join(', '); refreshBar(); },
        })),
    ))),
    h('button', {
      class: 'btn btn-primary btn-block', style: 'margin-top:14px',
      onclick: () => { if (createCategoryInteractive()) { render(); toast('Categoría creada'); } },
    }, '+ Nueva categoría'),
  );
}

// ---------- Ofertas ----------
function viewSales() {
  const onSale = S.draft.products.filter(isOnSale);
  return h('section', {},
    h('div', { class: 'view-head' },
      h('h2', { class: 'display' }, 'Ofertas'),
      h('span', { class: 'count' }, `${onSale.length} rebajada${onSale.length === 1 ? '' : 's'}`)),
    h('p', { class: 'intro' }, 'Toda prenda con «precio antes» aparece en la pestaña roja «Ofertas» de la tienda, con su % de descuento.'),
    h('div', { class: 'stack' }, campaignCard(), bulkCard(), couponsCard()),
  );
}

function campaignCard() {
  const st = S.draft.settings;
  const sale = st.sale;
  const live = saleLive(st);
  const status = live ? ['Activa', 'is-on'] : sale.active ? ['Terminó', 'is-ended'] : ['Apagada', ''];
  const setEnd = ms => { sale.endsAt = ms ? new Date(Date.now() + ms).toISOString() : null; render(); };
  const H = 3600e3;

  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('b', {}, 'Campaña'), h('span', { class: `pill ${status[1]}` }, status[0])),
    h('div', { class: 'toggles flat' },
      switchEl(sale.active, v => { sale.active = v; render(); },
        h('span', {}, 'Activar campaña', h('small', {}, 'La cinta se pone roja con tu frase y la tienda abre en «Ofertas».')))),
    h('label', { class: 'field' }, h('span', {}, 'Frase de la campaña'),
      h('input', {
        class: 'input', value: sale.title, maxlength: 40, placeholder: 'Ej. Black Friday · hasta 40% off',
        oninput: e => { sale.title = e.target.value; refreshBar(); },
      })),
    h('label', { class: 'field' }, h('span', {}, 'Termina'),
      h('input', {
        class: 'input', type: 'datetime-local', value: toLocalInput(sale.endsAt),
        onchange: e => { sale.endsAt = fromLocalInput(e.target.value); render(); },
      })),
    h('div', { class: 'quick' },
      [['24 horas', 24 * H], ['3 días', 72 * H], ['1 semana', 168 * H], ['Sin fecha', 0]].map(([label, ms]) =>
        h('button', { class: 'chip', type: 'button', onclick: () => setEnd(ms) }, label))),
    h('p', { class: 'photo-help' }, sale.endsAt
      ? 'La tienda muestra la cuenta regresiva real hasta esa fecha y la campaña se apaga sola al terminar.'
      : 'Sin fecha: la cinta roja se queda hasta que apagues la campaña (sin cuenta regresiva).'),
  );
}

function bulkCard() {
  const b = S.bulk;
  const cats = S.draft.categories;
  if (b.cat !== 'all' && !cats.some(c => c.id === b.cat)) b.cat = 'all';
  const scope = () => S.draft.products.filter(p => b.cat === 'all' || p.category === b.cat);
  const baseOf = p => (p.compareAtPrice > p.price ? p.compareAtPrice : p.price);
  const sample = scope()[0];
  const example = h('p', { class: 'photo-help' });
  const paintExample = () => {
    example.textContent = sample && b.pct > 0
      ? `Ej.: ${sample.name} ${money.format(baseOf(sample))} → ${money.format(applyPct(baseOf(sample), b.pct))}`
      : '';
  };
  paintExample();

  const apply = () => {
    const list = scope();
    if (!(b.pct >= 1 && b.pct <= 90)) { toast('Pon un descuento entre 1% y 90%'); return; }
    if (!list.length) { toast('No hay prendas en esa categoría'); return; }
    if (!confirm(`¿Rebajar ${list.length} prenda${list.length === 1 ? '' : 's'} un ${b.pct}%?`)) return;
    for (const p of list) {
      const base = baseOf(p);
      p.compareAtPrice = base;
      p.price = applyPct(base, b.pct);
    }
    render();
    toast(`Listo: ${list.length} con −${b.pct}%. Toca «Publicar».`, 3000);
  };
  const clear = () => {
    const list = scope().filter(p => p.compareAtPrice);
    if (!list.length) { toast('No hay descuentos que quitar'); return; }
    if (!confirm(`¿Quitar el descuento a ${list.length} prenda${list.length === 1 ? '' : 's'}? Vuelven a su precio anterior.`)) return;
    for (const p of list) {
      if (p.compareAtPrice > p.price) p.price = p.compareAtPrice;
      p.compareAtPrice = null;
    }
    render();
    toast('Descuentos quitados. Toca «Publicar».', 3000);
  };

  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('b', {}, 'Descuento rápido')),
    h('p', { class: 'photo-help' }, 'Rebaja varias prendas a la vez. El precio de hoy pasa a «precio antes» y el nuevo se redondea a centenas.'),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', {}, 'Prendas'),
        h('select', { class: 'input', onchange: e => { b.cat = e.target.value; render(); } },
          h('option', { value: 'all', selected: b.cat === 'all' }, 'Todas'),
          cats.map(c => h('option', { value: c.id, selected: b.cat === c.id }, c.label)))),
      h('label', { class: 'field' }, h('span', {}, 'Descuento'),
        h('div', { class: 'suffix' },
          h('input', {
            class: 'input', inputmode: 'numeric', value: b.pct || '', maxlength: 2,
            oninput: e => {
              e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2);
              b.pct = Number(e.target.value) || 0;
              paintExample();
            },
          })))),
    example,
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: clear }, 'Quitar'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: apply }, 'Aplicar')),
  );
}

function couponsCard() {
  const coupons = S.draft.coupons;
  const codes = localCodes();
  const describe = c => [
    c.type === 'percent' ? `${c.value}% off` : `${money.format(c.value)} off`,
    c.minTotal ? `desde ${money.format(c.minTotal)}` : null,
    c.endsAt ? `${couponExpired(c) ? 'venció' : 'hasta'} el ${shortDate(c.endsAt)}` : 'sin vencimiento',
  ].filter(Boolean).join(' · ');

  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('b', {}, 'Cupones'), h('span', { class: 'meta' }, coupons.length || '')),
    h('p', { class: 'photo-help' }, 'El cliente escribe el código en su bolsa y ve el descuento al instante. Al pedir por WhatsApp te llega el código usado.'),
    coupons.map((c, i) => h('div', { class: `coupon-row${c.active && !couponExpired(c) ? '' : ' is-off'}` },
      h('div', { class: 'coupon-txt' },
        h('b', { class: 'code' }, codes[c.codeHash] || c.codeHint),
        h('small', {}, describe(c))),
      switchEl(c.active, v => { c.active = v; render(); }, ''),
      h('button', {
        class: 'icon-btn', type: 'button', 'aria-label': 'Eliminar cupón',
        onclick: () => {
          if (!confirm(`¿Eliminar el cupón ${codes[c.codeHash] || c.codeHint}?`)) return;
          coupons.splice(i, 1);
          render();
        },
      }, icon('trash', 18)))),
    S.couponForm
      ? couponForm()
      : h('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onclick: () => { S.couponForm = { code: '', type: 'percent', value: 10, minTotal: 0, endsAt: null }; render(); },
      }, '+ Nuevo cupón'),
  );
}

function couponForm() {
  const f = S.couponForm;
  const codeInput = h('input', {
    class: 'input code-input', value: f.code, maxlength: 20, placeholder: 'Ej. BIENVENIDO10',
    autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false',
    oninput: e => { f.code = normalizeCode(e.target.value); e.target.value = f.code; },
  });
  const random = () => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    f.code = `IMO${Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join('')}`;
    codeInput.value = f.code;
  };
  const create = () => {
    const code = normalizeCode(f.code);
    if (code.length < 4) { toast('El código debe tener al menos 4 letras o números'); return; }
    if (!(f.value > 0)) { toast('Ponle el valor del descuento'); return; }
    if (f.type === 'percent' && f.value > 90) { toast('Máximo 90%'); return; }
    const hash = couponHash(code);
    if (S.draft.coupons.some(c => c.codeHash === hash)) { toast('Ya existe un cupón con ese código'); return; }
    S.draft.coupons.push(normalizeCoupon({
      codeHash: hash, codeHint: codeHint(code), type: f.type, value: f.value,
      minTotal: f.minTotal, endsAt: f.endsAt, active: true,
    }));
    rememberCode(hash, code);
    S.couponForm = null;
    render();
    toast(`Cupón ${code} creado. Toca «Publicar».`, 3500);
  };

  return h('div', { class: 'coupon-form' },
    h('label', { class: 'field' }, h('span', {}, 'Código'),
      h('div', { class: 'phrase' }, codeInput,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: random }, 'Generar'))),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', {}, 'Tipo'),
        h('select', { class: 'input', onchange: e => { f.type = e.target.value; f.value = f.type === 'percent' ? 10 : 10000; render(); } },
          h('option', { value: 'percent', selected: f.type === 'percent' }, '% del total'),
          h('option', { value: 'amount', selected: f.type === 'amount' }, 'Valor fijo ($)'))),
      h('label', { class: 'field' }, h('span', {}, 'Descuento'),
        f.type === 'percent'
          ? h('div', { class: 'suffix' }, h('input', {
            class: 'input', inputmode: 'numeric', value: f.value || '', maxlength: 2,
            oninput: e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 2); f.value = Number(e.target.value) || 0; },
          }))
          : moneyInput(f.value, n => { f.value = n; }))),
    h('div', { class: 'row' },
      h('label', { class: 'field' }, h('span', {}, 'Compra mínima'), moneyInput(f.minTotal, n => { f.minTotal = n; }, 'Opcional')),
      h('label', { class: 'field' }, h('span', {}, 'Vence'),
        h('input', {
          class: 'input', type: 'date', value: f.endsAt ? toLocalInput(f.endsAt).slice(0, 10) : '',
          onchange: e => { f.endsAt = e.target.value ? new Date(`${e.target.value}T23:59:59`).toISOString() : null; },
        }))),
    h('p', { class: 'photo-help' }, 'Anota el código: en la página pública queda oculto y solo este dispositivo lo recuerda.'),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { S.couponForm = null; render(); } }, 'Cancelar'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: create }, 'Crear cupón')),
  );
}

// ---------- Tienda (nombre, WhatsApp, cinta) ----------
function viewStore() {
  const st = S.draft.settings;
  const preview = h('div', { class: 'preview-marquee' });
  const paintPreview = () => {
    const run = h('span');
    const list = st.marquee.filter(t => t.trim());
    for (let r = 0; r < 3; r++) for (const t of (list.length ? list : ['(vacía)'])) run.append(t, h('i', {}, '✦'));
    preview.replaceChildren(h('div', {}, run, run.cloneNode(true)));
  };
  paintPreview();

  return h('section', {},
    h('div', { class: 'view-head' }, h('h2', { class: 'display' }, 'Tienda')),
    h('div', { class: 'stack' },
      h('div', { class: 'card' },
        h('label', { class: 'field' }, h('span', {}, 'WhatsApp para pedidos'),
          h('input', {
            class: 'input', inputmode: 'tel', value: st.whatsapp, placeholder: 'Ej. 573001234567', maxlength: 16,
            oninput: e => { st.whatsapp = e.target.value.replace(/\D/g, ''); refreshBar(); },
            onchange: e => {
              if (/^3\d{9}$/.test(st.whatsapp)) st.whatsapp = `57${st.whatsapp}`; // celular colombiano sin indicativo
              e.target.value = st.whatsapp;
              refreshBar();
            },
          })),
        h('p', { class: 'photo-help', style: 'margin-top:0' }, st.whatsapp
          ? 'Los pedidos de la bolsa llegan a este número.'
          : 'Sin número, el botón «Finalizar pedido» dice «Próximamente».')),
      h('div', { class: 'label', style: 'margin-top:8px' }, 'Cinta'),
      h('p', { class: 'intro', style: 'margin:0' }, 'La franja con texto que corre abajo en la tienda. Durante una campaña de ofertas se pone roja.'),
      preview,
      h('div', { class: 'card' },
        st.marquee.map((t, i) => h('div', { class: 'phrase' },
          h('input', {
            class: 'input', value: t, maxlength: 50, placeholder: 'Frase',
            oninput: e => { st.marquee[i] = e.target.value; paintPreview(); refreshBar(); },
          }),
          h('button', { class: 'icon-btn', 'aria-label': 'Quitar frase', onclick: () => { st.marquee.splice(i, 1); render(); } }, icon('trash', 18)))),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { st.marquee.push(''); render(); } }, '+ Agregar frase')),
      h('div', { class: 'card' },
        h('label', { class: 'field' }, h('span', {}, 'Nombre de la tienda'),
          h('input', {
            class: 'input', value: st.storeName, maxlength: 30,
            oninput: e => { st.storeName = e.target.value; refreshBar(); },
          }))),
      h('div', { class: 'toggles' },
        switchEl(st.shuffle, v => { st.shuffle = v; refreshBar(); },
          h('span', {}, 'Orden aleatorio', h('small', {}, 'Cada visitante ve las prendas en otro orden, así no todos ven primero la misma. Apágalo para usar el orden de «Prendas».')))),
      h('button', { class: 'backup', onclick: () => go('backups') },
        h('div', {}, h('b', {}, 'Respaldos del catálogo'), h('small', {}, `Las últimas ${CONFIG.catalogBackups} versiones, por si algo sale mal`)),
        icon('history', 20)),
    ),
  );
}

// ---------- Respaldos ----------
function viewBackups() {
  const wrap = h('div', { class: 'stack' }, h('div', { class: 'loading', style: 'min-height:120px' }, h('span', { class: 'spinner' })));
  if (!S.backups) {
    S.gh.list('data/backups').then(items => {
      S.backups = items.filter(f => f.name.endsWith('.json')).sort((a, b) => b.name.localeCompare(a.name));
      if (S.view === 'backups') render();
    }).catch(e => { wrap.replaceChildren(h('p', { class: 'error' }, e.message)); });
  } else {
    wrap.replaceChildren(...(S.backups.length
      ? S.backups.map(f => h('div', { class: 'backup' },
        h('div', {}, h('b', {}, backupDate(f.name)), h('small', {}, 'Versión anterior a esa publicación')),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => restore(f) }, 'Restaurar')))
      : [h('div', { class: 'empty' }, 'Aún no hay respaldos.', h('br'), 'Se crea uno cada vez que publicas.')]));
  }
  return h('section', {},
    h('div', { class: 'view-head' }, h('h2', { class: 'display' }, 'Respaldos')),
    h('p', { class: 'intro' }, `Cada vez que publicas se guarda la versión anterior del catálogo. Se conservan las últimas ${CONFIG.catalogBackups}; las más viejas se borran solas.`),
    wrap);
}

function backupDate(name) {
  const m = name.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/);
  if (!m) return name;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return d.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
}

async function restore(file) {
  if (isDirty() && !confirm('Tienes cambios sin publicar que se perderán. ¿Continuar?')) return;
  try {
    const text = await S.gh.readText(file.path);
    S.draft = normalizeCatalog(JSON.parse(text));
    S.pending.clear();
    S.view = 'products';
    render();
    toast('Versión cargada. Revísala y toca «Publicar» para aplicarla.', 3500);
  } catch (e) {
    toast(e.message, 4000);
  }
}

// Las fotos nuevas toman su nombre final (carpeta de la categoría + id de la
// prenda) al publicar, por si se subieron antes de escribir el nombre.
function renamePendingPhotos() {
  for (const p of S.draft.products) {
    const sets = [[p.colors[0].images, ''], ...p.sizes.filter(s => s.images).map(s => [s.images, `-${slugify(s.label)}`])];
    for (const [images, suffix] of sets) {
      for (const face of ['front', 'back']) {
        const path = images[face];
        if (!path || !S.pending.has(path)) continue;
        const ext = path.split('.').pop();
        const rand = Math.random().toString(36).slice(2, 7);
        const next = `PRENDAS/${slugify(p.category).toUpperCase()}/${p.id}${suffix}-${face}-${rand}.${ext}`;
        S.pending.set(next, S.pending.get(path));
        S.previews.set(next, S.previews.get(path));
        S.pending.delete(path);
        images[face] = next;
      }
    }
  }
}

// Todas las fotos de una prenda: las del color y las propias de cada talla.
const productPhotos = p => [p.colors[0].images, ...p.sizes.map(s => s.images).filter(Boolean)]
  .flatMap(img => [img.front, img.back]).filter(Boolean);

// ---------- Pedido (desde el enlace de WhatsApp) ----------
// Los precios salen del catálogo, no del mensaje: eso es lo que se cobra.
function orderLines(order) {
  return order.items.map(it => {
    const p = S.draft.products.find(x => x.id === it.productId);
    const sizeExists = !!p?.sizes.some(s => s.label === it.size);
    return { ...it, p, sizeExists, stock: p ? stockOf(p, it.size) : 0 };
  });
}

function orderTotals(order, lines) {
  const subtotal = lines.reduce((n, l) => n + (l.p ? l.p.price * l.qty : 0), 0);
  let discount = 0, couponMsg = '';
  if (order.coupon) {
    const { coupon, error } = findCoupon(S.draft.coupons, order.coupon);
    if (error) couponMsg = `${error}: no se aplica`;
    else if (subtotal < coupon.minTotal) couponMsg = `Pide mínimo ${money.format(coupon.minTotal)}: no se aplica`;
    else {
      discount = couponDiscount(coupon, subtotal);
      couponMsg = coupon.type === 'percent' ? `${coupon.value}% de descuento` : `${money.format(coupon.value)} de descuento`;
    }
  }
  return { subtotal, discount, total: subtotal - discount, couponMsg };
}

const fmtDateTime = ms => new Date(ms).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

// Pedido abierto: si ya está en el registro se muestra su estado; si no
// (recién llegado por WhatsApp), se revisa contra el catálogo para aceptarlo.
function viewOrder() {
  const rec = S.orders.orders.find(r => r.id === S.order.id);
  return rec ? viewOrderRecord(rec) : viewOrderCheck(S.order);
}

function orderHead(id, pill) {
  return h('div', { class: 'view-head' },
    h('h2', { class: 'display' }, 'Pedido'),
    h('div', { class: 'order-head' }, h('span', { class: 'order-id' }, `#${id}`), pill));
}

const statusPill = st => h('span', { class: `pill st-${st}` }, ORDER_STATUS[st]);

function viewOrderCheck(o) {
  const lines = orderLines(o);
  const t = orderTotals(o, lines);
  const units = lines.filter(l => l.p && l.sizeExists).reduce((n, l) => n + l.qty, 0);
  const endsAt = S.draft.settings.sale.endsAt ? Date.parse(S.draft.settings.sale.endsAt) : 0;
  const saleEndedSince = o.t && endsAt > o.t && endsAt < Date.now();

  const problem = l => {
    if (!l.p) return 'Esta prenda ya no está en el catálogo';
    if (!l.sizeExists) return `La talla ${l.size} ya no existe`;
    if (l.stock <= 0) return `Sin unidades en talla ${l.size}`;
    if (l.stock < l.qty) return `Solo queda${l.stock === 1 ? '' : 'n'} ${l.stock} en talla ${l.size}`;
    if (!l.p.published) return 'Está oculta en la tienda';
    return null;
  };

  return h('section', {},
    orderHead(o.id, h('span', { class: 'pill is-new' }, 'Nuevo')),
    o.t && h('p', { class: 'intro' }, `Hecho el ${fmtDateTime(o.t)}`),
    h('div', { class: 'stack' },
      h('div', { class: 'card' },
        lines.map((l, i) => {
          const issue = problem(l);
          return orderLine(l.p, l.p?.name ?? (l.productId.startsWith('?') ? 'Prenda que ya no existe' : l.productId), l.size, l.qty, l.p ? l.p.price * l.qty : null,
            issue ? h('small', { class: 'warn' }, issue) : h('small', { class: 'ok' }, `Hay ${l.stock} en talla ${l.size}`),
            qtyControl(o.items, o.items[i], render));
        }),
        h('p', { class: 'photo-help', style: 'margin:0' }, '¿Al final se lleva menos? Ajusta aquí antes de aceptar.')),
      orderSumCard(t.subtotal, o.coupon, t.discount, t.couponMsg, t.total,
        'Cobra este total, no el del mensaje: aquí los precios salen de tu catálogo y nadie los puede editar.',
        saleEndedSince && h('p', { class: 'warn' }, 'La campaña de ofertas terminó después de este pedido: si una prenda volvió a su precio normal, decide si le respetas el de oferta.')),
      h('button', { class: 'btn btn-primary btn-block', disabled: !units || S.busy, onclick: () => acceptOrder(o) }, 'Aceptar pedido'),
      h('p', { class: 'photo-help', style: 'margin:0;text-align:center' }, 'Aparta las prendas (descuenta del stock) y queda «Por pagar» en Pedidos. Si una prenda se queda sin unidades, se oculta de la tienda.'),
      h('button', { class: 'btn btn-ghost btn-block', onclick: closeOrder }, 'Ahora no'),
    ),
  );
}

function viewOrderRecord(r) {
  const steps = ['pendiente', 'pagado', 'enviado', 'entregado'];
  const reached = steps.indexOf(r.status);
  const when = st => r.history.filter(x => x.status === st).pop()?.at;
  const next = {
    pendiente: ['pagado', 'Ya pagó ✓'],
    pagado: ['enviado', 'Marcar enviado'],
    enviado: ['entregado', 'Marcar entregado ✓'],
  }[r.status];
  const open = r.status === 'pendiente' || r.status === 'pagado';
  const editing = S.editing?.id === r.id ? S.editing : null;
  const items = editing ? editing.items : r.items;
  const subtotal = items.reduce((n, i) => n + i.price * i.qty, 0);
  const discount = editing ? recomputeDiscount(r, subtotal) : r.discount;
  const edits = r.history.filter(x => x.status === 'editado');

  return h('section', {},
    orderHead(r.id, statusPill(r.status)),
    h('p', { class: 'intro' }, [r.t && `Hecho el ${fmtDateTime(r.t)}`, r.at && `aceptado el ${fmtDateTime(Date.parse(r.at))}`].filter(Boolean).join(' · ')),
    r.status === 'cancelado'
      ? h('div', { class: 'banner is-off' }, h('b', {}, 'Cancelado'), h('span', {}, 'Las prendas volvieron al stock.'))
      : h('ol', { class: 'steps' }, steps.map((st, i) => h('li', { class: i <= reached ? 'is-done' : '' },
        h('b', {}, ORDER_STATUS[st]), when(st) && h('small', {}, fmtDateTime(Date.parse(when(st))))))),
    h('div', { class: 'stack' },
      h('div', { class: `card${editing ? ' is-editing' : ''}` },
        items.map(i => {
          const p = S.draft.products.find(x => x.id === i.productId);
          return orderLine(p, i.name, i.size, i.qty, i.price * i.qty, null,
            editing ? qtyControl(editing.items, i, render) : null);
        }),
        edits.length ? h('p', { class: 'photo-help', style: 'margin:0' },
          edits.map(e => `${fmtDateTime(Date.parse(e.at))}: ${e.note}`).join(' · ')) : null),
      orderSumCard(subtotal, r.coupon, discount, '', subtotal - discount,
        editing ? 'Lo que quitas vuelve al stock al guardar.'
          : r.status === 'pendiente' ? 'Antes de marcarlo pagado, revisa en tu app del banco que la plata llegó. No te fíes de capturas.' : null),

      editing
        ? [h('button', { class: 'btn btn-primary btn-block', disabled: S.busy, onclick: () => saveOrderEdit(r) }, 'Guardar cambios'),
          h('button', { class: 'btn btn-ghost btn-block', onclick: () => { S.editing = null; render(); } }, 'No cambiar nada')]
        : [
          next && h('button', { class: 'btn btn-primary btn-block', disabled: S.busy, onclick: () => setOrderStatus(r, next[0]) }, next[1]),
          open && h('button', {
            class: 'btn btn-ghost btn-block', disabled: S.busy,
            onclick: () => { S.editing = { id: r.id, items: r.items.map(i => ({ ...i, max: i.qty })) }; render(); },
          }, 'Se lleva menos: editar pedido'),
          open && h('button', {
            class: 'btn btn-danger btn-block', disabled: S.busy, onclick: () => cancelOrder(r),
          }, 'Cancelar pedido (devuelve el stock)'),
          h('button', { class: 'btn btn-ghost btn-block', onclick: closeOrder }, 'Ver todos los pedidos'),
        ],
    ),
  );
}

// Descuento del cupón al cambiar el subtotal: se recalcula con el cupón si
// sigue vigente; si ya venció, se reduce en proporción.
function recomputeDiscount(r, subtotal) {
  if (!r.coupon) return 0;
  const { coupon } = findCoupon(S.draft.coupons, r.coupon);
  if (coupon) return couponDiscount(coupon, subtotal);
  const before = r.items.reduce((n, i) => n + i.price * i.qty, 0);
  return before ? Math.round((r.discount * subtotal) / before) : 0;
}

// Guardar edición: devuelve al stock lo que se quitó y actualiza el pedido.
async function saveOrderEdit(r) {
  const ed = S.editing;
  if (!ed || S.busy) return;
  const back = r.items.map(i => {
    const now = ed.items.find(x => x.productId === i.productId && x.size === i.size);
    return { ...i, back: i.qty - (now?.qty ?? 0) };
  }).filter(i => i.back > 0);
  if (!back.length) { S.editing = null; render(); return; }

  const subtotal = ed.items.reduce((n, i) => n + i.price * i.qty, 0);
  const discount = recomputeDiscount(r, subtotal);
  const total = subtotal - discount;
  const note = `quitó ${back.map(i => `${i.back} × ${i.name} (${i.size})`).join(', ')}`;
  if (!confirm(`Pedido #${r.id}: se ${note}.\nVuelve al stock y el nuevo total es ${money.format(total)}.`)) return;

  const before = clone(S.draft);
  for (const i of back) {
    const p = S.draft.products.find(x => x.id === i.productId);
    const s = p?.sizes.find(x => x.label === i.size);
    if (s) s.stock += i.back;
    if (p && r.hidden.includes(p.id) && !p.published && totalStock(p) > 0) p.published = true;
  }
  const items = ed.items.map(({ max, ...rest }) => rest);
  const ok = await publish(`Pedido #${r.id} editado (${note})`, {
    backup: false,
    orders: list => {
      const x = list.find(o => o.id === r.id);
      if (!x) return;
      Object.assign(x, { items, discount, total });
      x.history.push({ status: 'editado', at: new Date().toISOString(), note: `Se ${note}` });
    },
  });
  if (!ok) { S.draft = before; render(); return; }
  S.editing = null;
  render();
  toast(`Pedido actualizado: ${money.format(total)}`, 3000);
}

function orderLine(p, name, size, qty, price, note, ctl) {
  return h('div', { class: 'order-line' },
    p ? h('img', { class: 'thumb', src: imgSrc(p.colors[0].images.front), alt: '' }) : h('div', { class: 'thumb' }),
    h('div', { class: 'order-txt' },
      h('b', {}, name),
      h('small', {}, `Talla ${size} · ${qty} unidad${qty === 1 ? '' : 'es'}`),
      note,
      ctl),
    h('span', { class: 'order-price' }, price == null ? '—' : money.format(price)));
}

// − / + / quitar una línea. «+» no pasa de lo que se pidió originalmente.
function qtyControl(list, it, onChange) {
  const max = it.max ?? it.qty;
  return h('div', { class: 'qty' },
    h('button', { type: 'button', 'aria-label': 'Una menos', disabled: it.qty <= 1, onclick: () => { it.qty -= 1; onChange(); } }, '−'),
    h('output', {}, it.qty),
    h('button', { type: 'button', 'aria-label': 'Una más', disabled: it.qty >= max, onclick: () => { it.qty += 1; onChange(); } }, '+'),
    h('button', {
      type: 'button', class: 'qty-remove', disabled: list.length <= 1,
      onclick: () => { list.splice(list.indexOf(it), 1); onChange(); },
    }, 'Quitar'));
}

function orderSumCard(subtotal, coupon, discount, couponMsg, total, help, extra) {
  return h('div', { class: 'card order-sum' },
    coupon ? h('div', { class: 'sum' }, h('span', {}, 'Subtotal'), h('span', {}, money.format(subtotal))) : null,
    coupon && h('div', { class: `sum${discount ? ' is-sale' : ' is-bad'}` },
      h('span', {}, `Cupón ${coupon}`, couponMsg && h('small', {}, couponMsg)),
      h('span', {}, discount ? `−${money.format(discount)}` : '$ 0')),
    h('div', { class: 'sum total' }, h('span', {}, 'Total a cobrar'), h('span', {}, money.format(total))),
    help && h('p', { class: 'photo-help', style: 'margin:0' }, help),
    extra);
}

function closeOrder() {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  S.order = null;
  S.orderFromLink = false;
  S.editing = null;
  go('orders');
}

// Abre lo que se pegó en «Abrir pedido»: el mensaje del cliente, solo el
// código IMO-…, un enlace viejo o el número de un pedido ya aceptado.
function openPasted(text) {
  const r = findOrderInText(text, S.draft.products);
  if (r.error) { toast(r.error, 4500); return; }
  if (r.id) {
    if (S.orders.orders.some(o => o.id === r.id)) openOrder(r.id);
    else toast(`El pedido #${r.id} aún no está aceptado: pega el mensaje con el código IMO-…`, 4500);
    return;
  }
  // Si ya estaba aceptado, viewOrder muestra el registro (no descuenta dos veces).
  for (const it of r.order.items) it.max = it.qty;
  S.order = r.order;
  S.orderFromLink = true;
  S.editing = null;
  S.view = 'order';
  window.scrollTo(0, 0);
  render();
}

async function pasteOrder() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch { /* sin permiso: queda la casilla */ }
  if (text.trim()) openPasted(text);
  else document.getElementById('orderPaste')?.focus();
}

function openOrderCard() {
  const input = h('textarea', {
    id: 'orderPaste', class: 'input', rows: 2, autocomplete: 'off', spellcheck: 'false',
    placeholder: 'Pega aquí el mensaje del cliente o el código IMO-…',
  });
  return h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('b', {}, 'Abrir pedido')),
    h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: pasteOrder }, 'Pegar pedido de WhatsApp'),
    input,
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => openPasted(input.value) }, 'Abrir'),
    h('p', { class: 'photo-help', style: 'margin:0' },
      'En WhatsApp mantén presionado el mensaje del cliente → Copiar, y toca «Pegar pedido». Sirve el mensaje entero o solo el código. Con el número (#7KX2QH) abres pedidos ya aceptados.'));
}

function openOrder(id) {
  S.order = { id };
  S.orderFromLink = false;
  S.editing = null;
  S.view = 'order';
  window.scrollTo(0, 0);
  render();
}

// Aceptar: aparta las prendas (stock) y crea el registro «Por pagar».
async function acceptOrder(o) {
  if (S.busy) return;
  try {
    S.orders = await loadOrders(); // por si ya lo aceptaste desde otro dispositivo
  } catch (e) { toast(e.message, 4000); return; }
  if (S.orders.orders.some(r => r.id === o.id)) { render(); toast('Este pedido ya estaba aceptado.'); return; }

  const lines = orderLines(o).filter(l => l.p && l.sizeExists);
  if (!lines.length) return;
  const t = orderTotals(o, lines);
  const units = lines.reduce((n, l) => n + l.qty, 0);
  const short = lines.filter(l => l.stock < l.qty);
  const msg = [
    `¿Aceptar el pedido #${o.id} por ${money.format(t.total)}?`,
    `Se apartan ${units} unidad${units === 1 ? '' : 'es'} del stock y queda «Por pagar».`,
    short.length ? `\nOjo: no hay stock suficiente de ${short.map(l => `${l.p.name} (${l.size})`).join(', ')}.` : '',
    isDirty() ? '\nTambién se publicarán los otros cambios que tienes sin publicar.' : '',
  ].join('\n');
  if (!confirm(msg)) return;

  const before = clone(S.draft);
  const hidden = [];
  for (const l of lines) {
    const s = l.p.sizes.find(x => x.label === l.size);
    s.stock = Math.max(0, s.stock - l.qty);
  }
  for (const p of new Set(lines.map(l => l.p))) {
    if (totalStock(p) === 0 && p.published) { p.published = false; hidden.push(p.id); }
  }
  const now = new Date().toISOString();
  const record = {
    id: o.id, t: o.t, at: now, status: 'pendiente',
    items: lines.map(l => ({ productId: l.p.id, name: l.p.name, size: l.size, qty: l.qty, price: l.p.price })),
    coupon: o.coupon && t.discount ? o.coupon : '', discount: t.discount, total: t.total,
    hidden, history: [{ status: 'pendiente', at: now }],
  };

  const ok = await publish(`Pedido #${o.id} aceptado (${units} unidad${units === 1 ? '' : 'es'})`, {
    backup: false,
    orders: list => { if (!list.some(r => r.id === o.id)) list.push(record); },
  });
  if (!ok) { S.draft = before; render(); return; } // no se descontó nada: se puede reintentar
  toast(hidden.length ? 'Pedido aceptado ✓ Una prenda se agotó y ya no aparece.' : 'Pedido aceptado ✓ Stock apartado.', 3500);
}

// Cambiar estado (Pagado / Enviado): solo toca el registro, no el catálogo.
async function setOrderStatus(r, status) {
  if (S.busy) return;
  S.busy = true;
  refreshBar();
  try {
    const fresh = await loadOrders();
    const x = fresh.orders.find(o => o.id === r.id);
    if (!x) throw new Error('No encontré ese pedido en el registro.');
    x.status = status;
    x.history.push({ status, at: new Date().toISOString() });
    await S.gh.commit(`Pedido #${r.id}: ${ORDER_STATUS[status].toLowerCase()}`,
      [{ path: ORDERS_PATH, text: `${JSON.stringify(fresh, null, 2)}\n` }]);
    S.orders = fresh;
    toast(`Pedido #${r.id}: ${ORDER_STATUS[status]} ✓`);
  } catch (e) {
    toast(`No se pudo guardar: ${e.message}`, 5000);
  } finally {
    S.busy = false;
    render();
  }
}

// Cancelar: devuelve el stock y vuelve a mostrar lo que se ocultó por agotarse.
async function cancelOrder(r) {
  if (S.busy || !confirm(`¿Cancelar el pedido #${r.id}? Las prendas vuelven al stock.`)) return;
  const before = clone(S.draft);
  for (const i of r.items) {
    const p = S.draft.products.find(x => x.id === i.productId);
    const s = p?.sizes.find(x => x.label === i.size);
    if (s) s.stock += i.qty;
    if (p && r.hidden.includes(p.id) && !p.published && totalStock(p) > 0) p.published = true;
  }
  const ok = await publish(`Pedido #${r.id} cancelado (stock devuelto)`, {
    backup: false,
    orders: list => {
      const x = list.find(o => o.id === r.id);
      if (x) { x.status = 'cancelado'; x.history.push({ status: 'cancelado', at: new Date().toISOString() }); }
    },
  });
  if (!ok) { S.draft = before; render(); return; }
  toast('Pedido cancelado. Stock devuelto.');
}

// ---------- Ventas entregadas ----------
// Los pedidos viven en data/pedidos.json (en GitHub). Este resumen y la
// descarga sirven para llevar cuentas o pasarlos después a otra base de datos.
const deliveredAt = o => o.history.filter(x => x.status === 'entregado').pop()?.at ?? null;
const localStamp = v => (v ? toLocalInput(typeof v === 'number' ? new Date(v).toISOString() : v).replace('T', ' ') : '');

function salesCard(all) {
  const delivered = all.filter(o => o.status === 'entregado');
  const month = new Date();
  month.setDate(1); month.setHours(0, 0, 0, 0);
  const thisMonth = delivered.filter(o => Date.parse(deliveredAt(o)) >= month.getTime());
  const sum = list => list.reduce((n, o) => n + o.total, 0);
  const monthName = month.toLocaleDateString('es-CO', { month: 'long' });

  return h('div', { class: 'card sales' },
    h('div', { class: 'card-head' }, h('b', {}, 'Ventas entregadas'), h('span', { class: 'meta' }, monthName)),
    h('div', { class: 'sales-big' }, money.format(sum(thisMonth))),
    h('small', { class: 'muted' },
      `${thisMonth.length} pedido${thisMonth.length === 1 ? '' : 's'} este mes · ${money.format(sum(delivered))} en total (${delivered.length})`),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-ghost btn-sm', disabled: !delivered.length, onclick: () => exportSalesCsv(delivered) }, 'Descargar Excel'),
      h('button', { class: 'btn btn-ghost btn-sm', disabled: !all.length, onclick: exportOrdersJson }, 'Descargar todo (JSON)')),
  );
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Una fila por prenda vendida. Separado por «;» y con BOM para que Excel en
// español lo abra bien con tildes.
function exportSalesCsv(delivered) {
  const cell = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['pedido', 'fecha_pedido', 'fecha_entrega', 'prenda_id', 'prenda', 'talla', 'cantidad',
    'precio_unitario', 'subtotal_linea', 'cupon', 'descuento_pedido', 'total_pedido']];
  for (const o of [...delivered].sort((a, b) => (a.t ?? 0) - (b.t ?? 0))) {
    for (const i of o.items) {
      rows.push([o.id, localStamp(o.t), localStamp(deliveredAt(o)), i.productId, i.name, i.size, i.qty,
        i.price, i.price * i.qty, o.coupon, o.discount, o.total]);
    }
  }
  const today = toLocalInput(new Date().toISOString()).slice(0, 10);
  download(`ventas-oth-style-${today}.csv`, `﻿${rows.map(r => r.map(cell).join(';')).join('\r\n')}`, 'text/csv;charset=utf-8');
}

function exportOrdersJson() {
  const today = toLocalInput(new Date().toISOString()).slice(0, 10);
  download(`pedidos-oth-style-${today}.json`, `${JSON.stringify(S.orders, null, 2)}\n`, 'application/json');
}

// ---------- Pedidos (lista) ----------
function viewOrders() {
  const all = [...S.orders.orders].reverse();
  const filters = [
    ['activos', 'Por atender', o => o.status === 'pendiente' || o.status === 'pagado'],
    ['enviado', 'En camino', o => o.status === 'enviado'],
    ['entregado', 'Entregados', o => o.status === 'entregado'],
    ['todos', 'Todos', () => true],
    ['cancelado', 'Cancelados', o => o.status === 'cancelado'],
  ];
  const [, , test] = filters.find(f => f[0] === S.ordersFilter) ?? filters[0];
  const list = all.filter(test);
  const toCollect = activeOrders().filter(o => o.status === 'pendiente').reduce((n, o) => n + o.total, 0);

  return h('section', {},
    h('div', { class: 'view-head' },
      h('h2', { class: 'display' }, 'Pedidos'),
      h('span', { class: 'count' }, toCollect ? `${money.format(toCollect)} por cobrar` : `${all.length} en total`)),
    h('p', { class: 'intro' }, 'Copia el mensaje del cliente en WhatsApp, pégalo aquí y acepta el pedido. Aquí no se guardan nombres, teléfonos ni direcciones: esos datos quedan en tu chat.'),
    openOrderCard(),
    salesCard(all),
    h('div', { class: 'chips' }, filters.map(([id, label, f]) =>
      h('button', { class: 'chip', 'aria-pressed': String(S.ordersFilter === id), onclick: () => { S.ordersFilter = id; render(); } },
        label, id !== 'todos' ? ` · ${all.filter(f).length}` : ''))),
    list.length
      ? h('ul', { class: 'list' }, list.map(o => {
        const units = o.items.reduce((n, i) => n + i.qty, 0);
        const first = S.draft.products.find(p => p.id === o.items[0]?.productId);
        return h('li', { class: 'item' },
          h('button', { class: 'item-main', onclick: () => openOrder(o.id), 'aria-label': `Pedido ${o.id}` },
            first ? h('img', { class: 'thumb', src: imgSrc(first.colors[0].images.front), alt: '', loading: 'lazy' }) : h('div', { class: 'thumb' }),
            h('div', { class: 'item-text' },
              h('div', { class: 'item-name' }, `#${o.id}`),
              h('div', { class: 'item-sub' }, `${units} prenda${units === 1 ? '' : 's'} · ${money.format(o.total)}`),
              h('div', { class: 'item-sub' }, o.t ? fmtDateTime(o.t) : ''))),
          h('div', { class: 'item-side' }, statusPill(o.status)));
      }))
      : h('div', { class: 'empty' }, S.orders.orders.length ? 'Nada por aquí.' : 'Aún no hay pedidos.', h('br'),
        'Cuando un cliente pida por WhatsApp, copia su mensaje y pégalo arriba.'),
  );
}

// ---------- Publicar ----------
// opts.orders: función que modifica el registro de pedidos (se lee fresco y se
//              sube en el mismo commit que el catálogo).
// opts.backup: false para ventas/cancelaciones, así los 5 respaldos quedan
//              para tus ediciones (igual todo queda en el historial de GitHub).
async function publish(message, opts = {}) {
  if (S.busy) return false;
  const bad = S.draft.products.find(p => Object.keys(validateProduct(p, S.draft.categories)).length);
  if (bad) {
    toast(`Revisa «${bad.name || 'Sin nombre'}»: ${Object.values(validateProduct(bad, S.draft.categories))[0]}`, 4000);
    return false;
  }
  S.draft.settings.marquee = S.draft.settings.marquee.filter(t => t.trim());
  S.draft.settings.sale.title = S.draft.settings.sale.title.trim() || 'Temporada de ofertas';
  if (S.draft.settings.sale.active && !saleLive(S.draft.settings)
    && !confirm('La fecha de cierre de la campaña ya pasó, así que no se verá. ¿Publicar igual?')) return false;

  S.busy = true;
  refreshBar();
  try {
    const remote = await S.gh.readText(CONFIG.catalogPath);
    if (remote !== S.baseRaw
      && !confirm('El catálogo cambió desde otro dispositivo. Si publicas, se reemplaza por tu versión. ¿Continuar?')) {
      return false;
    }

    renamePendingPhotos();
    const files = [];
    const used = new Set(S.draft.products.flatMap(productPhotos));
    for (const [path, blob] of S.pending) if (used.has(path)) files.push({ path, blob });

    // respaldo de la versión que se reemplaza + limpiar los más viejos
    if (opts.backup !== false) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      files.push({ path: `data/backups/catalog-${stamp}.json`, text: remote });
      const old = (await S.gh.list('data/backups')).filter(f => f.name.endsWith('.json')).map(f => f.path).sort();
      const keepOld = CONFIG.catalogBackups - 1;
      for (const path of old.slice(0, Math.max(0, old.length - keepOld))) files.push({ path, delete: true });
    }

    let orders = null;
    if (opts.orders) {
      orders = await loadOrders();
      opts.orders(orders.orders);
      files.push({ path: ORDERS_PATH, text: `${JSON.stringify(orders, null, 2)}\n` });
    }

    const out = { ...S.draft, updatedAt: new Date().toISOString() };
    const text = `${JSON.stringify(out, null, 2)}\n`;
    files.push({ path: CONFIG.catalogPath, text });

    await S.gh.commit(message || `Panel: actualizar catálogo (${S.draft.products.length} prendas)`, files);

    S.draft = normalizeCatalog(out);
    S.base = clone(S.draft);
    S.baseRaw = text;
    S.pending.clear();
    S.backups = null;
    if (orders) S.orders = orders;
    toast('¡Publicado! La tienda se actualiza en 1 minuto aprox.', 4000);
    return true;
  } catch (e) {
    toast(`No se pudo publicar: ${e.message}`, 5000);
    return false;
  } finally {
    S.busy = false;
    render();
  }
}

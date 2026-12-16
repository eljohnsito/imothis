import { CONFIG, money } from './config.js';
import { loadCatalog, storefront } from './data/repository.js';
import {
  stockOf, totalStock, isNew, discountPct, isOnSale, saleLive,
  findCoupon, couponDiscount, couponExpired, normalizeCode, newOrderId, orderCode,
} from './data/schema.js';
import { createRack } from './rack.js';
import { cart } from './cart.js';

const $ = sel => document.querySelector(sel);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pad = n => String(n).padStart(2, '0');
const EASE = 'cubic-bezier(.2,.8,.2,1)';

const el = {
  brand: $('[data-brand]'), cats: $('#cats'), cur: $('#cur'), total: $('#total'),
  sizeChip: $('#sizeChip'), sizeChipLabel: $('#sizeChipLabel'),
  stage: $('#stage'), track: $('#track'), prev: $('#prevBtn'), next: $('#nextBtn'),
  hint: $('#hint'), faceTag: $('#faceTag'), faceTagText: $('#faceTagText'),
  stageMsg: $('#stageMsg'), dots: $('#dots'), countLabel: $('#countLabel'),
  badge: $('#pBadge'), name: $('#pName'), price: $('#pPrice'), was: $('#pWas'), meta: $('#pMeta'),
  prices: $('#pPrices'), off: $('#pOff'),
  swatch: $('#pSwatch'), color: $('#pColor'), note: $('#pNote'),
  sizes: $('#sizes'), add: $('#addBtn'), addLabel: $('#addLabel'), addPrice: $('#addPrice'),
  bag: $('#bagBtn'), bagCount: $('#bagCount'), marquee: $('#marquee'), toast: $('#toast'),
  sheet: $('#sheet'), sheetList: $('#sheetList'), sheetTotal: $('#sheetTotal'),
  checkout: $('#checkoutBtn'), checkoutHint: $('#checkoutHint'),
  couponForm: $('#couponForm'), couponInput: $('#couponInput'), couponOn: $('#couponOn'),
  couponCode: $('#couponCode'), couponNote: $('#couponNote'), couponRemove: $('#couponRemove'),
  rowSub: $('#rowSub'), sheetSub: $('#sheetSub'), rowCoupon: $('#rowCoupon'),
  sheetCoupon: $('#sheetCoupon'), sheetSave: $('#sheetSave'),
};

const SALE_ID = '__ofertas'; // pestaña virtual con todas las prendas rebajadas
const state = {
  store: null, products: [], index: 0, category: null,
  size: new Map(),   // talla elegida por prenda
  sizeFilter: null,  // "mi talla": solo se muestran prendas con esa talla disponible
  anchor: null,      // prenda desde la que se cambió de talla: las parecidas salen primero
};
const current = () => state.products[state.index];

// Fondo de la página (--bg). Las fotos se aclaran hasta este tono al dibujarlas.
const PAGE_BG = [244, 244, 243];

const rack = createRack(el.stage, el.track, {
  reducedMotion,
  background: PAGE_BG,
  onIndexChange(i, dir) {
    state.index = i;
    renderProduct(dir);
    if (dir) hideHint();
  },
  onTap(i) {
    hideHint();
    rack.flip(i);
    renderFaceTag();
  },
});

// ---------- Inicio ----------
init();

async function init() {
  bindUi();
  renderBag();
  cart.subscribe(renderBag);

  let catalog;
  try {
    catalog = await loadCatalog(CONFIG.catalogPath);
  } catch (err) {
    console.error(err);
    showStageMsg('No se pudo cargar el catálogo. En la laptop, abre la tienda con iniciar.bat.');
    return;
  }

  state.store = storefront(catalog);
  // cada visitante ve las prendas en un orden distinto (fijo durante su visita)
  if (state.store.settings.shuffle !== false) state.store.products = sessionShuffle(state.store.products);
  const { settings, categories, products } = state.store;
  document.title = settings.storeName;
  el.brand.textContent = settings.storeName;
  renderMarquee();
  renderBag();

  if (!categories.length) {
    showStageMsg('Aún no hay prendas disponibles.');
    return;
  }
  const hasSale = products.some(isOnSale);
  const tabs = hasSale ? [{ id: SALE_ID, label: 'Ofertas', sale: true }, ...categories] : categories;
  renderCats(tabs);
  // con campaña activa se entra directo a Ofertas
  selectCategory(hasSale && saleLive(settings) ? SALE_ID : categories[0].id, false);
}

function showStageMsg(text) {
  el.stageMsg.hidden = false;
  el.stageMsg.textContent = text;
  el.hint.classList.add('is-hidden');
  document.querySelector('.info').style.visibility = 'hidden';
}

// ---------- Catálogo ----------
// Tarjetas de sección: foto, nombre y, en la activa, cuántas prendas hay.
const TAG_ICON = '<svg class="cat-pic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.6 3.5H20a.5.5 0 0 1 .5.5v7.4a2 2 0 0 1-.6 1.4l-7.2 7.2a2 2 0 0 1-2.8 0l-5.9-5.9a2 2 0 0 1 0-2.8l7.2-7.2a2 2 0 0 1 1.4-.6Z"/><circle cx="16.6" cy="7.4" r="1.3"/><path d="M8.6 12.2l3.2 3.2M11 9.8l3.2 3.2"/></svg>';

function catPicture(c) {
  if (c.sale) {
    const t = document.createElement('template');
    t.innerHTML = TAG_ICON;
    return t.content.firstChild;
  }
  const img = new Image();
  img.className = c.image ? 'cat-pic' : 'cat-pic is-photo';
  img.alt = '';
  img.decoding = 'async';
  img.src = c.image || state.store.products.find(p => p.category === c.id)?.colors[0].images.front || '';
  return img;
}

function renderCats(cats) {
  el.cats.replaceChildren(...cats.map(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = c.sale ? 'cat is-sale' : 'cat';
    b.setAttribute('role', 'tab');
    b.dataset.id = c.id;
    const name = document.createElement('span');
    name.textContent = c.label;
    const count = document.createElement('span');
    count.className = 'cat-count';
    count.setAttribute('aria-hidden', 'true');
    count.textContent = state.store.products.filter(p => (c.sale ? isOnSale(p) : p.category === c.id)).length;
    b.append(catPicture(c), name, count);
    b.addEventListener('click', () => selectCategory(c.id, true));
    return b;
  }));
}

async function selectCategory(id, animate) {
  if (!id || id === state.category) return;
  state.category = id;
  for (const b of el.cats.children) {
    const on = b.dataset.id === id;
    b.setAttribute('aria-selected', String(on));
    if (on) b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
  }

  // las prendas actuales "suben" del riel antes de colgar las nuevas
  let out;
  if (animate && !reducedMotion && el.track.children.length) {
    out = el.track.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-34px)' }],
      { duration: 260, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' },
    );
    await out.finished;
  }

  showList(listFor(id), 0, true);
  out?.cancel();
}

function listFor(id) {
  const base = id === SALE_ID
    ? state.store.products.filter(isOnSale)
    : state.store.products.filter(p => p.category === id);
  const list = base.filter(fitsSize);
  return state.sizeFilter && state.anchor ? bySimilarity(list, state.anchor) : list;
}

function showList(list, startIndex, intro) {
  state.products = list;
  el.total.textContent = pad(list.length);
  el.countLabel.textContent = state.category === SALE_ID ? 'Ofertas'
    : state.store.categories.find(c => c.id === state.category)?.label ?? '';
  el.dots.replaceChildren(...list.slice(0, MAX_DOTS).map(() => document.createElement('span')));
  const empty = !list.length;
  el.stageMsg.hidden = !empty;
  if (empty) el.stageMsg.textContent = `No hay prendas en talla ${state.sizeFilter} en esta sección. Toca «Talla ${state.sizeFilter} ✕» arriba para ver todas.`;
  document.querySelector('.info').style.visibility = empty ? 'hidden' : '';
  el.faceTag.hidden = true;
  rack.setItems(list.map(p => {
    const img = imagesFor(p);
    return { front: img.front, back: img.back, alt: p.name };
  }), startIndex, { intro });
}

// Rayitas de avance: hasta 7. Con más prendas, la marcada se queda en el centro
// mientras haya más a los lados (las de la orilla salen chiquitas).
const MAX_DOTS = 7;
function renderDots() {
  const n = state.products.length, i = state.index;
  const mid = Math.floor(MAX_DOTS / 2);
  const first = Math.max(0, Math.min(i - mid, n - MAX_DOTS));
  [...el.dots.children].forEach((d, k) => {
    d.className = k === i - first ? 'is-on'
      : (k === 0 && first > 0) || (k === MAX_DOTS - 1 && first + MAX_DOTS < n) ? 'is-edge' : '';
  });
}

// Fotos de la talla que se está viendo: si esa talla es otra unidad con fotos
// propias (ej. el mismo jean en 32 y en 34), se muestra esa.
function imagesFor(p, size = viewSize(p)) {
  return p.sizes.find(s => s.label === size)?.images ?? p.colors[0].images;
}
const viewSize = p => chosenSize(p) ?? state.sizeFilter;

// ---------- Prendas parecidas ----------
// Al pasar a otra talla, primero salen las prendas más parecidas a la que se
// estaba viendo (color y estilo), luego el resto en su orden normal.
const STOP = new Set(['jean', 'jeans', 'polo', 'gorra', 'esqueleto', 'pantalon', 'de', 'con', 'y', 'el', 'la']);
const words = p => new Set(p.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(w => w && !STOP.has(w)));
const rgb = hex => {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function similarity(a, b) {
  const [c1, c2] = [rgb(a.colors[0].hex), rgb(b.colors[0].hex)];
  const color = 1 - Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]) / 441.7;
  const wa = words(a), wb = words(b);
  const shared = [...wa].filter(w => wb.has(w)).length;
  const style = shared / Math.max(1, new Set([...wa, ...wb]).size);
  return 0.55 * color + 0.3 * style + 0.1 * (a.category === b.category) + 0.05 * (a.price === b.price);
}

function bySimilarity(list, anchor) {
  const score = new Map(list.map(p => [p, p.id === anchor.id ? Infinity : similarity(anchor, p)]));
  return [...list].sort((x, y) => score.get(y) - score.get(x)); // sort estable: empates quedan como estaban
}

// ---------- Orden aleatorio ----------
// Barajado con una semilla por visita: el orden cambia entre personas, pero no
// mientras la misma persona navega (si no, se perdería al cambiar de pestaña).
function sessionShuffle(list) {
  let seed = 0;
  try { seed = Number(sessionStorage.getItem('imothis.seed')) || 0; } catch {}
  if (!seed) {
    seed = Math.floor(Math.random() * 2 ** 31) + 1;
    try { sessionStorage.setItem('imothis.seed', String(seed)); } catch {}
  }
  let a = seed >>> 0;
  const rand = () => { // mulberry32
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------- Mi talla ----------
// Al elegir una talla, el perchero muestra solo prendas que la tienen disponible.
const catSizes = p => state.store.categories.find(c => c.id === p.category)?.sizes ?? [];
// prendas de otra familia de tallas (ej. jeans 30/32) no se esconden por una talla de camiseta
const fitsSize = p => !state.sizeFilter || !catSizes(p).includes(state.sizeFilter) || stockOf(p, state.sizeFilter) > 0;

function chosenSize(p) {
  const picked = state.size.get(p.id);
  if (picked && stockOf(p, picked) > 0) return picked;
  const f = state.sizeFilter;
  return f && stockOf(p, f) > 0 ? f : null;
}

// Tallas que muestra la ficha: las de la prenda y, además, las de su categoría
// que otra prenda tiene disponibles (para saltar a ver todo en esa talla).
function sizeOptions(p) {
  const own = new Map(p.sizes.map(s => [s.label, s]));
  const inStock = label => state.store.products.some(q => q.category === p.category && stockOf(q, label) > 0);
  const labels = [...new Set([...catSizes(p), ...p.sizes.map(s => s.label)])];
  return labels.flatMap(label => {
    const s = own.get(label);
    if (s?.stock > 0) return [{ label, own: true }];
    if (inStock(label)) return [{ label, own: false }];
    return s ? [{ label, own: true, out: true }] : [];
  });
}

// anchor: prenda desde la que se cambia de talla (las parecidas salen primero).
function setSizeFilter(label, anchor = null) {
  if (state.sizeFilter === label) return;
  const keep = current();
  state.sizeFilter = label;
  state.anchor = label ? anchor : null;
  el.sizeChip.hidden = !label;
  el.sizeChipLabel.textContent = label ?? '';
  const list = listFor(state.category);
  showList(list, state.anchor ? 0 : Math.max(0, list.indexOf(keep)), false);
  if (!reducedMotion) el.track.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 380, easing: EASE });
  if (label && list.length) {
    toast(state.anchor && list.length > 1 ? `Talla ${label} · primero lo más parecido` : `Prendas en talla ${label}`);
  }
}

// ---------- Ficha de producto ----------
function renderProduct(dir = 0) {
  const p = current();
  if (!p) return;
  const color = p.colors[0];

  el.cur.textContent = pad(state.index + 1);
  renderDots();
  el.prev.disabled = !rack.loops && state.index === 0;
  el.next.disabled = !rack.loops && state.index === state.products.length - 1;

  el.badge.hidden = !isNew(p);
  setName(p.name, dir);
  const off = discountPct(p);
  el.price.textContent = money.format(p.price);
  el.price.classList.toggle('is-sale', off > 0);
  el.was.hidden = el.off.hidden = !off;
  el.was.textContent = off ? money.format(p.compareAtPrice) : '';
  el.off.textContent = off ? `−${off}%` : '';
  el.swatch.style.background = color.hex;
  el.color.textContent = color.name;

  renderSizes(p);
  renderAdd(p);
  renderFaceTag();

  if (dir && !reducedMotion) {
    [el.prices, el.meta, el.sizes, el.add].forEach((node, i) => node.animate(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, delay: 60 + i * 40, easing: EASE, fill: 'backwards' },
    ));
  }
}

// Nombre con revelado letra por letra.
function setName(name, dir) {
  el.name.setAttribute('aria-label', name);
  if (!dir || reducedMotion) {
    el.name.textContent = name;
    return;
  }
  const inner = [];
  el.name.replaceChildren(...name.split(' ').flatMap((word, wi, words) => {
    const w = document.createElement('span');
    w.className = 'w';
    w.setAttribute('aria-hidden', 'true');
    for (const ch of word) {
      const box = document.createElement('span');
      box.className = 'ch';
      const s = document.createElement('span');
      s.textContent = ch;
      box.append(s);
      w.append(box);
      inner.push(s);
    }
    return wi < words.length - 1 ? [w, document.createTextNode(' ')] : [w];
  }));
  inner.forEach((s, i) => s.animate(
    [{ transform: 'translateY(105%)' }, { transform: 'translateY(0)' }],
    { duration: 520, delay: i * 16, easing: 'cubic-bezier(.2,.9,.2,1)', fill: 'backwards' },
  ));
}

function renderSizes(p) {
  const chosen = chosenSize(p);
  const label = state.store.categories.find(c => c.id === p.category)?.label.toLowerCase() || 'prendas';
  el.sizes.replaceChildren(...sizeOptions(p).map(s => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = s.own ? 'size' : 'size is-other';
    b.setAttribute('role', 'radio');
    b.textContent = s.label;
    b.disabled = !!s.out;
    b.setAttribute('aria-checked', String(chosen === s.label));
    if (s.out) b.setAttribute('aria-label', `${s.label}, agotada`);
    if (!s.own) {
      b.setAttribute('aria-label', `Ver ${label} en talla ${s.label}`);
      b.title = `Esta prenda no viene en ${s.label}: toca para ver ${label} en ${s.label}`;
    }
    b.addEventListener('click', () => {
      if (s.own) state.size.set(p.id, s.label);
      setSizeFilter(s.label, p);
      if (current() === p) {
        renderSizes(p);
        renderAdd(p);
      }
    });
    return b;
  }));

  const left = chosen ? stockOf(p, chosen) : null;
  el.note.textContent = totalStock(p) === 0 ? 'Agotado'
    : left != null && left <= 2 ? (left === 1 ? 'Última unidad' : `Quedan ${left}`)
    : '';
}

function renderAdd(p) {
  const soldOut = totalStock(p) === 0;
  el.add.disabled = soldOut;
  el.addLabel.textContent = soldOut ? 'Agotado' : 'Agregar';
  el.addPrice.textContent = money.format(p.price);
}

function renderFaceTag() {
  const has = rack.hasBack(state.index);
  el.faceTag.hidden = !has;
  if (!has) return;
  const back = rack.isBack(state.index);
  el.faceTagText.textContent = back ? 'Espalda' : 'Frente';
  el.faceTag.classList.toggle('is-back', back);
}

// ---------- Acciones ----------
function bindUi() {
  el.sizeChip.addEventListener('click', () => setSizeFilter(null));
  el.prev.addEventListener('click', () => rack.prev());
  el.next.addEventListener('click', () => rack.next());
  el.add.addEventListener('click', addToBag);
  el.bag.addEventListener('click', openSheet);
  el.sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
  el.checkout.addEventListener('click', checkout);
  el.couponForm.addEventListener('submit', applyCoupon);
  el.couponRemove.addEventListener('click', () => cart.setCoupon(''));

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !el.sheet.hidden) closeSheet();
    if (!el.sheet.hidden || e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight') rack.next();
    if (e.key === 'ArrowLeft') rack.prev();
  });
}

let addTimer;
function addToBag() {
  const p = current();
  if (!p || totalStock(p) === 0) { toast('Agotado'); return; }

  let size = chosenSize(p);
  const available = p.sizes.filter(s => s.stock > 0);
  if (!size && available.length === 1) {
    size = available[0].label;
    state.size.set(p.id, size);
    renderSizes(p);
  }
  if (!size) {
    el.sizes.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' },
        { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
      { duration: 380, easing: 'ease-out' },
    );
    toast('Elige tu talla primero');
    return;
  }

  cart.add({
    productId: p.id, name: p.name, size,
    color: p.colors[0].name, price: p.price, was: isOnSale(p) ? p.compareAtPrice : null,
    image: imagesFor(p, size).front,
  });
  if (navigator.vibrate) try { navigator.vibrate([8, 40, 12]); } catch {}
  rack.nudge(30);
  flyToBag();

  el.addLabel.textContent = `Talla ${size} agregada ✓`;
  clearTimeout(addTimer);
  addTimer = setTimeout(() => renderAdd(current()), 1600);
}

// Miniatura de la prenda que vuela en arco hasta la bolsa.
function flyToBag() {
  const bump = () => el.bag.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' },
  );
  const face = rack.face(state.index);
  if (reducedMotion || !face?.width) { bump(); return; }

  const r = el.add.getBoundingClientRect();
  const start = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const b = el.bag.getBoundingClientRect();
  const end = { x: b.left + b.width / 2, y: b.top + b.height / 2 };

  const fly = document.createElement('canvas');
  fly.className = 'fly';
  fly.width = 128; fly.height = 170;
  fly.getContext('2d').drawImage(face, 0, 0, 128, 170);
  fly.style.left = `${start.x}px`;
  fly.style.top = `${start.y}px`;
  document.body.append(fly);

  const dx = end.x - start.x, dy = end.y - start.y;
  fly.animate([
    { transform: 'translate(0,0) scale(.4) rotate(0deg)', opacity: 0 },
    { transform: 'translate(0,-24px) scale(1.05) rotate(-6deg)', opacity: 1, offset: 0.22 },
    { transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 90}px) scale(.7) rotate(8deg)`, opacity: 1, offset: 0.6 },
    { transform: `translate(${dx}px, ${dy}px) scale(.12) rotate(0deg)`, opacity: 0.4 },
  ], { duration: 820, easing: 'cubic-bezier(.45,0,.35,1)' }).finished.then(() => {
    fly.remove();
    bump();
  });
}

function hideHint() { el.hint.classList.add('is-hidden'); }

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('is-shown'), 1700);
}

// ---------- Cinta (y campaña de ofertas) ----------
// Con una campaña activa la cinta se vuelve roja y muestra cuánto falta para
// que termine. La cuenta usa la fecha real que pone la tienda en el panel.
const COUNTDOWN = Symbol('countdown');
let saleTimer = 0;

function renderMarquee() {
  const { settings } = state.store;
  const live = saleLive(settings);
  const endsAt = live && settings.sale.endsAt ? Date.parse(settings.sale.endsAt) : 0;
  el.marquee.parentElement.classList.toggle('is-sale', live);

  const items = [
    ...(live ? [settings.sale.title] : []),
    ...(endsAt ? [COUNTDOWN] : []),
    ...settings.marquee,
  ].filter(Boolean);
  const list = items.length ? items : [' '];
  const run = document.createElement('span');
  for (let r = 0; r < Math.max(3, Math.ceil(12 / list.length)); r++) {
    for (const t of list) {
      if (t === COUNTDOWN) {
        const cd = document.createElement('b');
        cd.className = 'cd';
        run.append('Termina en ', cd);
      } else {
        run.append(t);
      }
      const star = document.createElement('i');
      star.textContent = '✦';
      run.append(star);
    }
  }
  el.marquee.replaceChildren(run, run.cloneNode(true));

  clearInterval(saleTimer);
  if (!endsAt) return;
  const tick = () => {
    const left = endsAt - Date.now();
    if (left <= 0) { clearInterval(saleTimer); renderMarquee(); return; }
    const s = Math.floor(left / 1000);
    const d = Math.floor(s / 86400);
    const hms = [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map(pad).join(':');
    const text = d ? `${d}d ${hms}` : hms;
    el.marquee.querySelectorAll('.cd').forEach(n => { n.textContent = text; });
  };
  tick();
  saleTimer = setInterval(tick, 1000);
}

// ---------- Cupones ----------
// Devuelve el cupón aplicado y su descuento sobre el subtotal actual.
function appliedCoupon(subtotal) {
  const code = cart.coupon;
  if (!code || !state.store) return null;
  const { coupon, error } = findCoupon(state.store.coupons, code);
  if (error) return null;
  return { code, coupon, discount: couponDiscount(coupon, subtotal) };
}

function applyCoupon(e) {
  e.preventDefault();
  const code = normalizeCode(el.couponInput.value);
  if (!code || !state.store) return;
  const { error } = findCoupon(state.store.coupons, code);
  if (error) {
    toast(error);
    el.couponInput.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }],
      { duration: 320, easing: 'ease-out' },
    );
    return;
  }
  el.couponInput.value = '';
  el.couponInput.blur();
  cart.setCoupon(code);
  toast('Cupón aplicado');
  if (!reducedMotion) {
    el.sheetTotal.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
      { duration: 480, easing: 'cubic-bezier(.3,1.6,.5,1)' },
    );
  }
}

function whatsappNumber() { return state.store?.settings.whatsapp || CONFIG.whatsapp; }

// ---------- Bolsa ----------
function renderBag() {
  const n = cart.count();
  el.bagCount.textContent = n;
  el.bagCount.classList.toggle('has-items', n > 0);
  el.bag.setAttribute('aria-label', n ? `Abrir bolsa, ${n} prendas` : 'Abrir bolsa');

  if (!cart.items.length) {
    el.sheetList.innerHTML = '<li class="sheet-empty">Tu bolsa está vacía.<br>Elige tu talla y toca «Agregar».</li>';
  } else {
    el.sheetList.replaceChildren(...cart.items.map(item => {
      const li = document.createElement('li');
      li.className = 'line';
      const img = new Image();
      img.src = item.image; img.alt = '';
      const mid = document.createElement('div');
      mid.innerHTML = '<div class="line-name"></div><div class="line-meta"></div>';
      mid.children[0].textContent = item.name;
      mid.children[1].textContent = `Talla ${item.size} · ${item.color}${item.qty > 1 ? ` · x${item.qty}` : ''}`;
      const right = document.createElement('div');
      right.className = 'line-right';
      right.innerHTML = '<span class="line-price"></span><button type="button" class="line-remove">Quitar</button>';
      const priceEl = right.children[0];
      if (item.was > item.price) {
        const was = document.createElement('s');
        was.textContent = money.format(item.was * item.qty);
        priceEl.append(was, ' ');
        priceEl.classList.add('is-sale');
      }
      priceEl.append(money.format(item.price * item.qty));
      right.children[1].addEventListener('click', () => cart.remove(item.key));
      li.append(img, mid, right);
      return li;
    }));
  }

  const has = cart.items.length > 0;
  const subtotal = cart.total();
  const applied = appliedCoupon(subtotal);
  const discount = applied?.discount ?? 0;
  const hasCoupons = !!state.store?.coupons.some(c => c.active && !couponExpired(c));

  el.couponForm.hidden = !has || !hasCoupons || !!applied;
  el.couponOn.hidden = !has || !applied;
  if (applied) {
    const { coupon: c } = applied;
    el.couponCode.textContent = applied.code;
    el.couponNote.textContent = subtotal < c.minTotal
      ? `Desde ${money.format(c.minTotal)} · te faltan ${money.format(c.minTotal - subtotal)}`
      : c.type === 'percent' ? `${c.value}% de descuento` : `${money.format(c.value)} de descuento`;
  }

  el.rowSub.hidden = el.rowCoupon.hidden = !(has && discount > 0);
  el.sheetSub.textContent = money.format(subtotal);
  el.sheetCoupon.textContent = `−${money.format(discount)}`;
  el.sheetTotal.textContent = money.format(subtotal - discount);
  const saved = has ? cart.saleSavings() + discount : 0;
  el.sheetSave.hidden = saved <= 0;
  el.sheetSave.textContent = `Ahorras ${money.format(saved)} en este pedido`;

  const phone = whatsappNumber();
  el.checkout.disabled = !has || !phone;
  el.checkoutHint.textContent = phone ? 'WhatsApp' : 'Próximamente';
}

function openSheet() {
  el.sheet.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => el.sheet.classList.add('is-open')));
}

function closeSheet() {
  el.sheet.classList.remove('is-open');
  setTimeout(() => { el.sheet.hidden = true; }, 420);
}

function checkout() {
  const phone = whatsappNumber();
  if (!phone || !cart.items.length) return;
  const name = state.store?.settings.storeName ?? '';
  const subtotal = cart.total();
  const applied = appliedCoupon(subtotal);
  const discount = applied?.discount ?? 0;
  const lines = cart.items.map(i =>
    `• ${i.name} — Talla ${i.size}${i.qty > 1 ? ` x${i.qty}` : ''} — ${money.format(i.price * i.qty)}`);
  const sums = discount
    ? [`Subtotal: ${money.format(subtotal)}`, `Cupón ${applied.code}: −${money.format(discount)}`]
    : [];
  // Código para la tienda: se pega en el panel, que recalcula el pedido con
  // los precios reales (el texto de arriba lo puede editar cualquiera).
  const order = {
    id: newOrderId(), t: Date.now(), coupon: applied?.code ?? '',
    items: cart.items.map(i => ({ productId: i.productId, size: i.size, qty: i.qty })),
  };
  const text = [`Hola ${name}, quiero hacer este pedido (#${order.id}):`, ...lines, ...sums,
    `Total: ${money.format(subtotal - discount)}`, '', `Código del pedido: ${orderCode(order)}`].join('\n');
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

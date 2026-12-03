import { CONFIG, money } from './config.js';
import { loadCatalog, storefront } from './data/repository.js';
import { stockOf, totalStock, isNew } from './data/schema.js';
import { createRack } from './rack.js';
import { cart } from './cart.js';

const $ = sel => document.querySelector(sel);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pad = n => String(n).padStart(2, '0');
const EASE = 'cubic-bezier(.2,.8,.2,1)';

const el = {
  brand: $('[data-brand]'), cats: $('#cats'), cur: $('#cur'), total: $('#total'),
  stage: $('#stage'), track: $('#track'), prev: $('#prevBtn'), next: $('#nextBtn'),
  hint: $('#hint'), faceTag: $('#faceTag'), faceTagText: $('#faceTagText'),
  stageMsg: $('#stageMsg'), progress: $('#progressBar'),
  badge: $('#pBadge'), name: $('#pName'), price: $('#pPrice'), was: $('#pWas'), meta: $('#pMeta'),
  swatch: $('#pSwatch'), color: $('#pColor'), note: $('#pNote'),
  sizes: $('#sizes'), add: $('#addBtn'), addLabel: $('#addLabel'), addPrice: $('#addPrice'),
  bag: $('#bagBtn'), bagCount: $('#bagCount'), marquee: $('#marquee'), toast: $('#toast'),
  sheet: $('#sheet'), sheetList: $('#sheetList'), sheetTotal: $('#sheetTotal'),
  checkout: $('#checkoutBtn'), checkoutHint: $('#checkoutHint'),
};

const state = { store: null, products: [], index: 0, category: null, size: new Map() };
const current = () => state.products[state.index];

const rack = createRack(el.stage, el.track, {
  reducedMotion,
  onIndexChange(i, dir) {
    state.index = i;
    renderProduct(dir);
    if (dir) hideHint();
  },
  onProgress(pos) {
    el.progress.style.transform = `translateX(${(pos * 100).toFixed(3)}%)`;
    tonePos = pos;
    requestTone();
  },
  onTone: () => requestTone(),
  onTap(i) {
    hideHint();
    rack.flip(i);
    renderFaceTag();
  },
  onDoubleTap(i, x, y) {
    hideHint();
    addToBag({ x, y });
  },
});

// ---------- Tono de fondo ----------
// La página toma el color del fondo de la foto actual y lo mezcla al deslizar.
const DEFAULT_TONE = [226, 226, 224];
const tone = [...DEFAULT_TONE];
const themeMeta = document.querySelector('meta[name="theme-color"]');
let tonePos = 0, toneRaf = 0;

function requestTone() {
  if (!toneRaf) toneRaf = requestAnimationFrame(stepTone);
}

function stepTone() {
  toneRaf = 0;
  const target = rack.toneAt(tonePos) || DEFAULT_TONE;
  let done = true;
  for (let k = 0; k < 3; k++) {
    const diff = target[k] - tone[k];
    if (Math.abs(diff) < 0.25) tone[k] = target[k];
    else { tone[k] += diff * (reducedMotion ? 1 : 0.14); done = false; }
  }
  const css = `rgb(${tone.map(Math.round).join(',')})`;
  document.documentElement.style.setProperty('--bg', css);
  themeMeta.content = css;
  if (!done) requestTone();
}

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
  const { settings, categories } = state.store;
  document.title = settings.storeName;
  el.brand.textContent = settings.storeName;
  renderMarquee(settings.marquee);

  if (!categories.length) {
    showStageMsg('Aún no hay prendas disponibles.');
    return;
  }
  renderCats(categories);
  selectCategory(categories[0].id, false);
  setTimeout(hideHint, 5500);
}

function showStageMsg(text) {
  el.stageMsg.hidden = false;
  el.stageMsg.textContent = text;
  el.hint.classList.add('is-hidden');
  document.querySelector('.info').style.visibility = 'hidden';
}

// ---------- Catálogo ----------
function renderCats(cats) {
  el.cats.replaceChildren(...cats.map(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat';
    b.setAttribute('role', 'tab');
    b.dataset.id = c.id;
    b.textContent = c.label;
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

  state.products = state.store.products.filter(p => p.category === id);
  el.total.textContent = pad(state.products.length);
  el.progress.style.width = `${100 / Math.max(1, state.products.length)}%`;
  rack.setItems(state.products.map(p => ({
    front: p.colors[0].images.front,
    back: p.colors[0].images.back,
    alt: p.name,
  })));
  out?.cancel();
}

// ---------- Ficha de producto ----------
function renderProduct(dir = 0) {
  const p = current();
  if (!p) return;
  const color = p.colors[0];

  el.cur.textContent = pad(state.index + 1);
  el.prev.disabled = state.index === 0;
  el.next.disabled = state.index === state.products.length - 1;

  el.badge.hidden = !isNew(p);
  setName(p.name, dir);
  el.price.textContent = money.format(p.price);
  el.was.hidden = !p.compareAtPrice;
  el.was.textContent = p.compareAtPrice ? money.format(p.compareAtPrice) : '';
  el.swatch.style.background = color.hex;
  el.color.textContent = color.name;

  renderSizes(p);
  renderAdd(p);
  renderFaceTag();

  if (dir && !reducedMotion) {
    [el.was.parentElement, el.meta, el.sizes, el.add].forEach((node, i) => node.animate(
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
  const chosen = state.size.get(p.id);
  el.sizes.replaceChildren(...p.sizes.map(s => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'size';
    b.setAttribute('role', 'radio');
    b.textContent = s.label;
    b.disabled = s.stock <= 0;
    b.setAttribute('aria-checked', String(chosen === s.label));
    if (b.disabled) b.setAttribute('aria-label', `${s.label}, agotada`);
    b.addEventListener('click', () => {
      state.size.set(p.id, s.label);
      renderSizes(p);
      renderAdd(p);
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
  el.stage.addEventListener('pointerdown', hideHint, { once: true });
  el.prev.addEventListener('click', () => rack.prev());
  el.next.addEventListener('click', () => rack.next());
  el.add.addEventListener('click', () => addToBag(null));
  el.bag.addEventListener('click', openSheet);
  el.sheet.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeSheet(); });
  el.checkout.addEventListener('click', checkout);

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !el.sheet.hidden) closeSheet();
    if (!el.sheet.hidden || e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight') rack.next();
    if (e.key === 'ArrowLeft') rack.prev();
  });
}

let addTimer;
// origin = { x, y } cuando viene de un doble toque sobre la prenda.
function addToBag(origin) {
  const p = current();
  if (!p || totalStock(p) === 0) { toast('Agotado'); return; }

  let size = state.size.get(p.id);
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
    if (origin) rack.nudge(14);
    return;
  }

  cart.add({
    productId: p.id, name: p.name, size,
    color: p.colors[0].name, price: p.price, image: p.colors[0].images.front,
  });
  if (navigator.vibrate) try { navigator.vibrate([8, 40, 12]); } catch {}
  rack.nudge(30);
  flyToBag(origin);

  el.addLabel.textContent = `Talla ${size} agregada ✓`;
  clearTimeout(addTimer);
  addTimer = setTimeout(() => renderAdd(current()), 1600);
}

// Miniatura de la prenda que vuela en arco hasta la bolsa.
function flyToBag(origin) {
  const bump = () => el.bag.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' },
  );
  const face = rack.face(state.index);
  if (reducedMotion || !face?.width) { bump(); return; }

  const start = origin ?? (() => {
    const r = el.add.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })();
  const b = el.bag.getBoundingClientRect();
  const end = { x: b.left + b.width / 2, y: b.top + b.height / 2 };

  if (origin) {
    const ring = document.createElement('div');
    ring.className = 'burst';
    ring.style.left = `${start.x}px`;
    ring.style.top = `${start.y}px`;
    document.body.append(ring);
    ring.animate(
      [{ transform: 'scale(.2)', opacity: 0.9 }, { transform: 'scale(1.3)', opacity: 0 }],
      { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' },
    ).finished.then(() => ring.remove());
  }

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

function renderMarquee(items) {
  const list = items.length ? items : [' '];
  const run = document.createElement('span');
  for (let r = 0; r < Math.max(3, Math.ceil(12 / list.length)); r++) {
    for (const t of list) {
      run.append(t);
      const star = document.createElement('i');
      star.textContent = '✦';
      run.append(star);
    }
  }
  el.marquee.replaceChildren(run, run.cloneNode(true));
}

// ---------- Bolsa ----------
function renderBag() {
  const n = cart.count();
  el.bagCount.textContent = n;
  el.bagCount.classList.toggle('has-items', n > 0);
  el.bag.setAttribute('aria-label', n ? `Abrir bolsa, ${n} prendas` : 'Abrir bolsa');

  if (!cart.items.length) {
    el.sheetList.innerHTML = '<li class="sheet-empty">Tu bolsa está vacía.<br>Doble toque en una prenda para agregarla.</li>';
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
      right.innerHTML = '<span></span><button type="button" class="line-remove">Quitar</button>';
      right.children[0].textContent = money.format(item.price * item.qty);
      right.children[1].addEventListener('click', () => cart.remove(item.key));
      li.append(img, mid, right);
      return li;
    }));
  }
  el.sheetTotal.textContent = money.format(cart.total());
  el.checkout.disabled = !cart.items.length || !CONFIG.whatsapp;
  el.checkoutHint.textContent = CONFIG.whatsapp ? 'WhatsApp' : 'Próximamente';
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
  if (!CONFIG.whatsapp || !cart.items.length) return;
  const name = state.store?.settings.storeName ?? '';
  const lines = cart.items.map(i =>
    `• ${i.name} — Talla ${i.size}${i.qty > 1 ? ` x${i.qty}` : ''} — ${money.format(i.price * i.qty)}`);
  const text = `Hola ${name}, quiero hacer este pedido:\n${lines.join('\n')}\nTotal: ${money.format(cart.total())}`;
  window.open(`https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

import { CONFIG } from './config.js';
import { ProductRepository, JsonFileAdapter } from './data/repository.js';
import { CATEGORIES, stockOf, totalStock } from './data/schema.js';
import { createRack } from './rack.js';
import { cart } from './cart.js';

const $ = sel => document.querySelector(sel);
const money = new Intl.NumberFormat(CONFIG.locale, { style: 'currency', currency: CONFIG.currency });
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const pad = n => String(n).padStart(2, '0');

const el = {
  brand: $('[data-brand]'), cats: $('#cats'), cur: $('#cur'), total: $('#total'),
  stage: $('#stage'), track: $('#track'), prev: $('#prevBtn'), next: $('#nextBtn'),
  hint: $('#hint'), views: $('#views'), viewFront: $('#viewFront'), viewBack: $('#viewBack'),
  stageMsg: $('#stageMsg'), progress: $('#progressBar'),
  name: $('#pName'), price: $('#pPrice'), was: $('#pWas'), meta: $('#pMeta'),
  swatch: $('#pSwatch'), color: $('#pColor'), note: $('#pNote'),
  sizes: $('#sizes'), add: $('#addBtn'), addLabel: $('#addLabel'), addPrice: $('#addPrice'),
  bag: $('#bagBtn'), bagCount: $('#bagCount'), marquee: $('#marquee'), toast: $('#toast'),
  sheet: $('#sheet'), sheetList: $('#sheetList'), sheetTotal: $('#sheetTotal'),
  checkout: $('#checkoutBtn'), checkoutHint: $('#checkoutHint'),
};

const repo = new ProductRepository(new JsonFileAdapter(CONFIG.dataSource));
const state = { all: [], products: [], index: 0, category: null, size: new Map() };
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
  onTap: i => flipTo(i, !rack.isBack(i)),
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
    else { tone[k] += diff * (reducedMotion ? 1 : 0.16); done = false; }
  }
  const css = `rgb(${tone.map(Math.round).join(',')})`;
  document.documentElement.style.setProperty('--bg', css);
  themeMeta.content = css;
  if (!done) requestTone();
}

init();

async function init() {
  document.title = CONFIG.storeName;
  el.brand.textContent = CONFIG.storeName;
  renderMarquee();
  bindUi();
  renderBag();
  cart.subscribe(renderBag);

  try {
    state.all = await repo.list();
  } catch (err) {
    console.error(err);
    el.stageMsg.hidden = false;
    el.stageMsg.textContent = 'No se pudo cargar el catálogo. Abre la tienda con iniciar.bat (http://localhost:5173).';
    return;
  }

  const cats = CATEGORIES.filter(c => state.all.some(p => p.category === c.id));
  renderCats(cats);
  selectCategory(cats[0]?.id);
  setTimeout(hideHint, 4500);
}

// ---------- Catálogo ----------
function renderCats(cats) {
  el.cats.replaceChildren(...cats.map(c => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cat';
    b.role = 'tab';
    b.dataset.id = c.id;
    b.textContent = c.label;
    b.addEventListener('click', () => selectCategory(c.id));
    return b;
  }));
}

function selectCategory(id) {
  if (!id || id === state.category) return;
  state.category = id;
  for (const b of el.cats.children) b.setAttribute('aria-selected', String(b.dataset.id === id));
  state.products = state.all.filter(p => p.category === id);
  el.total.textContent = pad(state.products.length);
  el.progress.style.width = `${100 / Math.max(1, state.products.length)}%`;
  rack.setItems(state.products.map(p => ({
    front: p.colors[0]?.images.front,
    back: p.colors[0]?.images.back,
    alt: p.name,
  })));
}

// ---------- Ficha de producto ----------
function renderProduct(dir = 0) {
  const p = current();
  if (!p) return;
  const color = p.colors[0];

  el.cur.textContent = pad(state.index + 1);
  el.prev.disabled = state.index === 0;
  el.next.disabled = state.index === state.products.length - 1;

  el.name.textContent = p.name;
  el.price.textContent = money.format(p.price);
  el.was.hidden = !p.compareAtPrice;
  el.was.textContent = p.compareAtPrice ? money.format(p.compareAtPrice) : '';
  el.swatch.style.background = color?.hex ?? 'transparent';
  el.color.textContent = color?.name ?? '';

  renderSizes(p);
  renderAdd(p);
  renderViews();

  if (dir && !reducedMotion) {
    const ease = 'cubic-bezier(.2,.8,.2,1)';
    el.name.animate(
      [{ opacity: 0, transform: `translateX(${dir * 22}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 480, easing: ease, fill: 'backwards' },
    );
    [el.was.parentElement, el.meta, el.sizes, el.add].forEach((node, i) => node.animate(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, delay: 50 + i * 40, easing: ease, fill: 'backwards' },
    ));
  }
}

function renderSizes(p) {
  const chosen = state.size.get(p.id);
  el.sizes.replaceChildren(...p.sizes.map(s => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'size';
    b.role = 'radio';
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

function renderViews() {
  const p = current();
  const hasBack = !!p?.colors[0]?.images.back;
  el.views.hidden = !hasBack;
  if (!hasBack) return;
  const back = rack.isBack(state.index);
  el.viewFront.setAttribute('aria-pressed', String(!back));
  el.viewBack.setAttribute('aria-pressed', String(back));
}

function flipTo(i, wantBack) {
  if (rack.isBack(i) !== wantBack) rack.flip(i);
  else rack.nudge(14);
  renderViews();
}

// ---------- Acciones ----------
function bindUi() {
  el.stage.addEventListener('pointerdown', hideHint, { once: true });
  el.prev.addEventListener('click', () => rack.prev());
  el.next.addEventListener('click', () => rack.next());
  el.viewFront.addEventListener('click', () => flipTo(state.index, false));
  el.viewBack.addEventListener('click', () => flipTo(state.index, true));
  el.add.addEventListener('click', addToBag);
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
function addToBag() {
  const p = current();
  const size = state.size.get(p.id);
  if (!size) {
    el.sizes.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(6px)' },
        { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
      { duration: 380, easing: 'ease-out' },
    );
    toast('Elige tu talla');
    return;
  }
  cart.add({
    productId: p.id, name: p.name, size,
    color: p.colors[0]?.name ?? '', price: p.price, image: p.colors[0]?.images.front,
  });
  rack.nudge(30);
  el.addLabel.textContent = 'Agregado ✓';
  clearTimeout(addTimer);
  addTimer = setTimeout(() => renderAdd(current()), 1400);
  el.bag.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
    { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' },
  );
}

function hideHint() { el.hint.classList.add('is-hidden'); }

let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('is-shown'), 1700);
}

function renderMarquee() {
  const run = CONFIG.marquee.map(t => `${t}<i>✦</i>`).join('');
  el.marquee.innerHTML = `<span>${run.repeat(3)}</span><span>${run.repeat(3)}</span>`;
}

// ---------- Bolsa ----------
function renderBag() {
  const n = cart.count();
  el.bagCount.textContent = n;
  el.bagCount.classList.toggle('has-items', n > 0);
  el.bag.setAttribute('aria-label', n ? `Abrir bolsa, ${n} prendas` : 'Abrir bolsa');

  if (!cart.items.length) {
    el.sheetList.innerHTML = '<li class="sheet-empty">Tu bolsa está vacía.</li>';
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
  const lines = cart.items.map(i =>
    `• ${i.name} — Talla ${i.size}${i.qty > 1 ? ` x${i.qty}` : ''} — ${money.format(i.price * i.qty)}`);
  const text = `Hola ${CONFIG.storeName}, quiero hacer este pedido:\n${lines.join('\n')}\nTotal: ${money.format(cart.total())}`;
  window.open(`https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

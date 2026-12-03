import { CONFIG, money } from '../js/config.js';
import {
  normalizeCatalog, normalizeProduct, validateProduct, uniqueId, slugify, DEFAULT_SIZES,
} from '../js/data/schema.js';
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
};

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

boot();

async function boot() {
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
}

function renderLogin(error) {
  const tokenUrl = 'https://github.com/settings/personal-access-tokens/new';
  app.replaceChildren(h('div', { class: 'login' },
    h('div', {},
      h('div', { class: 'kicker' }, 'Panel de la tienda'),
      h('h1', { class: 'display' }, 'ImOthis')),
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
        h('li', {}, 'En ', h('b', {}, 'Token name'), ' escribe ', h('code', {}, 'Panel ImOthis'), '. En ', h('b', {}, 'Expiration'), ' elige 1 año.'),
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
  const views = { products: viewProducts, categories: viewCategories, ribbon: viewRibbon, backups: viewBackups };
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
    ['categories', 'Categorías', 'grid'],
    ['ribbon', 'Cinta', 'ribbon'],
    ['backups', 'Respaldos', 'history'],
  ];
  return h('nav', { class: 'nav' }, tabs.map(([id, label, ic]) =>
    h('button', { 'aria-current': S.view === id ? 'page' : null, onclick: () => go(id) }, icon(ic, 22), label)));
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
        h('button', { class: 'btn btn-primary btn-sm', onclick: publish }, 'Publicar')],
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
        h('div', { class: 'item-sub' }, `${cat?.label ?? 'Sin categoría'} · ${money.format(p.price)}`),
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

  async function pickPhoto(face, file) {
    if (!file) return;
    busyFace = face;
    draw();
    try {
      const img = await prepareImage(file);
      const folder = `PRENDAS/${slugify(p.category || 'general').toUpperCase()}`;
      const rand = Math.random().toString(36).slice(2, 7);
      const path = `${folder}/${slugify(p.name || 'prenda')}-${face}-${rand}.${img.ext}`;
      S.pending.set(path, img.blob);
      S.previews.set(path, URL.createObjectURL(img.blob));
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
        )),
        h('div', { class: 'add-size' },
          addInput,
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: addSize }, 'Agregar')),
        cat && h('button', {
          class: 'btn btn-ghost btn-sm', type: 'button',
          onclick: () => {
            p.sizes = cat.sizes.map(label => ({ label, stock: p.sizes.find(s => s.label === label)?.stock ?? 1 }));
            draw();
          },
        }, `Usar tallas de ${cat.label}: ${cat.sizes.join(' · ')}`)),
      errors.sizes && h('span', { class: 'error' }, errors.sizes),
      h('span', { class: 'photo-help' }, 'Una talla en 0 aparece tachada en la tienda.'));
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

// ---------- Cinta ----------
function viewRibbon() {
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
    h('div', { class: 'view-head' }, h('h2', { class: 'display' }, 'Cinta')),
    h('p', { class: 'intro' }, 'La franja negra con texto que corre abajo en la tienda.'),
    h('div', { class: 'stack' },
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
    for (const face of ['front', 'back']) {
      const path = p.colors[0].images[face];
      if (!path || !S.pending.has(path)) continue;
      const ext = path.split('.').pop();
      const rand = Math.random().toString(36).slice(2, 7);
      const next = `PRENDAS/${slugify(p.category).toUpperCase()}/${p.id}-${face}-${rand}.${ext}`;
      S.pending.set(next, S.pending.get(path));
      S.previews.set(next, S.previews.get(path));
      S.pending.delete(path);
      p.colors[0].images[face] = next;
    }
  }
}

// ---------- Publicar ----------
async function publish() {
  if (S.busy) return;
  const bad = S.draft.products.find(p => Object.keys(validateProduct(p, S.draft.categories)).length);
  if (bad) {
    toast(`Revisa «${bad.name || 'Sin nombre'}»: ${Object.values(validateProduct(bad, S.draft.categories))[0]}`, 4000);
    return;
  }
  S.draft.settings.marquee = S.draft.settings.marquee.filter(t => t.trim());

  S.busy = true;
  refreshBar();
  try {
    const remote = await S.gh.readText(CONFIG.catalogPath);
    if (remote !== S.baseRaw
      && !confirm('El catálogo cambió desde otro dispositivo. Si publicas, se reemplaza por tu versión. ¿Continuar?')) {
      return;
    }

    renamePendingPhotos();
    const files = [];
    const used = new Set(S.draft.products.flatMap(p => [p.colors[0].images.front, p.colors[0].images.back]).filter(Boolean));
    for (const [path, blob] of S.pending) if (used.has(path)) files.push({ path, blob });

    // respaldo de la versión que se reemplaza + limpiar los más viejos
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    files.push({ path: `data/backups/catalog-${stamp}.json`, text: remote });
    const old = (await S.gh.list('data/backups')).filter(f => f.name.endsWith('.json')).map(f => f.path).sort();
    const keepOld = CONFIG.catalogBackups - 1;
    for (const path of old.slice(0, Math.max(0, old.length - keepOld))) files.push({ path, delete: true });

    const out = { ...S.draft, updatedAt: new Date().toISOString() };
    const text = `${JSON.stringify(out, null, 2)}\n`;
    files.push({ path: CONFIG.catalogPath, text });

    await S.gh.commit(`Panel: actualizar catálogo (${S.draft.products.length} prendas)`, files);

    S.draft = normalizeCatalog(out);
    S.base = clone(S.draft);
    S.baseRaw = text;
    S.pending.clear();
    S.backups = null;
    toast('¡Publicado! La tienda se actualiza en 1 minuto aprox.', 4000);
  } catch (e) {
    toast(`No se pudo publicar: ${e.message}`, 5000);
  } finally {
    S.busy = false;
    render();
  }
}

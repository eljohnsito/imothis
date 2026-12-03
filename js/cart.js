// Bolsa de compras. Se guarda en el navegador del cliente.
const KEY = 'imothis.bag.v2'; // v2: precios en COP
const COUPON_KEY = 'imothis.coupon';
const listeners = new Set();
let items = load();

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(items)); } catch {}
  listeners.forEach(fn => fn(items));
}

export const cart = {
  get items() { return items; },
  count: () => items.reduce((n, i) => n + i.qty, 0),
  total: () => items.reduce((n, i) => n + i.qty * i.price, 0),
  // lo que se ahorra por precios rebajados (precio antes − precio actual)
  saleSavings: () => items.reduce((n, i) => n + i.qty * Math.max(0, (i.was || 0) - i.price), 0),

  add({ productId, name, size, color, price, was, image }) {
    const key = `${productId}|${color}|${size}`;
    const found = items.find(i => i.key === key);
    if (found) Object.assign(found, { qty: found.qty + 1, price, was });
    else items.push({ key, productId, name, size, color, price, was: was || null, image, qty: 1 });
    save();
  },

  // código de cupón aplicado (se valida contra el catálogo al mostrarlo)
  get coupon() { try { return localStorage.getItem(COUPON_KEY) || ''; } catch { return ''; } },
  setCoupon(code) {
    try { code ? localStorage.setItem(COUPON_KEY, code) : localStorage.removeItem(COUPON_KEY); } catch {}
    listeners.forEach(fn => fn(items));
  },

  remove(key) {
    items = items.filter(i => i.key !== key);
    save();
  },

  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

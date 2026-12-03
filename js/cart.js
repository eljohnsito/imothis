// Bolsa de compras. Se guarda en el navegador del cliente.
const KEY = 'imothis.bag.v2'; // v2: precios en COP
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

  add({ productId, name, size, color, price, image }) {
    const key = `${productId}|${color}|${size}`;
    const found = items.find(i => i.key === key);
    if (found) found.qty += 1;
    else items.push({ key, productId, name, size, color, price, image, qty: 1 });
    save();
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

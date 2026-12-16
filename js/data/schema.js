// Forma del catálogo. La tienda y el panel usan estas mismas funciones,
// así nunca se desincronizan.
//
// catalog = {
//   version, updatedAt,
//   settings:   { storeName, marquee: [texto], whatsapp, sale: { active, title, endsAt } },
//   coupons:    [{ id, codeHash, codeHint, type: 'percent'|'amount', value, minTotal, endsAt, active }],
//   categories: [{ id, label, sizes: ['S','M',...], image }],
//   products:   [{ id, name, category, price, compareAtPrice, description, tags, published,
//                  createdAt, colors: [{ name, hex, images: { front, back } }],
//                  sizes: [{ label, stock, images?: { front, back } }] }]
//   (images en una talla = fotos de esa unidad; si no hay, se usan las del color)
// }

export const DEFAULT_SIZES = ['S', 'M', 'L', 'XL'];

export function slugify(text) {
  return String(text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
}

export function uniqueId(base, taken) {
  const root = slugify(base);
  let id = root, n = 2;
  while (taken.has(id)) id = `${root}-${n++}`;
  return id;
}

export function normalizeCategory(raw = {}) {
  const label = String(raw.label ?? raw.id ?? '').trim();
  return {
    id: raw.id || slugify(label),
    label,
    sizes: (raw.sizes ?? DEFAULT_SIZES).map(s => String(s).trim()).filter(Boolean),
    image: raw.image || null, // foto de la tarjeta; sin ella se usa la de una prenda
  };
}

export function normalizeProduct(raw = {}) {
  const name = String(raw.name ?? '').trim();
  return {
    id: raw.id || slugify(name),
    name,
    category: raw.category ?? '',
    price: Math.max(0, Math.round(Number(raw.price) || 0)),
    compareAtPrice: raw.compareAtPrice ? Math.round(Number(raw.compareAtPrice)) : null,
    description: String(raw.description ?? ''),
    colors: (raw.colors?.length ? raw.colors : [{}]).map(c => ({
      name: String(c.name ?? ''),
      hex: c.hex ?? '#cccccc',
      images: { front: c.images?.front ?? '', back: c.images?.back || null },
    })),
    sizes: (raw.sizes ?? []).map(s => (typeof s === 'string'
      ? { label: s, stock: 1 }
      : {
        label: String(s.label),
        stock: Math.max(0, Math.floor(Number(s.stock) || 0)),
        // Fotos propias de esa talla (opcional): misma prenda, otra unidad.
        ...(s.images?.front ? { images: { front: s.images.front, back: s.images.back || null } } : {}),
      })),
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    published: raw.published !== false,
    createdAt: raw.createdAt ?? new Date().toISOString().slice(0, 10),
  };
}

// Cupón: el código NO se guarda en el catálogo público, solo su huella
// (codeHash) y una pista para reconocerlo en el panel.
export function normalizeCoupon(raw = {}) {
  return {
    id: raw.id || `c${Math.random().toString(36).slice(2, 8)}`,
    codeHash: String(raw.codeHash ?? ''),
    codeHint: String(raw.codeHint ?? ''),
    type: raw.type === 'amount' ? 'amount' : 'percent',
    value: Math.max(0, Math.round(Number(raw.value) || 0)),
    minTotal: Math.max(0, Math.round(Number(raw.minTotal) || 0)),
    endsAt: raw.endsAt || null,
    active: raw.active !== false,
  };
}

export function normalizeCatalog(raw = {}) {
  const st = raw.settings ?? {};
  return {
    version: 2,
    updatedAt: raw.updatedAt ?? null,
    settings: {
      storeName: String(st.storeName ?? 'OTH Style'),
      marquee: (st.marquee ?? []).map(String).filter(t => t.trim()),
      whatsapp: String(st.whatsapp ?? '').replace(/\D/g, ''),
      shuffle: st.shuffle !== false, // orden aleatorio por visitante
      sale: {
        active: !!st.sale?.active,
        title: String(st.sale?.title ?? 'Temporada de ofertas'),
        endsAt: st.sale?.endsAt || null,
      },
    },
    categories: (raw.categories ?? []).map(normalizeCategory),
    products: (raw.products ?? []).map(normalizeProduct),
    coupons: (raw.coupons ?? []).map(normalizeCoupon),
  };
}

// ---------- Registro de pedidos (data/pedidos.json, lo usa solo el panel) ----------
// No guarda nombres, teléfonos ni direcciones: el repositorio es público.
// Esos datos se quedan en el chat de WhatsApp.
// Es la "base de datos" de ventas por ahora: no se recorta, y cada pedido es
// un registro plano fácil de importar después a otra base de datos.
export const ORDERS_PATH = 'data/pedidos.json';
export const ORDER_STATUS = {
  pendiente: 'Por pagar',
  pagado: 'Pagado',
  enviado: 'Enviado',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export function normalizeOrders(raw = {}) {
  return {
    orders: (raw.orders ?? []).filter(o => o?.id).map(o => ({
      id: String(o.id),
      t: o.t ?? null,
      at: o.at ?? null,
      status: ORDER_STATUS[o.status] ? o.status : 'pendiente',
      items: (o.items ?? []).map(i => ({
        productId: String(i.productId), name: String(i.name ?? ''), size: String(i.size),
        qty: Math.max(1, Math.floor(Number(i.qty) || 1)), price: Math.max(0, Math.round(Number(i.price) || 0)),
      })),
      coupon: o.coupon ?? '',
      discount: Math.max(0, Math.round(Number(o.discount) || 0)),
      total: Math.max(0, Math.round(Number(o.total) || 0)),
      hidden: Array.isArray(o.hidden) ? o.hidden.map(String) : [],
      history: Array.isArray(o.history) ? o.history : [],
    })),
  };
}

// Devuelve { campo: 'mensaje' }. Objeto vacío = válido.
export function validateProduct(p, categories = []) {
  const errors = {};
  if (!p.name) errors.name = 'Ponle un nombre a la prenda';
  if (!categories.some(c => c.id === p.category)) errors.category = 'Elige una categoría';
  if (!(p.price > 0)) errors.price = 'Ponle un precio';
  if (p.compareAtPrice && p.compareAtPrice <= p.price) errors.compareAtPrice = 'El precio anterior debe ser mayor al actual';
  if (!p.colors[0]?.images.front) errors.images = 'Falta la foto de frente';
  if (!p.sizes.length) errors.sizes = 'Agrega al menos una talla';
  const noFront = p.sizes.find(s => s.images && !s.images.front);
  if (noFront) errors.sizes = `A la talla ${noFront.label} le falta la foto de frente`;
  return errors;
}

export const stockOf = (p, label) => p.sizes.find(s => s.label === label)?.stock ?? 0;
export const totalStock = p => p.sizes.reduce((n, s) => n + s.stock, 0);
export const isNew = p => p.tags.includes('nuevo');

// ---------- Ofertas ----------
export const discountPct = p =>
  (p.compareAtPrice > p.price ? Math.round((1 - p.price / p.compareAtPrice) * 100) : 0);
export const isOnSale = p => discountPct(p) > 0;

// Campaña con fecha real de cierre: se apaga sola cuando termina.
export const saleLive = (settings, now = Date.now()) =>
  !!settings.sale?.active && (!settings.sale.endsAt || Date.parse(settings.sale.endsAt) > now);

// Precio con descuento, redondeado a centenas (89.900 → 71.900 con 20%).
export const applyPct = (base, pct) => Math.max(100, Math.round((base * (1 - pct / 100)) / 100) * 100);

// ---------- Cupones ----------
export const normalizeCode = code => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// Huella del código (cyrb53). Sincrónica y funciona sin HTTPS.
export function couponHash(code) {
  return cyrb53(`imothis:${normalizeCode(code)}`).toString(16).padStart(14, '0');
}

function cyrb53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export const codeHint = code => {
  const c = normalizeCode(code);
  return c.slice(0, 2) + '•'.repeat(Math.max(2, c.length - 2));
};

export const couponExpired = (c, now = Date.now()) => !!c.endsAt && Date.parse(c.endsAt) <= now;

// Busca un cupón por código. Devuelve { coupon } o { error }.
export function findCoupon(coupons, code, now = Date.now()) {
  const hash = couponHash(code);
  const c = normalizeCode(code) && coupons.find(x => x.codeHash === hash);
  if (!c || !c.active) return { error: 'Ese código no es válido' };
  if (couponExpired(c, now)) return { error: 'Ese cupón ya venció' };
  return { coupon: c };
}

// ---------- Pedidos ----------
// El enlace del pedido lleva solo QUÉ se pidió (prenda, talla, cantidad,
// cupón), nunca precios: el panel los calcula con el catálogo real, así que
// editar el mensaje de WhatsApp no cambia lo que se cobra.
// order = { id, t, items: [{ productId, size, qty }], coupon }
export function newOrderId() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
}

export function encodeOrder(order) {
  const json = JSON.stringify({
    v: 1, id: order.id, t: order.t, c: order.coupon || undefined,
    i: order.items.map(i => [i.productId, i.size, i.qty]),
  });
  let bin = '';
  for (const b of new TextEncoder().encode(json)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Código corto que viaja en el mensaje de WhatsApp y se pega en el panel:
//   IMO-<pedido>-<hora>-<prenda.prenda…>[-<CUPON>]
// Cada prenda es la huella (5 letras) de «producto + talla» seguida de la
// cantidad, p. ej. IMO-7KX2QH-mfx8k2ab-k3f9a2.p2x7q1-PROMO10. Solo usa letras,
// números, «-» y «.», así WhatsApp no le pone negrillas ni lo vuelve enlace.
export const itemKey = (productId, size) =>
  (cyrb53(`imothis:item:${productId}|${size}`) % 60466176).toString(36).padStart(5, '0');

export function orderCode(order) {
  const items = order.items.map(i => `${itemKey(i.productId, i.size)}${i.qty}`).join('.');
  const coupon = normalizeCode(order.coupon);
  return ['IMO', order.id, Math.floor(order.t).toString(36), items, ...(coupon ? [coupon] : [])].join('-');
}

const CODE_RE = /IMO-([A-Z2-9]{4,12})-([0-9a-z]{1,10})-((?:[0-9a-z]{5}\d{1,2}\.?)+)(?:-([A-Z0-9]{1,30}))?/;

// Busca un pedido en un texto pegado: el código corto, el enlace viejo
// (…#pedido=…) o, si no hay nada de eso, solo el número (#7KX2QH).
// products: el catálogo, para saber qué prenda y talla es cada huella.
export function findOrderInText(text, products) {
  const s = String(text ?? '');
  const m = s.match(CODE_RE);
  if (m) {
    const keys = new Map();
    for (const p of products) for (const z of p.sizes) keys.set(itemKey(p.id, z.label), [p.id, z.label]);
    const items = m[3].split('.').filter(Boolean).slice(0, 50).map(tok => {
      const [productId, size] = keys.get(tok.slice(0, 5)) ?? [`?${tok.slice(0, 5)}`, '?'];
      return { productId, size, qty: Math.max(1, Math.min(99, Number(tok.slice(5)) || 1)) };
    });
    return { order: { id: m[1], t: parseInt(m[2], 36) || null, coupon: m[4] ?? '', items } };
  }
  const link = s.match(/pedido=([\w-]+)/);
  if (link) {
    const order = decodeOrder(link[1]);
    return order ? { order } : { error: 'Ese enlace de pedido está incompleto o dañado.' };
  }
  const id = s.toUpperCase().match(/#([A-Z2-9]{6})\b/) ?? s.trim().toUpperCase().match(/^([A-Z2-9]{6})$/);
  if (id) return { id: id[1] };
  return { error: 'No encontré un código de pedido. Copia el mensaje completo del cliente.' };
}

export function decodeOrder(str) {
  try {
    const bin = atob(String(str).replace(/-/g, '+').replace(/_/g, '/'));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0))));
    if (o?.v !== 1 || !o.id || !Array.isArray(o.i)) return null;
    return {
      id: String(o.id).slice(0, 12),
      t: Number(o.t) || null,
      coupon: o.c ? normalizeCode(o.c) : '',
      items: o.i.slice(0, 50).map(([productId, size, qty]) => ({
        productId: String(productId), size: String(size), qty: Math.max(1, Math.min(99, Math.floor(Number(qty) || 1))),
      })),
    };
  } catch {
    return null;
  }
}

export const couponDiscount = (c, subtotal) => {
  if (!c || subtotal < c.minTotal) return 0;
  return c.type === 'percent'
    ? Math.round((subtotal * Math.min(c.value, 100)) / 100)
    : Math.min(c.value, subtotal);
};

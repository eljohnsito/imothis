// Forma del catálogo. La tienda y el panel usan estas mismas funciones,
// así nunca se desincronizan.
//
// catalog = {
//   version, updatedAt,
//   settings:   { storeName, marquee: [texto], whatsapp, sale: { active, title, endsAt } },
//   coupons:    [{ id, codeHash, codeHint, type: 'percent'|'amount', value, minTotal, endsAt, active }],
//   categories: [{ id, label, sizes: ['S','M',...] }],
//   products:   [{ id, name, category, price, compareAtPrice, description, tags, published,
//                  createdAt, colors: [{ name, hex, images: { front, back } }],
//                  sizes: [{ label, stock }] }]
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
      : { label: String(s.label), stock: Math.max(0, Math.floor(Number(s.stock) || 0)) })),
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
      storeName: String(st.storeName ?? 'ImOthis'),
      marquee: (st.marquee ?? []).map(String).filter(t => t.trim()),
      whatsapp: String(st.whatsapp ?? '').replace(/\D/g, ''),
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

// Devuelve { campo: 'mensaje' }. Objeto vacío = válido.
export function validateProduct(p, categories = []) {
  const errors = {};
  if (!p.name) errors.name = 'Ponle un nombre a la prenda';
  if (!categories.some(c => c.id === p.category)) errors.category = 'Elige una categoría';
  if (!(p.price > 0)) errors.price = 'Ponle un precio';
  if (p.compareAtPrice && p.compareAtPrice <= p.price) errors.compareAtPrice = 'El precio anterior debe ser mayor al actual';
  if (!p.colors[0]?.images.front) errors.images = 'Falta la foto de frente';
  if (!p.sizes.length) errors.sizes = 'Agrega al menos una talla';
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
  const str = `imothis:${normalizeCode(code)}`;
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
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

export const couponDiscount = (c, subtotal) => {
  if (!c || subtotal < c.minTotal) return 0;
  return c.type === 'percent'
    ? Math.round((subtotal * Math.min(c.value, 100)) / 100)
    : Math.min(c.value, subtotal);
};

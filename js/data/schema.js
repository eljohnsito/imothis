// Forma del catálogo. La tienda y el panel usan estas mismas funciones,
// así nunca se desincronizan.
//
// catalog = {
//   version, updatedAt,
//   settings:   { storeName, marquee: [texto] },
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

export function normalizeCatalog(raw = {}) {
  return {
    version: 2,
    updatedAt: raw.updatedAt ?? null,
    settings: {
      storeName: String(raw.settings?.storeName ?? 'ImOthis'),
      marquee: (raw.settings?.marquee ?? []).map(String).filter(t => t.trim()),
    },
    categories: (raw.categories ?? []).map(normalizeCategory),
    products: (raw.products ?? []).map(normalizeProduct),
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

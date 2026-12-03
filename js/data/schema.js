// Forma de un producto. El futuro panel "Agregar prenda" usará estas mismas
// funciones para armar y validar lo que se suba, así la tienda y el panel
// nunca se desincronizan.
//
// Producto:
// {
//   id, name, category, price, compareAtPrice, description, tags, published, createdAt,
//   colors: [{ name, hex, images: { front, back } }],
//   sizes:  [{ label, stock }]
// }

export const CATEGORIES = [
  { id: 'polos', label: 'Polos' },
  { id: 'camisas', label: 'Camisas' },
  { id: 'pantalones', label: 'Pantalones' },
  { id: 'casacas', label: 'Casacas' },
  { id: 'accesorios', label: 'Accesorios' },
];

// Tallas sugeridas por categoría (el panel las ofrecerá como punto de partida).
export const SIZE_PRESETS = {
  polos: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  camisas: ['S', 'M', 'L', 'XL'],
  pantalones: ['28', '30', '32', '34', '36'],
  casacas: ['S', 'M', 'L', 'XL'],
  accesorios: ['Única'],
};

export function slugify(text) {
  return String(text)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function normalizeProduct(raw = {}) {
  const name = String(raw.name ?? '').trim();
  const category = raw.category ?? 'polos';
  const sizes = (raw.sizes ?? (SIZE_PRESETS[category] ?? []).map(label => ({ label, stock: 0 })))
    .map(s => (typeof s === 'string'
      ? { label: s, stock: 1 }
      : { label: String(s.label), stock: Math.max(0, Math.floor(Number(s.stock) || 0)) }));

  return {
    id: raw.id || slugify(name),
    name,
    category,
    price: Number(raw.price) || 0,
    compareAtPrice: raw.compareAtPrice != null ? Number(raw.compareAtPrice) : null,
    description: String(raw.description ?? ''),
    colors: (raw.colors ?? []).map(c => ({
      name: String(c.name ?? ''),
      hex: c.hex ?? '#cccccc',
      images: { front: c.images?.front ?? '', back: c.images?.back ?? null },
    })),
    sizes,
    tags: raw.tags ?? [],
    published: raw.published !== false,
    createdAt: raw.createdAt ?? new Date().toISOString().slice(0, 10),
  };
}

// Devuelve { campo: 'mensaje' }. Objeto vacío = válido.
export function validateProduct(p) {
  const errors = {};
  if (!p.name) errors.name = 'Ponle un nombre a la prenda';
  if (!CATEGORIES.some(c => c.id === p.category)) errors.category = 'Elige una categoría';
  if (!(p.price > 0)) errors.price = 'El precio debe ser mayor a 0';
  if (!p.colors.length || !p.colors[0].images.front) errors.images = 'Sube al menos la foto de frente';
  if (!p.sizes.length) errors.sizes = 'Agrega al menos una talla';
  return errors;
}

export const stockOf = (p, label) => p.sizes.find(s => s.label === label)?.stock ?? 0;
export const totalStock = p => p.sizes.reduce((n, s) => n + s.stock, 0);

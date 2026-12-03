import { normalizeCatalog } from './schema.js';

// La tienda lee el catálogo como archivo estático. El "?t=" evita que el
// caché de GitHub Pages (hasta 10 min) muestre una versión vieja después de
// publicar desde el panel.
export async function loadCatalog(path) {
  const res = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`No se pudo leer ${path} (${res.status})`);
  return normalizeCatalog(await res.json());
}

// Solo lo que el cliente debe ver: prendas disponibles y categorías con prendas.
export function storefront(catalog) {
  const products = catalog.products.filter(p => p.published && p.colors[0]?.images.front);
  const categories = catalog.categories.filter(c => products.some(p => p.category === c.id));
  return { ...catalog, products, categories };
}

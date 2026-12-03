import { normalizeProduct, validateProduct } from './schema.js';

// La tienda solo habla con ProductRepository. Lo que cambia entre "hoy" y
// "con panel de carga" es el adaptador que se le pasa:
//
//   hoy:     new ProductRepository(new JsonFileAdapter('data/products.json'))
//   mañana:  new ProductRepository(new ApiAdapter('/api/products'))
//
// Un adaptador implementa: readAll() y write(action, product).

export class JsonFileAdapter {
  constructor(url) { this.url = url; }

  async readAll() {
    const res = await fetch(this.url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`No se pudo leer ${this.url} (${res.status})`);
    const json = await res.json();
    return json.products ?? [];
  }

  async write() {
    throw new Error('Este catálogo es de solo lectura. El panel de carga necesitará un ApiAdapter con servidor.');
  }
}

// Esqueleto para el upgrade: mismo contrato, pero contra un servidor que
// guarde productos y fotos (las fotos irían como FormData).
export class ApiAdapter {
  constructor(baseUrl) { this.baseUrl = baseUrl; }

  async readAll() {
    const res = await fetch(this.baseUrl);
    if (!res.ok) throw new Error(`API ${res.status}`);
    return res.json();
  }

  async write(action, product) {
    const method = { create: 'POST', update: 'PUT', remove: 'DELETE' }[action];
    const url = action === 'create' ? this.baseUrl : `${this.baseUrl}/${encodeURIComponent(product.id)}`;
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: action === 'remove' ? undefined : JSON.stringify(product),
    });
    if (!res.ok) throw new Error(`API ${res.status}`);
    return action === 'remove' ? null : res.json();
  }
}

export class ProductRepository {
  constructor(adapter) {
    this.adapter = adapter;
    this.cache = null;
  }

  async all() {
    if (!this.cache) this.cache = (await this.adapter.readAll()).map(normalizeProduct);
    return this.cache;
  }

  async list({ category, includeHidden = false } = {}) {
    return (await this.all()).filter(p =>
      (includeHidden || p.published) && (!category || p.category === category));
  }

  async get(id) {
    return (await this.all()).find(p => p.id === id) ?? null;
  }

  // --- Usado por el futuro panel "Agregar prenda" ---
  async create(input) {
    const product = normalizeProduct(input);
    assertValid(product);
    await this.adapter.write('create', product);
    this.cache = null;
    return product;
  }

  async update(id, patch) {
    const current = await this.get(id);
    if (!current) throw new Error(`No existe el producto ${id}`);
    const product = normalizeProduct({ ...current, ...patch, id });
    assertValid(product);
    await this.adapter.write('update', product);
    this.cache = null;
    return product;
  }

  async remove(id) {
    await this.adapter.write('remove', { id });
    this.cache = null;
  }
}

function assertValid(product) {
  const errors = validateProduct(product);
  if (Object.keys(errors).length) {
    const err = new Error('Producto inválido');
    err.errors = errors;
    throw err;
  }
}

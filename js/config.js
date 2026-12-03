// Ajustes técnicos. Lo que el dueño cambia (nombre, cinta, categorías, prendas)
// vive en data/catalog.json y se edita desde el panel (/admin/).
export const CONFIG = {
  locale: 'es-CO',
  currency: 'COP',

  // Catálogo que lee la tienda.
  catalogPath: 'data/catalog.json',

  // Número de WhatsApp para recibir pedidos (código de país + número, sin + ni espacios).
  // Ejemplo: '573001234567'. Vacío = el botón "Finalizar pedido" queda como "próximamente".
  whatsapp: '',

  // Repositorio donde el panel publica los cambios.
  github: { owner: 'eljohnsito', repo: 'imothis', branch: 'main' },

  // Cuántas versiones del catálogo guarda el panel en data/backups/.
  catalogBackups: 5,
};

export const money = new Intl.NumberFormat(CONFIG.locale, {
  style: 'currency', currency: CONFIG.currency, maximumFractionDigits: 0,
});

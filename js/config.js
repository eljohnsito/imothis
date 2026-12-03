// Ajustes generales de la tienda. Cambia aquí sin tocar el resto del código.
export const CONFIG = {
  storeName: 'ImOthis',
  locale: 'es-PE',
  currency: 'PEN',

  // Textos de la cinta inferior.
  marquee: ['Nueva colección', 'Envíos a todo el Perú', 'Cambios hasta 7 días', 'Polos premium'],

  // Número de WhatsApp para recibir pedidos (código de país + número, sin + ni espacios).
  // Ejemplo: '51987654321'. Vacío = el botón "Finalizar pedido" queda como "próximamente".
  whatsapp: '',

  // De dónde salen los productos. Hoy: un JSON. Mañana: la API del panel de carga.
  dataSource: 'data/products.json',
};

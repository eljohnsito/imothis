# OTH Style — tienda web

Tienda pensada para celular: las prendas cuelgan de un riel, se cambian deslizando (en ciclo,
sin final) y **un toque** las gira (frente/espalda). Cada visitante las ve en otro orden y, al
elegir una talla, solo ve prendas que la tienen disponible. Pestaña roja **Ofertas** con las prendas rebajadas,
campaña con cuenta regresiva real y **cupones** de descuento en la bolsa.

- Tienda: https://eljohnsito.github.io/imothis/
- Panel:  https://eljohnsito.github.io/imothis/admin/

## Panel (agregar y editar prendas)

Desde el celular o la laptop, en `/admin/`:

- **Prendas**: subir fotos (frente y espalda), nombre, categoría, precio en COP, precio
  anterior (oferta), color, tallas con unidades, etiqueta «Nuevo», visible/oculta, ordenar, eliminar.
- **Pedidos**: cada mensaje de WhatsApp termina con un **código del pedido** (`IMO-…`). Copias
  el mensaje, entras a Pedidos (acceso directo: `/admin/#pedidos`) y tocas «Pegar pedido de
  WhatsApp». Muestra el pedido con los **precios reales del catálogo** (el texto del mensaje se
  puede editar; el código no lleva precios). Los enlaces viejos `#pedido=…` siguen sirviendo. «Aceptar pedido» aparta el stock (si una
  prenda se agota se oculta sola) y queda **Por pagar → Pagado → Enviado → Entregado**. Si el
  cliente se lleva menos, «editar pedido» quita prendas y las devuelve al stock; «Cancelar»
  devuelve todo. El registro (`data/pedidos.json`) es la base de datos de ventas por ahora: no se
  recorta, no guarda nombres, teléfonos ni direcciones, y se descarga en Excel (una fila por prenda
  vendida) o JSON para pasarlo luego a otra base de datos.
- **Fotos**: «Revisar encuadre» en el editor muestra la foto recortada como en la tienda, con
  guías (eje central, gancho, hombros 18 %, cuerpo 60 %, borde de abajo 86–90 %, zonas que se
  difuminan) y otra prenda en transparencia para igualar tamaños. Plantilla descargable:
  `admin/plantilla-fotos.svg` (o PNG desde el botón «Plantilla»).
- **Ofertas**: campaña (frase + fecha de cierre; la cinta se pone roja con cuenta regresiva y
  se apaga sola al terminar), descuento rápido por categoría (%), y cupones (% o valor fijo,
  compra mínima, vencimiento). El código del cupón no queda visible en la página pública:
  solo se guarda su huella, así que anótalo al crearlo.
- **Categorías**: crear (ej. Camisetas), renombrar, ordenar, tallas sugeridas.
- **Tienda**: nombre, número de WhatsApp para pedidos, frases de la cinta y **Respaldos** (las
  últimas 5 versiones del catálogo; «Restaurar» vuelve a cualquiera).

Los cambios quedan en borrador hasta tocar **Publicar**: ahí se suben a GitHub en un solo
commit y la tienda se actualiza en ~1 minuto.

**Clave de acceso (una vez por dispositivo):** el panel pide un *fine-grained token* de GitHub
con acceso solo al repositorio `imothis` y permiso **Contents: Read and write**. Los pasos
están en la pantalla de entrada del panel. La clave se guarda solo en ese dispositivo.

## Respaldos

- **Catálogo**: el panel guarda la versión anterior en `data/backups/` cada vez que publicas
  y deja solo las últimas 5.
- **Código de la tienda**: antes de cada cambio se corre `backup.ps1`, que crea un `.zip` en
  `_backups/` (no se sube a GitHub) y deja solo los últimos 5. Para volver a una versión:
  descomprime el `.zip` y reemplaza los archivos.

## Probar en la laptop

Doble clic en **`iniciar.bat`** → `http://localhost:5173` (el servidor es `serve.ps1`, no
necesita Node ni Python).

## Estructura

| Archivo | Qué hace |
|---|---|
| `data/catalog.json` | Catálogo: ajustes, cinta, categorías y prendas (lo edita el panel) |
| `js/config.js` | Moneda (COP), WhatsApp para pedidos, repositorio de GitHub |
| `js/data/schema.js` | Forma del catálogo y validación (la usan tienda y panel) |
| `js/rack.js` | El perchero: deslizar, balanceo, toque para girar, tono de fondo |
| `js/main.js` | Tienda: ficha, tallas, ofertas, cinta, bolsa con cupones, animaciones |
| `admin/` | Panel: `admin.js` (pantallas), `github.js` (publicar), `images.js` (comprimir fotos) |

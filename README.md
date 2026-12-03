# ImOthis — tienda web

Tienda pensada para celular: las prendas cuelgan de un riel, se cambian deslizando,
**un toque** las gira (frente/espalda) y **doble toque** las agrega a la bolsa.

- Tienda: https://eljohnsito.github.io/imothis/
- Panel:  https://eljohnsito.github.io/imothis/admin/

## Panel (agregar y editar prendas)

Desde el celular o la laptop, en `/admin/`:

- **Prendas**: subir fotos (frente y espalda), nombre, categoría, precio en COP, precio
  anterior (oferta), color, tallas con unidades, etiqueta «Nuevo», visible/oculta, ordenar, eliminar.
- **Categorías**: crear (ej. Camisetas), renombrar, ordenar, tallas sugeridas.
- **Cinta**: frases de la franja negra y nombre de la tienda.
- **Respaldos**: las últimas 5 versiones del catálogo; «Restaurar» vuelve a cualquiera.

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
| `js/rack.js` | El perchero: deslizar, balanceo, toque/doble toque, giro, tono de fondo |
| `js/main.js` | Tienda: ficha, tallas, bolsa, animaciones |
| `admin/` | Panel: `admin.js` (pantallas), `github.js` (publicar), `images.js` (comprimir fotos) |

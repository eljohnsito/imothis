# ImOthis — tienda web

Tienda pensada para celular: las prendas cuelgan de un riel, se cambian deslizando y se giran tocándolas.

## Cómo abrirla

Doble clic en **`iniciar.bat`** → se abre `http://localhost:5173`.
(No necesita Node ni Python; el servidor es `serve.ps1`.)

### Verla en el celular (mismo WiFi)

Una sola vez, en PowerShell **como administrador**:

```powershell
netsh http add urlacl url=http://+:5173/ user="$env:USERDOMAIN\$env:USERNAME"
New-NetFirewallRule -DisplayName "Tienda ImOthis 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private
```

Después, al abrir `iniciar.bat`, la ventana muestra la dirección para el celular (ej. `http://192.168.1.11:5173`).
Para deshacerlo: `netsh http delete urlacl url=http://+:5173/` y `Remove-NetFirewallRule -DisplayName "Tienda ImOthis 5173"`.

## Agregar una prenda (por ahora, a mano)

1. Pon las fotos en `PRENDAS/<CATEGORIA>/` (frente y, si tienes, espalda). Formato vertical 3:4, prenda colgada sobre fondo liso.
2. Copia un bloque en `data/products.json` y cambia nombre, precio, fotos y tallas (`stock: 0` = agotada).

## Estructura

| Archivo | Qué hace |
|---|---|
| `js/config.js` | Nombre de la tienda, moneda, textos de la cinta, WhatsApp para pedidos |
| `data/products.json` | Catálogo |
| `js/data/schema.js` | Forma de un producto, categorías, tallas sugeridas, validación |
| `js/data/repository.js` | Acceso a productos: `list / get / create / update / remove` |
| `js/rack.js` | El perchero: deslizar, balanceo, giro, fundido de bordes y tono de fondo |
| `js/cart.js` | Bolsa de compras (se guarda en el navegador) |
| `js/main.js` | Une todo: ficha, tallas, bolsa |

## Preparado para el panel "Agregar prenda"

- `ProductRepository.create/update/remove` ya validan con `validateProduct` (los mismos mensajes servirán en el formulario).
- `ApiAdapter` es el esqueleto para guardar en un servidor: cambiar en `main.js`
  `new JsonFileAdapter(...)` por `new ApiAdapter('/api/products')`.
- `SIZE_PRESETS` y `CATEGORIES` alimentarán los selectores del formulario.
- Falta: el servidor que guarde productos y suba fotos, y la pantalla del panel con contraseña.

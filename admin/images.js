// Prepara una foto antes de subirla: la achica (máx. 1600 px), la comprime
// (WebP si el navegador puede, si no JPEG) y sugiere el color de la prenda.
const MAX = 1600;

export async function prepareImage(file) {
  const source = await decode(file);
  const w0 = source.width, h0 = source.height;
  const scale = Math.min(1, MAX / Math.max(w0, h0));
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, w, h);
  source.close?.();

  let blob = await toBlob(canvas, 'image/webp', 0.86);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.86);
  if (!blob) throw new Error('No se pudo procesar la foto');

  return {
    blob,
    ext: blob.type === 'image/webp' ? 'webp' : 'jpg',
    color: centerColor(ctx, w, h),
    portrait: h >= w,
  };
}

async function decode(file) {
  if (!file.type.startsWith('image/')) throw new Error('El archivo no es una imagen');
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function toBlob(canvas, type, quality) {
  return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

// Promedio del centro de la foto (donde suele estar la prenda).
function centerColor(ctx, w, h) {
  const x = Math.round(w * 0.38), y = Math.round(h * 0.4);
  const cw = Math.max(1, Math.round(w * 0.24)), ch = Math.max(1, Math.round(h * 0.25));
  const d = ctx.getImageData(x, y, cw, ch).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  const hex = v => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

// "Perchero": carrusel de prendas colgadas de un riel.
// - Arrastre 1:1 con el dedo, rebote en los extremos y "flick" para pasar rápido.
// - Las prendas se balancean como péndulo según la aceleración del riel.
// - Un toque gira la prenda (frente/espalda).
// - Con 3 o más prendas el riel es un ciclo: después de la última vuelve la primera.

// Zona nítida de la foto; fuera de ella se difumina. La plantilla de fotos
// (admin/plantilla-fotos.svg) usa estas mismas medidas.
export const FADE = { side: 0.1, top: 0.035, bottom: 0.87 };

// Dibuja la foto recortada a 3:4 (como object-fit: cover) con los bordes
// difuminados "horneados". La usan el perchero y el panel (revisar encuadre).
export function drawFaded(canvas, img, maxW = 900) {
  const W = Math.min(img.naturalWidth, maxW);
  const H = Math.round(W * 4 / 3);
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  // 'high' achica sin dientes de sierra (el valor por defecto pixela bordados y texto)
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const r = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  const dw = img.naturalWidth * r, dh = img.naturalHeight * r;
  ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  ctx.globalCompositeOperation = 'destination-in';
  const h = ctx.createLinearGradient(0, 0, W, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)');
  h.addColorStop(FADE.side, '#000');
  h.addColorStop(1 - FADE.side, '#000');
  h.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = h;
  ctx.fillRect(0, 0, W, H);
  const v = ctx.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(FADE.top, '#000');
  v.addColorStop(FADE.bottom, '#000');
  v.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
}

export function createRack(stage, track, opts = {}) {
  const {
    onIndexChange = () => {},
    onProgress = () => {},
    onTap = () => {},
    onTone = () => {},
    reducedMotion = false,
  } = opts;

  let slides = [];
  let index = 0;        // en modo ciclo puede crecer sin límite; la prenda real es cur()
  let pos = 0;          // posición continua (0 = primera prenda)
  let loop = false;     // ciclo infinito (desde 3 prendas)
  const mod = (a, n) => ((a % n) + n) % n;
  const cur = () => (loop ? mod(index, slides.length) : index);
  // distancia de la prenda i a la posición p, por el camino más corto en el ciclo
  const dist = (i, p) => {
    const d = i - p;
    return loop ? mod(d + slides.length / 2, slides.length) - slides.length / 2 : d;
  };
  let vel = 0;          // prendas por segundo
  let prevPos = 0;
  let spacing = 300;    // px entre prendas

  // péndulo (grados)
  let theta = 0, thetaV = 0, trackVelPrev = 0, accS = 0;
  const K = 52, C = 3.4, G = reducedMotion ? 0 : 0.016, MAX_THETA = 12;

  let running = false, lastT = 0;
  let drag = null;

  // ---------- DOM ----------
  function setItems(items, startIndex = 0, { intro = true } = {}) {
    track.replaceChildren();
    slides = items.map((item, i) => {
      const fig = document.createElement('figure');
      fig.className = 'slide';
      fig.dataset.i = i;
      fig.setAttribute('role', 'group');
      fig.setAttribute('aria-label', `${item.alt} (${i + 1} de ${items.length})`);
      const hang = document.createElement('div');
      hang.className = 'slide-hang';
      const card = document.createElement('div');
      card.className = 'slide-card';
      const s = { fig, hang, card, hasBack: !!item.back, back: false, hidden: false, tones: {}, faces: {}, faceList: [], active: false, flipTimer: 0 };
      s.faces.front = makeFace(item.front, item.alt, s, 'front');
      s.faces.front.classList.add('is-shown');
      card.append(s.faces.front);
      if (item.back) {
        s.faces.back = makeFace(item.back, `${item.alt}, espalda`, s, 'back');
        card.append(s.faces.back);
      }
      hang.append(card);
      fig.append(hang);
      track.append(fig);
      return s;
    });

    loop = slides.length >= 3;
    index = Math.max(0, Math.min(slides.length - 1, startIndex));
    pos = prevPos = index;
    vel = 0; theta = 0; thetaV = reducedMotion || !intro ? 0 : 28; accS = 0; trackVelPrev = 0;
    measure();
    render();

    if (!reducedMotion && intro) {
      slides.forEach((s, i) => s.fig.animate(
        [{ translate: '0 -40px' }, { translate: '0 0' }],
        { duration: 900, delay: Math.abs(dist(i, index)) * 90, easing: 'cubic-bezier(.2,.9,.25,1.12)', fill: 'backwards' },
      ));
    }
    kick();
    onIndexChange(cur(), 0);
  }

  // Cada cara es un <canvas> con la foto y los bordes ya difuminados "horneados".
  // (Las máscaras CSS no se repintan bien en Chrome al cambiar la foto.)
  // La foto se pide y se dibuja cuando la prenda está cerca (ver render), al
  // tamaño real de la pantalla (celulares con pantalla densa ven 3 px por
  // punto); las lejanas se borran para no llenar la memoria del celular.
  function makeFace(src, alt, slide, face) {
    const canvas = document.createElement('canvas');
    canvas.className = `face face-${face}`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', alt);
    const img = new Image();
    img.decoding = 'async';
    const paint = () => {
      const target = Math.ceil(slide.fig.offsetWidth * Math.min(window.devicePixelRatio || 1, 3));
      drawFaded(canvas, img, Math.max(600, target));
      canvas.classList.add('is-loaded');
      slide.tones[face] = slide.tones[face] || sampleTone(img);
      onTone();
    };
    img.addEventListener('load', () => { if (slide.active) paint(); }, { once: true });
    slide.faceList.push({
      show() {
        if (img.complete && img.naturalWidth) paint();
        else if (!img.getAttribute('src')) img.src = src;
      },
      drop() {
        canvas.classList.remove('is-loaded');
        canvas.width = canvas.height = 0;
      },
    });
    return canvas;
  }

  // Color del fondo de la foto (promedio de los bordes) para fundir la página con ella.
  function sampleTone(img) {
    try {
      const w = 24, h = 32;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const d = ctx.getImageData(0, 0, w, h).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = Math.floor(h * 0.12); y < Math.floor(h * 0.88); y++) {
        for (const x of [0, 1, w - 2, w - 1]) {
          const k = (y * w + x) * 4;
          r += d[k]; g += d[k + 1]; b += d[k + 2]; n++;
        }
      }
      return [r / n, g / n, b / n];
    } catch {
      return null; // imagen de otro dominio sin CORS: se usa el tono por defecto
    }
  }

  function toneOf(i) {
    const s = slides[i];
    if (!s) return null;
    return (s.back && s.tones.back) || s.tones.front || null;
  }

  function toneAt(p) {
    const n = slides.length;
    if (!n) return null;
    const i0 = loop ? mod(Math.floor(p), n) : Math.max(0, Math.min(n - 1, Math.floor(p)));
    const i1 = loop ? mod(i0 + 1, n) : Math.min(n - 1, i0 + 1);
    p = loop ? i0 + (p - Math.floor(p)) : p;
    const a = toneOf(i0), b = toneOf(i1) || a;
    if (!a) return null;
    const t = Math.max(0, Math.min(1, p - i0));
    return a.map((v, k) => v + (b[k] - v) * t);
  }

  function measure() {
    const w = stage.clientWidth;
    const sw = slides[0]?.fig.offsetWidth || w * 0.9;
    const peek = w < 600 ? 22 : 44;
    // móvil: que asome un poco la prenda vecina; escritorio: que se vean enteras con aire.
    spacing = Math.min(w / 2 - peek + 0.42 * sw, 0.92 * sw + 28);
  }

  // ---------- Render ----------
  function render() {
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const d = dist(i, pos);
      const ad = Math.abs(d);
      // a la vista o a 3 prendas: dibujar sus fotos; a más de 6: soltarlas
      if (ad < 3.5 && !s.active) { s.active = true; s.faceList.forEach(f => f.show()); }
      else if (ad > 6 && s.active) { s.active = false; s.faceList.forEach(f => f.drop()); }
      if (ad > 2.4) {
        if (!s.hidden) { s.fig.style.visibility = 'hidden'; s.hidden = true; }
        continue;
      }
      if (s.hidden) { s.fig.style.visibility = ''; s.hidden = false; }
      const k = Math.min(ad, 1);
      const scale = 1 - 0.16 * k;
      s.fig.style.transform = `translate3d(${(d * spacing).toFixed(2)}px,0,0) scale(${scale.toFixed(4)})`;
      s.fig.style.opacity = (1 - Math.min(ad, 1.6) * 0.42).toFixed(3);
      s.fig.style.zIndex = String(100 - Math.round(ad * 10));
      s.hang.style.transform = `rotate(${(theta * (1 - 0.3 * k)).toFixed(3)}deg)`;
    }
    onProgress(loop ? mod(pos, slides.length) : pos);
  }

  // ---------- Física ----------
  function frame(t) {
    const dt = lastT ? Math.min((t - lastT) / 1000, 1 / 30) : 1 / 60;
    lastT = t;

    if (drag) {
      const inst = (pos - prevPos) / dt;
      vel = vel * 0.55 + inst * 0.45;
    } else {
      const k = 190, c = 26; // resorte casi crítico hacia la prenda actual
      vel += (-k * (pos - index) - c * vel) * dt;
      pos += vel * dt;
    }
    prevPos = pos;

    // el riel se mueve en sentido contrario al índice
    const trackVel = -vel * spacing;
    const acc = (trackVel - trackVelPrev) / dt;
    trackVelPrev = trackVel;
    accS += (Math.max(-40000, Math.min(40000, acc)) - accS) * 0.3;

    thetaV += (-K * theta - C * thetaV + G * accS) * dt;
    theta = Math.max(-MAX_THETA, Math.min(MAX_THETA, theta + thetaV * dt));

    render();

    const settled = !drag
      && Math.abs(pos - index) < 0.0008 && Math.abs(vel) < 0.002
      && Math.abs(theta) < 0.03 && Math.abs(thetaV) < 0.08;
    if (settled) {
      pos = prevPos = index; vel = 0; theta = 0; thetaV = 0; accS = 0; trackVelPrev = 0;
      render();
      running = false; lastT = 0;
      return;
    }
    requestAnimationFrame(frame);
  }

  function kick() {
    if (running) return;
    running = true; lastT = 0;
    requestAnimationFrame(frame);
  }

  // ---------- Navegación ----------
  function clamp(i) { return loop ? i : Math.max(0, Math.min(slides.length - 1, i)); }

  function goTo(i) {
    const next = clamp(i);
    if (next !== index) {
      const dir = Math.sign(next - index);
      index = next;
      onIndexChange(cur(), dir);
      if (navigator.vibrate) try { navigator.vibrate(6); } catch {}
    }
    kick();
  }

  // Giro: la cara nueva entra deslizándose suavemente desde un lado con un
  // fundido, la anterior se desliza hacia el otro, y la prenda se mece en el
  // gancho. Sin cambiar de tamaño ni rotación 3D (no se nota el fondo de la foto).
  function flip(i = cur()) {
    const s = slides[i];
    if (!s) return null;
    if (!s.hasBack) { nudge(); return null; }
    s.back = !s.back;
    const dir = s.back ? 1 : -1;
    const show = s.back ? s.faces.back : s.faces.front;
    const hide = s.back ? s.faces.front : s.faces.back;
    show.style.zIndex = '2';
    hide.style.zIndex = '1';
    show.getAnimations().forEach(a => a.cancel());
    hide.getAnimations().forEach(a => a.cancel());
    show.classList.add('is-shown');
    clearTimeout(s.flipTimer);

    // La opacidad la maneja el CSS (.face transition). La cara nueva queda
    // encima y la anterior sigue visible debajo hasta que la nueva cubre todo,
    // así el fondo nunca "parpadea" a mitad del giro.
    if (reducedMotion) {
      hide.classList.remove('is-shown');
    } else {
      const ease = 'cubic-bezier(.22,.7,.18,1)';
      show.animate(
        [{ transform: `translateX(${18 * dir}px)`, filter: 'blur(6px)' },
          { transform: 'translateX(0)', filter: 'blur(0px)' }],
        { duration: 720, easing: ease },
      );
      hide.animate(
        [{ transform: 'translateX(0)', filter: 'blur(0px)' },
          { transform: `translateX(${-18 * dir}px)`, filter: 'blur(5px)' }],
        { duration: 720, easing: ease, fill: 'forwards' },
      );
      s.flipTimer = setTimeout(() => {
        hide.classList.remove('is-shown');
        s.flipTimer = setTimeout(() => hide.getAnimations().forEach(a => a.cancel()), 650);
      }, 700);
      thetaV += 16 * dir;
    }
    kick();
    onTone();
    return s.back;
  }

  function nudge(strength = 38) {
    if (reducedMotion) return;
    thetaV += strength * (Math.random() < 0.5 ? -1 : 1);
    kick();
  }

  // ---------- Gestos ----------
  // mantener presionada la foto no abre el menú de "guardar imagen"
  stage.addEventListener('contextmenu', e => { if (e.pointerType !== 'mouse') e.preventDefault(); });

  stage.addEventListener('pointerdown', e => {
    if (e.button !== 0 || drag || e.target.closest('button')) return;
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      pos, start: index, t: performance.now(), moved: false,
      target: e.target.closest('.slide'),
    };
    try { stage.setPointerCapture(e.pointerId); } catch {}
    stage.classList.add('is-dragging');
    kick();
  });

  stage.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 8 || Math.abs(e.clientY - drag.y) > 8) drag.moved = true;
    let p = drag.pos - dx / spacing;
    const max = slides.length - 1;
    if (!loop && p < 0) p *= 0.32;                        // rebote al inicio
    else if (!loop && p > max) p = max + (p - max) * 0.32; // rebote al final
    pos = p;
  });

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    stage.classList.remove('is-dragging');

    if (!d.moved && e.type === 'pointerup' && performance.now() - d.t < 450) {
      pos = d.pos;
      const tapped = d.target ? Number(d.target.dataset.i) : -1;
      if (tapped === cur()) onTap(cur(), e.clientX, e.clientY);
      else if (tapped >= 0) goTo(index + Math.round(dist(tapped, index)));
      kick();
      return;
    }

    let target = Math.round(pos);
    if (Math.abs(vel) > 0.8) target = d.start + Math.sign(vel); // flick
    target = Math.max(d.start - 1, Math.min(d.start + 1, target));
    goTo(target);
  }
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  // rueda / trackpad en escritorio
  let wheelAcc = 0, wheelLock = 0;
  stage.addEventListener('wheel', e => {
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    e.preventDefault();
    if (performance.now() < wheelLock) return;
    wheelAcc += delta;
    if (Math.abs(wheelAcc) > 50) {
      goTo(index + Math.sign(wheelAcc));
      wheelAcc = 0;
      wheelLock = performance.now() + 420;
    }
  }, { passive: false });

  new ResizeObserver(() => { measure(); render(); }).observe(stage);

  return {
    setItems,
    goTo,
    next: () => goTo(index + 1),
    prev: () => goTo(index - 1),
    flip,
    nudge,
    isBack: i => !!slides[i]?.back,
    hasBack: i => !!slides[i]?.hasBack,
    face: i => (slides[i] ? (slides[i].back ? slides[i].faces.back : slides[i].faces.front) : null),
    toneAt,
    get index() { return cur(); },
    get count() { return slides.length; },
    get loops() { return loop; },
  };
}

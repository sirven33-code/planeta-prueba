/* Texturas procedurales (albedo, normal y rugosidad) generadas en el navegador. */
(() => {
'use strict';
const THREE = window.THREE;
const J = window.Jardin = window.Jardin || {};

let seed = 1234;
const rnd = J.rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const clamp = J.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = J.smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Ruido de valor periódico (las texturas se repiten sin costuras).
const LAT = new Float32Array(65536);
for (let i = 0; i < LAT.length; i++) LAT[i] = rnd();
function vnoise(x, y, px, py) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const x0 = ((ix % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((iy % py) + py) % py, y1 = (y0 + 1) % py;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = LAT[(y0 * 256 + x0) & 65535], b = LAT[(y0 * 256 + x1) & 65535];
  const c = LAT[(y1 * 256 + x0) & 65535], d = LAT[(y1 * 256 + x1) & 65535];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(u, v, f, oct) {
  let s = 0, a = .5, n = 0;
  for (let o = 0; o < oct; o++, f *= 2, a *= .5) { s += a * vnoise(u * f, v * f, f, f); n += a; }
  return s / n;
}
J.fbm = fbm; J.vnoise = vnoise;

let maxAniso = 4;
J.setAnisotropy = v => { maxAniso = Math.min(8, v); };

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function texture(c, srgb, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = maxAniso;
  if (srgb) t.encoding = THREE.sRGBEncoding;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// fn(u,v) -> [r,g,b] 0..255
function paint(w, h, fn) {
  const c = canvas(w, h), ctx = c.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const col = fn(x / w, y / h, x, y), i = (y * w + x) * 4;
    d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = col.length > 3 ? col[3] : 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
// Mapa normal a partir de un mapa de alturas (Float32Array).
function normalFromHeight(H, w, h, strength) {
  return paint(w, h, (u, v, x, y) => {
    const l = H[y * w + (x + w - 1) % w], r = H[y * w + (x + 1) % w];
    const t = H[((y + h - 1) % h) * w + x], b = H[((y + 1) % h) * w + x];
    let nx = (l - r) * strength, ny = (b - t) * strength, nz = 1;
    const m = Math.hypot(nx, ny, nz);
    return [(nx / m * .5 + .5) * 255, (ny / m * .5 + .5) * 255, (nz / m * .5 + .5) * 255];
  });
}

/* Atlas de flores: mitad izquierda = pétalo, mitad derecha = hoja.
   u = ancho, v = base (0) → punta (1). El color final lo aportan los vértices. */
J.floraAtlas = function () {
  const W = 512, H = 256, hw = 256;
  const height = new Float32Array(W * H), rough = new Float32Array(W * H);
  const albedo = paint(W, H, (u, v, x, y) => {
    const leaf = x >= hw;
    const s = ((x % hw) / hw - .5) * 2;          // -1..1 a lo ancho
    const t = 1 - y / H;                          // 0 base, 1 punta (flipY)
    const n = fbm(x / W, y / H, 8, 4), fine = fbm(x / W, y / H, 64, 2);
    const i = y * W + x;
    if (!leaf) {
      // Venas en abanico que parten de la base.
      const fan = s / (.28 + Math.sin(Math.PI * clamp(t * .85 + .08, 0, 1)) * .9);
      const warp = (fbm(x / W, y / H, 16, 2) - .5) * .5;
      const veins = Math.pow(Math.abs(Math.sin((fan * 7 + warp) * Math.PI)), 10) * smooth(1, .45, t);
      const fineV = Math.pow(Math.abs(Math.sin((fan * 19 + warp * 3) * Math.PI)), 6);
      const rib = Math.exp(-s * s * 140);
      height[i] = -veins * .55 - fineV * .12 - rib * .7 + fine * .35 + n * .6;
      rough[i] = .5 + (fine - .5) * .5;
      let k = 228 + (n - .5) * 55 + (fine - .5) * 34 - veins * 38 - fineV * 9 - rib * 14;
      if (fine > .66 && t < .4) k -= (fine - .66) * 160;            // motas naturales
      const edge = smooth(.7, 1, Math.abs(s)) * 16;
      return [clamp(k + edge, 0, 255), clamp(k + edge * .8, 0, 255), clamp(k + edge * .8, 0, 255)];
    }
    const mid = Math.exp(-s * s * 260);
    const sec = Math.pow(1 - Math.abs(Math.sin((t * 8 - Math.abs(s) * 3.1) * Math.PI)), 9) * smooth(.98, .6, Math.abs(s));
    const cells = Math.abs(fbm(x / W, y / H, 40, 2) - .5) * 2;
    height[i] = mid * 1.6 + sec * .9 + cells * .7 + n * .4;
    rough[i] = .42 + cells * .3 + (n - .5) * .4;
    let k = 188 + (n - .5) * 90 + (fine - .5) * 35 + mid * 52 + sec * 34 - cells * 16;
    const dry = smooth(.68, .82, fbm(x / W + .37, y / H, 6, 3));    // manchas secas
    return [clamp(k + dry * 60, 0, 255), clamp(k + 8 - dry * 4, 0, 255), clamp(k - 14 - dry * 40, 0, 255)];
  });
  const roughC = paint(W, H, (u, v, x, y) => { const g = clamp(rough[y * W + x], 0, 1) * 255; return [g, g, g]; });
  return { map: texture(albedo, true), normalMap: texture(normalFromHeight(height, W, H, 1.35)), roughnessMap: texture(roughC) };
};

/* Suelo: hojarasca, tierra húmeda y guijarros. */
function groundSet(size, base, alt, pebbles, blades) {
  const H = new Float32Array(size * size), col = new Float32Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, u = x / size, v = y / size;
    const n = fbm(u, v, 6, 5), g = fbm(u + .31, v + .77, 48, 3);
    const t = smooth(.35, .68, n);
    for (let k = 0; k < 3; k++) col[i * 3 + k] = (base[k] + (alt[k] - base[k]) * t) * (.72 + g * .56);
    H[i] = n * 2.2 + g * 1.6;
  }
  const stamp = (cx, cy, rx, ry, ang, rgb, hgt, round) => {
    const R = Math.ceil(Math.max(rx, ry)), ca = Math.cos(ang), sa = Math.sin(ang);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const a = (dx * ca + dy * sa) / rx, b = (-dx * sa + dy * ca) / ry, q = a * a + b * b;
      if (q > 1) continue;
      const px = (cx + dx + size) % size, py = (cy + dy + size) % size, i = py * size + px;
      const dome = round ? Math.sqrt(1 - q) : 1 - q * .5;
      const shade = .68 + dome * .42 + (fbm(px / size, py / size, 96, 2) - .5) * .35;
      for (let k = 0; k < 3; k++) col[i * 3 + k] = rgb[k] * shade;
      H[i] = Math.max(H[i], 2 + dome * hgt);
    }
  };
  for (let n = 0; n < blades; n++) {
    const g = rnd(), c = g < .55 ? [62, 92, 40] : g < .82 ? [104, 122, 52] : [128, 100, 60];
    stamp(rnd() * size | 0, rnd() * size | 0, 4 + rnd() * 9, 1 + rnd() * 1.6, rnd() * 6.28, c, 1.4, false);
  }
  for (let n = 0; n < pebbles; n++) {
    const r = 1.5 + Math.pow(rnd(), 3) * 9, g = 80 + rnd() * 80;
    stamp(rnd() * size | 0, rnd() * size | 0, r, r * (.6 + rnd() * .4), rnd() * 6.28, [g + 8, g, g - 12], 1 + r * .35, true);
  }
  const c = paint(size, size, (u, v, x, y) => { const i = (y * size + x) * 3; return [clamp(col[i], 0, 255), clamp(col[i + 1], 0, 255), clamp(col[i + 2], 0, 255)]; });
  return { map: texture(c, true, true), normalMap: texture(normalFromHeight(H, size, size, 1.1), false, true) };
}
J.soilTextures = () => groundSet(512, [62, 50, 38], [96, 80, 62], 620, 140);
J.turfTextures = () => groundSet(512, [46, 68, 30], [90, 112, 46], 45, 5200);

/* Corteza y roca (grises, teñidas por vértice o material). */
J.barkTextures = function () {
  const S = 256, H = new Float32Array(S * S);
  const c = paint(S, S, (u, v, x, y) => {
    const w = fbm(u, v, 5, 4);
    const ridge = Math.abs(Math.sin((u * 14 + w * 4) * Math.PI)), f = fbm(u, v, 40, 3);
    H[y * S + x] = Math.pow(ridge, .5) * 3 + f * 1.5;
    const k = 80 + ridge * 100 + (f - .5) * 90;
    return [k, k * .93, k * .87];
  });
  return { map: texture(c, true, true), normalMap: texture(normalFromHeight(H, S, S, 1.4), false, true) };
};
J.rockTextures = function () {
  const S = 256, H = new Float32Array(S * S);
  const c = paint(S, S, (u, v, x, y) => {
    const n = fbm(u, v, 6, 6), f = fbm(u + .5, v, 32, 3), crack = Math.pow(1 - Math.abs(fbm(u, v + .3, 7, 4) - .5) * 2, 14);
    H[y * S + x] = n * 7 + f * 2 - crack * 2.5;
    const k = 120 + (n - .5) * 150 + (f - .5) * 80 - crack * 45;
    const moss = smooth(.56, .7, fbm(u + .2, v + .6, 5, 4));
    return [clamp(k - moss * 46, 0, 255), clamp(k - moss * 2, 0, 255), clamp(k - 6 - moss * 62, 0, 255)];
  });
  return { map: texture(c, true, true), normalMap: texture(normalFromHeight(H, S, S, 1.2), false, true) };
};

/* Ramilletes de hojas / flores de árbol con transparencia recortada. */
J.clumpTexture = function (blossom) {
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  const n = blossom ? 75 : 120;
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * S * .4, x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    g.save(); g.translate(x, y); g.rotate(rnd() * 6.283);
    const lum = 150 + rnd() * 80 + (y < S / 2 ? 24 : -14);
    if (blossom && rnd() > .12) {
      const R = 9 + rnd() * 9;
      for (let p = 0; p < 5; p++) {
        g.rotate(6.283 / 5);
        const gr = g.createLinearGradient(0, 0, R, 0);
        gr.addColorStop(0, `rgb(${lum - 40},${lum * .45},${lum * .6})`);
        gr.addColorStop(1, `rgb(${Math.min(255, lum + 45)},${lum + 4},${Math.min(255, lum + 22)})`);
        g.fillStyle = gr; g.beginPath(); g.ellipse(R * .55, 0, R * .55, R * .38, 0, 0, 6.283); g.fill();
      }
      g.fillStyle = '#f3c65c'; g.beginPath(); g.arc(0, 0, R * .14, 0, 6.283); g.fill();
    } else {
      const L = 16 + rnd() * 16;
      g.fillStyle = blossom ? `rgb(${lum * .45},${lum * .62},${lum * .3})` : `rgb(${lum * .78},${lum},${lum * .55})`;
      g.beginPath(); g.moveTo(-L / 2, 0); g.quadraticCurveTo(0, -L * .34, L / 2, 0); g.quadraticCurveTo(0, L * .34, -L / 2, 0); g.fill();
      g.strokeStyle = 'rgba(255,255,220,.45)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L / 2, 0); g.lineTo(L / 2, 0); g.stroke();
    }
    g.restore();
  }
  return texture(c, true);
};

J.softDot = function () {
  return texture(paint(64, 64, (u, v) => {
    const d = Math.hypot(u - .5, v - .5) * 2, a = Math.pow(clamp(1 - d, 0, 1), 2);
    return [255, 255, 255, a * 255];
  }), false);
};
J.puffTexture = function () {
  return texture(paint(256, 256, (u, v) => {
    const dx = (u - .5) * 2, dy = (v - .5) * 2, n = fbm(u, v, 5, 5);
    const d = Math.hypot(dx, dy) + (n - .5) * 1.1;
    const a = smooth(.95, .2, d) * smooth(1, .7, Math.hypot(dx, dy));
    const k = 255 - smooth(-.2, .8, dy) * 70 + (n - .5) * 40;
    return [clamp(k, 0, 255), clamp(k, 0, 255), clamp(k + 6, 0, 255), a * 255];
  }), true);
};
J.planetTexture = function () {
  return texture(paint(1024, 512, (u, v) => {
    const w = fbm(u, v, 6, 5), w2 = fbm(u + .4, v + .2, 24, 3);
    const lat = v + (w - .5) * .11 + (w2 - .5) * .025;
    const b = Math.sin(lat * 46) * .5 + Math.sin(lat * 17 + 1.3) * .35 + Math.sin(lat * 103) * .15;
    const t = b * .5 + .5;
    const storm = smooth(.075, .02, Math.hypot((u - .3) * 1.4, (v - .62) * 2.4) + (w2 - .5) * .04);
    const k = (w2 - .5) * 32;
    return [clamp(172 + t * 70 + k + storm * 20, 0, 255), clamp(116 + t * 66 + k - storm * 30, 0, 255), clamp(104 + t * 50 + k - storm * 35, 0, 255)];
  }), true, true);
};
J.ringTexture = function () {
  const c = paint(512, 4, u => {
    const n = fbm(u, .1, 48, 3), m = fbm(u, .6, 8, 3);
    const gap = smooth(.012, .03, Math.abs(u - .62));
    const a = smooth(0, .06, u) * smooth(1, .9, u) * gap * clamp(.25 + n * 1.1 - (m - .5), 0, 1);
    return [200 + m * 50, 170 + m * 50, 150 + n * 50, a * 255];
  });
  return texture(c, true);
};
J.wingTexture = function () {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(0, S / 2, 4, 0, S / 2, S);
  gr.addColorStop(0, '#5a3348'); gr.addColorStop(.3, '#f2d9e4'); gr.addColorStop(.75, '#ffffff'); gr.addColorStop(.93, '#6b4054'); gr.addColorStop(1, '#2a1822');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(60,28,44,.6)'; g.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(0, S / 2); g.quadraticCurveTo(S * .5, S / 2, S * Math.cos(-1.2 + i * .3), S / 2 + S * Math.sin(-1.2 + i * .3)); g.stroke(); }
  g.fillStyle = '#fff';
  for (let i = 0; i < 14; i++) { const a = -1.3 + i * .2; g.beginPath(); g.arc(Math.cos(a) * S * .9, S / 2 + Math.sin(a) * S * .9, 2, 0, 6.283); g.fill(); }
  return texture(c, true);
};
})();

/* Modelos botánicos procedurales, materiales con viento/translucidez e instancing con LOD. */
(() => {
'use strict';
const THREE = window.THREE;
const J = window.Jardin;
const { clamp, smooth } = J;
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const col = J.col = hex => new THREE.Color(hex).convertSRGBToLinear();
const mix = (a, b, t) => a.clone().lerp(b, clamp(t, 0, 1));

/* ---------- Constructor de geometría ---------- */
class Builder {
  constructor() { this.p = []; this.uv = []; this.c = []; this.f = []; this.i = []; }
  // fn(u, v) -> {p:Vector3, uv:[u,v], c:Color, flex:[aleteo, translucidez]}
  grid(nu, nv, fn) {
    const base = this.p.length / 3;
    for (let r = 0; r <= nv; r++) for (let k = 0; k <= nu; k++) {
      const s = fn(k / nu, r / nv);
      this.p.push(s.p.x, s.p.y, s.p.z); this.uv.push(s.uv[0], s.uv[1]);
      this.c.push(s.c.r, s.c.g, s.c.b); this.f.push(s.flex[0], s.flex[1]);
    }
    for (let r = 0; r < nv; r++) for (let k = 0; k < nu; k++) {
      const a = base + r * (nu + 1) + k, b = a + 1, d = a + nu + 1, e = d + 1;
      this.i.push(a, b, d, b, e, d);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aFlex', new THREE.Float32BufferAttribute(this.f, 2));
    g.setIndex(this.i);
    g.computeVertexNormals();
    return g;
  }
}
J.Builder = Builder;

const PLAIN = [.75, .5];              // zona lisa del atlas (tallos, anteras)
function frame(dir) {
  const d = dir.clone().normalize();
  let side = new V3().crossVectors(d, UP);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const up = new V3().crossVectors(side, d).normalize();
  return { d, side, up };
}

// Tubo cónico a lo largo de una curva de Bézier cuadrática.
function tube(b, p0, p1, p2, r0, r1, sides, segs, c0, c1) {
  const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
  b.grid(sides, segs, (u, v) => {
    const pt = curve.getPoint(v), fr = frame(curve.getTangent(v));
    const a = u * Math.PI * 2, r = r0 + (r1 - r0) * v;
    pt.addScaledVector(fr.side, Math.cos(a) * r).addScaledVector(fr.up, Math.sin(a) * r);
    return { p: pt, uv: [.52 + u * .06, .3 + v * .4], c: mix(c0, c1, v), flex: [0, .1] };
  });
  return curve;
}

/* Pétalo con curvatura, copa, nervio central y borde ondulado.
   o: {at, az, el, len, wid, cup, curl, tip, ruffle, c0, c1, nu, nv, twist} */
function petal(b, o) {
  const radial = new V3(Math.cos(o.az), 0, Math.sin(o.az));
  const side = new V3(-Math.sin(o.az), 0, Math.cos(o.az));
  const N = 16, spine = [o.at.clone()], tan = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = o.el + o.curl * t * t;
    const d = radial.clone().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a));
    tan.push(d);
    if (i < N) spine.push(spine[i].clone().addScaledVector(d, o.len / N));
  }
  b.grid(o.nu, o.nv, (u, v) => {
    const s = u * 2 - 1, t = v, k = Math.min(N - 1, Math.floor(t * N)), f = t * N - k;
    const pt = spine[k].clone().lerp(spine[k + 1], f);
    const d = tan[k];
    const normal = new V3().crossVectors(side, d).normalize();
    if (normal.y < 0 && o.el + o.curl * t * t < 1.4) normal.negate();
    // silueta: estrecha en la base, redondeada o en punta
    const shape = Math.pow(Math.sin(Math.PI * Math.min(.985, Math.pow(t, o.tip) * .93 + .04)), .7);
    const w = o.wid * .5 * shape;
    pt.addScaledVector(side, s * w);
    let lift = o.cup * s * s * w - .09 * w * Math.exp(-s * s * 18);
    lift += o.ruffle * w * Math.sin(s * 6.5 + t * 7 + o.az * 3) * t * t * Math.abs(s);
    lift += (o.twist || 0) * s * t * w;
    pt.addScaledVector(normal, lift);
    const c = mix(o.c0, o.c1, Math.pow(t, 1.3)).multiplyScalar(1 - .07 * (1 - Math.abs(s)) + .1 * s * s * t);
    return { p: pt, uv: [.004 + u * .492, t], c, flex: [t * t, .35 + .65 * t] };
  });
}

/* Hoja con nervadura, pliegue central y borde aserrado. */
function leaf(b, o) {
  const fr = frame(o.dir), len = o.len, wid = o.wid;
  b.grid(o.nu, o.nv, (u, v) => {
    const s = u * 2 - 1, t = v;
    let w = wid * .5 * Math.pow(Math.sin(Math.PI * Math.min(.99, Math.pow(t, .72) * .96 + .02)), .9);
    if (o.nv > 6 && Math.abs(s) > .9) w *= 1 + .09 * Math.sin(t * 38);
    const pt = o.at.clone().addScaledVector(fr.d, t * len).addScaledVector(fr.side, s * w);
    pt.addScaledVector(fr.up, Math.abs(s) * w * (o.fold || .35) - Math.pow(t, 2) * len * (o.droop || .25) + Math.sin(t * 9 + s * 2) * w * .08 * Math.abs(s));
    const c = mix(o.c0, o.c1, t * .8 + (Math.abs(s)) * .25);
    return { p: pt, uv: [.504 + u * .492, t], c, flex: [t * .4, .45] };
  });
}

// Esfera/domo: centro de la flor, semillas, anteras.
function dome(b, center, rx, ry, nu, nv, c0, c1, bumps) {
  b.grid(nu, nv, (u, v) => {
    const a = u * Math.PI * 2, t = v * Math.PI;
    const k = 1 + (bumps ? bumps * Math.sin(a * 9) * Math.sin(t * 11) : 0);
    const p = new V3(Math.sin(t) * Math.cos(a) * rx * k, -Math.cos(t) * ry * k, Math.sin(t) * Math.sin(a) * rx * k).add(center);
    return { p, uv: [PLAIN[0] + u * .2, PLAIN[1] + v * .2], c: mix(c0, c1, v + (bumps ? Math.sin(a * 9) * Math.sin(t * 11) * .4 : 0)), flex: [0, .1] };
  });
}

/* ---------- Especies de flor (mantienen la paleta original) ---------- */
J.palette = [0xf06b9c, 0xff9db8, 0xd85a91, 0xf4c0d0, 0xb77ac4, 0xe84f78, 0xffd1b6, 0xf0b84b, 0x8fc9a5];
const SPECIES = [
  // cosmos
  { layers: [{ n: 8, len: .27, wid: .17, el: .28, curl: -.1, cup: .42, tip: .85, ruffle: .12 }], base: '#8e1f55', center: 'disc', cc: ['#a8610f', '#ffd257'] },
  // peonía
  { layers: [{ n: 8, len: .25, wid: .21, el: .2, curl: .35, cup: .75, tip: 1.25, ruffle: .2 }, { n: 7, len: .2, wid: .18, el: .62, curl: .4, cup: .9, tip: 1.3, ruffle: .26 }, { n: 6, len: .14, wid: .13, el: 1.02, curl: .35, cup: 1, tip: 1.25, ruffle: .3 }], base: '#c9466f', center: 'disc', cc: ['#c9861e', '#ffe08a'] },
  // lirio
  { layers: [{ n: 3, len: .34, wid: .14, el: .82, curl: -1.25, cup: .5, tip: .72, ruffle: .12 }, { n: 3, len: .31, wid: .09, el: .9, curl: -1.2, cup: .45, tip: .7, ruffle: .1, offset: 1.047 }], base: '#f7d9a0', center: 'stamens', cc: ['#8b3210', '#e8862c'] },
  // anémona
  { layers: [{ n: 6, len: .23, wid: .2, el: .35, curl: .12, cup: .6, tip: 1.15, ruffle: .08 }], base: '#d96a94', center: 'disc', cc: ['#2a1230', '#6d3566'] },
  // lupino
  { spike: true, base: '#5b2f8a' },
  // tulipán
  { layers: [{ n: 3, len: .29, wid: .2, el: 1.2, curl: .28, cup: .9, tip: 1.1, ruffle: .03 }, { n: 3, len: .27, wid: .19, el: 1.06, curl: .5, cup: .85, tip: 1.05, ruffle: .04, offset: 1.047 }], base: '#ffc38a', center: 'stamens', cc: ['#2c1a10', '#4b3010'] },
  // gerbera
  { layers: [{ n: 19, len: .25, wid: .055, el: .12, curl: .18, cup: .35, tip: .9, ruffle: 0 }, { n: 15, len: .18, wid: .045, el: .42, curl: .2, cup: .35, tip: .9, ruffle: 0, offset: .2 }], base: '#f08a6c', center: 'disc', cc: ['#6a3410', '#e9a93a'] },
  // amapola
  { layers: [{ n: 4, len: .26, wid: .31, el: .42, curl: .42, cup: .55, tip: 1.3, ruffle: .24 }, { n: 3, len: .22, wid: .26, el: .68, curl: .32, cup: .65, tip: 1.3, ruffle: .28, offset: .6 }], base: '#a3301f', center: 'stamens', cc: ['#120b12', '#33202e'] },
  // eléboro
  { layers: [{ n: 5, len: .24, wid: .2, el: .5, curl: -.15, cup: .65, tip: .92, ruffle: .1 }], base: '#f2f4c8', center: 'stamens', cc: ['#9a8a20', '#f4e27a'] },
];
J.SPECIES_COUNT = SPECIES.length;
J.FLOWER_H = .82;

/* lod 0 = cercano, 1 = medio, 2 = lejano */
J.flowerGeometry = function (index, lod) {
  const S = SPECIES[index], b = new Builder(), H = J.FLOWER_H;
  const main = col(J.palette[index]), base = col(S.base);
  const tipC = mix(main, col('#fff4f2'), .28);
  const g0 = col('#2f4a1e'), g1 = col('#7d9a48');
  const bend = .07;
  const p0 = new V3(0, -.03, 0), p1 = new V3(bend, H * .55, -bend * .4), head = new V3(.02, H, .015);
  tube(b, p0, p1, head, .019, .011, lod === 0 ? 6 : 3, lod === 0 ? 7 : lod === 1 ? 3 : 1, g0, g1);
  const stem = new THREE.QuadraticBezierCurve3(p0, p1, head);

  // hojas en espiral por el tallo + roseta basal
  const nl = lod === 2 ? 2 : 4;
  for (let i = 0; i < nl; i++) {
    const t = .08 + i * (.56 / nl), a = i * 2.4 + index;
    const narrow = index === 2 || index === 5;
    leaf(b, {
      at: stem.getPoint(narrow ? .02 + i * .02 : t), dir: new V3(Math.cos(a), narrow ? 1.7 : .55 - i * .06, Math.sin(a)),
      len: (narrow ? .46 : .26) * (1 - i * .08), wid: narrow ? .065 : .11, nu: lod === 0 ? 4 : 2, nv: lod === 0 ? 8 : lod === 1 ? 4 : 2,
      droop: narrow ? .14 : .42, c0: col('#35561f'), c1: col(i % 2 ? '#8aa94a' : '#668f3c'),
    });
  }

  if (S.spike) {
    // racimo de floretes
    const n = lod === 0 ? 38 : lod === 1 ? 20 : 11;
    for (let i = 0; i < n; i++) {
      const t = i / n, a = i * 2.399, y = H - .26 + t * .5, r = .055 * (1 - t * .75);
      const at = new V3(.02 + Math.cos(a) * r * .4, y, .015 + Math.sin(a) * r * .4);
      const size = (.105 - t * .055) * (lod === 2 ? 1.5 : lod === 1 ? 1.2 : 1);
      const c = mix(mix(base, main, .4 + t), tipC, t * t);
      for (let p = 0; p < (lod === 0 ? 3 : 2); p++)
        petal(b, { at, az: a + (p - 1) * .75, el: .5 - p * .5 + t * .7, len: size, wid: size * .72, cup: .9, curl: .5, tip: 1.2, ruffle: .1, c0: base, c1: c, nu: lod === 0 ? 3 : 2, nv: lod === 0 ? 4 : 2 });
    }
    tube(b, head, new V3(.02, H + .14, .015), new V3(.03, H + .26, .02), .009, .002, 3, 2, g1, main);
    return b.build();
  }

  S.layers.forEach((L, li) => {
    let n = L.n;
    let widen = 1;
    if (lod === 1 && n > 10) { n = Math.ceil(n * .65); widen = 1.45; }
    if (lod === 2) { if (li > 1) return; if (n > 10) { if (li) return; n = 9; widen = 2.4; } }
    for (let p = 0; p < n; p++) {
      const jit = Math.sin(p * 12.9898 + li * 78.233 + index * 3.7) * .5;
      petal(b, {
        at: head.clone().add(new V3(0, li * .012, 0)), az: p / n * Math.PI * 2 + (L.offset || li * .45) + jit * .16,
        el: L.el + jit * .16, curl: L.curl + jit * .12, len: L.len * (1 + jit * .14), wid: L.wid * widen,
        cup: L.cup, tip: L.tip, ruffle: L.ruffle, twist: jit * .22,
        c0: base, c1: mix(main, tipC, li * .3 + jit * .35 + .15),
        nu: lod === 0 ? (L.n > 10 ? 3 : 7) : lod === 1 ? 2 : 2, nv: lod === 0 ? (L.n > 10 ? 6 : 9) : lod === 1 ? 4 : 2,
      });
    }
  });
  // sépalos
  if (lod === 0) for (let i = 0; i < 5; i++) {
    const a = i * 1.257 + .5;
    leaf(b, { at: head.clone().add(new V3(0, -.012, 0)), dir: new V3(Math.cos(a), -.15, Math.sin(a)), len: .09, wid: .035, nu: 2, nv: 4, droop: .2, c0: g0, c1: g1 });
  }
  const cc0 = col(S.cc[0]), cc1 = col(S.cc[1]);
  const top = head.clone().add(new V3(0, .018, 0));
  if (S.center === 'disc') {
    dome(b, top, .058, .033, lod === 0 ? 18 : 6, lod === 0 ? 10 : 3, cc0, cc1, lod === 0 ? .13 : 0);
    if (lod === 0) for (let i = 0; i < 26; i++) {
      const a = i * 2.399, r = .052 + (i % 3) * .008;
      const q = top.clone().add(new V3(Math.cos(a) * r, .012 + (i % 4) * .006, Math.sin(a) * r));
      tube(b, top, top.clone().lerp(q, .5).add(new V3(0, .03, 0)), q, .0022, .0016, 3, 2, cc0, cc1);
      dome(b, q, .0075, .0075, 4, 3, cc1, cc1);
    }
  } else {
    dome(b, top, .03, .028, lod === 0 ? 10 : 4, lod === 0 ? 6 : 2, cc0, cc0, lod === 0 ? .1 : 0);
    if (lod < 2) {
      const n = lod === 0 ? (index === 7 ? 30 : 7) : 4;
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.283 + .3, r = (index === 7 ? .055 : .075) + (i % 3) * .01;
        const q = top.clone().add(new V3(Math.cos(a) * r, index === 7 ? .045 : .13, Math.sin(a) * r));
        tube(b, top, top.clone().add(new V3(Math.cos(a) * r * .2, .08, Math.sin(a) * r * .2)), q, .0032, .002, 3, lod === 0 ? 4 : 2, mix(main, col('#eef5c0'), .6), mix(main, col('#fff'), .5));
        dome(b, q, .009, .013, 5, 3, cc0, cc1);
      }
    }
  }
  return b.build();
};

/* ---------- Florecillas silvestres (ramillete) ---------- */
J.tinyFlowerGeometry = function (color, lod) {
  const b = new Builder(), c = col(color), g = col('#4f7230');
  const n = lod === 0 ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const a = i * 2.399, r = .03 + .15 * (i / n), h = .13 + ((i * 37) % 11) / 70;
    const top = new V3(Math.cos(a) * r, h, Math.sin(a) * r);
    tube(b, new V3(Math.cos(a) * r * .3, -.02, Math.sin(a) * r * .3), new V3(Math.cos(a) * r * .5, h * .7, Math.sin(a) * r * .5), top, .0045, .003, 3, 2, col('#34521f'), g);
    for (let p = 0; p < 5; p++)
      petal(b, { at: top, az: p * 1.2566 + i, el: .22, curl: .15, len: lod === 0 ? .042 : .055, wid: lod === 0 ? .034 : .055, cup: .5, tip: 1.3, ruffle: 0, c0: mix(c, col('#e7d25a'), .55), c1: c, nu: 2, nv: lod === 0 ? 3 : 2 });
    if (lod === 0) dome(b, top.clone().add(new V3(0, .006, 0)), .009, .006, 5, 3, col('#d59b16'), col('#ffe36a'));
    if (i % 2 === 0) leaf(b, { at: new V3(Math.cos(a) * r * .5, .02, Math.sin(a) * r * .5), dir: new V3(Math.cos(a + 1), .7, Math.sin(a + 1)), len: .12, wid: .035, nu: 2, nv: 3, droop: .4, c0: col('#35561f'), c1: col('#82a449') });
  }
  return b.build();
};

/* ---------- Hierba, plantas y sotobosque ---------- */
J.grassGeometry = function (blades, segs, width, height) {
  const b = new Builder();
  const c0 = col('#1f3514'), c1 = col('#6f9136'), c2 = col('#b3bd62');
  for (let i = 0; i < blades; i++) {
    const a = i * 2.399, r = .02 + .17 * Math.sqrt((i + .5) / blades), h = height * (.55 + ((i * 53) % 17) / 24);
    const lean = .12 + ((i * 29) % 13) / 38, az = a + Math.sin(i * 7.1) * .9;
    const dir = new V3(Math.cos(az), 0, Math.sin(az)), side = new V3(-dir.z, 0, dir.x);
    const tipC = i % 5 === 0 ? c2 : c1;
    b.grid(1, segs, (u, v) => {
      const p = new V3(Math.cos(a) * r, 0, Math.sin(a) * r).addScaledVector(dir, lean * v * v * h);
      p.y = h * (v - .18 * v * v * v) - .01;
      p.addScaledVector(side, (u - .5) * width * (1 - v * .94));
      return { p, uv: [.56 + u * .08, v], c: mix(c0, tipC, Math.pow(v, .8)), flex: [v * v * .25, .5 * v + .1] };
    });
  }
  return b.build();
};

J.fernGeometry = function (lod) {
  const b = new Builder(), fronds = lod === 0 ? 8 : 5;
  for (let i = 0; i < fronds; i++) {
    const a = i / fronds * 6.283 + (i % 3) * .2, len = .55 + (i % 3) * .12;
    const out = new V3(Math.cos(a), 0, Math.sin(a));
    const curve = new THREE.QuadraticBezierCurve3(new V3(0, 0, 0), out.clone().multiplyScalar(len * .4).setY(len * .95), out.clone().multiplyScalar(len).setY(len * .35));
    tube(b, curve.v0, curve.v1, curve.v2, .008, .002, 3, 6, col('#2b4018'), col('#789244'));
    const n = lod === 0 ? 11 : 6;
    for (let k = 1; k < n; k++) {
      const t = k / n, pt = curve.getPoint(t), tan = curve.getTangent(t), fr = frame(tan);
      for (const s of [-1, 1])
        leaf(b, { at: pt, dir: fr.side.clone().multiplyScalar(s).addScaledVector(tan, .65), len: .17 * Math.sin(Math.PI * (t * .85 + .1)), wid: lod === 0 ? .042 : .065, nu: 2, nv: lod === 0 ? 4 : 2, droop: .3, fold: .2, c0: col('#2c4c1c'), c1: col('#6d9a3a') });
    }
  }
  return b.build();
};

J.broadleafGeometry = function (lod) {
  const b = new Builder(), n = lod === 0 ? 11 : 6;
  for (let i = 0; i < n; i++) {
    const a = i * 2.399, t = i / n;
    const base = new V3(Math.cos(a) * .04, 0, Math.sin(a) * .04);
    const end = new V3(Math.cos(a) * (.18 - t * .1), .1 + t * .28, Math.sin(a) * (.18 - t * .1));
    tube(b, base, base.clone().lerp(end, .4).setY(end.y), end, .007, .004, 3, 3, col('#33491f'), col('#6e8a3c'));
    leaf(b, { at: end, dir: new V3(Math.cos(a), .25 + t * .8, Math.sin(a)), len: .3 - t * .08, wid: .2 - t * .05, nu: lod === 0 ? 6 : 2, nv: lod === 0 ? 8 : 4, droop: .45, fold: .28, c0: col('#1f4020'), c1: col(i % 3 ? '#5c8a3e' : '#94a648') });
  }
  return b.build();
};

J.cloverGeometry = function () {
  const b = new Builder();
  for (let i = 0; i < 14; i++) {
    const a = i * 2.399, r = .25 * Math.sqrt(i / 14), h = .045 + (i % 4) * .02;
    const top = new V3(Math.cos(a) * r, h, Math.sin(a) * r);
    tube(b, new V3(top.x * .8, 0, top.z * .8), new V3(top.x * .85, h * .8, top.z * .85), top, .003, .002, 3, 1, col('#33501e'), col('#6d8e3c'));
    for (let p = 0; p < 3; p++)
      petal(b, { at: top, az: p * 2.094 + a, el: .15, curl: -.2, len: .045, wid: .05, cup: .4, tip: 1.7, ruffle: 0, c0: col('#2f5523'), c1: col(i % 3 ? '#5e8d3a' : '#80a648'), nu: 2, nv: 3 });
  }
  return b.build();
};

// Juncos y espadañas para la orilla.
J.reedGeometry = function (lod) {
  const b = new Builder(), n = lod === 0 ? 14 : 7;
  for (let i = 0; i < n; i++) {
    const a = i * 2.399, r = .04 + .18 * (i / n), h = .7 + ((i * 31) % 13) / 16;
    const base = new V3(Math.cos(a) * r, -.1, Math.sin(a) * r);
    leaf(b, { at: base, dir: new V3(Math.cos(a) * .22, 1, Math.sin(a) * .22), len: h, wid: .045, nu: 2, nv: lod === 0 ? 6 : 3, droop: .1 + (i % 3) * .07, fold: .5, c0: col('#2d421a'), c1: col(i % 4 ? '#7b9142' : '#b39a5c') });
    if (i % 5 === 0) {
      const top = new V3(base.x * 1.2, h * 1.02, base.z * 1.2);
      tube(b, base, base.clone().lerp(top, .5), top, .008, .005, 3, 3, col('#4a5c24'), col('#8d8a4a'));
      dome(b, top.clone().add(new V3(0, .06, 0)), .022, .085, 7, 6, col('#3c2112'), col('#7a4a24'));
    }
  }
  return b.build();
};

J.lilypadGeometry = function () {
  const b = new Builder();
  b.grid(24, 3, (u, v) => {
    const a = .28 + u * (6.283 - .56), r = v * .42 * (1 + .03 * Math.sin(a * 9));
    return { p: new V3(Math.cos(a) * r, v * v * .02 + Math.sin(a * 6) * .006 * v, Math.sin(a) * r), uv: [.75 + Math.cos(a) * v * .23, .5 + Math.sin(a) * v * .47], c: mix(col('#152c1b'), col('#3c5c2a'), v).multiplyScalar(.82 + .3 * Math.abs(Math.sin(a * 7)) + (v > .9 ? .25 : 0)), flex: [0, .25] };
  });
  return b.build();
};

J.mushroomGeometry = function () {
  const b = new Builder();
  [[0, 0, 1], [.11, .05, .62], [-.07, .09, .45]].forEach(([x, z, s]) => {
    const h = .16 * s, top = new V3(x, h, z);
    tube(b, new V3(x, -.01, z), new V3(x + .012, h * .5, z), top, .022 * s, .014 * s, 7, 3, col('#b9a890'), col('#efe3cc'));
    b.grid(16, 6, (u, v) => {
      const a = u * 6.283, t = v * 1.57, R = .075 * s;
      return { p: new V3(x + Math.cos(a) * Math.cos(t) * R, h - .012 + Math.sin(t) * R * .7, z + Math.sin(a) * Math.cos(t) * R), uv: [.75 + u * .2, .5 + v * .2], c: mix(col('#f1dccb'), col('#b44a52'), smooth(0, .3, v)), flex: [0, .7] };
    });
  });
  return b.build();
};

// Pétalo caído sobre el suelo.
J.fallenPetalGeometry = function () {
  const b = new Builder();
  petal(b, { at: new V3(-.06, .008, 0), az: 0, el: .04, curl: .25, len: .12, wid: .085, cup: .6, tip: 1.2, ruffle: .2, c0: col('#d98aa6'), c1: col('#ffd9e4'), nu: 3, nv: 4 });
  return b.build();
};

/* Piedras: icosaedro deformado. */
J.rockGeometry = function (detail, variant) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position, colors = [], v = new V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = J.fbm(v.x * .23 + variant * .17, v.z * .23 + v.y * .19, 8, 4);
    const n2 = J.fbm(v.y * .41 + .5, v.x * .41 - v.z * .3, 16, 3);
    v.multiplyScalar(.6 + n * .65 + n2 * .22);
    v.y *= .7;
    p.setXYZ(i, v.x, v.y, v.z);
    const c = mix(col('#877c70'), col('#c2b8a9'), n2 * 1.4 - .2);
    if (v.y > .25) c.lerp(col('#5c7033'), smooth(.45, .62, n) * smooth(.25, .55, v.y));
    c.multiplyScalar(clamp(.65 + v.y * .7, .45, 1.1));
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
};

/* ---------- Árboles ---------- */
J.treeGeometry = function (seed, blossom, lod) {
  let s = seed * 977 + 13;
  const r = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const wood = new Builder(), crown = { p: [], uv: [], c: [], f: [], i: [], n: [] };
  const tips = [], c0 = col('#3a2b25'), c1 = col('#6e574a');
  function branch(from, dir, len, rad, depth) {
    const end = from.clone().addScaledVector(dir, len);
    const mid = from.clone().addScaledVector(dir, len * .5).add(new V3((r() - .5) * len * .35, (r() - .2) * len * .2, (r() - .5) * len * .35));
    tube(wood, from, mid, end, rad, rad * .62, lod === 0 ? (depth > 1 ? 9 : 5) : 4, lod === 0 ? 5 : 2, c0, c1);
    if (depth <= 0) { tips.push(end, mid); return; }
    const n = depth > 2 ? 3 : 2 + (r() > .5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283 + r() * 2;
      const nd = dir.clone().multiplyScalar(.55).add(new V3(Math.cos(a), .28 + r() * .5, Math.sin(a)).multiplyScalar(.72)).normalize();
      branch(end, nd, len * (.68 + r() * .18), rad * .6, depth - 1);
    }
  }
  branch(new V3(0, -.25, 0), new V3((r() - .5) * .22, 1, (r() - .5) * .22).normalize(), 1.9, .24, 3);
  const center = new V3();
  tips.forEach(t => center.add(t)); center.divideScalar(tips.length);
  const per = lod === 0 ? 8 : 3, size = lod === 0 ? .72 : 1.2;
  tips.forEach(tip => {
    for (let k = 0; k < per; k++) {
      const at = tip.clone().add(new V3((r() - .5) * 1.1, (r() - .45) * .75, (r() - .5) * 1.1));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - .5) * 2.2, r() * 6.283, (r() - .5) * 2.2));
      const w = size * (.65 + r() * .6), base = crown.p.length / 3;
      const nrm = at.clone().sub(center).normalize().add(new V3(0, .35, 0)).normalize();
      const depthShade = clamp(.55 + at.distanceTo(center) * .22 + (at.y - center.y) * .15, .45, 1.15);
      const tint = blossom ? mix(col('#ffd4e2'), col('#f59ab9'), r()) : mix(col('#8fae54'), col('#e2e59a'), r() * r());
      tint.multiplyScalar(depthShade);
      [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]].forEach(([x, y]) => {
        const v = new V3(x * w, y * w, 0).applyQuaternion(q).add(at);
        crown.p.push(v.x, v.y, v.z); crown.n.push(nrm.x, nrm.y, nrm.z); crown.uv.push(x + .5, y + .5);
        crown.c.push(tint.r, tint.g, tint.b); crown.f.push(.18, .8);
      });
      crown.i.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(crown.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(crown.n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(crown.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(crown.c, 3));
  g.setAttribute('aFlex', new THREE.Float32BufferAttribute(crown.f, 2));
  g.setIndex(crown.i);
  return { wood: wood.build(), crown: g };
};

/* ---------- Materiales: viento orgánico, roce del jugador y translucidez ---------- */
J.uniforms = {
  uWindTime: { value: 0 }, uWindStrength: { value: .34 }, uPlayer: { value: new V3() },
  uSunView: { value: new V3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, .7, .5) },
};
const WIND_HEAD = `
uniform float uWindTime; uniform float uWindStrength; uniform vec3 uPlayer;
attribute vec2 aFlex; varying float vTrans;`;
function windBody(o) {
  return `#include <begin_vertex>
  vTrans = aFlex.y;
  {
    #ifdef USE_INSTANCING
      vec3 ax = instanceMatrix[0].xyz, ay = instanceMatrix[1].xyz, az = instanceMatrix[2].xyz, root = instanceMatrix[3].xyz;
    #else
      vec3 ax = vec3(1,0,0), ay = vec3(0,1,0), az = vec3(0,0,1), root = vec3(0);
    #endif
    float phase = root.x * 0.173 + root.z * 0.217;
    float t = uWindTime;
    // Ráfagas que recorren el jardín + oscilación propia de cada planta.
    float gust = 0.55 + 0.45 * sin(t * 0.7 - root.x * 0.11 - root.z * 0.07) + 0.25 * sin(t * 0.31 + root.z * 0.05);
    float sway = sin(t * 1.55 + phase) + 0.35 * sin(t * 2.9 + phase * 1.7);
    float h = max(transformed.y, 0.0);
    float bend = pow(h, 1.6) * ${o.bend.toFixed(3)} * uWindStrength;
    vec3 w = vec3(1.0, 0.0, 0.45) * (gust * 0.75 + sway * 0.4 * (0.4 + gust)) * bend;
    w.z += cos(t * 1.1 + phase * 2.3) * bend * 0.45;
    // Las plantas se apartan al pasar el explorador.
    vec2 away = root.xz - uPlayer.xz;
    float d = length(away);
    w.xz += (away / max(d, 0.001)) * smoothstep(1.3, 0.1, d) * min(h, 1.0) * ${o.push.toFixed(3)};
    transformed += vec3(dot(w, ax) / dot(ax, ax), dot(w, ay) / dot(ay, ay), dot(w, az) / dot(az, az));
    transformed.y -= dot(w.xz, w.xz) * 0.35 / max(h, 0.3);
    float flut = sin(t * 4.3 + phase * 5.0 + position.x * 19.0 + position.z * 23.0) * aFlex.x * uWindStrength * ${o.flutter.toFixed(3)} * (0.5 + gust);
    transformed.y += flut;
  }`;
}
const FRAG_HEAD = `uniform vec3 uSunView; uniform vec3 uSunColor; uniform float uTrans; varying float vTrans;`;
// Luz que atraviesa pétalos y hojas cuando se miran a contraluz.
const FRAG_TRANS = `#include <lights_fragment_end>
  {
    float back = pow(clamp(dot(geometry.viewDir, -uSunView), 0.0, 1.0), 3.0);
    float wrap = clamp(dot(-geometry.normal, uSunView) * 0.6 + 0.4, 0.0, 1.0);
    vec3 tint = diffuseColor.rgb * (diffuseColor.rgb * 0.6 + 0.6);
    reflectedLight.directDiffuse += tint * uSunColor * uTrans * vTrans * (back * 0.75 + wrap * 0.22);
  }`;

J.windify = function (mat, opts) {
  const o = Object.assign({ bend: .42, push: .28, flutter: .022, trans: .55, shade: true }, opts);
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, J.uniforms, { uTrans: { value: o.trans } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>' + WIND_HEAD)
      .replace('#include <begin_vertex>', windBody(o));
    if (o.shade) shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <lights_fragment_end>', FRAG_TRANS);
  };
  mat.customProgramCacheKey = () => 'jardin-wind-' + JSON.stringify(o) + mat.type;
  return mat;
};
J.depthMaterial = function (opts, map) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  if (map) { m.map = map; m.alphaTest = .45; }
  return J.windify(m, Object.assign({}, opts, { shade: false }));
};

/* ---------- Instancing con LOD y descarte por distancia y campo de visión ---------- */
const CELL = 12;
const dummy = new THREE.Object3D();
class Scatter {
  /* lods: [{dist, parts:[{geo, mat, depth, cast, max}]}] ordenados de cerca a lejos */
  constructor(scene, lods, opts = {}) {
    this.cells = new Map();
    this.opts = opts;
    this.count = 0;
    this.lods = lods.map(l => ({
      dist: l.dist,
      n: 0,
      max: l.max,
      meshes: l.parts.map(part => {
        const m = new THREE.InstancedMesh(part.geo, part.mat, l.max);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(l.max * 3).fill(1), 3);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        m.count = 0; m.frustumCulled = false;
        m.castShadow = !!part.cast; m.receiveShadow = part.receive !== false;
        if (part.depth) m.customDepthMaterial = part.depth;
        if (opts.reflect) m.layers.enable(1);
        scene.add(m);
        return m;
      }),
    }));
  }
  add(x, y, z, ry, sx, sy, sz, tint, rx = 0, rz = 0) {
    dummy.position.set(x, y, z); dummy.rotation.set(rx, ry, rz); dummy.scale.set(sx, sy, sz); dummy.updateMatrix();
    const key = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    let cell = this.cells.get(key);
    if (!cell) this.cells.set(key, cell = { cx: (Math.floor(x / CELL) + .5) * CELL, cz: (Math.floor(z / CELL) + .5) * CELL, items: [] });
    const t = tint || [1, 1, 1];
    cell.items.push({ x, z, m: new Float32Array(dummy.matrix.elements), c: t, k: J.rnd() });
    this.count++;
  }
  // Recalcula qué instancias se dibujan y con qué nivel de detalle.
  update(px, pz, fx, fz, quality) {
    const lods = this.lods, last = lods[lods.length - 1].dist * (this.opts.noQuality ? 1 : quality);
    lods.forEach(l => l.n = 0);
    const cells = [];
    this.cells.forEach(c => {
      const dx = c.cx - px, dz = c.cz - pz, d = Math.hypot(dx, dz);
      if (d - CELL * .75 > last) return;
      if (d > CELL * 1.5 && (dx * fx + dz * fz) / d < -.05) return;
      c.d = d; cells.push(c);
    });
    cells.sort((a, b) => a.d - b.d);
    for (const cell of cells) for (const it of cell.items) {
      const dx = it.x - px, dz = it.z - pz, d = Math.sqrt(dx * dx + dz * dz);
      if (d > last * (.86 + it.k * .14)) continue;
      if (d > 14 && (dx * fx + dz * fz) / d < .3) continue;
      let li = 0;
      const jitter = .9 + it.k * .2;
      while (li < lods.length - 1 && d > lods[li].dist * quality * jitter) li++;
      const L = lods[li];
      if (L.n >= L.max) continue;
      for (const mesh of L.meshes) {
        mesh.instanceMatrix.array.set(it.m, L.n * 16);
        const ca = mesh.instanceColor.array, o = L.n * 3;
        ca[o] = it.c[0]; ca[o + 1] = it.c[1]; ca[o + 2] = it.c[2];
      }
      L.n++;
    }
    lods.forEach(l => l.meshes.forEach(m => {
      m.count = l.n;
      m.instanceMatrix.updateRange.count = l.n * 16; m.instanceColor.updateRange.count = l.n * 3;
      m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
    }));
  }
}
J.Scatter = Scatter;
})();

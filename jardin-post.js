/* Postprocesado: oclusión ambiental, niebla volumétrica, rayos de luz, bloom,
   profundidad de campo, corrección de color (ACES) y antialiasing FXAA. */
(() => {
'use strict';
const THREE = window.THREE;
const J = window.Jardin;

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH = `
uniform sampler2D tDepth; uniform float uNear, uFar; uniform vec2 uTan;
float rawDepth(vec2 uv){ return texture2D(tDepth, uv).x; }
float linDepth(float d){ return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 viewPos(vec2 uv){ float z = linDepth(rawDepth(uv)); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

J.Post = function (renderer, camera) {
  const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false; quadScene.add(quad);

  const rt = (depth) => {
    const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: !!depth, stencilBuffer: false });
    t.texture.generateMipmaps = false;
    if (depth) { t.depthTexture = new THREE.DepthTexture(4, 4); t.depthTexture.type = THREE.UnsignedIntType; }
    return t;
  };
  const main = rt(true), ao = rt(), aoBlur = rt(), rays = rt(), hdr = rt(), dof = rt(), ldr = rt();
  ldr.texture.type = THREE.UnsignedByteType;
  const bloom = [rt(), rt(), rt(), rt(), rt()], up = [rt(), rt(), rt(), rt()];

  const shared = { tDepth: { value: main.depthTexture }, uNear: { value: camera.near }, uFar: { value: camera.far }, uTan: { value: new THREE.Vector2() } };
  const mat = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const u = v => ({ value: v });

  const aoMat = mat(DEPTH + `
  varying vec2 vUv; uniform vec2 uTexel;
  void main(){
    float d = rawDepth(vUv);
    vec3 p = viewPos(vUv);
    if (d >= 0.99999 || -p.z > 70.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
    vec3 l = viewPos(vUv - vec2(uTexel.x, 0.0)), r = viewPos(vUv + vec2(uTexel.x, 0.0));
    vec3 b = viewPos(vUv - vec2(0.0, uTexel.y)), t = viewPos(vUv + vec2(0.0, uTexel.y));
    vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p;
    vec3 dy = abs(b.z - p.z) < abs(t.z - p.z) ? p - b : t - p;
    vec3 n = normalize(cross(dx, dy));
    float radius = 0.55, occ = 0.0, rot = ign(gl_FragCoord.xy) * 6.2831;
    vec2 rad = clamp(radius / (-p.z) / uTan * 0.5, vec2(0.0), vec2(0.12));
    for (int i = 0; i < 10; i++) {
      float f = (float(i) + 0.5) / 10.0, a = float(i) * 2.39996 + rot;
      vec3 q = viewPos(vUv + vec2(cos(a), sin(a)) * rad * sqrt(f)) - p;
      float len = length(q);
      occ += max(dot(n, q / max(len, 0.001)) - 0.12, 0.0) * smoothstep(radius * 2.0, 0.0, len);
    }
    gl_FragColor = vec4(clamp(1.0 - occ * 0.24, 0.0, 1.0), -p.z, 0.0, 1.0);
  }`, Object.assign({ uTexel: u(new THREE.Vector2()) }, shared));

  const aoBlurMat = mat(`
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
  void main(){
    vec2 c = texture2D(tSrc, vUv).xy; float sum = 0.0, w = 0.0;
    for (int y = -2; y <= 1; y++) for (int x = -2; x <= 1; x++) {
      vec2 s = texture2D(tSrc, vUv + (vec2(x, y) + 0.5) * uTexel).xy;
      float k = exp(-abs(s.y - c.y) / (0.04 * c.y + 0.02));
      sum += s.x * k; w += k;
    }
    gl_FragColor = vec4(w > 0.001 ? sum / w : c.x, c.y, 0.0, 1.0);
  }`, { tSrc: u(ao.texture), uTexel: u(new THREE.Vector2()) });

  // Rayos de luz: desenfoque radial del cielo visible entre la vegetación.
  const raysMat = mat(DEPTH + `
  varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uSun; uniform float uAspect;
  void main(){
    vec2 delta = (uSun - vUv) / 48.0;
    vec2 p = vUv + delta * ign(gl_FragCoord.xy);
    float decay = 1.0, sum = 0.0;
    for (int i = 0; i < 48; i++) {
      vec2 q = clamp(p, 0.001, 0.999);
      if (rawDepth(q) >= 0.99999) {
        vec2 d = (q - uSun) * vec2(uAspect, 1.0);
        float lum = dot(texture2D(tColor, q).rgb, vec3(0.3, 0.6, 0.1));
        sum += decay * exp(-dot(d, d) * 14.0) * min(lum, 4.0);
      }
      p += delta; decay *= 0.965;
    }
    gl_FragColor = vec4(vec3(sum / 16.0), 1.0);
  }`, Object.assign({ tColor: u(main.texture), uSun: u(new THREE.Vector2()), uAspect: u(1) }, shared));

  // Combina escena + AO + niebla por altura + rayos.
  const hdrMat = mat(DEPTH + `
  varying vec2 vUv;
  uniform sampler2D tColor, tAO, tRays;
  uniform mat4 uCamWorld; uniform vec3 uCamPos, uSunDir, uSunColor, uFogColor;
  uniform float uTime, uFog, uRayStrength;
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main(){
    vec3 c = texture2D(tColor, vUv).rgb;
    float d = rawDepth(vUv);
    vec3 vp = viewPos(vUv);
    vec3 wp = (uCamWorld * vec4(vp, 1.0)).xyz;
    vec3 ray = wp - uCamPos; float dist = length(ray); vec3 dir = ray / dist;
    float scatter = pow(max(dot(dir, uSunDir), 0.0), 5.0);
    if (d < 0.99999) {
      c *= mix(1.0, texture2D(tAO, vUv).x, 1.0 - smoothstep(30.0, 68.0, dist));
      // Niebla baja, densa junto al suelo, con jirones que se mueven con la brisa.
      float fog = 0.0;
      float len = min(dist, 110.0), stepLen = len / 6.0, j = ign(gl_FragCoord.xy);
      for (int i = 0; i < 6; i++) {
        vec3 s = uCamPos + dir * (float(i) + j) * stepLen;
        float h = exp(-max(s.y + 0.4, 0.0) * 0.75);
        float n = noise(s * vec3(0.11, 0.28, 0.11) + vec3(uTime * 0.09, 0.0, uTime * 0.045));
        fog += h * smoothstep(0.25, 0.85, n) * stepLen * smoothstep(1.0, 9.0, (float(i) + j) * stepLen);
      }
      float amount = 1.0 - exp(-fog * uFog);
      c = mix(c, uFogColor * 0.85 + uSunColor * scatter * 0.22, amount * 0.8);
      c += uSunColor * scatter * (1.0 - exp(-dist * 0.012)) * 0.055;
    }
    c += texture2D(tRays, vUv).rgb * uSunColor * uRayStrength;
    gl_FragColor = vec4(c, 1.0);
  }`, Object.assign({
    tColor: u(main.texture), tAO: u(aoBlur.texture), tRays: u(rays.texture), uCamWorld: u(new THREE.Matrix4()), uCamPos: u(new THREE.Vector3()),
    uSunDir: u(new THREE.Vector3()), uSunColor: u(new THREE.Color()), uFogColor: u(new THREE.Color()), uTime: u(0), uFog: u(.02), uRayStrength: u(.6),
  }, shared));

  const downMat = mat(`
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
  vec3 s(vec2 o){ return min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(12.0)); }
  void main(){
    vec3 c = (s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1))) * 0.25;
    if (uThreshold > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(uThreshold, uThreshold + 1.3, l); }
    gl_FragColor = vec4(c, 1.0);
  }`, { tSrc: u(null), uTexel: u(new THREE.Vector2()), uThreshold: u(0) });
  const upMat = mat(`
  varying vec2 vUv; uniform sampler2D tSrc, tAdd; uniform vec2 uTexel;
  void main(){
    vec3 c = vec3(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
      c += texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb * (2.0 - abs(float(x))) * (2.0 - abs(float(y)));
    gl_FragColor = vec4(c / 16.0 + texture2D(tAdd, vUv).rgb, 1.0);
  }`, { tSrc: u(null), tAdd: u(null), uTexel: u(new THREE.Vector2()) });

  const COC = `
  float coc(float z, float focus){
    if (z > 500.0) return 0.0;                       // el cielo queda nítido
    float far = smoothstep(focus * 2.5 + 14.0, focus * 6.0 + 90.0, z) * (1.0 - smoothstep(130.0, 190.0, z));
    float near = smoothstep(1.1, 0.25, z);
    return max(far * 0.42, near);
  }
  float focusDist(){
    float f = min(min(linDepth(rawDepth(vec2(0.5))), linDepth(rawDepth(vec2(0.5, 0.4)))), linDepth(rawDepth(vec2(0.45, 0.5))));
    return clamp(f, 1.5, 22.0);
  }`;
  const dofMat = mat(DEPTH + COC + `
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
  void main(){
    float focus = focusDist();
    float r = coc(linDepth(rawDepth(vUv)), focus);
    vec3 sum = texture2D(tSrc, vUv).rgb; float w = 1.0, rot = ign(gl_FragCoord.xy) * 6.2831;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 2.39996 + rot, f = sqrt((float(i) + 0.5) / 16.0);
      vec2 q = vUv + vec2(cos(a), sin(a)) * f * r * 7.0 * uTexel;
      float k = 0.06 + coc(linDepth(rawDepth(q)), focus);
      sum += min(texture2D(tSrc, q).rgb, vec3(8.0)) * k; w += k;
    }
    gl_FragColor = vec4(sum / w, r);
  }`, Object.assign({ tSrc: u(hdr.texture), uTexel: u(new THREE.Vector2()) }, shared));

  const finalMat = mat(`
  varying vec2 vUv; uniform sampler2D tColor, tDof, tBloom; uniform float uExposure, uNight, uDof, uBloom;
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main(){
    vec3 c = texture2D(tColor, vUv).rgb;
    if (uDof > 0.5) { vec4 b = texture2D(tDof, vUv); c = mix(c, b.rgb, smoothstep(0.03, 0.55, b.a)); }
    c += texture2D(tBloom, vUv).rgb * uBloom;
    c = aces(c * uExposure);
    // Etalonaje: sombras frías, luces cálidas, contraste suave y viñeta.
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c += (vec3(-0.006, 0.006, 0.022) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.022, 0.006, -0.018) * smoothstep(0.35, 1.0, l)) * (1.0 - uNight * 0.6);
    c = mix(vec3(l), c, 1.1 - uNight * 0.12);
    c = clamp(c, 0.0, 1.0);
    c = pow(c, vec3(1.0 / 2.2));
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.24);
    vec2 v = vUv - 0.5;
    c *= 1.0 - smoothstep(0.28, 0.82, length(v)) * 0.34;
    gl_FragColor = vec4(c, 1.0);
  }`, { tColor: u(hdr.texture), tDof: u(dof.texture), tBloom: u(null), uExposure: u(1), uNight: u(0), uDof: u(1), uBloom: u(.2) });

  const fxaaMat = mat(`
  varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
  float L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
  void main(){
    vec3 m = texture2D(tSrc, vUv).rgb;
    float a = L(texture2D(tSrc, vUv + uTexel * vec2(-1, -1)).rgb), b = L(texture2D(tSrc, vUv + uTexel * vec2(1, -1)).rgb);
    float c = L(texture2D(tSrc, vUv + uTexel * vec2(-1, 1)).rgb), d = L(texture2D(tSrc, vUv + uTexel * vec2(1, 1)).rgb), lm = L(m);
    float lo = min(lm, min(min(a, b), min(c, d))), hi = max(lm, max(max(a, b), max(c, d)));
    vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
    float red = max((a + b + c + d) * 0.03125, 0.0078);
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * uTexel;
    vec3 r1 = 0.5 * (texture2D(tSrc, vUv - dir / 6.0).rgb + texture2D(tSrc, vUv + dir / 6.0).rgb);
    vec3 r2 = r1 * 0.5 + 0.25 * (texture2D(tSrc, vUv - dir * 0.5).rgb + texture2D(tSrc, vUv + dir * 0.5).rgb);
    float l2 = L(r2);
    gl_FragColor = vec4(l2 < lo || l2 > hi ? r1 : r2, 1.0);
  }`, { tSrc: u(ldr.texture), uTexel: u(new THREE.Vector2()) });

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }
  const sizes = { w: 0, h: 0 };
  const api = {
    quality: { ao: true, dof: true, rays: true },
    setSize(w, h) {
      sizes.w = w = Math.max(16, w | 0); sizes.h = h = Math.max(16, h | 0);
      const hw = w >> 1, hh = h >> 1;
      main.setSize(w, h); hdr.setSize(w, h); ldr.setSize(w, h);
      ao.setSize(hw, hh); aoBlur.setSize(hw, hh); dof.setSize(hw, hh); rays.setSize(hw, hh);
      bloom.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      up.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
      aoMat.uniforms.uTexel.value.set(1 / w, 1 / h);
      aoBlurMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
      dofMat.uniforms.uTexel.value.set(1 / hw, 1 / hh);
      fxaaMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    },
    render(scene, s) {
      const th = Math.tan(camera.fov * Math.PI / 360);
      shared.uTan.value.set(th * camera.aspect, th);
      renderer.setRenderTarget(main);
      renderer.render(scene, camera);

      if (api.quality.ao) { pass(aoMat, ao); pass(aoBlurMat, aoBlur); }
      else { renderer.setRenderTarget(aoBlur); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.setClearColor(0x000000, 1); }

      // posición del sol en pantalla
      const sp = s.sunDir.clone().multiplyScalar(500).add(camera.position).project(camera);
      const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
      const facing = J.smooth(.05, .5, fwd.dot(s.sunDir));
      const useRays = api.quality.rays && facing > 0;
      if (useRays) {
        raysMat.uniforms.uSun.value.set(sp.x * .5 + .5, sp.y * .5 + .5);
        raysMat.uniforms.uAspect.value = camera.aspect;
        pass(raysMat, rays);
      }
      const h = hdrMat.uniforms;
      h.uCamWorld.value.copy(camera.matrixWorld); h.uCamPos.value.copy(camera.position);
      h.uSunDir.value.copy(s.sunDir); h.uSunColor.value.copy(s.sunColor); h.uFogColor.value.copy(s.fogColor);
      h.uTime.value = s.time; h.uFog.value = s.fogDensity; h.uRayStrength.value = useRays ? s.rayStrength * facing : 0;
      pass(hdrMat, hdr);

      let src = hdr;
      bloom.forEach((t, i) => {
        downMat.uniforms.tSrc.value = src.texture;
        downMat.uniforms.uTexel.value.set(.5 / t.width, .5 / t.height);
        downMat.uniforms.uThreshold.value = i === 0 ? 1.15 : 0;
        pass(downMat, t); src = t;
      });
      for (let i = up.length - 1; i >= 0; i--) {
        const from = i === up.length - 1 ? bloom[4] : up[i + 1];
        upMat.uniforms.tSrc.value = from.texture; upMat.uniforms.tAdd.value = bloom[i].texture;
        upMat.uniforms.uTexel.value.set(1 / from.width, 1 / from.height);
        pass(upMat, up[i]);
      }
      if (api.quality.dof) pass(dofMat, dof);
      const f = finalMat.uniforms;
      f.tBloom.value = up[0].texture; f.uExposure.value = s.exposure; f.uNight.value = s.night; f.uDof.value = api.quality.dof ? 1 : 0;
      f.uBloom.value = .07;
      pass(finalMat, ldr);
      pass(fxaaMat, null);
    },
  };
  return api;
};
})();

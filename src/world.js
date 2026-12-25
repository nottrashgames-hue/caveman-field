import * as THREE from 'three';

// ---- terrain: one grid drives the mesh, the grass shader and every collision
export const SIZE = 240, N = 96, CELL = SIZE / N, HALF = SIZE / 2, EDGE = 88;
const H = new Float32Array((N + 1) * (N + 1));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const pathX = z => 9 * Math.sin(z * .045) + 4 * Math.sin(z * .11 + 1) - 3.4;
function shape(x, z) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  let h = 1.25 * Math.sin(x * .045 + .6) * Math.cos(z * .038) + .55 * Math.sin(x * .11 + z * .07 + 2) + .22 * Math.sin(z * .23 - x * .12);
  h += smooth(70, 116, r) * (15 + 6 * Math.sin(a * 5 + 1) + 4 * Math.sin(a * 11));
  return h - .14 * Math.exp(-(((x - pathX(z)) / 1.4) ** 2));
}
for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) H[j * (N + 1) + i] = shape(i * CELL - HALF, j * CELL - HALF);

export function groundAt(x, z) {
  const gx = Math.min(N - 1e-4, Math.max(0, (x + HALF) / CELL)), gz = Math.min(N - 1e-4, Math.max(0, (z + HALF) / CELL));
  const i = gx | 0, j = gz | 0, fx = gx - i, fz = gz - j, k = j * (N + 1) + i;
  const a = H[k], d = H[k + 1], b = H[k + N + 1], c = H[k + N + 2];
  return fx + fz <= 1 ? a + (d - a) * fx + (b - a) * fz : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
}
export function groundNormal(x, z, out) {
  const e = .3; return out.set(groundAt(x - e, z) - groundAt(x + e, z), 2 * e, groundAt(x, z - e) - groundAt(x, z + e)).normalize();
}

const PATH_GLSL = `
float pathX(float z){ return 9.*sin(z*.045)+4.*sin(z*.11+1.)-3.4; }
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float pathMask(vec2 p){ float d=abs(p.x-pathX(p.y)); return 1.-smoothstep(.62,1.35,d+(vnoise(p*1.7)-.5)*.9); }
`;

// ---- colliders. Boulders use the very planes that are drawn, so hands land on what you see
const solids = [];
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _n = new THREE.Vector3();
function addHull(geo, mat) {
  const p = geo.attributes.position, ix = geo.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), planes = [], mid = new THREE.Vector3().setFromMatrixPosition(mat); let r = 0;
  for (let i = 0; i < ix.count; i += 3) {
    a.fromBufferAttribute(p, ix.getX(i)).applyMatrix4(mat); b.fromBufferAttribute(p, ix.getX(i + 1)).applyMatrix4(mat); c.fromBufferAttribute(p, ix.getX(i + 2)).applyMatrix4(mat);
    const n = b.clone().sub(a).cross(c.clone().sub(a)); if (n.length() < 1e-7) continue; n.normalize(); if (n.dot(_v.copy(a).sub(mid)) < 0) n.negate();
    const d = n.dot(a); if (!planes.some(q => q.n.dot(n) > .9995 && Math.abs(q.d - d) < .01)) planes.push({ n, d }); r = Math.max(r, a.distanceTo(mid), b.distanceTo(mid), c.distanceTo(mid));
  }
  solids.push({ kind: 'stone', type: 'hull', c: mid, r, planes });
}
function addTrunk(x, y, z, r, h) { solids.push({ kind: 'wood', type: 'trunk', c: new THREE.Vector3(x, y + h / 2, z), r: h / 2 + r * 2, x, z, y0: y, h, rad: r }); }
function addCapsule(a, b, rad) { solids.push({ kind: 'wood', type: 'cap', c: a.clone().add(b).multiplyScalar(.5), r: a.distanceTo(b) / 2 + rad, a, b, rad }); }

function solidDist(s, p, n) {
  if (s.type === 'hull') { let m = -1e9; for (const q of s.planes) { const d = q.n.dot(p) - q.d; if (d > m) { m = d; n.copy(q.n); } } return m; }
  if (s.type === 'trunk') {
    const t = Math.min(1, Math.max(0, (p.y - s.y0) / s.h)), flare = 1 + .55 * Math.exp(-Math.max(0, p.y - s.y0) * 5), rad = s.rad * flare * (1 - .85 * t);
    if (p.y > s.y0 + s.h) return 1e9; n.set(p.x - s.x, 0, p.z - s.z); const d = n.length() || 1e-6; n.multiplyScalar(1 / d); return d - rad;
  }
  _w.copy(s.b).sub(s.a); const t = Math.min(1, Math.max(0, _v.copy(p).sub(s.a).dot(_w) / _w.lengthSq())); n.copy(p).sub(_w.multiplyScalar(t).add(s.a)); const d = n.length() || 1e-6; n.multiplyScalar(1 / d); return d - s.rad;
}

/** Push a sphere out of the world. Returns the last thing it touched, or null. */
export const hit = { normal: new THREE.Vector3(), kind: '' };
export function resolve(p, r, skipGround) {
  let touched = null;
  for (let k = 0; k < 3; k++) {
    let any = false;
    for (const s of solids) {
      if (_v.copy(p).sub(s.c).lengthSq() > (s.r + r) ** 2) continue;
      const d = solidDist(s, p, _n); if (d < r) { p.addScaledVector(_n, r - d); hit.normal.copy(_n); hit.kind = s.kind; touched = hit; any = true; }
    }
    if (!skipGround) { const g = groundAt(p.x, p.z); groundNormal(p.x, p.z, _n); const d = (p.y - g) * _n.y; if (d < r) { p.y += (r - d) / _n.y; hit.normal.copy(_n); hit.kind = 'ground'; touched = hit; any = true; } }
    if (!any) break;
  }
  return touched;
}

// ---- drawing
export function crisp(t, repeat) {
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}
export function lambert(src, extra) { const m = new THREE.MeshLambertMaterial({ map: crisp(src.map), ...extra }); return m; }

function rng(s) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export const U = { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uPush: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uH: { value: null }, uN: { value: null } };

/** A patch of plants that endlessly wraps around the player; heights, wind and trampling happen on the GPU. */
function field(geo, mat, count, span, o) {
  const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geo.attributes[k]);
  const R = rng(o.seed), A = new Float32Array(count * 4), T = new Float32Array(count);
  for (let i = 0; i < count; i++) { A.set([R() * span, R() * span, R() * 6.283, o.min + R() * (o.max - o.min)], i * 4); T[i] = R(); }
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aTint', new THREE.InstancedBufferAttribute(T, 1)); g.instanceCount = count;
  const m = mat.clone(); m.side = THREE.DoubleSide;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, { uSpan: { value: span } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aOff; attribute float aTint; uniform float uT,uSpan; uniform vec3 uC; uniform vec4 uPush[4]; uniform highp sampler2D uH; varying vec3 vTint;
      ${PATH_GLSL}
      ${BAKED}
      float hAt(vec2 p){ vec2 g=clamp((p+${HALF.toFixed(1)})/${CELL.toFixed(4)},vec2(0.),vec2(${(N - .001).toFixed(3)})); vec2 i=floor(g),f=g-i; ivec2 c=ivec2(i);
        float a=texelFetch(uH,c,0).r,d=texelFetch(uH,c+ivec2(1,0),0).r,b=texelFetch(uH,c+ivec2(0,1),0).r,e=texelFetch(uH,c+ivec2(1,1),0).r;
        return f.x+f.y<=1. ? a+(d-a)*f.x+(b-a)*f.y : e+(b-e)*(1.-f.x)+(d-e)*(1.-f.y); }`)
      .replace('#include <beginnormal_vertex>', `float cr=cos(aOff.z),sr=sin(aOff.z); vec3 objectNormal=normalize(vec3(normal.x*cr-normal.z*sr,0.,normal.x*sr+normal.z*cr)*.38+vec3(0.,1.,0.));`)
      .replace('#include <begin_vertex>', `
        vec2 base=uC.xz+mod(aOff.xy-uC.xz+.5*uSpan,uSpan)-.5*uSpan; float dist=distance(base,uC.xz);
        vec4 nz=field4(base); float patchy=nz.r, sc=aOff.w*(.62+.75*patchy)*(1.-smoothstep(uSpan*.38,uSpan*.5,dist))*(1.-smoothstep(.15,.7,nz.a))${o.patch ? `*smoothstep(${o.patch[0]},${o.patch[1]},vnoise(base*.085+${o.seed}.))` : ''};
        vec3 p=position*sc; p.xz=vec2(p.x*cr-p.z*sr,p.x*sr+p.z*cr); float up=max(p.y,0.);
        float gust=sin(dot(base,vec2(.32,.21))-uT*1.5)+.5*sin(dot(base,vec2(-.7,1.1))+uT*2.7+aOff.z); p.xz+=vec2(.86,.5)*gust*up*up*${o.sway || '.34'};
        for(int i=0;i<4;i++){ vec2 q=base-uPush[i].xz; float l=length(q),k=(1.-smoothstep(uPush[i].w*.25,uPush[i].w,l))*step(.001,uPush[i].w); p.xz+=q/max(l,.03)*k*up*.95; p.y*=1.-.62*k; }
        if(sc<.03) p=vec3(0.,-9.,0.);
        vTint=mix(vec3(.80,.86,.74),vec3(1.16,1.08,.88),aTint*.55+patchy*.45)*${o.tint ? '1.' : 'mix(.94,1.06,nz.b)'};
        vec3 transformed=vec3(base.x+p.x,hAt(base)+p.y,base.y+p.z);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;').replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb*=vTint;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
  };
  m.customProgramCacheKey = () => 'field' + o.seed + span;
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.full = count; mesh.renderOrder = 1; return mesh;
}

function sky() {
  const W = 512, HH = 256, d = new Uint8Array(W * HH * 4), R = rng(9), G = Array.from({ length: 64 * 64 }, R);
  const n2 = (x, y, w) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, q = (a, b) => G[((b & 63) * 64) + (((a % w) + w) % w & 63)], u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g); return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; };
  const top = [74, 122, 172], mid = [146, 182, 199], low = [222, 213, 184];
  for (let y = 0; y < HH; y++) for (let x = 0; x < W; x++) {
    const e = (y / HH - .5) * 2, t = Math.max(0, e), k = t < .22 ? t / .22 : 1, j = t < .22 ? 0 : Math.min(1, (t - .22) / .6), o = (y * W + x) * 4; let c = [0, 1, 2].map(i => (low[i] + (mid[i] - low[i]) * k) * (1 - j) + top[i] * j);
    const cl = n2(x / 32, y / 9, 16) * .55 + n2(x / 16, y / 5 + 20, 32) * .28 + n2(x / 8, y / 3 + 40, 64) * .17, a = smooth(.52, .64, cl) * smooth(.04, .16, t) * (1 - smooth(.55, .85, t)); const lit = n2(x / 16, (y + 5) / 5 + 20, 32) < .5 ? 1 : .9;
    c = c.map((v, i) => v + ([246, 238, 220][i] * lit - v) * Math.round(a * 4) / 4 * .85); const st = ((x * 7 + y * 13) % 4 - 1.5) * 1.1; for (let i = 0; i < 3; i++) d[o + i] = Math.min(255, Math.max(0, c[i] + st)); d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, HH); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false })); m.renderOrder = 3; m.name = 'Sky'; m.frustumCulled = false; return m;
}

/** The noise that colours the ground and thins the grass, baked once on the GPU: R tint, G tile choice, B fine tint, A path. */
const BAKED = `uniform sampler2D uN; vec4 field4(vec2 p){ return textureLod(uN,p/${SIZE.toFixed(1)}+.5,0.); }`;
function bakeNoise(renderer) {
  const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter }), cam = new THREE.Camera(), sc = new THREE.Scene();
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 vP; void main(){ vP=position.xy*' + HALF.toFixed(1) + '; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `precision highp float; varying vec2 vP; ${PATH_GLSL} void main(){ gl_FragColor=vec4(vnoise(vP*.13+7.),vnoise(vP*.31+3.),vnoise(vP*.7),clamp(pathMask(vP),0.,1.)); }` }));
  q.frustumCulled = false; sc.add(q); renderer.setRenderTarget(rt); renderer.render(sc, cam); renderer.setRenderTarget(null); q.geometry.dispose(); q.material.dispose(); return rt.texture;
}

export function buildWorld(scene, W, tex, renderer) {
  U.uN.value = bakeNoise(renderer);
  const out = { fields: [], trees: [] }, geo = {}; W.scene.traverse(o => { if (o.isMesh) geo[o.name] = o.geometry; }); const src = W.scene.getObjectByProperty('isMesh', true).material;
  const mat = lambert(src), leafy = lambert(src, { side: THREE.DoubleSide }), R = rng(77);
  const ht = new THREE.DataTexture(H, N + 1, N + 1, THREE.RedFormat, THREE.FloatType); ht.needsUpdate = true; U.uH.value = ht;
  // ground
  const P = new Float32Array((N + 1) ** 2 * 3), Q = new Float32Array((N + 1) ** 2 * 3), I = [], n = new THREE.Vector3();
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const k = j * (N + 1) + i, x = i * CELL - HALF, z = j * CELL - HALF; P.set([x, H[k], z], k * 3); n.set(shape(x - 1, z) - shape(x + 1, z), 2, shape(x, z - 1) - shape(x, z + 1)).normalize(); Q.set([n.x, n.y, n.z], k * 3); if (i < N && j < N) I.push(k, k + N + 1, k + 1, k + N + 1, k + N + 2, k + 1); }
  const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(P, 3)); tg.setAttribute('normal', new THREE.BufferAttribute(Q, 3)); tg.setIndex(I);
  const tm = new THREE.MeshLambertMaterial(); tm.onBeforeCompile = s => {
    s.uniforms.tG = { value: crisp(tex.grass, true) }; s.uniforms.tD = { value: crisp(tex.dirt, true) }; s.uniforms.uN = U.uN;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vW; uniform sampler2D tG,tD; ${PATH_GLSL}\n${BAKED}`).replace('#include <map_fragment>', `
      vec2 px=floor(vW*16.)/16.; vec4 nz=field4(px); float big=nz.r, dith=h21(px*3.1);
      vec3 a=texture2D(tG,vW*.25).rgb, b=texture2D(tG,vec2(-vW.y,vW.x)*.25+.37).rgb; vec3 g=mix(a,b,step(.5,nz.g+(dith-.5)*.25));
      g*=mix(vec3(.80,.86,.74),vec3(1.16,1.08,.88),big)*mix(.94,1.06,nz.b);
      float m=nz.a; diffuseColor.rgb=mix(g,texture2D(tD,vW*.25).rgb,step(.5,m+(dith-.5)*.55));`);
  };
  const ground = new THREE.Mesh(tg, tm); ground.receiveShadow = true; ground.renderOrder = 2; ground.name = 'Ground'; scene.add(ground, sky());
  // scatter
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), pos = new THREE.Vector3(), buckets = {}, taken = [];
  const put = (name, x, z, sc, yaw, sink = 0, tiltX = 0, tiltZ = 0) => { const y = groundAt(x, z) - sink; pos.set(x, y, z); M.compose(pos, q.setFromEuler(e.set(tiltX, yaw, tiltZ)), s.setScalar(sc)); const sec = (Math.atan2(z, x) / Math.PI + 1) * 4 | 0; (buckets[name + ':' + sec] ||= []).push(M.clone()); return y; };
  const clear = (x, z, d) => Math.abs(x - pathX(z)) > d + .6 && Math.hypot(x, z) > 7 && taken.every(t => Math.hypot(t[0] - x, t[1] - z) > d + t[2]);
  const tree = (x, z, big) => { const k = big ? 'PineA' : 'PineB', sc = .85 + R() * .5, y = put(k, x, z, sc, R() * 6.28, .06, (R() - .5) * .08, (R() - .5) * .08); addTrunk(x, y, z, (big ? .17 : .13) * sc, (big ? 5.4 : 3.8) * sc); taken.push([x, z, 1.4]); };
  for (let i = 0, c = 0; i < 400 && c < 12; i++) { const a = R() * 6.28, r = 9 + R() * 50, x = Math.cos(a) * r, z = Math.sin(a) * r; if (!clear(x, z, 2)) continue; const k = R() < .55 ? 'BoulderA' : 'BoulderB', sc = .55 + R() * .95; put(k, x, z, sc, R() * 6.28, -.12 * sc, (R() - .5) * .5, (R() - .5) * .5); addHull(geo[k], M); taken.push([x, z, 1.5 * sc]); c++; }
  for (let i = 0, c = 0; i < 500 && c < 26; i++) { const a = R() * 6.28, r = 14 + R() * 46, x = Math.cos(a) * r, z = Math.sin(a) * r; if (clear(x, z, 2.6)) { tree(x, z, R() < .6); c++; } }
  for (let i = 0, c = 0; i < 900 && c < 92; i++) { const a = R() * 6.28, r = 62 + R() * 36, x = Math.cos(a) * r, z = Math.sin(a) * r; if (clear(x, z, 1.3)) { tree(x, z, R() < .7); c++; } }
  for (const [x, z, yaw] of [[5.8, -9.5, .7], [-17, 21, 2.1], [30, 12, -.4]]) { const y = put('Log', x, z, 1.15, yaw, .04), d = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(1.3 * 1.15), c = new THREE.Vector3(x, y + .2, z); addCapsule(c.clone().sub(d), c.clone().add(d), .245); taken.push([x, z, 1.6]); }
  for (const t of taken.slice()) if (R() < .5) { const a = R() * 6.28, r = t[2] * .7 + .35; put('Fern', t[0] + Math.cos(a) * r, t[1] + Math.sin(a) * r, .7 + R() * .6, R() * 6.28, .02); }
  for (const [k, L] of Object.entries(buckets)) { const name = k.split(':')[0], im = new THREE.InstancedMesh(geo[name], /Boulder|Log/.test(name) ? mat : leafy, L.length); L.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); im.receiveShadow = true; im.name = name; scene.add(im); out.trees.push(im); }
  // only what stands near you casts a shadow: a handful of invisible stand-ins, refilled as you move
  const all = Object.entries(buckets).flatMap(([k, L]) => L.map(m => ({ n: k.split(':')[0], m, x: m.elements[12], z: m.elements[14] }))), ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }), stand = {}, at = new THREE.Vector3(1e9, 0, 0);
  for (const n of new Set(all.map(t => t.n))) { const im = stand[n] = new THREE.InstancedMesh(geo[n], ghost, 14); im.castShadow = true; im.frustumCulled = false; im.count = 0; scene.add(im); }
  out.shadeNear = p => { if (at.distanceTo(p) < 1.5) return; at.copy(p); for (const n in stand) stand[n].count = 0; for (const t of all) { const im = stand[t.n], reach = /Pine/.test(t.n) ? 13 : 10; if (im.count < 14 && Math.hypot(t.x - p.x, t.z - p.z) < reach) im.setMatrixAt(im.count++, t.m); } for (const n in stand) { stand[n].instanceMatrix.needsUpdate = true; stand[n].visible = stand[n].count > 0; } };
  // far ridge
  const rg = [], seg = 72; for (let i = 0; i < seg; i++) for (const [r, h] of [[118, 6], [150, 20], [205, 34], [250, 0]]) { const a = i / seg * 6.2832, w = r + Math.sin(i * 2.4) * 7; rg.push(Math.cos(a) * w, h * (.72 + .5 * Math.abs(Math.sin(a * 3.5 + r)) + .28 * R()) - 2, Math.sin(a) * w); }
  const ri = []; for (let i = 0; i < seg; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = ((i + 1) % seg) * 4 + k; ri.push(a, a + 1, b, a + 1, b + 1, b); }
  const rgeo = new THREE.BufferGeometry(); rgeo.setAttribute('position', new THREE.Float32BufferAttribute(rg, 3)); rgeo.setIndex(ri); rgeo.computeVertexNormals(); scene.add(new THREE.Mesh(rgeo, new THREE.MeshLambertMaterial({ color: 0x5d7257, flatShading: true, side: THREE.DoubleSide })));
  // living field
  const F = (g, c, span, o) => { const f = field(geo[g], mat, c, span, o); scene.add(f); out.fields.push(f); return f; };
  F('GrassA', 1900, 19, { seed: 1, min: .8, max: 1.3 }); F('GrassB', 1700, 19, { seed: 2, min: .85, max: 1.45 }); F('GrassFar', 6400, 72, { seed: 3, min: .85, max: 1.55 });
  F('Daisy', 230, 32, { seed: 4, min: .8, max: 1.25, patch: [.52, .72], sway: '.5', tint: 1 }); F('Poppy', 170, 32, { seed: 5, min: .8, max: 1.3, patch: [.58, .76], sway: '.5', tint: 1 });
  return out;
}

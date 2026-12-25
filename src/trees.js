import * as THREE from 'three';
import { groundAt } from './world.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), UP = V(0, 1, 0), a = V(), b = V(), c = V(), q = Q();
const lin = h => new THREE.Color(h).toArray(), PALE = [0xf0cd90, 0xe0b06c, 0xc98e4e].map(lin), RIM = lin(0x5b3430);
const KIND = { PineA: { hp: 12, lo: .32, hi: 1.0 }, PineB: { hp: 8, lo: .26, hi: .68 } }, TRUNK = .38, STEP = .065;      // health in solid swings; where on the bare trunk a cut can sit
const jag = (x, y, z) => { const s = Math.sin(Math.round(x * 500) * 12.9898 + Math.round(y * 500) * 78.233 + Math.round(z * 500) * 37.719) * 43758.5453; return s - Math.floor(s); };

/** Trees you can chop. A tree is an instance like any other until its first hit; then it gets its own mesh, whose trunk is really carved. */
export class Trees {
  constructor(world, scene, chips, snd) {
    this.world = world; this.scene = scene; this.chips = chips; this.snd = snd; this.hurt = new Set();
    const m = this.mat = world.leafy.clone(); m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 cut; varying vec3 vCut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut=cut;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCut;').replace('#include <map_fragment>', '#include <map_fragment>\nif(vCut.r>.001) diffuseColor.rgb=vCut;');
    }; m.customProgramCacheKey = () => 'cut';
  }

  /** e: an impact on a trunk. Returns true when that blow fells the tree. */
  hit(e, eye) {
    const t = e.solid.tree; if (!t || t.down) return false; if (!t.mesh) this.#wake(t, e.solid);
    const leaf = e.kind === 'leaf', p = t.mesh.worldToLocal(a.copy(e.pos)), k = KIND[t.name], y = THREE.MathUtils.clamp(p.y, k.lo, k.hi); if (t.cut === undefined) t.cut = y;
    const power = THREE.MathUtils.clamp(e.v / 5, .45, 1.6) * (leaf ? .75 : 1); t.hp -= power; const hurt = Math.min(1, 1 - t.hp / k.hp); this.#carve(t, Math.atan2(p.x, p.z), t.cut + (y - t.cut) * .3, power / k.hp, hurt);
    t.shake = .6; t.push.set(e.pos.x - t.x, 0, e.pos.z - t.z).normalize().negate(); t.hurt = hurt;
    const n = c.copy(t.push).negate().setY(.35).normalize(); if (leaf) b.set(t.x, groundAt(t.x, t.z) + t.cut * t.sc, t.z).addScaledVector(t.push, -.16); this.chips.burst(leaf ? b : e.pos, n, 'cut', 2 + power * 2.5); this.chips.burst(b.set(t.x, e.pos.y + 1.1, t.z), UP, 'leaf', 1 + power * 1.5);
    if (t.hp > 0) return false; this.#fell(t, eye); return true;
  }

  #wake(t, solid) {
    t.solid = solid; t.hp = KIND[t.name].hp; t.push = V(); t.shake = 0; t.hurt = 0; const g = this.world.geo[t.name], P = g.attributes.position, N = g.attributes.normal, T = g.attributes.uv, ix = g.index, pos = [], nor = [], uv = [], bark = [];
    const vert = i => [P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), T.getX(i), T.getY(i)], d2 = (u, v) => (u[0] - v[0]) ** 2 + (u[1] - v[1]) ** 2 + (u[2] - v[2]) ** 2, emit = (tri, w) => { for (const v of tri) { pos.push(v[0], v[1], v[2]); nor.push(v[3], v[4], v[5]); uv.push(v[6], v[7]); } bark.push(w); };
    const lo = KIND[t.name].lo - .22, hi = KIND[t.name].hi + .22;
    const split = tri => {                                                 // halve the longest edge until facets are chip sized; neighbours always agree, so no cracks
      const [A, B, C] = tri, l = [d2(A, B), d2(B, C), d2(C, A)], m = Math.max(...l), ys = tri.map(v => v[1]); if (m < STEP * STEP || Math.max(...ys) < lo || Math.min(...ys) > hi) return emit(tri, 1);
      const i = l.indexOf(m), [p, r, o] = i === 0 ? [A, B, C] : i === 1 ? [B, C, A] : [C, A, B], mid = p.map((x, j) => (x + r[j]) / 2); split([p, mid, o]); split([mid, r, o]);
    };
    for (let i = 0; i < ix.count; i += 3) { const tri = [vert(ix.getX(i)), vert(ix.getX(i + 1)), vert(ix.getX(i + 2))]; if (tri.every(v => Math.hypot(v[0], v[2]) < TRUNK)) split(tri); else emit(tri, 0); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('cut', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    t.base = new Float32Array(pos); t.depth = new Float32Array(pos.length / 3); t.bark = bark; t.mesh = this.#mesh(geo); t.m.decompose(t.mesh.position, t.mesh.quaternion, t.mesh.scale); t.rest = t.mesh.quaternion.clone(); t.mesh.updateMatrixWorld(true);
    t.im.setMatrixAt(t.i, new THREE.Matrix4().makeScale(0, 0, 0)); t.im.instanceMatrix.needsUpdate = true; this.world.noShade(t); this.hurt.add(t);
  }
  #mesh(geo) { const m = new THREE.Mesh(geo, this.mat); m.castShadow = m.receiveShadow = true; m.name = 'Chopped'; this.scene.add(m); return m; }

  /** Push the bark in around the blow and bare the wood under it. */
  #carve(t, ang, y, share, hurt) {
    const G = t.mesh.geometry, P = G.attributes.position, N = G.attributes.normal, C = G.attributes.cut, B = t.base, W = .10 + .30 * hurt, H = .055 + .11 * hurt;
    for (let i = 0; i < P.count; i++) {
      if (!t.bark[i / 3 | 0]) continue; const x = B[i * 3], h = B[i * 3 + 1], z = B[i * 3 + 2], r = Math.hypot(x, z); if (Math.abs(h - y) > H * 1.3 || r < .02) continue; let d = Math.atan2(x, z) - ang; d -= Math.round(d / 6.28319) * 6.28319;
      const j = jag(x, h, z), f = 1 - (d * r / W) ** 2 - ((h - y) / (H * (.8 + .4 * j))) ** 2; if (f <= 0) continue; t.depth[i] = Math.max(t.depth[i], Math.min(r * (.12 + .70 * hurt), t.depth[i] + r * (.10 + share * 2.2) * Math.sqrt(f) * (.65 + .7 * j))); const k = 1 - t.depth[i] / r; P.setXYZ(i, x * k, h, z * k);
    }
    for (let i = 0; i < P.count; i += 3) {
      const D = t.depth, m = Math.max(D[i], D[i + 1], D[i + 2]); if (m < .008) continue; const lowest = Math.min(D[i], D[i + 1], D[i + 2]);
      a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1).sub(a); c.fromBufferAttribute(P, i + 2).sub(a); b.cross(c).normalize(); const s = jag(B[i * 3], B[i * 3 + 1], B[i * 3 + 2]), col = lowest < .004 && s < .45 ? RIM : PALE[Math.min(2, s * 1.6 + m * 7 | 0)];
      for (let k = 0; k < 3; k++) { N.setXYZ(i + k, b.x, b.y, b.z); C.setXYZ(i + k, ...col); }
    }
    P.needsUpdate = N.needsUpdate = C.needsUpdate = true;
  }

  #fell(t, eye) {
    t.down = true; const G = t.mesh.geometry, P = G.attributes.position, y = t.cut, keep = [[], []]; let r = 0, n = 0;
    for (let i = 0; i < P.count; i += 3) { const low = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3 < y && (t.bark[i / 3] || Math.max(P.getY(i), P.getY(i + 1), P.getY(i + 2)) < .5); keep[low ? 0 : 1].push(i); if (t.bark[i / 3]) for (let k = 0; k < 3; k++) if (Math.abs(P.getY(i + k) - y) < .05) { r += Math.hypot(P.getX(i + k), P.getZ(i + k)); n++; } }
    r = n ? r / n : .08;
    const part = (list, up) => {
      const o = { position: [], normal: [], uv: [], cut: [] }; for (const i of list) for (let k = 0; k < 3; k++) { o.position.push(P.getX(i + k), P.getY(i + k) - (up ? y : 0), P.getZ(i + k)); o.normal.push(G.attributes.normal.getX(i + k), G.attributes.normal.getY(i + k), G.attributes.normal.getZ(i + k)); o.uv.push(G.attributes.uv.getX(i + k), G.attributes.uv.getY(i + k)); o.cut.push(G.attributes.cut.getX(i + k), G.attributes.cut.getY(i + k), G.attributes.cut.getZ(i + k)); }
      const s = up ? -1 : 1, h0 = up ? 0 : y, S = 9, R = r * 1.25;           // a splintered end
      for (let i = 0; i < S; i++) { const p = (k, rr, hh) => V(Math.sin(k / S * 6.28319) * rr, h0 + s * hh, Math.cos(k / S * 6.28319) * rr), A = p(i, R, -.03), B = p(i + 1, R, -.03), T = p(i + .5, R * .55, .05 + .09 * jag(i, r, s)), M = p(0, 0, .01); for (const tri of [[A, B, T], [B, M, T], [M, A, T]]) { const u = s > 0 ? tri : [tri[0], tri[2], tri[1]], nn = u[1].clone().sub(u[0]).cross(u[2].clone().sub(u[0])).normalize(), col = PALE[i % 3]; for (const v of u) { o.position.push(v.x, v.y, v.z); o.normal.push(nn.x, nn.y, nn.z); o.uv.push(0, 0); o.cut.push(...col); } } }
      const g = new THREE.BufferGeometry(); for (const k in o) g.setAttribute(k, new THREE.Float32BufferAttribute(o[k], k === 'uv' ? 2 : 3)); return this.#mesh(g);
    };
    const stump = part(keep[0], false), top = part(keep[1], true), S = t.mesh.scale; t.mesh.quaternion.copy(t.rest); t.mesh.updateMatrixWorld(true); stump.position.copy(t.mesh.position); stump.quaternion.copy(t.rest); stump.scale.copy(S); top.position.copy(t.mesh.localToWorld(V(0, y, 0))); top.quaternion.copy(t.rest); top.scale.copy(S);
    this.scene.remove(t.mesh); G.dispose(); t.mesh = null; t.base = t.depth = t.bark = null;
    const d = V(t.x - eye.x, 0, t.z - eye.z).normalize(), L = (t.name === 'PineA' ? 5.6 : 4) * S.x * .72, tip = groundAt(t.x + d.x * L, t.z + d.z * L); t.dir = d; t.len = L;
    t.fall = { top, axis: V().crossVectors(UP, d), from: top.quaternion.clone(), ang: .03, vel: .12, end: THREE.MathUtils.clamp(Math.PI / 2 + Math.atan2(top.position.y - tip - .35, L), .7, 2), rest: 0 };
    Object.assign(t.solid, { type: 'stump', h: Math.max(.05, top.position.y - t.solid.y0) }); t.solid.c.y = t.solid.y0 + t.solid.h / 2; t.solid.r = t.solid.h / 2 + t.solid.rad * 2; this.snd.crack(top.position);
  }

  update(dt, time) {
    for (const t of this.hurt) {
      if (t.mesh) {                                                       // shudder, and lean once it is nearly through
        if (t.shake <= 0 && t.still) continue; t.shake = Math.max(0, t.shake - dt); t.still = t.shake === 0; const lean = Math.max(0, t.hurt - .5) * .09, w = Math.sin(time * 46) * .035 * t.shake * (1 + t.hurt); t.mesh.quaternion.setFromAxisAngle(a.crossVectors(UP, t.push), lean * -1 + w).multiply(t.rest); continue;
      }
      const f = t.fall; if (!f) { this.hurt.delete(t); continue; }
      if (f.ang < f.end || f.vel < 0) {
        f.vel += 2.1 * Math.sin(Math.min(f.ang, 1.57)) * dt; f.ang += f.vel * dt; if (f.ang >= f.end && f.vel > 0) { f.ang = f.end; if (f.vel > .5) { this.snd.crash(b.copy(f.top.position).addScaledVector(t.dir, t.len * .5), f.vel); for (let i = 1; i < 6; i++) { b.copy(f.top.position).addScaledVector(t.dir, t.len * i / 5); b.y = groundAt(b.x, b.z) + .2; this.chips.burst(b, UP, i % 2 ? 'leaf' : 'ground', 4); } } if (!f.dropped) { f.dropped = true; this.onDrop?.(b.set(t.x, groundAt(t.x, t.z) + .3, t.z), t.dir, t.name === 'PineA' ? 4 : 2); } f.vel = f.vel > .5 ? f.vel * -.16 : 0; }
      }
      if (f.vel === 0) f.rest += dt; const gone = Math.max(0, f.rest - 6); if (gone) f.top.scale.setScalar(Math.max(.001, t.sc * (1 - gone / .7))); f.top.quaternion.setFromAxisAngle(f.axis, f.ang).multiply(f.from);
      if (gone > .7) { this.scene.remove(f.top); f.top.geometry.dispose(); t.fall = null; }
    }
  }
}

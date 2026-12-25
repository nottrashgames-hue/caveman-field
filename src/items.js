import * as THREE from 'three';
import { resolve, hit, groundAt, foliageAt } from './world.js';
import { K } from './caveman.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), a = V(), b = V(), q = new THREE.Quaternion();
export const SLOTS = 6, BIG = .92;                    // the rock is drawn a little over size to fill his hand

/** The rock. In a slot, in a hand, or loose in the world. */
export class Rock {
  constructor(mesh, scene) { this.mesh = mesh; this.scene = scene; mesh.castShadow = true; mesh.receiveShadow = true; this.state = 'slot'; this.hand = ''; this.vel = V(); this.spin = V(); this.r = .07 * K * BIG; this.still = 0; this.trail = V(); this.cool = 0; this.peak = 0; this.touch = false; this.ready = true; this.leafed = null; }
  hold(S, man) { this.state = 'hand'; this.hand = S; man.bone['HandSocket' + S].add(this.mesh); this.mesh.position.copy(man.arm[S].out).multiplyScalar(.05); this.mesh.quaternion.identity(); this.mesh.scale.setScalar(BIG); this.mesh.visible = true; this.trail.set(0, -99, 0); this.peak = 0; }
  toss(v, spin) { this.mesh.getWorldPosition(a); this.mesh.getWorldQuaternion(q); this.scene.add(this.mesh); this.mesh.position.copy(a); this.mesh.quaternion.copy(q); this.mesh.scale.setScalar(K * BIG); this.vel.copy(v); this.spin.copy(spin); this.state = 'loose'; this.hand = ''; this.still = 0; this.leafed = null; }
  stow() { this.state = 'slot'; this.hand = ''; this.mesh.removeFromParent(); }
  world(out) { return this.mesh.getWorldPosition(out); }

  /** returns an impact {kind, v, pos, normal} when it strikes something */
  update(dt) {
    this.cool -= dt;
    if (this.state === 'hand') {                                    // clubbing things with it
      this.world(a); const v = this.trail.y > -90 ? b.copy(a).sub(this.trail).length() / Math.max(dt, .001) : 0; this.peak = Math.max(v, this.peak * Math.exp(-dt * 14)); this.trail.copy(a); const c = resolve(b.copy(a), this.r + .05), was = this.touch; this.touch = !!c;      // the hand stops dead at the bark, so judge a blow by the speed just before
      if (c && !was && this.peak > 1 && this.cool <= 0) { const v = this.peak; this.cool = .22; this.peak = 0; return { solid: c.solid, kind: c.kind, v: Math.min(v, 9), pos: a.clone(), normal: c.normal.clone(), held: true }; }
      if (v < .8) this.ready = true; const s = !c && this.ready && v > 1.5 && this.cool <= 0 && foliageAt(a); if (s) { this.ready = false; this.cool = .3; return { solid: s, kind: 'leaf', v: Math.min(v * 1.2, 9), pos: a.clone(), normal: V(0, 1, 0), held: true }; } return null;
    }
    if (this.state !== 'loose' || this.still > .6) return null;
    const p = this.mesh.position; let out = null; const n = Math.min(8, Math.max(1, Math.ceil(this.vel.length() * dt / .05))), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vel.y -= 9.8 * h; p.addScaledVector(this.vel, h); const c = resolve(p, this.r); if (!c) { const s = !out && this.vel.length() > 3 && foliageAt(p); if (s && s !== this.leafed) { this.leafed = s; out = { solid: s, kind: 'leaf', v: this.vel.length(), pos: p.clone(), normal: V(0, 1, 0) }; this.vel.multiplyScalar(.8); } continue; }
      const into = this.vel.dot(c.normal); if (into < 0) { const hard = -into; if (hard > .9 && (!out || out.kind === 'leaf')) out = { solid: c.solid, kind: c.kind, v: hard, pos: p.clone(), normal: c.normal.clone() }; const e = c.kind === 'ground' ? .22 : .42; this.vel.addScaledVector(c.normal, -into * (1 + (hard > .7 ? e : 0))); a.copy(this.vel).addScaledVector(c.normal, -this.vel.dot(c.normal)); this.vel.addScaledVector(a, -Math.min(1, c.kind === 'ground' ? (hard > .7 ? .28 : 5.5 * h) : .1)); this.spin.set(a.z, 0, -a.x).multiplyScalar(1 / this.r); }
    }
    const w = this.spin.length(); if (w > .01) this.mesh.quaternion.premultiply(q.setFromAxisAngle(a.copy(this.spin).multiplyScalar(1 / w), w * dt)).normalize();
    this.still = this.vel.length() < .22 && p.y - groundAt(p.x, p.z) < .12 ? this.still + dt : 0; if (p.y < -30) this.stow(); return out;
  }
}

/** Carved belt bar that rides in front of your waist. The first slot holds the rock; the rest are ready for more. */
export class Toolbar {
  constructor(gltf, rockMesh) {
    this.root = new THREE.Group(); const m = gltf.scene.getObjectByProperty('isMesh', true); m.material = new THREE.MeshLambertMaterial({ map: m.material.map, emissive: 0x2a2018, emissiveMap: null }); m.castShadow = false; this.root.add(gltf.scene); this.dip = 0; this.glow = []; this.icon = [];
    for (let i = 0; i < SLOTS; i++) { const g = new THREE.Mesh(new THREE.CircleGeometry(.029, 8, Math.PI / 8), new THREE.MeshBasicMaterial({ color: 0x4f9bd0, transparent: true, opacity: 0, depthWrite: false })); g.position.set((i - 2.5) * .086, 0, .0112); this.root.add(g); this.glow.push(g); }
    const r = rockMesh.clone(); r.material = rockMesh.material.clone(); r.material.transparent = true; r.scale.setScalar(.40); r.rotation.set(.35, .6, .5); r.position.copy(this.slot(0, a)).z += .016; r.castShadow = false; this.root.add(r); this.icon[0] = r; this.hover = [-1, -1];
  }
  flash(i) { this.glow[i].material.opacity = 1; }
  slot(i, out) { return out.set((i - 2.5) * .086, 0, .016); }
  /** Nearest slot. An empty hand is drawn toward the rock's slot, so a sloppy reach still finds it. */
  near(p, empty) { let best = -1, bd = .085; for (let i = 0; i < SLOTS; i++) { const d = this.root.localToWorld(this.slot(i, b)).distanceTo(p) * (empty && i === 0 ? .62 : 1); if (d < bd) { bd = d; best = i; } } return best; }
  update(dt, eye, yaw, speed, rock, time) {
    this.dip += ((speed > 2.6 ? .17 : 0) - this.dip) * (1 - Math.exp(-dt * 7));
    this.root.position.set(eye.x + Math.sin(yaw) * .40, eye.y - .40 - this.dip, eye.z + Math.cos(yaw) * .40); this.root.rotation.set(0, 0, 0); this.root.quaternion.setFromAxisAngle(a.set(0, 1, 0), yaw + Math.PI).multiply(q.setFromAxisAngle(b.set(1, 0, 0), -.92)); this.root.updateMatrixWorld(true);
    const icon = this.icon[0], out = rock.state !== 'slot'; icon.material.opacity = out ? .28 : 1; icon.material.depthWrite = !out; icon.rotation.y = .6 + (this.hover.includes(0) ? time * 1.6 : 0);
    this.glow.forEach((g, i) => { const want = i === 0 && rock.state === 'hand' ? .75 : this.hover.includes(i) ? .55 : 0; g.material.opacity += (want - g.material.opacity) * (1 - Math.exp(-dt * (want > g.material.opacity ? 16 : 5))); });
  }
}

/** Small pixel chips: grass, bark, stone. */
export class Chips {
  constructor(scene) { this.n = 220; this.m = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.02), new THREE.MeshLambertMaterial({ flatShading: true }), this.n); this.m.frustumCulled = false; this.p = Array.from({ length: this.n }, () => ({ p: V(0, -99, 0), v: V(), t: 0, s: 1, a: 0 })); this.i = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color(); for (let i = 0; i < this.n; i++) this.m.setColorAt(i, this.c); scene.add(this.m); }
  burst(pos, normal, kind, power) { const pal = { ground: [0x5f9a45, 0x996746, 0x7fb851], wood: [0x94603f, 0x6a3f35, 0x2f7a55], stone: [0x8b909c, 0x666c82, 0xd2d1c4], cut: [0xf0cd90, 0xe0b06c, 0x94603f], leaf: [0x2f7a55, 0x53985a, 0x1f5b50] }[kind], n = Math.min(26, 5 + power * 3 | 0); for (let k = 0; k < n; k++) { const i = this.i = (this.i + 1) % this.n, c = this.p[i]; c.p.copy(pos).addScaledVector(normal, .03); c.v.copy(normal).multiplyScalar(.6 + Math.random() * power * .45).add(a.set(Math.random() - .5, Math.random() * .7, Math.random() - .5).multiplyScalar(.8 + power * .4)); c.t = .5 + Math.random() * .5; c.s = .5 + Math.random() * 1.1; c.a = Math.random() * 6; this.m.setColorAt(i, this.c.setHex(pal[k % 3])); } this.m.instanceColor.needsUpdate = true; }
  update(dt) { let live = false; for (let i = 0; i < this.n; i++) { const c = this.p[i]; if (c.t > 0) { live = true; c.t -= dt; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); const g = groundAt(c.p.x, c.p.z) + .01; if (c.p.y < g) { c.p.y = g; c.v.multiplyScalar(.3); c.v.y *= -.4; } c.a += dt * 9; } this.o.position.copy(c.p); this.o.rotation.set(c.a, c.a * .7, 0); this.o.scale.setScalar(c.t > 0 ? c.s * Math.min(1, c.t * 5) : 0); this.o.updateMatrix(); this.m.setMatrixAt(i, this.o.matrix); } this.m.visible = live; this.m.instanceMatrix.needsUpdate = true; }
}

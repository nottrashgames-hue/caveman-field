import * as THREE from 'three';
import { groundAt } from './world.js';
import { SLOTS } from './items.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), a = V(), b = V(), q = new THREE.Quaternion();
export const STACK = 4, ROOM = (SLOTS - 1) * STACK;                       // logs to a slot; everything but the rock's slot holds wood
const PILE = [[0, 0], [1, 0], [.5, 1], [1.5, 1]], NEAR = 3.2;             // how a slot's logs are stacked; how close you must be for a log to come to you

/** Logs from felled trees. They tumble out, wait on the ground, and hop onto your bar when you come near. */
export class Wood {
  constructor(world, scene, bar, snd) {
    this.scene = scene; this.bar = bar; this.snd = snd; this.count = 0; this.loose = []; this.onGain = null; this.geo = world.geo.Log.clone().translate(-.03, -.2, 0); this.mat = world.bark;
    this.icons = []; const m = world.bark.clone(); m.emissive.set(0x6a4a30);
    for (let i = 0; i < ROOM; i++) { const o = new THREE.Mesh(this.geo, m), [x, y] = PILE[i % STACK], n = 1 + (i / STACK | 0); o.scale.set(.0175, .046, .046); o.rotation.z = .5; o.position.copy(bar.slot(n, a)); o.position.x -= (x - .75) * .0115; o.position.y += (x - .75) * .021; o.position.z += .004 + y * .017; o.visible = false; bar.root.add(o); this.icons.push(o); }
  }
  drop(at, dir, n) {
    for (let i = 0; i < n; i++) { const o = new THREE.Mesh(this.geo, this.mat); o.scale.set(.12, .19, .19); o.castShadow = o.receiveShadow = true; o.position.copy(at).addScaledVector(dir, .3 + i * .3); o.position.y += .2; o.rotation.set(0, Math.random() * 6.28, 0); this.scene.add(o); this.loose.push({ o, v: V((Math.random() - .5) * 1.6, 2.4 + Math.random(), (Math.random() - .5) * 1.6), t: 0, fly: -1, from: V() }); }
  }
  update(dt, eye, inHand) {
    let flying = 0; for (const l of this.loose) if (l.fly >= 0) flying++;
    for (const l of this.loose) {
      const p = l.o.position; l.t += dt;
      if (l.fly < 0) {
        l.v.y -= 9.8 * dt; p.addScaledVector(l.v, dt); const g = groundAt(p.x, p.z) + .045; if (p.y < g) { p.y = g; l.v.multiplyScalar(.45); l.v.y = l.v.y < -.5 ? -l.v.y * .5 : 0; } else l.o.rotation.y += dt * l.v.length() * 1.2;
        if (l.t > 1.1 && this.count + flying < ROOM && p.distanceTo(eye) < NEAR) { l.fly = 0; l.from.copy(p); l.slot = this.count + flying++; this.snd.grab(p); }
      } else {
        l.fly += dt / .45; const k = Math.min(1, l.fly), to = this.bar.root.visible ? this.bar.root.localToWorld(b.copy(this.bar.slot(1 + (l.slot / STACK | 0), a))) : b.copy(eye).setY(eye.y - .4); p.lerpVectors(l.from, to, k * k * (3 - 2 * k)); p.y += Math.sin(k * Math.PI) * .25; l.o.scale.set(.12, .19, .19).multiplyScalar(1 - k * .82); l.o.rotation.y += dt * 9;
        if (k >= 1) { this.scene.remove(l.o); l.done = true; this.count++; this.icons[this.count - 1].visible = true; this.bar.flash(1 + ((this.count - 1) / STACK | 0)); this.snd.grab(p); this.onGain?.(this.count); }
      }
    }
    this.loose = this.loose.filter(l => !l.done);
  }
}

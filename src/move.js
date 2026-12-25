import * as THREE from 'three';
import { groundAt, resolve, EDGE } from './world.js';

const V = () => new THREE.Vector3(), d = V(), t = V(), w = V(), p = V();
export const EYE = .80, HAND_R = .035;              // eye height of a legless man; palm thickness
const G = 9.8, JUMP = 1.12, MAX = 6.8, STICK = 5.2;

/** Gorilla-style movement: hands are solid, so pushing the ground pushes you. The stick is there for people who can't swing. */
export class Mover {
  constructor(rig) { this.rig = rig; this.vel = V(); this.grounded = false; this.hands = [0, 1].map(() => ({ last: V(), pos: V(), on: false, was: false, kind: '', slap: 0, ready: false })); this.hist = Array.from({ length: 7 }, V); this.hi = 0; this.prev = V(); this.slaps = []; this.speed = 0; }
  teleport(x, z) { this.rig.position.set(x, this.rig.position.y, z); this.vel.set(0, 0, 0); this.hands.forEach(h => h.ready = false); }

  /** Move a hand from where it was toward where it wants to be; stops on the first solid thing. */
  #sweep(from, to, out) { d.copy(to).sub(from); const n = Math.min(14, Math.max(1, Math.ceil(d.length() / .035))); out.copy(from); d.multiplyScalar(1 / n); let c = null; for (let i = 0; i < n; i++) { out.add(d); const k = resolve(out, HAND_R); if (k) { c = k.kind; const into = d.dot(k.normal); if (into < 0) d.addScaledVector(k.normal, -into); } } return c; }

  /** getHead(out), getHand(i,out): tracked world positions under the rig's current transform. */
  step(dt, getHead, getHand, stick) {
    dt = Math.min(dt, .034); const rig = this.rig.position; this.prev.copy(rig); this.slaps.length = 0; const [L, R] = this.hands;
    // free flight
    this.vel.y -= G * dt;
    if (stick.lengthSq() > .01) { const k = 1 - Math.exp(-dt * (this.grounded ? 9 : 1.6)); this.vel.x += (stick.x * STICK - this.vel.x) * k; this.vel.z += (stick.z * STICK - this.vel.z) * k; }
    else if (this.grounded) { const k = Math.exp(-dt * 4.8); this.vel.x *= k; this.vel.z *= k; }
    rig.addScaledVector(this.vel, dt); this.#body(getHead);
    // hands
    let n = 0; w.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i]; if (!getHand(i, t)) { h.ready = h.on = h.was = false; h.kind = ''; continue; }
      if (!h.ready) { h.last.copy(t); resolve(h.last, HAND_R); h.ready = true; }
      const tx = t.x, ty = t.y, tz = t.z; p.copy(t); p.y -= 2 * G * dt * dt; const kind = this.#sweep(h.last, p, h.pos); h.on = !!kind; h.kind = kind || '';
      if (kind || h.was) { const from = h.was ? h.last : h.pos; if (kind) { w.x += from.x - tx; w.y += from.y - ty; w.z += from.z - tz; n++; if (!h.was) { const v = Math.hypot(tx - h.last.x, ty - h.last.y, tz - h.last.z) / dt; this.slaps.push({ i, kind, v, pos: h.pos.clone() }); } } }
    }
    if (n) { if (n === 2) w.multiplyScalar(.5); const m = w.length(); if (m > .45) w.multiplyScalar(.45 / m); rig.add(w); this.vel.set(0, 0, 0); this.#body(getHead); }
    // settle the hands where they really ended up
    for (let i = 0; i < 2; i++) { const h = this.hands[i]; if (!h.ready || !getHand(i, t)) continue; const k = this.#sweep(h.last, t, h.pos); if (h.pos.distanceTo(t) > .85) { h.pos.copy(t); h.last.copy(t); h.was = false; h.on = false; continue; } h.was = !!k || h.on; h.on = h.was; if (k) h.kind = k; h.last.copy(h.pos); }
    // carry the push into a jump
    const s = this.hist[this.hi = (this.hi + 1) % this.hist.length]; s.copy(rig).sub(this.prev).divideScalar(dt);
    if (n) { t.set(0, 0, 0); for (const q of this.hist) t.add(q); t.divideScalar(this.hist.length); const sp = t.length(); if (sp > .35) { this.vel.copy(t).multiplyScalar(Math.min(JUMP, MAX / sp)); } }
    this.speed += (Math.hypot(rig.x - this.prev.x, rig.z - this.prev.z) / dt - this.speed) * (1 - Math.exp(-dt * 8)); return n;
  }
  #body(getHead) {
    const rig = this.rig.position; getHead(t); const g = groundAt(t.x, t.z), low = g + EYE - t.y; this.grounded = low > -.03;
    if (low > 0) { rig.y += low; if (this.vel.y < 0) this.vel.y = 0; t.y += low; }
    for (const [dy, r] of [[-.02, .17], [-.45, .22]]) { p.set(t.x, t.y + dy, t.z); const c = resolve(p, r, true); if (c) { const ox = p.x - t.x, oy = p.y - t.y - dy, oz = p.z - t.z; rig.x += ox; rig.y += Math.max(0, oy); rig.z += oz; t.x += ox; t.z += oz; t.y += Math.max(0, oy); const into = this.vel.dot(c.normal); if (into < 0) this.vel.addScaledVector(c.normal, -into); if (c.normal.y > .6) this.grounded = true; } }
    const r = Math.hypot(t.x, t.z); if (r > EDGE) { const k = (r - EDGE) / r; rig.x -= t.x * k; rig.z -= t.z * k; const out = (this.vel.x * t.x + this.vel.z * t.z) / r; if (out > 0) { this.vel.x -= t.x / r * out; this.vel.z -= t.z / r * out; } }
  }
}

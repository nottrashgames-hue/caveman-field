import * as THREE from 'three';
import { crisp } from './world.js';

export const K = .95, EYE = .715, GAP = EYE - .6215 * K;   // his scale; how high you see from; how far his own eyes sit below that. K changes his looks only, never how you move
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const X = V(1, 0, 0), Y = V(0, 1, 0), FLIP = Q().setFromAxisAngle(Y, Math.PI);
const m4 = new THREE.Matrix4(), a = V(), b = V(), c = V(), d = V(), e = V(), q = Q(), q2 = Q(), x = V(), y = V(), z = V();
const basis = (out, yd, zh) => { y.copy(yd).normalize(); x.crossVectors(y, zh).normalize(); z.crossVectors(x, y); return out.setFromRotationMatrix(m4.makeBasis(x, y, z)); };

/** Your body. Everything he wears stays its own mesh, exactly like the Unity export, so any piece can be hidden. */
export class Caveman {
  constructor(gltf) {
    this.root = new THREE.Group(); this.model = gltf.scene; this.model.scale.setScalar(K); this.root.add(this.model); this.parts = {}; this.bone = {}; this.rest = {};
    const mats = new Map(); this.model.traverse(o => { if (o.isBone) { this.bone[o.name] = o; this.rest[o.name] = { q: o.quaternion.clone(), p: o.position.clone() }; } });
    const meshes = []; this.model.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const o of meshes) {
      if (!mats.has(o.material.map)) mats.set(o.material.map, new THREE.MeshLambertMaterial({ map: crisp(o.material.map) }));
      o.material = mats.get(o.material.map); o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; this.parts[o.name] = o;
    }
    this.#splitHead(this.parts.Caveman_Body);
    this.ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });      // unseen by you, still in your shadow
    this.root.updateMatrixWorld(true);
    const wp = n => this.bone[n].getWorldPosition(V()), wq = n => this.bone[n].getWorldQuaternion(Q());
    this.headRest = wp('Head'); this.headQ = wq('Head'); this.eye = V(0, .6215, .1305).multiplyScalar(K).sub(this.headRest); this.arm = {};
    for (const S of ['L', 'R']) this.arm[S] = { l1: wp('UpperArm' + S).distanceTo(wp('ForeArm' + S)), l2: wp('ForeArm' + S).distanceTo(wp('Hand' + S)), sq: this.bone['HandSocket' + S].quaternion.clone(), sp: this.bone['HandSocket' + S].position.clone().multiplyScalar(K), curl: [0, 0, 0], out: V(0, -1, 0).applyQuaternion(wq('HandSocket' + S).invert()) };       // out: away from the palm
    this.neck = new THREE.Mesh(new THREE.CircleGeometry(.088, 10), new THREE.MeshLambertMaterial({ color: 0x6b3f2d })); this.neck.rotation.x = -Math.PI / 2; this.neck.position.set(0, .478, -.02); this.neck.visible = false; this.model.add(this.neck);
    this.yaw = 0; this.first = false;
  }
  #splitHead(body) {
    const g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, head = body.skeleton.bones.indexOf(this.bone.Head), isH = i => { let w = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === head) w += sw.getComponent(i, k); return w > .7; }, A = [], B = [], ix = g.index;
    for (let i = 0; i < ix.count; i += 3) { const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)]; (t.every(isH) ? A : B).push(...t); }
    const hg = g.clone(); hg.setIndex(A); g.setIndex(B); const h = new THREE.SkinnedMesh(hg, body.material); h.name = 'Caveman_Head'; h.castShadow = h.receiveShadow = true; h.frustumCulled = false; body.parent.add(h); h.position.copy(body.position); h.quaternion.copy(body.quaternion); h.scale.copy(body.scale); h.bind(body.skeleton, body.bindMatrix); this.parts.Caveman_Head = h;
  }
  setFirstPerson(on) { this.first = on; this.neck.visible = on; for (const n of ['Caveman_Head', 'Caveman_Hair', 'Caveman_Beard']) { const p = this.parts[n]; p.userData.mat ||= p.material; p.material = on ? this.ghost : p.userData.mat; } }
  #setWorldQ(bone, wq) { bone.parent.getWorldQuaternion(q2); bone.quaternion.copy(q2.invert().multiply(wq)); bone.updateWorldMatrix(false, false); }
  shoulder(S, out) { return this.bone['UpperArm' + S].getWorldPosition(out); }
  reach(S) { const r = this.arm[S]; return r.l1 + r.l2 + r.sp.length() * .9; }

  /** eye/quat: camera pose (looks down -Z). seat: height his flat base rests at; the neck takes up whatever the head does. hands.L/R: {pos, quat} of the grip point, curl: [index, grip, thumb] 0..1 */
  update(dt, eye, camQ, hands, seat, lean = 0, bodyYaw) {
    const hq = q.copy(camQ).multiply(FLIP), headQ = hq.clone(); a.set(0, 0, 1).applyQuaternion(headQ); b.set(0, 1, 0).applyQuaternion(headQ); if (Math.abs(a.y) > .75) a.addScaledVector(b, a.y > 0 ? -1 : 1);
    const want = bodyYaw ?? Math.atan2(a.x, a.z); let dy = want - this.yaw; dy -= Math.round(dy / 6.28319) * 6.28319; this.yaw += dy * (Math.abs(dy) > 1.2 ? 1 : 1 - Math.exp(-dt * 11));
    this.root.quaternion.setFromAxisAngle(Y, this.yaw); c.copy(this.eye).applyQuaternion(headQ); d.copy(this.headRest).applyQuaternion(this.root.quaternion); this.root.position.copy(eye).sub(c).sub(d); this.root.position.y -= GAP; const nod = this.root.position.y - seat; this.root.position.y = seat; this.bone.Head.position.copy(this.rest.Head.p);
    this.bone.Body.quaternion.copy(this.rest.Body.q).multiply(q.setFromAxisAngle(X, lean)); this.root.updateMatrixWorld(true);
    this.bone.Head.getWorldPosition(a); a.y += nod; this.bone.Head.position.copy(this.bone.Head.parent.worldToLocal(a)); this.bone.Head.updateWorldMatrix(false, false);
    this.#setWorldQ(this.bone.Head, q.copy(headQ).multiply(this.headQ));
    for (const S of ['L', 'R']) this.#armIK(S, hands[S], S === 'L' ? 1 : -1, dt);
    this.root.updateMatrixWorld(true);
  }
  #armIK(S, h, s, dt) {
    const r = this.arm[S], U = this.bone['UpperArm' + S], F = this.bone['ForeArm' + S], H = this.bone['Hand' + S];
    const hq = h.quat.clone().multiply(q.copy(r.sq).invert()), wrist = r.sp.clone().applyQuaternion(hq).negate().add(h.pos), sh = (U.position.copy(this.rest['UpperArm' + S].p), U.updateWorldMatrix(false, false), U.getWorldPosition(V()));
    // reaching past his arm's length: first the shoulder follows, then the arm gives a little, so the hand is always where yours is
    const over = sh.distanceTo(wrist) - (r.l1 + r.l2); if (over > 0) { sh.addScaledVector(V().copy(wrist).sub(sh).normalize(), Math.min(.12, over)); U.position.copy(U.parent.worldToLocal(a.copy(sh))); U.updateWorldMatrix(false, false); }
    const dir = wrist.clone().sub(sh); let L = dir.length(); dir.multiplyScalar(1 / L); const max = (r.l1 + r.l2) * .995, k = Math.min(1.7, Math.max(1, L / max)), l1 = r.l1 * k, l2 = r.l2 * k; L = Math.min(L, (l1 + l2) * .999);
    F.position.copy(this.rest['ForeArm' + S].p).multiplyScalar(k); H.position.copy(this.rest['Hand' + S].p).multiplyScalar(k);
    const pole = V(s * .62, -.55, -.56).applyQuaternion(this.root.quaternion); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const co = Math.min(1, Math.max(-1, (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L))), si = Math.sqrt(1 - co * co), elbow = sh.clone().addScaledVector(dir, l1 * co).addScaledVector(pole, l1 * si), n = V().crossVectors(dir, pole).multiplyScalar(s).normalize();
    this.#setWorldQ(U, basis(q, a.copy(elbow).sub(sh), n));
    const fd = b.copy(wrist).sub(elbow).normalize(), hz = V(0, 0, 1).applyQuaternion(hq); hz.addScaledVector(fd, -hz.dot(fd)); if (hz.lengthSq() < .02 || hz.dot(n) < -.6) hz.copy(n); const zf = n.clone().lerp(hz.normalize(), .5);
    this.#setWorldQ(F, basis(q, fd, zf)); this.#setWorldQ(H, hq);
    const t = 1 - Math.exp(-dt * 22); h.curl.forEach((v, i) => { r.curl[i] += (v - r.curl[i]) * t; }); const [ci, cg, ct] = r.curl, bend = (n_, rad) => this.bone[n_ + S].quaternion.copy(this.rest[n_ + S].q).multiply(q.setFromAxisAngle(X, -rad));
    bend('Index1', ci * 1.15); bend('Index2', ci * 1.35); bend('Grip1', cg * 1.15); bend('Grip2', cg * 1.35); bend('Thumb1', ct * .7); bend('Thumb2', ct * .7);
  }
}
/** WebXR grip space -> palm socket: thumb is grip -Z, knuckles face grip -Y. */
export const GRIP = Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0, -1), V(0, -1, 0)));
export { basis };

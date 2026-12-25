import * as THREE from 'three';
import { GLTFLoader } from '../vendor/loaders/GLTFLoader.js';
import { buildWorld, groundAt, groundNormal, resolve, crisp, U, EDGE } from './world.js';
import { Caveman, GRIP, basis, EYE, GAP } from './caveman.js';
import { Mover } from './move.js';
import { Rock, Toolbar, Chips } from './items.js';
import { Trees } from './trees.js';
import { Wood, STACK } from './wood.js';
import * as snd from './audio.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), UP = V(0, 1, 0);
if (new URLSearchParams(location.search).has('emulate')) { const { XRDevice, metaQuest3 } = await import('../vendor/iwer.module.min.js'); window.xrDevice = new XRDevice(metaQuest3); window.xrDevice.installRuntime({ forceInstall: true }); }

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap; renderer.xr.enabled = true; renderer.xr.setFoveation(1); $('view').append(renderer.domElement);
const scene = new THREE.Scene(), HAZE = 0xd3e9ea; scene.background = new THREE.Color(HAZE); scene.fog = new THREE.Fog(HAZE, 38, 235);
const rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, .04, 460); rig.add(camera); scene.add(rig);
const sun = new THREE.DirectionalLight(0xffedcb, 2.7), SUN = V(-.52, .62, .42).normalize(); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 50 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target, new THREE.HemisphereLight(0xd4e8ff, 0x7d9a6a, 1.65));

const VER = new URL(import.meta.url).search;                                // files carry the build number, so a headset never mixes old and new
const load = (() => { const g = new GLTFLoader(), t = new THREE.TextureLoader(); let done = 0; const tick = p => p.then(r => { $('bar').style.width = ++done / 6 * 100 + '%'; return r; }); return { m: n => tick(g.loadAsync(`assets/${n}.glb${VER}`)), t: n => tick(t.loadAsync(`assets/${n}.png${VER}`)) }; })();
let trees, wood, man, mover, rock, bar, chips, world, ready = false;
try {
  const [gw, gm, gt, gr, tg, td] = await Promise.all([load.m('world'), load.m('caveman'), load.m('toolbar'), load.m('rock'), load.t('ground_grass'), load.t('ground_dirt')]);
  await Promise.race([document.fonts.load('900 100px "Londrina Solid"').catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  world = buildWorld(scene, gw, { grass: tg, dirt: td }, renderer); man = new Caveman(gm); scene.add(man.root);
  const rm = gr.scene.getObjectByProperty('isMesh', true); rm.material = new THREE.MeshLambertMaterial({ map: crisp(rm.material.map) }); rm.position.set(0, 0, 0); rock = new Rock(rm, scene); bar = new Toolbar(gt, rm); bar.root.visible = false; scene.add(bar.root); chips = new Chips(scene); trees = new Trees(world, scene, chips, snd); wood = new Wood(world, scene, bar, snd); trees.onDrop = (p, d, n) => wood.drop(p, d, n); wood.onGain = n => { const i = 1 + ((n - 1) / STACK | 0), el = document.querySelectorAll('#hot div')[i]; el.innerHTML = `<img src="assets/wood${1 + (n - 1) % STACK}.png${VER}" alt="Wood">`; buzz('L', .3, 30); buzz('R', .3, 30); }; mover = new Mover(rig); sign(gw); ready = true;
} catch (e) { console.error(e); $('status').textContent = 'The field failed to load. Check your connection and reload.'; }

function sign(gw) {
  const g = gw.scene.getObjectByName('Sign'); if (!g) return; const x = 1.55, z = -3.1, s = new THREE.Group(), m = new THREE.Mesh(g.geometry, new THREE.MeshLambertMaterial({ map: g.material.map })); m.castShadow = m.receiveShadow = true; s.add(m); s.position.set(x, groundAt(x, z) - .04, z); s.rotation.y = Math.atan2(-x, -z);
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const k = c.getContext('2d'); k.fillStyle = '#fff3d6'; k.textAlign = 'center'; k.font = '900 118px "Londrina Solid", sans-serif';
  ['Push off the ground', 'with your hands to run', 'Grab the rock to hold it', 'Let go to throw it'].forEach((t, i) => k.fillText(t, 512, 106 + i * 122)); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(1.16, .58), new THREE.MeshLambertMaterial({ map: t, transparent: true, alphaTest: .2 })); p.position.set(0, .80, .047); s.add(p); scene.add(s);
}

// ---------------------------------------------------------------- shared
const eye = V(), camQ = Q(), hands = { L: { pos: V(), quat: Q(), curl: [.15, .15, .1] }, R: { pos: V(), quat: Q(), curl: [.15, .15, .1] } }; let time = 0, mode = 'menu';
const say = t => { $('toast').textContent = t; $('toast').classList.toggle('on', !!t); clearTimeout(say.t); if (t) say.t = setTimeout(() => say(''), 2600); };
function feel(e, S) { if (!e) return; snd.impact(e.pos, e.kind, e.v); chips.burst(e.pos, e.normal, e.kind, e.v); if (S) buzz(S, Math.min(1, .3 + e.v * .1), 60); window.game.hits.push(e.kind); if (e.solid?.tree && trees.hit(e, eye)) { buzz('L', 1, 250); buzz('R', 1, 250); } }
function hotbar() { document.querySelectorAll('#hot div').forEach((d, i) => { d.classList.toggle('sel', i === 0 && rock.state === 'hand'); d.classList.toggle('out', i === 0 && rock.state === 'loose'); }); }
function shade(p) { const s = 16 / 1024, x = Math.round(p.x / s) * s, z = Math.round(p.z / s) * s, y = groundAt(p.x, p.z); sun.target.position.set(x, y, z); sun.position.copy(sun.target.position).addScaledVector(SUN, 22); sun.target.updateMatrixWorld(); }
function grassAround(p) { U.uC.value.copy(p); U.uT.value = time; const P = U.uPush.value, g = groundAt(p.x, p.z); P[0].set(man.root.position.x, 0, man.root.position.z, .52); ['L', 'R'].forEach((S, i) => { const h = hands[S].pos; P[i + 1].set(h.x, 0, h.z, h.y - groundAt(h.x, h.z) < .45 ? .30 : 0); }); if (rock.state === 'loose') { const r = rock.mesh.position; P[3].set(r.x, 0, r.z, r.y - groundAt(r.x, r.z) < .4 ? .26 : 0); } else P[3].w = 0; }

// ---------------------------------------------------------------- VR
const hl = V(), hq = Q(), src = { L: null, R: null }, gl = [V(), V()], gq = [Q(), Q()], fwd = V(), tv = V(), held = { L: false, R: false }, trail = { L: [], R: [] }; let turned = false, seen = false, slow = 0, tick = 0, bodyYaw = 0;
// where his flat base goes: under the eyes, sunk just enough on a slope that no edge hangs in the air
function seat(top) { const s = top - EYE, g = groundAt(eye.x, eye.z); if (s - g > .05) return s; let lo = g; for (const [x, z] of [[.13, 0], [-.13, 0], [0, .13], [0, -.13]]) lo = Math.min(lo, groundAt(eye.x + x, eye.z + z)); return s - (g - lo); }
const buzz = (S, k, ms) => src[S]?.gamepad?.hapticActuators?.[0]?.pulse?.(k, ms)?.catch?.(() => {});
const toWorld = (l, out) => out.copy(l).applyQuaternion(rig.quaternion).add(rig.position);
const headW = out => toWorld(hl, out);
// your hands, scaled up from the shoulder to match a man bigger than you
const REACH = 1.4, ARM = .84, DROP = .05;          // DROP: his bigger hands hang a little below yours
function handW(i, out) { const S = i ? 'R' : 'L'; if (!src[S]) return null; toWorld(gl[i], out); headW(tv); const s = i ? -1 : 1, sy = Math.sin(man.yaw), cy = Math.cos(man.yaw), ox = s * .20 * cy - .10 * sy, oz = -s * .20 * sy - .10 * cy; tv.x += ox; tv.y -= .30; tv.z += oz; out.sub(tv).multiplyScalar(REACH); out.y -= DROP; const L = out.length(); if (L > ARM) out.multiplyScalar(ARM / L); return out.add(tv); }

function vrFrame(dt, frame) {
  const ref = renderer.xr.getReferenceSpace(), vp = frame.getViewerPose(ref); if (!vp) return; hl.copy(vp.transform.position); hq.copy(vp.transform.orientation); src.L = src.R = null; let turn = 0;
  for (const s of renderer.xr.getSession().inputSources) { const S = s.handedness === 'left' ? 'L' : s.handedness === 'right' ? 'R' : null; if (!S || !s.gripSpace) continue; const p = frame.getPose(s.gripSpace, ref); if (!p) continue; const i = S === 'L' ? 0 : 1; src[S] = s; gl[i].copy(p.transform.position); gq[i].copy(p.transform.orientation);
    const ax = s.gamepad?.axes; if (ax && ax.length > 3 && S === 'R') turn = ax[2]; }
  if (!seen) { seen = true; headW(tv); rig.position.x -= tv.x - eye.x; rig.position.z -= tv.z - eye.z; rig.position.y += groundAt(eye.x, eye.z) + EYE - tv.y; mover.hands.forEach(h => h.ready = false); }
  if (Math.abs(turn) > .7 && !turned) { turned = true; headW(tv); const a = -Math.sign(turn) * Math.PI / 6; rig.position.sub(tv).applyAxisAngle(UP, a).add(tv); rig.rotation.y += a; rig.updateMatrix(); mover.hands.forEach(h => h.ready = false); mover.vel.applyAxisAngle(UP, a); bodyYaw += a; } else if (Math.abs(turn) < .4) turned = false;
  ['L', 'R'].forEach((S, i) => mover.hands[i].tool = rock.state === 'hand' && rock.hand === S); mover.step(dt, headW, handW); headW(eye); camQ.copy(rig.quaternion).multiply(hq);
  for (const s of mover.slaps) { const S = s.i ? 'R' : 'L'; snd.slap(s.pos, s.kind, s.v); buzz(S, Math.min(.8, .2 + s.v * .08), 28); if (s.v > 2.2) chips.burst(s.pos, UP, s.kind, Math.min(3, s.v * .5)); }
  ['L', 'R'].forEach((S, i) => {
    const h = hands[S], s = src[S]; if (!s) { h.pos.copy(eye).add(tv.set((i ? -.24 : .24), -.62, .1).applyAxisAngle(UP, man.yaw)); basis(h.quat, tv.set(0, 0, 1).applyAxisAngle(UP, man.yaw), fwd.set(0, -1, 0)); return; }
    h.pos.copy(mover.hands[i].pos); h.quat.copy(rig.quaternion).multiply(gq[i]).multiply(GRIP); const b = s.gamepad?.buttons || [], gv = Math.max(b[1]?.value || 0, s.hand ? b[0]?.value || 0 : 0), tr = b[0]?.value || 0, th = b.slice?.(3).some(x => x?.touched) || gv > .5;
    const has = rock.state === 'hand' && rock.hand === S; h.curl = has ? [.62, .62, .55] : [mover.hands[i].on ? .05 : Math.max(tr, gv * .5, .12), mover.hands[i].on ? .05 : Math.max(gv, .12), mover.hands[i].on ? 0 : th ? .8 : .1];
    tv.copy(h.pos); const T = trail[S]; T.push([tv.clone(), time]); while (T.length > 6) T.shift();
    const near = bar.near(tv, !has), was = bar.hover[i]; bar.hover[i] = near; if (near >= 0 && near !== was) buzz(S, .18, 12);
    const now = gv > (held[S] ? .35 : .55); if (now && !held[S]) take(S, near, tv); if (!now && held[S]) drop(S, near); held[S] = now;
  });
  man.update(dt, eye, camQ, hands, seat(eye.y)); bar.root.visible = true; bar.update(dt, eye, man.yaw, mover.speed, rock, time);
}
function take(S, slot, at) {
  if (slot === 0 && rock.state !== 'hand') { rock.hold(S, man); snd.grab(at); buzz(S, .6, 40); }                 // from its slot, or called back to it
  else if (rock.state === 'loose' && rock.world(tv).distanceTo(at) < .26 || rock.state === 'hand' && rock.hand !== S && rock.world(tv).distanceTo(at) < .16) { rock.hold(S, man); snd.grab(at); buzz(S, .6, 40); }
}
function drop(S, slot) {
  if (rock.state !== 'hand' || rock.hand !== S) return; if (slot >= 0) { rock.stow(); snd.grab(hands[S].pos); buzz(S, .3, 25); return; }
  const T = trail[S], v = V(); let best = 0; for (let i = 1; i < T.length; i++) { const d = T[i][0].clone().sub(T[i - 1][0]).divideScalar(Math.max(.004, T[i][1] - T[i - 1][1])); if (d.length() > best) { best = d.length(); } v.addScaledVector(d, 1 / (T.length - 1)); }
  if (v.length() > .01) v.setLength(Math.min(17, (v.length() * .5 + best * .5) * 1.35)); rock.toss(v, V(v.z, 0, -v.x).multiplyScalar(1.6)); if (v.length() > 2) snd.whoosh(hands[S].pos, v.length());
}

async function enterVR() {
  snd.wake(); try { const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] }); renderer.xr.setReferenceSpaceType('local-floor'); await renderer.xr.setSession(s).catch(() => { renderer.xr.setReferenceSpaceType('local'); return renderer.xr.setSession(s); });
    mode = 'vr'; seen = false; rig.rotation.set(0, 0, 0); rig.position.set(0, 0, 0); eye.set(pc.pos.x, 0, pc.pos.z); mover.vel.set(0, 0, 0); if (rock.state === 'hand') rock.stow(); man.setFirstPerson(true); document.body.className = 'vr'; s.addEventListener('end', () => { man.setFirstPerson(false); if (rock.state === 'hand') rock.stow(); bar.root.visible = false; rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); mode = 'menu'; document.body.className = 'menu'; size(); });
  } catch (e) { $('status').textContent = 'VR could not start: ' + e.message; }
}

// ---------------------------------------------------------------- on a screen, from behind
const keys = {}, pc = { pos: V(0, 0, 0), vel: V(), yaw: Math.PI, look: Math.PI, pitch: .17, ground: true, run: 0, lean: 0, throwT: -1, plant: [null, null], swing: [0, 0], from: [V(), V()], cur: [V(), V()], zoom: 2.6 };
pc.pos.y = groundAt(0, 0) + EYE;
const FOOT = [V(.27, 0, .30), V(-.27, 0, .30)];
function pcFrame(dt) {
  const play = mode === 'pc', f = play ? (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) : 0, r = play ? (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) : 0, go = f || r, sp = go ? (keys.ShiftLeft || keys.ShiftRight ? 7.2 : 4.6) : 0;
  const sy = Math.sin(pc.look), cy = Math.cos(pc.look), l = Math.hypot(f, r) || 1, wx = (sy * f - cy * r) / l * sp, wz = (cy * f + sy * r) / l * sp, k = 1 - Math.exp(-dt * (pc.ground ? 9 : 2)); pc.vel.x += (wx - pc.vel.x) * k; pc.vel.z += (wz - pc.vel.z) * k; pc.vel.y -= 12 * dt; pc.pos.addScaledVector(pc.vel, dt);
  tv.copy(pc.pos); tv.y -= .46; const c = resolve(tv, .24, true); if (c) { pc.pos.x = tv.x; pc.pos.z = tv.z; if (c.normal.y > .5) { pc.pos.y = tv.y + .46; pc.vel.y = Math.max(0, pc.vel.y); pc.ground = true; } }
  const g = groundAt(pc.pos.x, pc.pos.z) + EYE; if (pc.pos.y <= g) { pc.pos.y = g; pc.vel.y = Math.max(0, pc.vel.y); pc.ground = true; } else if (pc.pos.y > g + .06 && !c) pc.ground = false; const R = Math.hypot(pc.pos.x, pc.pos.z); if (R > EDGE) { pc.pos.x *= EDGE / R; pc.pos.z *= EDGE / R; }
  if (play && keys.Space && pc.ground) { pc.vel.y = 4.9; pc.ground = false; }
  const v = Math.hypot(pc.vel.x, pc.vel.z); if (v > .4) { let d = Math.atan2(pc.vel.x, pc.vel.z) - pc.yaw; d -= Math.round(d / 6.28319) * 6.28319; pc.yaw += d * (1 - Math.exp(-dt * 10)); }
  pc.lean += (Math.min(.42, v * .075) - pc.lean) * (1 - Math.exp(-dt * 7));
  // knuckle gait: a hand plants, the body swings past it, the hand reaches ahead again
  let load = 0; for (let i = 0; i < 2; i++) {
    const home = tv.copy(FOOT[i]); home.z += Math.min(.42, v * .085); home.applyAxisAngle(UP, pc.yaw).add(pc.pos); home.y = groundAt(home.x, home.z) + .05; const cur = pc.cur[i], other = pc.swing[1 - i];
    if (cur.lengthSq() === 0) { cur.copy(home); pc.plant[i] = home.clone(); }
    if (!pc.ground) { home.y = pc.pos.y - .55; home.addScaledVector(pc.vel, .04); cur.lerp(home, 1 - Math.exp(-dt * 12)); pc.plant[i] = null; pc.swing[i] = 0; continue; }
    if (pc.swing[i] > 0) { pc.swing[i] = Math.min(1, pc.swing[i] + dt * (3.4 + v * 1.1)); const s = pc.swing[i]; cur.copy(pc.from[i]).lerp(home, s * s * (3 - 2 * s)); cur.y += Math.sin(s * Math.PI) * Math.min(.26, .08 + v * .04); if (s >= 1) { pc.swing[i] = 0; pc.plant[i] = home.clone(); cur.copy(home); if (v > .8) { snd.slap(cur, 'ground', v * .55); if (v > 5) chips.burst(cur, UP, 'ground', 1); } } }
    else { if (!pc.plant[i]) { pc.plant[i] = home.clone(); if (mode === 'pc') { snd.slap(home, 'ground', 3); chips.burst(home, UP, 'ground', 2); } } cur.copy(pc.plant[i]); const off = Math.hypot(home.x - cur.x, home.z - cur.z); if (off > .10 + v * .13 && (other === 0 || other > .5)) { pc.swing[i] = .001; pc.from[i].copy(cur); } load += 1; }
  }
  const bob = Math.sin(time * 1.7) * .008 + (v > .5 ? (load - 1) * -.035 : 0); eye.copy(pc.pos); eye.y += bob; tv.set(0, 0, pc.lean * .16).applyAxisAngle(UP, pc.yaw); eye.add(tv);
  const nod = play ? THREE.MathUtils.clamp(pc.pitch * -.5 + .05, -.3, .25) : Math.sin(time * .5) * .04; camQ.setFromAxisAngle(UP, pc.yaw + Math.PI + (play ? 0 : Math.sin(time * .4) * .22)).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), nod));
  ['L', 'R'].forEach((S, i) => { const h = hands[S], air = pc.swing[i], s = i ? 1 : -1; h.pos.copy(pc.cur[i]); groundNormal(h.pos.x, h.pos.z, tv); const F = V(0, 0, 1).applyAxisAngle(UP, pc.yaw), T = V(s, 0, .18).applyAxisAngle(UP, pc.yaw); if (air) F.y -= Math.sin(air * Math.PI) * .7; basis(h.quat, T, F); h.curl = air ? [.35, .4, .3] : [.06, .06, .05]; });
  if (rock.state === 'hand') { const h = hands.R, idle = v < .5 && pc.ground; h.curl = [.62, .62, .55]; if (idle || pc.throwT >= 0) { const t = pc.throwT; let p = V(-.30, -.36, .34), up = V(.5, .85, .1), out = V(.25, .1, 1); if (t >= 0) { const w = t < .17 ? t / .17 : 1, u = t < .17 ? 0 : Math.min(1, (t - .17) / .11); p = V(-.30, -.36, .34).lerp(V(-.36, .10, -.22), w * w * (3 - 2 * w)).lerp(V(-.12, -.02, .62), u); out = V(.1, .9, .4).lerp(V(0, -.2, 1), u); } h.pos.copy(p.applyAxisAngle(UP, pc.yaw)).add(eye); h.pos.y -= GAP; basis(h.quat, up.applyAxisAngle(UP, pc.yaw), out.applyAxisAngle(UP, pc.yaw)); pc.cur[1].copy(h.pos); pc.plant[1] = null; pc.swing[1] = 0; } }
  if (pc.throwT >= 0) { pc.throwT += dt; if (pc.throwT > .25 && rock.state === 'hand') { const d = V(Math.sin(pc.look) * Math.cos(pc.pitch), -Math.sin(pc.pitch) + .20, Math.cos(pc.look) * Math.cos(pc.pitch)).normalize().multiplyScalar(13.5).addScaledVector(pc.vel, .7); man.root.updateMatrixWorld(true); rock.toss(d, V(d.z, 0, -d.x)); snd.whoosh(eye, 12); hotbar(); } if (pc.throwT > .42) pc.throwT = -1; }
  man.update(dt, eye, camQ, hands, seat(pc.pos.y), pc.lean, pc.yaw);
  // camera
  if (play) { const cp = Math.cos(pc.pitch), t = V(pc.pos.x, pc.pos.y - .12, pc.pos.z).add(V(-.42, 0, 0).applyAxisAngle(UP, pc.look)), w = V(-Math.sin(pc.look) * cp, Math.sin(pc.pitch), -Math.cos(pc.look) * cp).multiplyScalar(pc.zoom + v * .06).add(t); w.y = Math.max(w.y, groundAt(w.x, w.z) + .30); camera.position.lerp(w, 1 - Math.exp(-dt * 14)); camera.lookAt(t.x, t.y + .08, t.z); }
  else { const a = pc.yaw + .42 + Math.sin(time * .10) * .22, wide = innerWidth > innerHeight, d = wide ? 1.9 : 2.7; camera.position.set(pc.pos.x + Math.sin(a) * d, pc.pos.y + .04, pc.pos.z + Math.cos(a) * d); const s = V(1, 0, 0).applyAxisAngle(UP, a); tv.copy(pc.pos).addScaledVector(s, wide ? -.52 : 0); camera.lookAt(tv.x, pc.pos.y - (wide ? .12 : .42), tv.z); }
}
function useRock() { if (rock.state === 'hand') { rock.stow(); snd.grab(eye); } else { rock.hold('R', man); snd.grab(eye); } hotbar(); }
function playHere() { snd.wake(); mode = 'pc'; document.body.className = 'pc'; pc.look = pc.yaw; try { renderer.domElement.requestPointerLock()?.catch?.(() => {}); } catch {} hotbar(); say('WASD to run, 1 for the rock, click to throw'); }
addEventListener('keydown', e => { if (mode !== 'pc') return; if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (!e.repeat && (e.code === 'Digit1' || e.code === 'KeyE')) useRock(); if (e.code === 'Escape' && !document.pointerLockElement) { mode = 'menu'; document.body.className = 'menu'; } keys[e.code] = true; }); addEventListener('keyup', e => keys[e.code] = false); addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
let drag = false; const cv = renderer.domElement;
cv.addEventListener('pointerdown', () => { if (mode !== 'pc') return; if (!document.pointerLockElement) { try { cv.requestPointerLock()?.catch?.(() => {}); } catch {} } if (rock.state === 'hand' && pc.throwT < 0) pc.throwT = 0; else if (rock.state !== 'hand') { say('Press 1 to take the rock'); } drag = true; }); addEventListener('pointerup', () => drag = false);
addEventListener('pointermove', e => { if (mode === 'pc' && (document.pointerLockElement || drag)) { pc.look -= e.movementX * .0026; pc.pitch = THREE.MathUtils.clamp(pc.pitch + e.movementY * .0022, -.45, 1.1); } }); addEventListener('wheel', e => { if (mode === 'pc') pc.zoom = THREE.MathUtils.clamp(pc.zoom + e.deltaY * .002, 1.4, 5); }, { passive: true });
document.querySelector('#hot div').addEventListener('click', useRock);

// ---------------------------------------------------------------- loop
const size = () => { if (renderer.xr.isPresenting) return; camera.aspect = innerWidth / innerHeight; camera.fov = innerWidth > innerHeight ? 58 : 72; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); }; addEventListener('resize', size); size();
window.game = { trees, wood, THREE, renderer, scene, camera, rig, man, mover, rock, bar, world, pc, hands, eye, hits: [], groundAt, chips, get mode() { return mode; }, enterVR, playHere, useRock, stats: { ms: 0, q: 1 } };
let last = 0; renderer.setAnimationLoop((now, frame) => {
  if (!ready) return; const raw = Math.min(.1, (now - last) / 1000 || .016), dt = Math.min(raw, .034); last = now; time += dt; const t0 = performance.now();
  if (mode === 'vr' && frame) vrFrame(dt, frame); else if (mode !== 'vr') pcFrame(dt);
  const before = rock.state, S = rock.hand; feel(rock.update(dt), before === 'hand' && mode === 'vr' ? S : null); trees.update(dt, time); wood.update(dt, eye); chips.update(dt); shade(eye); grassAround(eye); world.shadeNear(eye); snd.listen(eye, man.yaw, mode === 'vr' ? mover.speed : Math.hypot(pc.vel.x, pc.vel.z));
  renderer.render(scene, camera); const st = window.game.stats; st.ms += (performance.now() - t0 - st.ms) * .05;
  // too slow on a screen: drop to plain pixels. Too slow in a headset: thin the grass
  if (mode !== 'vr' && renderer.getPixelRatio() > 1) { slow += ((raw > .024 ? 1 : 0) - slow) * .02; if (++tick % 90 === 0 && slow > .5) { renderer.setPixelRatio(1); slow = 0; } }
  if (mode === 'vr') { slow += ((raw > .0185 ? 1 : 0) - slow) * .02; if (++tick % 90 === 0 && slow > .35 && st.q > .35) { st.q *= .82; slow = 0; for (const f of world.fields) f.geometry.instanceCount = Math.round(f.userData.full * st.q); } }
});
if (ready) {
  document.body.className = 'menu'; const ok = await navigator.xr?.isSessionSupported?.('immersive-vr').catch(() => false); $('vr').disabled = !ok; $('vr').onclick = enterVR; $('here').onclick = playHere; const phone = !ok && !matchMedia('(any-pointer: fine)').matches; $('here').hidden = phone; $('status').textContent = ok ? '' : phone ? 'Open this page in a VR headset, or on a computer with a keyboard.' : 'Open this page in your headset’s browser to play in VR.'; if (!ok) $('here').classList.add('main'), $('vr').classList.remove('main');
}

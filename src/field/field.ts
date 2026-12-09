// Field stage: walk the site with the SLAM device. IMU init → recording → GCP observations → stop.
import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { $, fmtTime, type Ctx } from '../app/ctx';
import { detectLoop } from '../core/slam/trajectory';
import { groundAt, GATE } from '../shell/plan';
import type { Mission } from '../app/mission';
import { sfx } from '../ui/audio';

const IMU_SECONDS = 15;
const EYE = 1.7;

let worker: Worker | null = null;
let workerReady = false;
let controls: PointerLockControls | null = null;

/** Measured GCP position under a trajectory: the device sits on the mark, offset by where the operator actually stood. */
export function gcpMeasured(m: Mission, obsIndex: number, poses = m.field.traj.est) {
  const o = m.field.obs[obsIndex], g = m.plan.gcps.find((x) => x.id === o.id)!;
  const t = m.field.traj.truth[o.pose], e = poses[o.pose];
  const r = e.yaw - t.yaw, c = Math.cos(r), s = Math.sin(r), dx = g.x - t.x, dz = g.z - t.z;
  return { x: e.x + dx * c + dz * s, y: e.y - (t.y - g.y), z: e.z - dx * s + dz * c };
}

export function enterField(ctx: Ctx) {
  const m = ctx.mission!, spec = m.device.slam!, f = m.field;
  const pole = m.prep.mount === 'backpack' ? 1.9 : spec.poleHeight;
  const { scene, camera, site } = ctx;
  site.visible = true; ctx.scene.getObjectByName('sky')!.visible = true; scene.background = null;

  // ----- worker -----
  if (!worker) {
    worker = new Worker(new URL('./lidar.worker.ts', import.meta.url), { type: 'module' });
    const b = ctx.baked;
    worker.postMessage({ type: 'init', positions: b.positions.slice(), index: b.index.slice(), triMat: b.triMat.slice(), keys: b.keys });
  }

  // ----- world dressing: planned route + GCP marks -----
  const dress = new THREE.Group(); dress.name = 'fieldDress'; scene.getObjectByName('fieldDress')?.removeFromParent(); scene.add(dress);
  const routePts = m.plan.route.map((p) => new THREE.Vector3(p.x, groundAt(ctx, p.x, p.z) + 0.03, p.z));
  if (routePts.length > 1) dress.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(routePts), new THREE.LineDashedMaterial({ color: 0xb8f03c, dashSize: 0.6, gapSize: 0.4 })).computeLineDistances());
  const label = (text: string) => {
    const c = document.createElement('canvas'); c.width = 128; c.height = 48; const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 48); g.strokeStyle = '#0b0b0b'; g.lineWidth = 6; g.strokeRect(0, 0, 128, 48);
    g.fillStyle = '#0b0b0b'; g.font = '600 28px IBM Plex Mono, monospace'; g.textAlign = 'center'; g.fillText(text, 64, 34);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false })); s.scale.set(0.9, 0.34, 1); return s;
  };
  const markTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#000'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32); return new THREE.CanvasTexture(c); })();
  for (const p of m.plan.gcps) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.25, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: markTex }));
    disc.position.set(p.x, p.y + 0.02, p.z); dress.add(disc);
    const l = label(p.id); l.position.set(p.x, p.y + 0.6, p.z); dress.add(l);
  }

  // ----- live cloud (as the device sees it: placed with the drifting estimate) -----
  const cap = 3_000_000;
  const cgeo = new THREE.BufferGeometry();
  cgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
  cgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
  cgeo.setDrawRange(0, 0);
  const cloud = new THREE.Points(cgeo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }));
  cloud.frustumCulled = false; dress.add(cloud);
  let cloudOnly = false;

  // ----- player -----
  camera.position.set(GATE.x, EYE, GATE.z + 1.5); camera.lookAt(0, EYE, 0);
  controls?.dispose();
  controls = new PointerLockControls(camera, document.body);
  controls.pointerSpeed = ctx.settings.sens;
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => {
    keys.add(e.code);
    if (e.code === 'KeyV') { cloudOnly = !cloudOnly; site.visible = !cloudOnly; scene.background = cloudOnly ? new THREE.Color(0x0b0b0b) : null; ctx.scene.getObjectByName('sky')!.visible = !cloudOnly; }
    if (e.code === 'KeyG') recordGcp();
    if (e.code === 'Enter') stop();
  };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const canvas = ctx.renderer.domElement;
  canvas.onclick = () => { if (!controls!.isLocked) controls!.lock(); };

  // ----- state machine -----
  let state: 'idle' | 'init' | 'rec' | 'done' = 'idle';
  let auto: { x: number; z: number }[] | null = null;
  let imu = 0, clock = 0, sweepAcc = 0, seq = 0, lastLoopT = -99, degeneracy = 1;
  const pending = new Map<number, number>(); // seq → pose index
  const dvState = $('dvState');
  $('dvName').textContent = m.device.name;
  const setState = (s: typeof state) => { state = s; dvState.textContent = { idle: 'جاهز', init: 'تهيئة IMU', rec: '● REC', done: 'خلص' }[s]; dvState.className = 'pill' + (s === 'rec' ? ' rec' : ''); $('imuBox').hidden = s !== 'init'; sfx.hum(s === 'rec'); if (s === 'init') sfx.spinUp(); if (s === 'rec') sfx.recStart(); };
  setState('idle');
  ctx.toast('كليك عشان تتحكم، واقف ثابت عشان تهيئة الـ IMU');

  const tmp = new THREE.Vector3(), col = new THREE.Color();
  worker.onmessage = (e) => {
    const r = e.data;
    if (r.type === 'ready') { workerReady = true; return; }
    if (r.type !== 'sweep' || state !== 'rec') return;
    const pi = pending.get(r.seq); pending.delete(r.seq); if (pi === undefined) return;
    degeneracy = r.count / r.rays < 0.2 ? 3 : r.meanRange > 25 ? 2 : 1;
    const start = f.cloud.count, added = f.cloud.add(r.data, r.count, pi);
    const pos = cgeo.attributes.position as THREE.BufferAttribute, cc = cgeo.attributes.color as THREE.BufferAttribute;
    for (let i = start; i < start + added; i++) {
      f.cloud.place(i, f.traj.est, tmp); pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
      const v = f.cloud.intensity[i]; col.setRGB(0.15 + v * 0.85, 0.15 + v * 0.85, 0.18 + v * 0.8); cc.setXYZ(i, col.r, col.g, col.b);
    }
    pos.needsUpdate = cc.needsUpdate = true; cgeo.setDrawRange(0, f.cloud.count);
    if (f.cloud.full) ctx.toast('الذاكرة المؤقتة للمحاكي اتملت: أنهي الرفع');
  };

  function recordGcp() {
    if (state !== 'rec') return sfx.warn(), ctx.toast('لازم تكون بتسجل');
    const here = m.plan.gcps.map((g) => ({ g, d: Math.hypot(g.x - camera.position.x, g.z - camera.position.z) })).sort((a, b) => a.d - b.d)[0];
    if (!here || here.d > 0.8) return sfx.warn(), ctx.toast('قرّب من نقطة التحكم (أقل من 80 سم)');
    if (f.obs.some((o) => o.id === here.g.id)) return ctx.toast(`${here.g.id} متسجلة قبل كده`);
    f.obs.push({ id: here.g.id, pose: f.traj.truth.length - 1 });
    sfx.beep(); ctx.toast(`✓ اتسجلت ${here.g.id}`);
  }
  function stop() {
    if (state !== 'rec') return;
    setState('done'); controls!.unlock(); cleanup(); ctx.go('transfer');
  }
  function cleanup() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); canvas.onclick = null; }

  const walls = ctx.walls, probe = new THREE.Vector3();
  const blocked = (x: number, z: number, y: number) => {
    probe.set(x, y + 0.9, z); const h = walls.closestPointToPoint(probe, undefined, 0, 0.3); if (h && h.distance < 0.3) return true;
    probe.y = y + 1.5; const h2 = walls.closestPointToPoint(probe, undefined, 0, 0.3); return !!(h2 && h2.distance < 0.3);
  };

  ctx.frame = (dt) => {
    const moving = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k));
    if (controls!.isLocked && state === 'idle') setState('init');
    if (state === 'init') {
      imu = moving ? 0 : imu + dt;
      if (moving && imu === 0) $('imuBox').querySelector('p')!.textContent = 'اتحركت! التهيئة بدأت من الأول';
      ($('imuBar') as HTMLElement).style.width = `${(imu / IMU_SECONDS) * 100}%`;
      if (imu >= IMU_SECONDS) { f.imuOk = true; setState('rec'); f.startedAt = performance.now(); ctx.toast('بدأ التسجيل. امشي بهدوء'); }
    }
    // movement (blocked during IMU init so the lesson is felt)
    if (controls!.isLocked && state !== 'init') {
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const sp = (fast ? 2.2 : 1.1) * dt;
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const rt = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ox = camera.position.x, oz = camera.position.z;
      controls!.moveForward(fwd * sp); controls!.moveRight(rt * sp);
      const gy = groundAt(ctx, camera.position.x, camera.position.z);
      if (blocked(camera.position.x, camera.position.z, gy)) { camera.position.x = ox; camera.position.z = oz; }
      camera.position.y = groundAt(ctx, camera.position.x, camera.position.z) + EYE;
    }
    if (auto && state === 'rec') { // test autopilot: walk the waypoints at 1 m/s
      const t = auto[0]; if (t) {
        const dx = t.x - camera.position.x, dz = t.z - camera.position.z, d = Math.hypot(dx, dz);
        if (d < 0.05) auto.shift(); else { const st = Math.min(d, 1.0 * dt); camera.position.x += dx / d * st; camera.position.z += dz / d * st; camera.rotation.set(0, Math.atan2(-dx, -dz), 0); }
        camera.position.y = groundAt(ctx, camera.position.x, camera.position.z) + EYE;
      }
    }
    if (state === 'rec') {
      clock += dt; f.duration = clock; f.batteryUsed = clock / (spec.batteryMin * 60);
      sweepAcc += dt;
      if (sweepAcc >= 1 / spec.sweepHz && workerReady && !f.cloud.full) {
        sweepAcc = 0;
        const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
        const yaw = Math.atan2(dir.x, dir.z);
        const gy = camera.position.y - EYE;
        const prev = f.traj.truth[f.traj.truth.length - 1];
        f.traj.push({ t: clock, x: camera.position.x, y: gy + pole, z: camera.position.z, yaw }, degeneracy);
        if (prev && Math.hypot(camera.position.x - prev.x, camera.position.z - prev.z) / (clock - prev.t) > 1.5) f.fastSteps++;
        const j = f.traj.truth.length - 1;
        if (clock - lastLoopT > 5) {
          const i = detectLoop(f.traj.truth, j, 2, 30);
          if (i >= 0) { f.loops.push({ i, j }); lastLoopT = clock; sfx.loop(); ctx.toast('↻ Loop closure اتلقط'); }
        }
        pending.set(++seq, j);
        worker!.postMessage({ type: 'sweep', seq, pose: f.traj.truth[j], spec });
      }
      // device screen
      $('dvTime').textContent = fmtTime(clock);
      $('dvDist').textContent = `${f.traj.distance.toFixed(0)} m`;
      $('dvPts').textContent = f.cloud.count > 1e6 ? `${(f.cloud.count / 1e6).toFixed(2)}M` : `${(f.cloud.count / 1e3).toFixed(0)}k`;
      $('dvGcp').textContent = `${f.obs.length}/${m.plan.gcps.length}`;
      $('dvBat').textContent = `${Math.max(0, 100 - f.batteryUsed * 100).toFixed(0)}%`;
      $('dvMem').textContent = `${((clock / 60) * spec.mbPerMin).toFixed(0)} MB`;
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const q = Math.max(0.1, 1 / degeneracy - (fast ? 0.45 : 0));
      const tr = $('dvTrack'); tr.style.width = `${q * 100}%`; tr.style.background = q < 0.5 ? '#e5484d' : '#b8f03c';
    }
    // prompt near a GCP
    const near = m.plan.gcps.find((g) => Math.hypot(g.x - camera.position.x, g.z - camera.position.z) < 0.8 && !f.obs.some((o) => o.id === g.id));
    const pr = $('fieldPrompt');
    pr.className = 'placement ok'; pr.textContent = near && state === 'rec' ? `اضغط G عشان تسجّل ${near.id}` : '';
  };

  (window as any).__field = { setPose(x: number, z: number, yaw = 0) { camera.position.set(x, groundAt(ctx, x, z) + EYE, z); camera.rotation.set(0, yaw, 0); }, skipImu() { imu = IMU_SECONDS; setState('init'); }, recordGcp, stop, walk(p: { x: number; z: number }[]) { auto = [...p]; }, get walking() { return !!auto?.length; }, get state() { return state; }, get loops() { return f.loops.length; } };
}

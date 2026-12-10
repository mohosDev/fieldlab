// Field stage: walk the site with the SLAM device. IMU init → recording → GCP observations → stop.
import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { $, fmtTime, type Ctx } from '../app/ctx';
import { detectLoop } from '../core/slam/trajectory';
import { groundAt } from '../shell/plan';
import type { Mission } from '../app/mission';
import { sfx } from '../ui/audio';
import { DEVICES } from '../devices/catalog';
import { SlamDevice, TIMING, WIFI, GRAB_RADIUS, type Env } from '../devices/slam-device';

const EYE = 1.7;

let worker: Worker | null = null;
let workerReady = false;
let controls: PointerLockControls | null = null;
/** Called when the world changes: the worker holds the old world's geometry. */
export function resetWorker() { worker?.terminate(); worker = null; workerReady = false; }

/** Measured GCP position under a trajectory: the device sits on the mark, offset by where the operator actually stood. */
export function gcpMeasured(m: Mission, obsIndex: number, poses = m.field.traj.est) {
  const o = m.field.obs[obsIndex], g = m.plan.gcps.find((x) => x.id === o.id)!;
  const t = m.field.traj.truth[o.pose], e = poses[o.pose];
  const r = e.yaw - t.yaw, c = Math.cos(r), s = Math.sin(r), dx = g.x - t.x, dz = g.z - t.z;
  return { x: e.x + dx * c + dz * s, y: e.y - (t.y - g.y), z: e.z - dx * s + dz * c };
}

export function enterField(ctx: Ctx) {
  const m = ctx.mission!, spec = m.device.slam ?? DEVICES[0].slam!, f = m.field; // map preview (dev): devices without a simulation yet walk with the SLAM rig
  // a new run starts clean: no office cloud from the last mission, HUD zeroed
  ctx.scene.getObjectByName('officeDress')?.removeFromParent();
  $('dvTime').textContent = '0:00'; $('dvDist').textContent = '0 m'; $('dvPts').textContent = '0'; $('dvGcp').textContent = `0/${m.plan.gcps.length}`;
  const pole = m.prep.mount === 'backpack' ? 1.9 : spec.poleHeight;
  const { scene, camera, site } = ctx;
  // night: no sky, moonlight only, a head torch on the operator; the LiDAR doesn't care, the camera does
  const night = m.scenario === 'night', sky = () => !night;
  (scene.getObjectByName('hemi') as THREE.HemisphereLight).intensity = night ? 0.06 : 1.1;
  (scene.getObjectByName('sun') as THREE.DirectionalLight).intensity = night ? 0.08 : 2.4;
  const torch = new THREE.SpotLight(0xfff2d8, night ? 40 : 0, 25, 0.5, 0.5, 1.5);
  site.visible = true; ctx.scene.getObjectByName('sky')!.visible = sky(); scene.background = night ? new THREE.Color(0x05070d) : null;

  // ----- worker -----
  if (!worker) {
    worker = new Worker(new URL('./lidar.worker.ts', import.meta.url), { type: 'module' });
    const b = ctx.baked;
    worker.postMessage({ type: 'init', positions: b.positions.slice(), index: b.index.slice(), triMat: b.triMat.slice(), keys: b.keys });
  }

  // ----- world dressing: planned route + GCP marks -----
  const dress = new THREE.Group(); dress.name = 'fieldDress'; scene.getObjectByName('fieldDress')?.removeFromParent(); scene.add(dress);
  dress.add(torch, torch.target);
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
  const GATE = m.world.gate, V = m.world.view;
  camera.position.set(GATE.x, groundAt(ctx, GATE.x, GATE.z) + EYE, GATE.z); camera.lookAt((V.x0 + V.x1) / 2, EYE, (V.z0 + V.z1) / 2);
  // every run starts with doors closed
  for (const d of ctx.doors) { d.open = false; d.pivot.rotation.y = d.pivot.userData.closedRy; }
  controls?.dispose();
  controls = new PointerLockControls(camera, document.body);
  controls.pointerSpeed = ctx.settings.sens;
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    keys.add(e.code);
    if (e.code === 'Tab') { e.preventDefault(); togglePanel(); }
    if (e.code === 'KeyV') { cloudOnly = !cloudOnly; site.visible = !cloudOnly; scene.background = cloudOnly ? new THREE.Color(0x0b0b0b) : null; ctx.scene.getObjectByName('sky')!.visible = !cloudOnly && sky(); if (!cloudOnly && night) scene.background = new THREE.Color(0x05070d); }
    if (e.code === 'KeyF') togglePlace();
    if (e.code === 'KeyE') toggleDoor();
    if (e.code === 'KeyG') dev.grabGcp(nearestGcp());
    if (e.code === 'Enter') dev.stop();
  };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const canvas = ctx.renderer.domElement;
  canvas.onclick = () => { if (!controls!.isLocked && $('devPanel').hidden) controls!.lock(); };

  // ----- the device: real operating procedure (power, phone, init, start, grab, stop) -----
  const dev = f.device = new SlamDevice();
  dev.setMode(m.plan.method); dev.log.length = 0;
  let placed = false, still = true, recording = false, auto: { x: number; z: number }[] | null = null;
  let clock = 0, sweepAcc = 0, seq = 0, lastLoopT = -99, degeneracy = 1, lastDegWarn = -99;
  const pending = new Map<number, number>(); // seq → pose index
  const ray = new THREE.Ray(), up = new THREE.Vector3(0, 1, 0);
  const env = (): Env => {
    ray.set(camera.position, up);
    const roof = ctx.walls.raycastFirst(ray, THREE.DoubleSide);
    return { still, placed, outdoor: !(roof && roof.distance < 20), x: camera.position.x, z: camera.position.z };
  };
  const nearestGcp = () => {
    const n = m.plan.gcps.map((g) => ({ id: g.id, d: Math.hypot(g.x - camera.position.x, g.z - camera.position.z) })).sort((a, b) => a.d - b.d)[0];
    return n ?? null;
  };
  dev.on = {
    message: (text, ok) => { ctx.toast(text); ok ? sfx.beep() : sfx.warn(); },
    start: () => { recording = true; f.imuOk = true; f.startedAt = performance.now(); sfx.recStart(); sfx.hum(true); },
    stop: () => { recording = false; sfx.hum(false); },
    gcp: (id) => { f.obs.push({ id, pose: f.traj.truth.length - 1 }); sfx.success(); },
  };
  const doorDist = (d: (typeof ctx.doors)[0], x: number, z: number) => {
    const a = d.axis === 'z' ? x : z, c = d.axis === 'z' ? z : x;
    return Math.hypot(Math.max(d.a0 - a, 0, a - d.a1), c - d.c);
  };
  function toggleDoor() {
    const d = ctx.doors.map((d) => ({ d, k: doorDist(d, camera.position.x, camera.position.z) })).sort((a, b) => a.k - b.k)[0];
    if (!d || d.k > 1.6) return;
    d.d.open = !d.d.open; d.d.pivot.rotation.y = d.d.pivot.userData.closedRy + (d.d.open ? -Math.PI / 2 : 0); sfx.click();
    if (recording) { f.envChanges++; sfx.warn(); ctx.toast(`${d.d.name} ${d.d.open ? 'اتفتح' : 'اتقفل'} وإنت بتسجل: المكان اتغير أثناء الرفع`); }
    else ctx.toast(`${d.d.name} ${d.d.open ? 'مفتوح' : 'مقفول'}`);
  }

  // crowd scenario: people walking loops in the garden (moving objects → ghost points)
  const people: { path: { x: number; z: number }[]; s: number; speed: number; mesh: THREE.Mesh; x: number; z: number }[] = [];
  if (m.scenario === 'crowd') {
    const paths = [[[-16, 16], [16, 16], [16, 10], [-16, 10]], [[15, -13], [15, 8], [8, 8], [8, -13]], [[-15, -13], [-8, -13], [-8, 8], [-15, 8]], [[-14, -14], [14, -14], [14, -7], [-14, -7]], [[3, 18], [3, 7], [-3, 7], [-3, 18]]];
    const mat = new THREE.MeshStandardMaterial({ color: 0x2b4c7e, roughness: 0.7 });
    paths.forEach((p, i) => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 1.2, 4, 8).translate(0, 0.85, 0), mat);
      mesh.castShadow = true; dress.add(mesh);
      people.push({ path: p.map(([x, z]) => ({ x, z })), s: i * 7, speed: 1.0 + 0.15 * i, mesh, x: 0, z: 0 });
    });
  }
  const movePeople = (dt: number) => {
    for (const p of people) {
      p.s += p.speed * dt;
      let s = p.s, i = 0; const L = (k: number) => { const a = p.path[k], b = p.path[(k + 1) % p.path.length]; return Math.hypot(b.x - a.x, b.z - a.z); };
      const total = p.path.reduce((acc, _, k) => acc + L(k), 0); s %= total;
      while (s > L(i)) { s -= L(i); i = (i + 1) % p.path.length; }
      const a = p.path[i], b = p.path[(i + 1) % p.path.length], t = s / L(i);
      p.x = a.x + (b.x - a.x) * t; p.z = a.z + (b.z - a.z) * t; p.mesh.position.set(p.x, 0, p.z); p.mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    }
  };

  function togglePlace() {
    if (dev.state === 'grabbing') return;
    placed = !placed; $('dpPlace').textContent = placed ? 'شيل الجهاز من على الأرض (F)' : 'حط الجهاز على الأرض (F)';
    sfx.click();
  }
  function togglePanel(open = $('devPanel').hidden) {
    $('devPanel').hidden = !open;
    if (open) controls!.unlock(); else controls!.lock();
    paintPanel();
  }

  // panel wiring
  $('dpPlace').onclick = togglePlace;
  $('devPanel').querySelectorAll<HTMLButtonElement>('[data-pwr]').forEach((b) => (b.onclick = () => { if (dev.power(b.dataset.pwr as 'master')) { if (b.dataset.pwr === 'sensor' && dev.sensor) sfx.spinUp(); } paintPanel(); }));
  $('phManual').textContent = `${WIFI.ssid} / ${WIFI.password}`;
  let pickNet = '';
  $('phJoin').onclick = () => { dev.connectWifi(pickNet, $<HTMLInputElement>('phPass').value); paintPanel(); };
  $('phTabs').querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => (b.onclick = () => {
    $('phTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('phApp').querySelectorAll<HTMLElement>('[data-tab]').forEach((t) => (t.hidden = t.dataset.tab !== b.dataset.t));
    paintPanel();
  }));
  $('phMode').querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => (b.onclick = () => { if (b.dataset.m !== m.plan.method) dev.no(`طريقة العمل اتحددت في التخطيط: ${m.plan.method}`); paintPanel(); }));
  $('phCam').querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => (b.onclick = () => { dev.setCamera(b.dataset.c === '1'); paintPanel(); }));
  $('phCors').onclick = () => { dev.connectCorrections(); paintPanel(); };
  $<HTMLInputElement>('phName').value = m.project;
  $('phInit').onclick = () => { dev.initSystem(env()); paintPanel(); };
  const startProject = () => {
    if (m.plan.method === 'RTK' && m.prep.mount !== 'backpack') return dev.no('RTK محتاج الجهاز على الظهر (backpack). اتجهز غلط في المكتب.');
    return dev.start($<HTMLInputElement>('phName').value, env());
  };
  $('phStart').onclick = () => { startProject(); paintPanel(); };
  $('phGrab').onclick = () => { dev.grabGcp(nearestGcp()); paintPanel(); };
  $('phStop').onclick = () => { dev.stop(); paintPanel(); };
  $('phLeave').onclick = () => finish();

  const NETS = [WIFI.ssid, 'Villa_Home_5G', 'TE-Data_9F21'];
  function paintPanel() {
    $('devPanel').querySelectorAll<HTMLButtonElement>('[data-pwr]').forEach((b) => {
      const k = b.dataset.pwr as 'master' | 'sensor' | 'camera';
      b.classList.toggle('on', dev[k] && !(k === 'sensor' && !dev.sensorReady) && !(k === 'master' && dev.state === 'booting'));
      b.classList.toggle('wait', dev[k] && ((k === 'sensor' && !dev.sensorReady) || (k === 'master' && dev.state === 'booting')));
    });
    $('dpHint').textContent = dev.hint;
    $('dpLog').innerHTML = dev.log.slice(0, 12).map((l) => `<li class="${l.warn ? 'warn' : ''}">${fmtTime(l.t)} · ${l.text}</li>`).join('');
    $('phWifi').textContent = dev.wifi ? 'Wi-Fi ✓' : 'Wi-Fi ✕';
    const visible = dev.sensorReady ? NETS : NETS.slice(1);
    $('phConnect').hidden = dev.wifi; $('phApp').hidden = !dev.wifi;
    $('phNets').innerHTML = visible.map((n) => `<button class="btn ${n === pickNet ? 'on' : ''}" data-n="${n}">${n}</button>`).join('');
    $('phNets').querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => (b.onclick = () => { pickNet = b.dataset.n!; paintPanel(); }));
    $('phMode').querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.m === dev.config.mode));
    $('phCam').querySelectorAll('button').forEach((b) => b.classList.toggle('on', ((b as HTMLElement).dataset.c === '1') === dev.config.camera));
    const r = dev.rtk;
    $('phStatus').innerHTML = [
      ['State', dev.state], ['Init', dev.initialized ? 'OK' : '—'], ['Mode', `${dev.config.mode} · ${dev.config.carry}`],
      ['Battery', `${dev.battery.toFixed(0)}%`], ['Storage', `${(dev.storageMB / 1024).toFixed(0)} GB`],
      ['Device', placed ? 'on ground' : 'in hand'],
      ...(dev.config.gnss ? [['RTK', `${r.fix} · sats ${r.sats} · HDOP ${r.hdop}`], ['DIFF', r.corrections ? 'YES' : 'NO']] : []),
      ...(dev.current ? [['Project', `${dev.current.name} · ${fmtTime(dev.current.seconds)} · ${(dev.current.sizeMB / 1024).toFixed(2)} GB`]] : []),
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('phProjects').innerHTML = dev.projects.map((p) => `<li><span>${p.name}</span><span>${fmtTime(p.seconds)} · ${p.gcps.length} GCP</span></li>`).join('');
    $<HTMLButtonElement>('phLeave').disabled = !dev.projects.length || dev.busy;
  }

  ctx.toast('Tab: الجهاز والموبايل. ابدأ بتشغيل MASTER');
  $('dvName').textContent = m.device.name;
  const dvState = $('dvState');

  const tmp = new THREE.Vector3(), col = new THREE.Color();
  worker.onmessage = (e) => {
    const r = e.data;
    if (r.type === 'ready') { workerReady = true; return; }
    if (r.type !== 'sweep' || !recording) return;
    const pi = pending.get(r.seq); pending.delete(r.seq); if (pi === undefined) return;
    // shortcut: the drift model scales isotropically; real corridor degeneracy is mostly along the corridor axis
    degeneracy = r.count / r.rays < 0.2 ? 3 : r.cond < 0.05 && r.walls > 50 ? 4 : r.cond < 0.15 ? 2 : r.meanRange > 25 ? 2 : 1;
    if (degeneracy === 4 && clock - lastDegWarn > 20) { lastDegWarn = clock; sfx.warn(); ctx.toast('⚠ Degeneracy: المكان حواليك شبه بعضه (ممر سادة)، والجهاز مش عارف اتحرك قد إيه على طوله. امشي أبطأ.'); }
    const start = f.cloud.count, added = f.cloud.add(r.data, r.count, pi, r.dyn);
    const pos = cgeo.attributes.position as THREE.BufferAttribute, cc = cgeo.attributes.color as THREE.BufferAttribute;
    for (let i = start; i < start + added; i++) {
      f.cloud.place(i, f.traj.est, tmp); pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
      const v = f.cloud.intensity[i]; col.setRGB(0.15 + v * 0.85, 0.15 + v * 0.85, 0.18 + v * 0.8); cc.setXYZ(i, col.r, col.g, col.b);
    }
    pos.needsUpdate = cc.needsUpdate = true; cgeo.setDrawRange(0, f.cloud.count);
    if (f.cloud.full) ctx.toast('الذاكرة المؤقتة للمحاكي اتملت: أنهي الرفع');
  };

  function finish() {
    f.procErrors = dev.errors; f.camera = dev.projects[0]?.camera ?? false;
    $('devPanel').hidden = true; controls!.unlock(); cleanup(); sfx.hum(false); ctx.go('transfer');
  }
  function cleanup() { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); canvas.onclick = null; }

  const walls = ctx.walls, probe = new THREE.Vector3();
  const blocked = (x: number, z: number, y: number) => {
    if (ctx.doors.some((d) => !d.open && y < d.h && doorDist(d, x, z) < 0.3)) return true;
    probe.set(x, y + 0.9, z); const h = walls.closestPointToPoint(probe, undefined, 0, 0.3); if (h && h.distance < 0.3) return true;
    probe.y = y + 1.5; const h2 = walls.closestPointToPoint(probe, undefined, 0, 0.3); return !!(h2 && h2.distance < 0.3);
  };

  let panelAcc = 0;
  const fwd = new THREE.Vector3();
  ctx.frame = (dt) => {
    if (night) { torch.position.copy(camera.position); camera.getWorldDirection(fwd); torch.target.position.copy(camera.position).add(fwd); }
    const moving = !!auto?.length || ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k));
    still = !moving;
    if (controls!.isLocked && moving && placed) { ctx.toast('الجهاز على الأرض: شيله الأول (F)'); keys.clear(); still = true; }
    if (controls!.isLocked && !placed) {
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const sp = (fast ? 2.2 : 1.1) * dt;
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const rt = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ox = camera.position.x, oz = camera.position.z;
      controls!.moveForward(fwd * sp); controls!.moveRight(rt * sp);
      const feet = camera.position.y - EYE, gy = groundAt(ctx, camera.position.x, camera.position.z, feet + 0.6);
      if (blocked(camera.position.x, camera.position.z, gy)) { camera.position.x = ox; camera.position.z = oz; }
      camera.position.y = groundAt(ctx, camera.position.x, camera.position.z, feet + 0.6) + EYE;
    }
    if (auto && !placed) { // test autopilot: walk the waypoints at 1 m/s
      const t = auto[0]; if (t) {
        const dx = t.x - camera.position.x, dz = t.z - camera.position.z, d = Math.hypot(dx, dz);
        if (d < 0.05) auto.shift(); else { const st = Math.min(d, 1.0 * dt); camera.position.x += dx / d * st; camera.position.z += dz / d * st; camera.rotation.set(0, Math.atan2(-dx, -dz), 0); }
        camera.position.y = groundAt(ctx, camera.position.x, camera.position.z, camera.position.y - EYE + 0.6) + EYE;
      }
    }

    movePeople(dt);
    const prevState = dev.state;
    dev.tick(dt, env());
    if (prevState === 'checking' && dev.state === 'ready') { $<HTMLButtonElement>('phLeave').disabled = false; ctx.toast('Data check successfully! اقفل الجهاز وارجع المكتب (Tab ← Project)'); }
    dvState.textContent = { off: 'OFF', booting: 'BOOT', warming: 'WARM-UP', powered: 'ON', initializing: 'INIT…', ready: 'READY', starting: 'STILL…', capturing: '● REC', grabbing: 'GRAB…', checking: 'CHECK…', copying: 'COPY…' }[dev.state];
    dvState.className = 'pill' + (recording ? ' rec' : '');
    const timed = dev.state === 'initializing' || dev.state === 'starting' || dev.state === 'grabbing';
    $('imuBox').hidden = !timed;
    if (timed) {
      const full = dev.state === 'initializing' ? TIMING.init : dev.state === 'starting' ? TIMING.standstill : TIMING.grabHold;
      $('imuTitle').textContent = { initializing: 'Init System', starting: 'ثبات قبل التسجيل (IMU)', grabbing: 'Grab GCP' }[dev.state as 'starting'];
      $('imuText').textContent = dev.state === 'grabbing' ? 'الجهاز نازل على العلامة. متتحركش' : 'الجهاز على الأرض. متتحركش';
      ($('imuBar') as HTMLElement).style.width = `${(1 - Math.max(0, dev.timer) / full) * 100}%`;
    }
    if ((panelAcc += dt) > 0.25 && !$('devPanel').hidden) { panelAcc = 0; paintPanel(); }

    if (recording) {
      clock += dt; f.duration = clock; f.batteryUsed = clock / (spec.batteryMin * 60);
      sweepAcc += dt;
      if (sweepAcc >= 1 / spec.sweepHz && workerReady && !f.cloud.full) {
        sweepAcc = 0;
        const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
        const yaw = Math.atan2(dir.x, dir.z);
        const gy = camera.position.y - EYE;
        const prev = f.traj.truth[f.traj.truth.length - 1];
        // during Grab GCP the device is lowered onto the mark
        const h = dev.state === 'grabbing' ? 0.15 : pole;
        f.traj.push({ t: clock, x: camera.position.x, y: gy + h, z: camera.position.z, yaw }, degeneracy);
        if (prev && Math.hypot(camera.position.x - prev.x, camera.position.z - prev.z) / (clock - prev.t) > 1.5) f.fastSteps++;
        const j = f.traj.truth.length - 1;
        if (clock - lastLoopT > 5) {
          const i = detectLoop(f.traj.truth, j, 2, 30);
          if (i >= 0) { f.loops.push({ i, j }); lastLoopT = clock; sfx.loop(); ctx.toast('↻ Loop closure اتلقط'); }
        }
        if (dev.config.gnss && dev.rtk.fix === 4) f.gnssFix.push(j);
        pending.set(++seq, j);
        const doors = ctx.doors.filter((d) => !d.open).map(({ axis, c, a0, a1, h }) => ({ axis, c, a0, a1, h }));
        worker!.postMessage({ type: 'sweep', seq, pose: f.traj.truth[j], spec, doors, people: people.map((p) => ({ x: p.x, z: p.z, r: 0.28, h: 1.75 })) });
      }
      $('dvTime').textContent = fmtTime(clock);
      $('dvDist').textContent = `${f.traj.distance.toFixed(0)} m`;
      $('dvPts').textContent = f.cloud.count > 1e6 ? `${(f.cloud.count / 1e6).toFixed(2)}M` : `${(f.cloud.count / 1e3).toFixed(0)}k`;
      $('dvGcp').textContent = `${f.obs.length}/${m.plan.gcps.length}`;
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const q = Math.max(0.1, 1 / degeneracy - (fast ? 0.45 : 0));
      const tr = $('dvTrack'); tr.style.width = `${q * 100}%`; tr.style.background = q < 0.5 ? '#e5484d' : '#b8f03c';
    }
    $('dvBat').textContent = `${dev.battery.toFixed(0)}%`;
    $('dvMem').textContent = dev.current ? `${(dev.current.sizeMB / 1024).toFixed(2)} GB` : '—';
    // prompt near a GCP
    const n = nearestGcp(), pr = $('fieldPrompt');
    const pend = n && n.d < 1.2 && !f.obs.some((o) => o.id === n.id) && recording && dev.config.mode === 'GCP';
    pr.className = 'placement ' + (pend && n!.d <= GRAB_RADIUS ? 'ok' : 'bad');
    pr.textContent = !pend ? '' : n!.d <= GRAB_RADIUS ? `اضغط G: Grab ${n!.id}` : `قرّب من ${n!.id} (${(n!.d * 100).toFixed(0)} سم، المطلوب ≤ 45)`;
  };

  /** Test hooks: drive the procedure without pointer lock. */
  const fast = (sec: number) => { for (let t = 0; t < sec; t += 0.1) dev.tick(0.1, env()); };
  (window as any).__field = {
    dev, setPose(x: number, z: number, yaw = 0) { camera.position.set(x, groundAt(ctx, x, z) + EYE, z); camera.rotation.set(0, yaw, 0); },
    /** Full correct procedure up to recording. */
    quickStart() { placed = true; still = true; dev.power('master'); fast(5.1); dev.power('sensor'); fast(15.1); dev.power('camera'); dev.connectWifi(WIFI.ssid, WIFI.password); dev.initSystem(env()); fast(2.2); if (dev.config.gnss) { dev.connectCorrections(); fast(8.5); } startProject(); fast(15.2); placed = false; },
    grab() { return dev.grabGcp(nearestGcp()); }, stop: () => dev.stop(), finish, place: togglePlace, panel: togglePanel,
    walk(p: { x: number; z: number }[]) { auto = [...p]; }, get walking() { return !!auto?.length; }, get state() { return dev.state; }, get loops() { return f.loops.length; }, door: toggleDoor, get degeneracy() { return degeneracy; },
  };
}

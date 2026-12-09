import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { MeshBVH, acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildSite, bakeForScan } from './scene/site';
import { SCANNERS, grid, scanTime, fileBytes, formatDuration, formatBytes, spacingAt, rangeSigma, type Camera, type ScannerModel } from './scan/spec';
import { checkStation, HEAD_HEIGHT } from './scan/station';
import type { ScanJob } from './scan/scan.worker';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
(THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SIM_RAY_CAP = 1_200_000; // shortcut: browser simulates ≤1.2M rays/station (decimated grid); full-density needs GPU ray tracing (phase 2)

// ---------- renderer & world ----------
const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600);
camera.position.set(0, 1.7, 17);
camera.lookAt(0, 3, 0);

const sky = new Sky(); sky.scale.setScalar(1000);
const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(140));
Object.assign(sky.material.uniforms, {}); sky.material.uniforms.sunPosition.value.copy(sun);
sky.material.uniforms.turbidity.value = 4; sky.material.uniforms.rayleigh.value = 1.2;
scene.add(sky);
scene.add(new THREE.HemisphereLight(0xdfeeff, 0x6b7a4a, 1.1));
const sunLight = new THREE.DirectionalLight(0xfff3dd, 2.4);
sunLight.position.copy(sun).multiplyScalar(60); sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, far: 200 });
scene.add(sunLight);

const site = buildSite();
scene.add(site);

// collision/placement BVHs on the main thread
const groundMeshes: THREE.Mesh[] = [];
const obstacleGeos: THREE.BufferGeometry[] = [];
site.traverse((o) => {
  const m = o as THREE.Mesh; if (!m.isMesh) return;
  (m.geometry as any).computeBoundsTree();
  if (m.userData.ground) groundMeshes.push(m);
  else if (m.userData.mat !== 'glass') obstacleGeos.push(m.geometry.clone().applyMatrix4(m.matrixWorld).deleteAttribute('uv').deleteAttribute('normal') as THREE.BufferGeometry);
});
const obstacleBVH = new MeshBVH(mergeGeometries(obstacleGeos.map((g) => g.index ? g.toNonIndexed() : g)));
const surfaces = site.children.filter((o) => (o as THREE.Mesh).isMesh);

// ---------- scan worker ----------
const worker = new Worker(new URL('./scan/scan.worker.ts', import.meta.url), { type: 'module' });
const baked = bakeForScan(site);
worker.postMessage({ type: 'init', ...baked }, [baked.positions.buffer, baked.index.buffer, baked.triMat.buffer]);
let workerReady = false;

// ---------- state ----------
interface Station {
  id: number; pos: THREE.Vector3; model: ScannerModel; spacing: number; camera: Camera;
  state: 'setup' | 'queued' | 'scanning' | 'done'; progress: number;
  rig: THREE.Group; cloud?: THREE.Points; count: number; intensity?: Float32Array; tag: HTMLDivElement;
}
const stations: Station[] = [];
let editing: Station | null = null;
let colorMode: 'intensity' | 'station' = 'intensity';
let cloudOnly = false;
const queue: Station[] = [];
const STATION_HUES = [0.25, 0.55, 0.08, 0.75, 0.95, 0.4, 0.15, 0.65];

// ---------- tripod rig ----------
const rigMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5 });
const limeMat = new THREE.MeshStandardMaterial({ color: 0xb8f03c, emissive: 0x6f9a10, emissiveIntensity: 0.6 });
function makeRig(ghost = false) {
  const g = new THREE.Group();
  const mat = ghost ? new THREE.MeshBasicMaterial({ color: 0xb8f03c, transparent: true, opacity: 0.55 }) : rigMat;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 1.36, 6), mat);
    leg.position.set(Math.sin(a) * 0.17, 0.66, Math.cos(a) * 0.17);
    leg.rotation.set(Math.cos(a) * -0.26, 0, Math.sin(a) * 0.26);
    g.add(leg);
  }
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.14), mat); head.position.y = HEAD_HEIGHT; g.add(head);
  const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 16).rotateZ(Math.PI / 2), ghost ? mat : limeMat);
  mirror.position.y = HEAD_HEIGHT + 0.04; g.add(mirror);
  g.userData.mirror = mirror;
  return g;
}
const ghost = makeRig(true); ghost.visible = false; scene.add(ghost);

// ---------- controls ----------
const controls = new PointerLockControls(camera, document.body);
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyV') toggleCloud();
  if (e.code === 'KeyC') { colorMode = colorMode === 'intensity' ? 'station' : 'intensity'; stations.forEach(recolor); toast(colorMode === 'intensity' ? 'اللون: Intensity' : 'اللون: لون لكل وقفة'); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
// while pointer-locked, clicks land on the lock target (body), not the canvas
canvas.addEventListener('click', () => { if (!controls.isLocked && !editing) controls.lock(); });
document.addEventListener('mousedown', (e) => { if (controls.isLocked && e.button === 0) tryPlace(); });
controls.addEventListener('lock', () => { $('placement').textContent = ''; });
controls.addEventListener('unlock', () => { ghost.visible = false; $('placement').textContent = ''; });

// ---------- placement ----------
const raycaster = new THREE.Raycaster(); raycaster.firstHitOnly = true; raycaster.far = 25;
let placeHit: { p: THREE.Vector3; ok: boolean; reason?: string } | null = null;
const REASON: Record<string, string> = { slope: 'السطح مايل أكتر من 30°', clearance: 'قريب أوي من جسم (أقل من 20 سم)', nosurface: 'مفيش أرض هنا' };
function updatePlacement() {
  if (!controls.isLocked || editing) { ghost.visible = false; return; }
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const hit = raycaster.intersectObjects(surfaces, false)[0];
  const el = $('placement');
  if (!hit || !hit.face) { ghost.visible = false; placeHit = null; el.textContent = ''; return; }
  const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  const chk = checkStation(hit.point, n, obstacleBVH);
  ghost.visible = true; ghost.position.copy(hit.point);
  ((ghost.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(chk.ok ? 0xb8f03c : 0xe5484d);
  placeHit = { p: hit.point.clone(), ok: chk.ok, reason: chk.ok ? undefined : REASON[chk.reason] };
  el.className = 'placement ' + (chk.ok ? 'ok' : 'bad');
  el.textContent = chk.ok ? `كليك: وقفة ${stations.length + 1} · ${hit.distance.toFixed(1)} م` : placeHit.reason!;
}
function tryPlace() {
  if (!placeHit) return;
  if (!placeHit.ok) return toast(placeHit.reason!);
  const model = SCANNERS[0];
  const rig = makeRig(); rig.position.copy(placeHit.p); scene.add(rig);
  const tag = document.createElement('div'); tag.className = 'tag'; document.body.appendChild(tag);
  const st: Station = { id: stations.length + 1, pos: placeHit.p.clone(), model, spacing: model.defaultSpacingMm, camera: 'off', state: 'setup', progress: 0, rig, count: 0, tag };
  stations.push(st);
  openPanel(st);
}

// ---------- scanner panel ----------
const modelSel = $<HTMLSelectElement>('model');
modelSel.innerHTML = SCANNERS.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
function openPanel(st: Station) {
  editing = st; controls.unlock();
  $('panel').hidden = false;
  $('panelStation').textContent = `وقفة ${st.id}`;
  modelSel.value = st.model.id;
  renderPanel();
}
function closePanel() { editing = null; $('panel').hidden = true; }
modelSel.onchange = () => { if (!editing) return; editing.model = SCANNERS.find((s) => s.id === modelSel.value)!; editing.spacing = editing.model.defaultSpacingMm; renderPanel(); };
$('camera').onclick = (e) => { const v = (e.target as HTMLElement).dataset.v as Camera; if (v && editing) { editing.camera = v; renderPanel(); } };
$('spacing').onclick = (e) => { const v = (e.target as HTMLElement).dataset.v; if (v && editing) { editing.spacing = +v; renderPanel(); } };
function renderPanel() {
  const st = editing!; const m = st.model;
  $('spacing').innerHTML = m.spacingPresetsMm.map((s) => `<button data-v="${s}" class="${s === st.spacing ? 'on' : ''}">${s}</button>`).join('');
  $('camera').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.camera));
  const g = grid(m, st.spacing);
  $('dRes').textContent = `${g.cols.toLocaleString('en')} × ${g.rows.toLocaleString('en')}`;
  $('dPts').textContent = `${(g.points / 1e6).toFixed(1)} M`;
  $('dRange').textContent = `${m.minRange}–${m.maxRange} m`;
  $('dAcc').textContent = `${m.rangeNoiseMm} mm + ${m.rangePpm} ppm`;
  $('dTime').textContent = formatDuration(scanTime(m, st.spacing, st.camera));
  $('dSize').textContent = formatBytes(fileBytes(g.points));
  $('coach').textContent = coachLine(st);
}
// Coach: one actionable sentence about this station
function coachLine(st: Station) {
  const facade = nearestFacadeDistance(st.pos);
  const sp = spacingAt(st.spacing, facade);
  const prev = stations.filter((s) => s !== st && s.state !== 'setup');
  const gap = prev.length ? Math.min(...prev.map((s) => s.pos.distanceTo(st.pos))) : 0;
  const parts = [`أقرب واجهة على بعد ${facade.toFixed(1)} م ← المسافة بين النقط عليها ≈ ${sp.toFixed(1)} مم، والضوضاء ≈ ${(rangeSigma(st.model, facade) * 1000).toFixed(1)} مم.`];
  if (sp > 20) parts.push('دي كثافة قليلة للتفاصيل المعمارية: قرّب أو صغّر الـ spacing.');
  if (gap > 15) parts.push(`بعيد ${gap.toFixed(0)} م عن أقرب وقفة: التداخل هيبقى ضعيف وممكن الربط يفشل.`);
  return parts.join(' ');
}
function nearestFacadeDistance(p: THREE.Vector3) {
  const hit = obstacleBVH.closestPointToPoint(new THREE.Vector3(p.x, p.y + HEAD_HEIGHT, p.z));
  return hit ? hit.distance : 0;
}
$('cancel').onclick = () => {
  const st = editing; if (!st) return;
  scene.remove(st.rig); st.tag.remove(); stations.splice(stations.indexOf(st), 1); closePanel();
};
$('scan').onclick = () => {
  const st = editing!; closePanel();
  st.state = 'queued'; queue.push(st); pump();
  controls.lock();
};

// ---------- scanning ----------
let active: Station | null = null;
function pump() {
  if (active || !workerReady || !queue.length) return;
  active = queue.shift()!; active.state = 'scanning';
  const g = grid(active.model, active.spacing);
  const k = Math.max(1, Math.ceil(Math.sqrt(g.points / SIM_RAY_CAP)));
  const job: ScanJob = { station: active.id, origin: [active.pos.x, active.pos.y + HEAD_HEIGHT, active.pos.z], model: active.model, cols: Math.round(g.cols / k), rows: Math.round(g.rows / k) };
  const cap = job.cols * job.rows;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap * 3), 3));
  geo.setDrawRange(0, 0);
  active.intensity = new Float32Array(cap);
  active.cloud = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }));
  active.cloud.frustumCulled = false;
  scene.add(active.cloud);
  worker.postMessage({ type: 'scan', job });
}
const tmpC = new THREE.Color();
function colorFor(st: Station, i: number) {
  if (colorMode === 'station') return tmpC.setHSL(STATION_HUES[(st.id - 1) % 8], 0.75, 0.35 + 0.35 * st.intensity![i]);
  const v = st.intensity![i]; return tmpC.setRGB(0.1 + v * 0.9, 0.12 + v * 0.88, 0.15 + v * 0.8);
}
function recolor(st: Station) {
  if (!st.cloud) return;
  const col = st.cloud.geometry.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < st.count; i++) { colorFor(st, i); col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b); }
  col.needsUpdate = true;
}
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'ready') { workerReady = true; pump(); return; }
  const st = stations.find((s) => s.id === m.station); if (!st || !st.cloud) return;
  if (m.type === 'chunk') {
    const d = m.data as Float32Array, geo = st.cloud.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute, col = geo.attributes.color as THREE.BufferAttribute;
    for (let j = 0; j < d.length / 4; j++) {
      const i = st.count++;
      pos.setXYZ(i, d[4 * j], d[4 * j + 1], d[4 * j + 2]);
      st.intensity![i] = d[4 * j + 3];
      colorFor(st, i); col.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
    pos.needsUpdate = col.needsUpdate = true;
    geo.setDrawRange(0, st.count);
    st.progress = m.progress;
  } else if (m.type === 'finished') {
    st.state = 'done'; st.progress = 1; active = null;
    toast(`وقفة ${st.id} خلصت · ${st.count.toLocaleString('en')} نقطة`);
    pump();
  }
};

function toggleCloud() {
  cloudOnly = !cloudOnly;
  site.visible = !cloudOnly; sky.visible = !cloudOnly;
  scene.background = cloudOnly ? new THREE.Color(0x0b0b0b) : null;
  toast(cloudOnly ? 'عرض السحابة بس' : 'عرض الموقع');
}

// ---------- HUD ----------
let toastTimer = 0;
function toast(text: string) {
  const t = $('toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (t.hidden = true), 2600);
}
function updateHud() {
  const placed = stations.filter((s) => s.state !== 'setup');
  $('hudStations').textContent = String(placed.length);
  const realPts = placed.reduce((a, s) => a + grid(s.model, s.spacing).points, 0);
  $('hudPoints').textContent = `${(realPts / 1e6).toFixed(1)} M`;
  $('hudTime').textContent = formatDuration(placed.reduce((a, s) => a + scanTime(s.model, s.spacing, s.camera), 0));
  $('hudSize').textContent = formatBytes(fileBytes(realPts));
  const v = new THREE.Vector3();
  for (const s of stations) {
    v.set(s.pos.x, s.pos.y + HEAD_HEIGHT + 0.35, s.pos.z).project(camera);
    const visible = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    s.tag.style.display = visible ? '' : 'none';
    if (!visible) continue;
    s.tag.style.left = `${(v.x + 1) / 2 * innerWidth}px`; s.tag.style.top = `${(1 - v.y) / 2 * innerHeight}px`;
    const label = { setup: 'إعداد', queued: 'في الانتظار', scanning: 'بيمسح', done: 'خلص' }[s.state];
    s.tag.innerHTML = `وقفة <b>${s.id}</b> · ${label}${s.state === 'scanning' || s.state === 'done' ? `<div class="bar"><i style="width:${(s.progress * 100).toFixed(0)}%"></i></div>` : ''}`;
    (s.rig.userData.mirror as THREE.Mesh).rotation.y += s.state === 'scanning' ? 0.3 : 0;
  }
}

// ---------- minimap ----------
const mapCam = new THREE.OrthographicCamera(-22, 22, 22, -22, 0.1, 200);
mapCam.position.set(0, 80, 2); mapCam.up.set(0, 0, -1); mapCam.lookAt(0, 0, 2);
const me = new THREE.Mesh(new THREE.ConeGeometry(0.9, 2.2, 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe5484d }));
me.position.y = 20; me.visible = false; scene.add(me);
const stationDots: THREE.Mesh[] = [];
function renderMinimap() {
  const slot = $('minimapSlot').getBoundingClientRect();
  if (!slot.width || $('hud').hidden) return;
  me.visible = true; me.position.set(camera.position.x, 20, camera.position.z);
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); me.rotation.y = Math.atan2(fwd.x, fwd.z) + Math.PI;
  while (stationDots.length < stations.length) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.8, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b0b0b }));
    d.layers.set(1); scene.add(d); stationDots.push(d);
  }
  stationDots.forEach((d, i) => { const s = stations[i]; d.visible = !!s; if (s) { d.position.set(s.pos.x, 19, s.pos.z); (d.material as THREE.MeshBasicMaterial).color.set(s.state === 'done' ? 0x14532d : 0x0b0b0b); } });
  mapCam.layers.enableAll();
  const y = innerHeight - slot.bottom;
  renderer.setScissorTest(true);
  renderer.setScissor(slot.left, y, slot.width, slot.height); renderer.setViewport(slot.left, y, slot.width, slot.height);
  const a = slot.width / slot.height; mapCam.left = -22 * a; mapCam.right = 22 * a; mapCam.updateProjectionMatrix();
  const sv = sky.visible; sky.visible = false; const bg = scene.background; scene.background = new THREE.Color(0xf5f5ef);
  renderer.render(scene, mapCam);
  sky.visible = sv; scene.background = bg; me.visible = false;
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
}

// ---------- loop ----------
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  if (controls.isLocked) {
    const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6 : 2.6) * dt;
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    controls.moveForward(f * speed); controls.moveRight(r * speed);
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -55, 55);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -55, 55);
  }
  updatePlacement();
  updateHud();
  renderer.render(scene, camera);
  renderMinimap();
});

// ---------- home ----------
$('start').onclick = () => {
  $('home').hidden = true; $('hud').hidden = false;
  $('hudProject').textContent = $<HTMLInputElement>('projectName').value || 'مشروع';
  controls.lock();
};

// test hook: lets automated checks drive the sim without pointer lock
(window as any).__fieldlab = {
  stations, camera,
  place(x: number, z: number) {
    raycaster.set(new THREE.Vector3(x, 30, z), new THREE.Vector3(0, -1, 0)); raycaster.far = 40;
    const hit = raycaster.intersectObjects(surfaces, false)[0]; raycaster.far = 25;
    if (!hit?.face) return 'nosurface';
    const chk = checkStation(hit.point, hit.face.normal.clone().transformDirection(hit.object.matrixWorld), obstacleBVH);
    placeHit = { p: hit.point.clone(), ok: chk.ok, reason: chk.ok ? undefined : REASON[(chk as any).reason] };
    if (chk.ok) tryPlace(); return chk.ok ? 'ok' : (chk as any).reason;
  },
  scan() { $('scan').click(); },
  toggleCloud,
};

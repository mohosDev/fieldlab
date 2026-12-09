import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { MeshBVH, acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildSite, bakeForScan } from './world/site';
import { DEVICES, WORLDS } from './devices/catalog';
import { newMission } from './app/mission';
import { $, type Ctx, type Screen } from './app/ctx';
import { enterPlan } from './shell/plan';
import { enterField } from './field/field';
import { enterTransfer, enterOffice, enterReport } from './office/office';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
(THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;

// ---------- renderer & world ----------
const settings = { quality: localStorage.getItem('fl.quality') ?? 'high', sens: +(localStorage.getItem('fl.sens') ?? 1) };
const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low' });
renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'high' ? 2 : 1));
renderer.shadowMap.enabled = settings.quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 600);

const sky = new Sky(); sky.scale.setScalar(1000); sky.name = 'sky';
const sun = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(55), THREE.MathUtils.degToRad(140));
sky.material.uniforms.sunPosition.value.copy(sun);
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
const wallGeos: THREE.BufferGeometry[] = [];
site.traverse((o) => {
  const m = o as THREE.Mesh; if (!m.isMesh) return;
  (m.geometry as any).computeBoundsTree();
  if (!m.userData.ground && !m.userData.target) {
    let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    if (g.index) g = g.toNonIndexed();
    wallGeos.push(g);
  }
});

const ctx: Ctx = {
  renderer, scene, camera, site,
  surfaces: site.children.filter((o) => (o as THREE.Mesh).isMesh),
  walls: new MeshBVH(mergeGeometries(wallGeos)),
  baked: bakeForScan(site),
  mission: null, frame: null, settings,
  go, toast,
};

// ---------- router ----------
const STAGES: [Screen, string][] = [['prep', 'التجهيز'], ['plan', 'التخطيط'], ['field', 'الرفع'], ['transfer', 'النقل'], ['office', 'المعالجة'], ['report', 'التقييم']];
const SHELL: Screen[] = ['launcher', 'devices', 'worlds', 'briefing', 'settings', 'about'];
let current: Screen = 'launcher';
function go(s: Screen) {
  document.querySelectorAll<HTMLElement>('.screen').forEach((el) => (el.hidden = el.id !== `s-${s}`));
  current = s; ctx.frame = null;
  const idx = STAGES.findIndex(([k]) => k === s);
  const bar = $('stages'); bar.hidden = idx < 0;
  bar.innerHTML = STAGES.map(([, label], i) => `<span class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${i + 1}. ${label}</span>`).join('');
  if (SHELL.includes(s) || s === 'prep') attract();
  ({ devices: renderDevices, worlds: renderWorlds, briefing: renderBriefing, prep: renderPrep, plan: () => enterPlan(ctx), field: () => enterField(ctx), transfer: () => enterTransfer(ctx), office: () => enterOffice(ctx), report: () => enterReport(ctx) } as Partial<Record<Screen, () => void>>)[s]?.();
}
document.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
  if (t) go(t.dataset.go as Screen);
});

let toastTimer = 0;
function toast(text: string) {
  let t = document.getElementById('globalToast');
  if (!t) { t = document.createElement('div'); t.id = 'globalToast'; t.className = 'toast'; Object.assign(t.style, { zIndex: '20', position: 'fixed' }); document.body.appendChild(t); }
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (t!.hidden = true), 2800);
}

// attract mode: slow orbit behind the menus
function attract() {
  site.visible = true; sky.visible = true; scene.background = null;
  ctx.frame = () => {
    const a = (performance.now() / 1000) * 0.05 + 0.6;
    camera.position.set(Math.sin(a) * 34, 13, Math.cos(a) * 34); camera.lookAt(0, 3, 0);
  };
}

// ---------- shell screens ----------
let pickDevice = DEVICES[0], pickWorld = '', pickScenario = '';
function renderDevices() {
  $('deviceGrid').innerHTML = DEVICES.map((d) => `
    <button class="card pick ${d.id === pickDevice.id ? 'on' : ''}" data-dev="${d.id}" ${d.available ? '' : 'disabled'}>
      <span class="fam">${d.family}${d.available ? '' : ' · قريبًا'}</span><strong>${d.name}</strong><p>${d.blurb}</p></button>`).join('');
  $('deviceGrid').querySelectorAll<HTMLButtonElement>('[data-dev]').forEach((b) => (b.onclick = () => { pickDevice = DEVICES.find((d) => d.id === b.dataset.dev)!; go('worlds'); }));
}
function renderWorlds() {
  $('worldGrid').innerHTML = pickDevice.maps.map((id) => {
    const w = WORLDS[id];
    return `<div class="card pick ${pickWorld === id ? 'on' : ''}"><span class="fam">MAP</span><strong>${w.name}</strong><p>${w.blurb}</p>
      <div class="chips">${w.scenarios.map((s) => `<button class="chip ${pickWorld === id && pickScenario === s.id ? 'on' : ''}" data-w="${id}" data-s="${s.id}" ${s.available ? '' : 'disabled'}>${s.name}</button>`).join('')}</div></div>`;
  }).join('') + `<div class="card pick" style="opacity:.5"><span class="fam">MAP · قريبًا</span><strong>مبنى إداري متعدد الأدوار</strong><p>سلالم، وممرات طويلة فقيرة في الملامح، وربط الأدوار.</p></div>
    <div class="card pick" style="opacity:.5"><span class="fam">MAP · قريبًا</span><strong>نفق</strong><p>أصعب بيئة للـ SLAM: تكرار، ومفيش GNSS.</p></div>`;
  $('worldGrid').querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) => (b.onclick = () => { pickWorld = b.dataset.w!; pickScenario = b.dataset.s!; renderWorlds(); }));
  $<HTMLButtonElement>('toBriefing').disabled = !pickScenario;
}
$('toBriefing').onclick = () => {
  ctx.mission = newMission($<HTMLInputElement>('projectName').value || 'مشروع', pickDevice, WORLDS[pickWorld], pickScenario);
  go('briefing');
};
function renderBriefing() {
  const m = ctx.mission!;
  $('briefTitle').textContent = `Briefing · ${m.project}`;
  $('stageList').innerHTML = ['التجهيز: بطارية، وذاكرة، وتركيب', 'التخطيط: المسار ونقاط التحكم', 'الرفع: تهيئة IMU، والمشي، وتسجيل النقاط', 'نقل الداتا', 'المعالجة: optimization وربط', 'التصدير والتقييم'].map((s) => `<li>${s}</li>`).join('');
}
function renderPrep() {
  const p = ctx.mission!.prep;
  const mark = (id: string, ok: boolean, text: string) => { $(id).classList.toggle('ok', ok); $(id).querySelector('.result')!.textContent = text; };
  const refresh = () => { $<HTMLButtonElement>('toPlan').disabled = !(p.battery && p.storage && p.mount && p.assembled); };
  $('ckBattery').querySelector('button')!.onclick = () => { p.battery = true; mark('ckBattery', true, '✓ 100% · حوالي 90 دقيقة'); refresh(); };
  $('ckStorage').querySelector('button')!.onclick = () => { p.storage = true; mark('ckStorage', true, '✓ 231 GB فاضية · حوالي 21 ساعة رفع'); refresh(); };
  $('ckMount').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    p.mount = b.dataset.v as 'handheld' | 'backpack';
    $('ckMount').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    mark('ckMount', true, p.mount === 'handheld' ? '✓ باليد · الجهاز على ارتفاع 1.25 م' : '✓ على الظهر · الجهاز على ارتفاع 1.9 م'); refresh();
  }));
  $('ckAssemble').querySelector('button')!.onclick = () => { p.assembled = true; mark('ckAssemble', true, '✓ الرأس مقفول والكابل متوصل'); refresh(); };
  refresh();
}
$('toPlan').onclick = () => go('plan');
$<HTMLSelectElement>('setQuality').value = settings.quality;
$<HTMLInputElement>('setSens').value = String(settings.sens);
$('setQuality').onchange = (e) => { settings.quality = (e.target as HTMLSelectElement).value; localStorage.setItem('fl.quality', settings.quality); toast('هيتطبق بعد إعادة التحميل'); };
$('setSens').oninput = (e) => { settings.sens = +(e.target as HTMLInputElement).value; localStorage.setItem('fl.sens', String(settings.sens)); };
$('retry').onclick = () => { ctx.mission = null; pickScenario = ''; go('devices'); };

// ---------- loop ----------
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  ctx.frame?.(dt);
  if (current !== 'plan') renderer.render(scene, camera);
});
go('launcher');

(window as any).__fieldlab = ctx; // test hook

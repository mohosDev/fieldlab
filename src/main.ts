import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { MeshBVH, acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildSite, bakeForScan, type Door } from './world/site';
import { DEVICES, WORLDS_BY_DEVICE, ENV_LABEL, type Env } from './devices/catalog';
import { installEntry } from './shell/entry';
import { saveProject, savedProjects, restoreProject, archiveProject } from './app/projects';
import { TECH, ACADEMY, NAME_HINT, nameSuggestions, type Slide } from './shell/lessons';
import { sfx } from './ui/audio';
import { newMission } from './app/mission';
import { $, ls, type Ctx, type Screen } from './app/ctx';
import { enterPlan, resetTop } from './shell/plan';
import { enterField, resetWorker } from './field/field';
import { enterProcessing } from './office/processing-ui';
import { enterOffice, enterReport } from './office/office';
import { enterScreen, turnLesson } from './ui/motion';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
(THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;

// ---------- renderer & world ----------
const settings = { quality: ls.getItem('fl.quality') ?? 'high', sens: +(ls.getItem('fl.sens') ?? 1) };
const canvas = $<HTMLCanvasElement>('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low' });
renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 'high' ? 1.5 : 1));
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
const hemi = new THREE.HemisphereLight(0xdfeeff, 0x6b7a4a, 1.1); hemi.name = 'hemi'; scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff3dd, 2.4); sunLight.name = 'sun';
sunLight.position.copy(sun).multiplyScalar(60); sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
Object.assign(sunLight.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, far: 200 });
scene.add(sunLight);

/** Build a world and everything derived from it: walkable surfaces, wall BVH for collisions, baked scan geometry. */
function loadWorld(id: string) {
  const site = buildSite(id);
  const wallGeos: THREE.BufferGeometry[] = [];
  site.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    (m.geometry as any).computeBoundsTree();
    if (!m.userData.ground && !m.userData.target && !m.userData.dynamic) {
      let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
      if (g.index) g = g.toNonIndexed();
      wallGeos.push(g);
    }
  });
  const surfaces: THREE.Object3D[] = [];
  site.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.ground) surfaces.push(o); });
  return { site, surfaces, walls: new MeshBVH(mergeGeometries(wallGeos)), baked: bakeForScan(site), doors: site.userData.doors as Door[] };
}
let worldId = 'villa';
const w0 = loadWorld(worldId);
scene.add(w0.site);

const ctx: Ctx = {
  renderer, scene, camera, ...w0,
  mission: null, frame: null, settings,
  go, toast,
};

// ---------- router ----------
const STAGES: [Screen, string][] = [['prep', 'التجهيز'], ['plan', 'التخطيط'], ['field', 'الرفع'], ['transfer', 'النقل'], ['office', 'المعالجة'], ['report', 'التقييم']];
const MENU: Screen[] = ['launcher', 'newproject', 'devices', 'tech', 'lesson', 'academy', 'worlds', 'briefing', 'prep', 'settings', 'about', 'report'];
let current: Screen = 'launcher';
function go(s: Screen) {
  document.querySelectorAll<HTMLElement>('.screen').forEach((el) => (el.hidden = el.id !== `s-${s}`));
  current = s; ctx.frame = null;
  // A fixed sun can reuse the villa's shadow map between changes to its casters.
  // People and the RTK team's animated model still need continuous updates.
  sunLight.shadow.autoUpdate = s !== 'field' || ctx.mission?.scenario === 'crowd' || ctx.mission?.plan.method === 'RTK';
  sunLight.shadow.needsUpdate = true;
  document.querySelectorAll<HTMLDialogElement>('#suggestDialog[open]').forEach((d) => d.close()); // a screen change never leaves the plan popup over another screen
  const idx = STAGES.findIndex(([k]) => k === (s === 'transfer' ? 'office' : s));
  const bar = $('stages'); bar.hidden = idx < 0;
  bar.innerHTML = STAGES.map(([, label], i) => `<span class="${i < idx ? 'done' : i === idx ? 'now' : ''}">${i + 1}. ${label}</span>`).join('');
  $('backdrop').hidden = !MENU.includes(s); // static artwork behind menus; the 3D world only shows in the field/office
  sfx.open();
  const shown = document.getElementById(`s-${s}`);
  ({ newproject: renderNewProject, devices: renderDevices, tech: renderTech, academy: renderAcademy, worlds: renderWorlds, briefing: renderBriefing, prep: renderPrep, plan: () => enterPlan(ctx), field: () => enterField(ctx), transfer: () => enterProcessing(ctx), office: () => enterOffice(ctx), report: () => enterReport(ctx) } as Partial<Record<Screen, () => void>>)[s]?.();
  if (shown) enterScreen(shown);
}
document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  if (el.closest('button, .chip')) sfx.click();
  const t = el.closest<HTMLElement>('[data-go]');
  if (t) go(t.dataset.go as Screen);
});
document.addEventListener('mouseover', (e) => { const b = (e.target as HTMLElement).closest('.btn:not(:disabled), .pick:not(:disabled)'); if (b && b !== lastHover) sfx.hover(); lastHover = b; });
let lastHover: Element | null = null;

let toastTimer = 0;
function toast(text: string) {
  let t = document.getElementById('globalToast');
  if (!t) { t = document.createElement('div'); t.id = 'globalToast'; t.className = 'toast'; Object.assign(t.style, { zIndex: '20', position: 'fixed' }); document.body.appendChild(t); }
  t.textContent = text; t.hidden = false; t.getAnimations().forEach((a) => { a.currentTime = 0; a.play(); });
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => (t!.hidden = true), 2800);
}

const soundSwitch = $<HTMLInputElement>('setSound');
const paintSound = () => (soundSwitch.checked = !sfx.settings.muted);
soundSwitch.onchange = () => { sfx.set({ muted: !soundSwitch.checked }); paintSound(); };
paintSound();

// ---------- shell screens ----------
let pickDevice = DEVICES[0], pickWorld = '', pickScenario = '', pickEnv: Env | 'all' = 'all', projectName = '';
function renderNewProject() {
  $('nameHint').textContent = NAME_HINT;
  const inp = $<HTMLInputElement>('projectName');
  inp.value = projectName;
  $('nameChips').innerHTML = nameSuggestions().map((n) => `<button class="chip" data-n="${n}">${n}</button>`).join('');
  $('nameChips').querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => (b.onclick = () => { inp.value = b.dataset.n!; inp.focus(); }));
  setTimeout(() => inp.focus(), 50);
}
$('toCategories').onclick = () => { projectName = $<HTMLInputElement>('projectName').value.trim(); if (!projectName) { toast('اكتب اسم المشروع'); return; } ls.setItem('fl.draft', JSON.stringify({ name: projectName, device: pickDevice.id })); go('tech'); };
let selectedCategory = 'scanner';
const categories = [
  { id: 'scanner', label: 'سكانر', devices: ['slam', 'tls', 'mms'] },
  { id: 'drone', label: 'درون', devices: ['drone', 'confined'] },
  { id: 'traditional', label: 'أجهزة مساحية', devices: ['ts', 'gnss'] },
  { id: 'subsurface', label: 'رادار أرضي', devices: ['gpr'] },
];
function renderDevices() {
  $('categoryTabs').innerHTML = categories.map(category => `<button data-category="${category.id}" class="${category.id === selectedCategory ? 'on' : ''}">${category.label}</button>`).join('');
  $('categoryTabs').querySelectorAll<HTMLButtonElement>('button').forEach(button => button.onclick = () => { selectedCategory = button.dataset.category!; renderDevices(); });
  const category = categories.find(item => item.id === selectedCategory)!;
  $('deviceGrid').innerHTML = DEVICES.filter(device => category.devices.includes(device.id)).map(device => `
    <button class="card pick ${device.id === pickDevice.id ? 'on' : ''}" data-dev="${device.id}" ${device.id !== 'slam' ? 'disabled' : ''}>
      <div class="art"><img src="${device.img}" alt="${device.name}"></div>
      <span class="fam">${device.family}${device.id === 'slam' ? '' : ' · قريبًا'}</span><strong>${device.name}</strong><p>${device.blurb}</p>
    </button>`).join('');
  $('deviceGrid').querySelectorAll<HTMLButtonElement>('[data-dev]').forEach(button => button.onclick = () => {
    pickDevice = DEVICES.find(device => device.id === button.dataset.dev)!;
    pickWorld = pickScenario = ''; pickEnv = 'all'; go('newproject');
  });
}
function renderTech() {
  $<HTMLImageElement>('techImg').src = pickDevice.img;
  $('techFam').textContent = pickDevice.family; $('techTitle').textContent = pickDevice.name;
}
$('techLearn').onclick = () => playLesson(TECH[pickDevice.id] ?? [], `اتعلم ${pickDevice.name}`, 'worlds');
$('techSkip').onclick = () => go('worlds');

// lesson player shared by the tech primer and the academy
let lesson: { slides: Slide[]; i: number; kicker: string; exit: Screen; onDone?: () => void } | null = null;
function playLesson(slides: Slide[], kicker: string, exit: Screen, onDone?: () => void) { lesson = { slides, i: 0, kicker, exit, onDone }; go('lesson'); paintLesson(); }
function paintLesson() {
  const l = lesson!, sl = l.slides[l.i];
  $('lsKicker').textContent = `${l.kicker} · ${l.i + 1}/${l.slides.length}`;
  $('lsTitle').textContent = sl.title; $('lsBody').innerHTML = sl.body;
  const img = $<HTMLImageElement>('lsImg'); img.src = sl.img ?? ''; img.parentElement!.style.display = sl.img ? '' : 'none';
  $('s-lesson').querySelector('.lesson')!.classList.toggle('noimg', !sl.img);
  $('lsDots').innerHTML = l.slides.map((_, k) => `<i class="${k <= l.i ? 'on' : ''}"></i>`).join('');
  $<HTMLButtonElement>('lsPrev').disabled = l.i === 0;
  $('lsNext').textContent = l.i === l.slides.length - 1 ? 'خلصت ✓' : 'التالي';
}
$('lsPrev').onclick = () => { if (lesson && lesson.i > 0) { lesson.i--; turnLesson($('s-lesson').querySelector('.lesson')!, false); paintLesson(); } };
$('lsNext').onclick = () => {
  if (!lesson) return;
  if (lesson.i < lesson.slides.length - 1) { lesson.i++; turnLesson($('s-lesson').querySelector('.lesson')!, true); paintLesson(); return; }
  sfx.success(); lesson.onDone?.(); go(lesson.exit);
};
$('lsExit').onclick = () => lesson && go(lesson.exit);
const doneMods = new Set<string>(JSON.parse(ls.getItem('fl.academy') || '[]'));
function renderAcademy() {
  $('academyGrid').innerHTML = ACADEMY.map((m, i) => {
    const img = m.slides.find((s) => s.img)?.img;
    return `<button class="card pick mod ${doneMods.has(m.id) ? 'done' : ''}" data-m="${m.id}">
      ${img ? `<div class="art"><img src="${img}" alt="" style="max-height:none;width:100%;height:100%;object-fit:cover"></div>` : ''}
      <span class="fam">الدرس ${i + 1} · ${m.minutes} دقايق · ${m.slides.length} شرايح${doneMods.has(m.id) ? ' · ✓ خلص' : ''}</span><strong>${m.title}</strong></button>`;
  }).join('');
  $('academyGrid').querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => (b.onclick = () => {
    const m = ACADEMY.find((x) => x.id === b.dataset.m)!;
    playLesson(m.slides, m.title, 'academy', () => { doneMods.add(m.id); ls.setItem('fl.academy', JSON.stringify([...doneMods])); });
  }));
}
function renderWorlds() {
  const all = WORLDS_BY_DEVICE[pickDevice.id] ?? [];
  const envs = pickDevice.envs;
  $('envTabs').innerHTML = (envs.length > 1 ? [['all', 'الكل'], ...envs.map((e) => [e, ENV_LABEL[e]])] : []).map(([k, l]) => `<button data-e="${k}" class="${pickEnv === k ? 'on' : ''}">${l}</button>`).join('');
  $('envTabs').querySelectorAll<HTMLButtonElement>('[data-e]').forEach((b) => (b.onclick = () => { pickEnv = b.dataset.e as Env | 'all'; renderWorlds(); }));
  const list = all.filter((w) => (!pickDevice.slam || w.id === 'villa') && (pickEnv === 'all' || w.env.includes(pickEnv as Env)));
  $('worldGrid').innerHTML = list.map((w) => `<div class="card pick ${pickWorld === w.id ? 'on' : ''}" style="${w.available ? '' : 'opacity:.5'}">
      ${w.img ? `<div class="art"><img src="${w.img}" alt="" style="max-height:none;width:100%;height:100%;object-fit:cover"></div>` : ''}
      <span class="fam">${w.env.map((e) => ENV_LABEL[e]).join(' + ')}${w.available ? '' : ' · قريبًا'}</span><strong>${w.name}</strong><p>${w.blurb}</p>
      <div class="chips">${w.scenarios.map((s) => `<button class="chip ${pickWorld === w.id && pickScenario === s.id ? 'on' : ''}" data-w="${w.id}" data-s="${s.id}" ${w.available && s.available ? '' : 'disabled'}>${s.name}</button>`).join('')}</div></div>`).join('');
  $('worldGrid').querySelectorAll<HTMLButtonElement>('[data-s]').forEach((b) => (b.onclick = () => { pickWorld = b.dataset.w!; pickScenario = b.dataset.s!; renderWorlds(); }));
  $<HTMLButtonElement>('toBriefing').disabled = !pickScenario;
}
$('toBriefing').onclick = () => {
  if (pickWorld !== worldId) {
    // swap the 3D world: rebuild collisions + scan geometry, drop cached top view and scan worker
    ctx.scene.remove(ctx.site); ctx.site.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    Object.assign(ctx, loadWorld(pickWorld)); ctx.scene.add(ctx.site); worldId = pickWorld; resetTop(); resetWorker();
  }
  ctx.mission = newMission(projectName || nameSuggestions()[0], pickDevice, WORLDS_BY_DEVICE[pickDevice.id].find((w) => w.id === pickWorld)!, pickScenario);
  void saveProject(ctx.mission).catch(() => toast('تعذّر حفظ المشروع على هذا المتصفح'));
  go('briefing');
};
$('briefStart').onclick = () => go(ctx.mission!.device.slam ? 'prep' : 'field');
function renderBriefing() {
  const m = ctx.mission!;
  $('briefTitle').textContent = `Briefing · ${m.project}`;
  $('briefGoals').innerHTML = m.world.goals.map((g) => `<li>${g}</li>`).join('');
  $('briefTips').innerHTML = [...m.world.tips, ...(m.scenario === 'night' ? ['بالليل: الليزر شغال عادي، لكن الكاميرا مش هتشوف حاجة. اقفلها عشان متصرفش مساحة على الفاضي. معاك كشاف على راسك.'] : []), ...(m.scenario === 'crowd' ? ['فيه ناس ماشيين في الحديقة: هيسيبوا أشباح (ghosting) في السحابة، فلازم تنظفها في المعالجة.'] : [])].map((g) => `<li>${g}</li>`).join('');
  const preview = !m.device.slam;
  $('briefStart').textContent = preview ? 'معاينة الخريطة (مشي بس)' : 'ابدأ: التجهيز';
  if (preview) { $('stageList').innerHTML = '<li>محاكاة الجهاز ده لسه بتتبني. دلوقتي تقدر تمشي في الخريطة وتشوفها.</li>'; return; }
  $('stageList').innerHTML = ['التجهيز: البطارية والذاكرة والقبضة', 'التخطيط: المسار ونقاط التحكم', 'الرفع: تهيئة IMU، والمشي، وتسجيل النقاط', 'نقل الداتا', 'المعالجة: optimization وربط', 'التصدير والتقييم'].map((s) => `<li>${s}</li>`).join('');
}
function renderPrep() {
  const p = ctx.mission!.prep;
  p.assembled = true;
  for (const [id, complete, message] of [
    ['ckBattery', p.battery, '✓ 100% · حوالي 90 دقيقة'],
    ['ckStorage', p.storage, '✓ 231 GB فاضية · حوالي 21 ساعة رفع'],
    ['ckMount', !!p.mount, '✓ باليد · الجهاز على ارتفاع 1.25 م'],
  ] as const) {
    $(id).classList.toggle('ok', complete);
    const result = $(id).querySelector<HTMLElement>('.result')!;
    result.setAttribute('role', 'status'); result.textContent = complete ? message : '';
  }
  const mark = (id: string, ok: boolean, text: string) => { sfx.beep(); $(id).classList.toggle('ok', ok); $(id).querySelector('.result')!.textContent = text; };
  const refresh = () => { $<HTMLButtonElement>('toPlan').disabled = !(p.battery && p.storage && p.mount && p.assembled); };
  $('ckBattery').querySelector('button')!.onclick = () => { p.battery = true; mark('ckBattery', true, '✓ 100% · حوالي 90 دقيقة'); refresh(); };
  $('ckStorage').querySelector('button')!.onclick = () => { p.storage = true; mark('ckStorage', true, '✓ 231 GB فاضية · حوالي 21 ساعة رفع'); refresh(); };
  $('ckMount').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    p.mount = b.dataset.v as 'handheld' | 'backpack';
    $('ckMount').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    mark('ckMount', true, p.mount === 'handheld' ? '✓ باليد · الجهاز على ارتفاع 1.25 م' : '✓ على الظهر · الجهاز على ارتفاع 1.9 م'); refresh();
  }));
  p.assembled = true;
  refresh();
}
$('toPlan').onclick = () => go('plan');
$<HTMLSelectElement>('setQuality').value = settings.quality;
$<HTMLInputElement>('setSens').value = String(settings.sens);
$<HTMLInputElement>('setVol').value = String(sfx.settings.volume);
$('setVol').oninput = (e) => { sfx.set({ volume: +(e.target as HTMLInputElement).value, muted: false }); paintSound(); };
$('setVol').onchange = () => sfx.success();
$('setQuality').onchange = (e) => { settings.quality = (e.target as HTMLSelectElement).value; ls.setItem('fl.quality', settings.quality); toast('هيتطبق بعد إعادة التحميل'); };
$('setSens').oninput = (e) => { settings.sens = +(e.target as HTMLInputElement).value; ls.setItem('fl.sens', String(settings.sens)); };
$('retry').onclick = () => { ctx.mission = null; pickScenario = ''; go('newproject'); };

// ---------- loop ----------
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
window.addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
const performanceReadout = document.createElement('output');
performanceReadout.id = 'developmentPerformance';
performanceReadout.style.cssText = 'position:fixed;bottom:45px;left:12px;z-index:20;background:#111c;color:#dcf5bd;padding:4px 8px;font:11px monospace;pointer-events:none';
// FPS readout stays off-screen; call __fps() in the console to show it while profiling.
(window as any).__fps = () => document.body.append(performanceReadout);
let performanceTime = 0, performanceFrames = 0;

renderer.setAnimationLoop(() => {
  const elapsed = clock.getDelta();
  const dt = Math.min(elapsed, 0.05);
  performanceTime += elapsed; performanceFrames++;
  if (performanceTime > 1) {
    performanceReadout.textContent = `${Math.round(performanceFrames / performanceTime)} FPS · ${renderer.info.render.triangles.toLocaleString()} triangles`;
    performanceFrames = 0; performanceTime = 0;
  }
  ctx.frame?.(dt);
  if ((current === 'field' || current === 'office') && !$<HTMLDialogElement>('cloudViewer').open) renderer.render(scene, camera);
});
go('launcher');
installEntry();
let showProjectTrash = false, projectsRequest = 0;
async function renderProjects() {
  const request = ++projectsRequest, archived = showProjectTrash;
  const dialog = $<HTMLDialogElement>('projectDialog');
  if (!dialog.open) dialog.showModal();
  $('projectTrash').textContent = showProjectTrash ? 'المشاريع الحالية' : 'سلة المشاريع';
  try {
    const projects = await savedProjects(archived);
    if (request !== projectsRequest) return;
    $('projectList').replaceChildren();
    for (const saved of projects) {
      const button = document.createElement('button');
      button.className = 'btn'; button.textContent = saved.name;
      button.onclick = () => {
        ctx.mission = restoreProject(saved); pickDevice = ctx.mission.device;
        pickWorld = ctx.mission.world.id; pickScenario = ctx.mission.scenario; projectName = ctx.mission.project;
        if (pickWorld !== worldId) {
          ctx.scene.remove(ctx.site); Object.assign(ctx, loadWorld(pickWorld));
          ctx.scene.add(ctx.site); worldId = pickWorld; resetTop(); resetWorker();
        }
        dialog.close(); go(ctx.mission.field.cloud.count ? 'transfer' : 'briefing');
      };
      const row = document.createElement('div'); row.className = 'saved-project-row';
      const action = document.createElement('button'); action.className = 'btn project-delete';
      action.textContent = archived ? 'استعادة' : 'حذف';
      action.setAttribute('aria-label', `${archived ? 'Restore' : 'Delete'} ${saved.name}`);
      action.onclick = async () => {
        action.disabled = true;
        try { await archiveProject(saved.id, !archived); await renderProjects(); }
        catch { $('projectStatus').textContent = 'تعذّر حفظ التغيير. حاول مرة أخرى.'; action.disabled = false; }
      };
      row.append(button, action); if (archived) button.disabled = true;
      $('projectList').append(row);
    }
    if (!projects.length) $('projectList').textContent = 'لا توجد مشاريع محفوظة';
  } catch { $('projectList').textContent = 'تعذّر فتح المشاريع المحفوظة'; }
}
$('openProjects').onclick = () => { showProjectTrash = false; void renderProjects(); };
$('projectTrash').onclick = () => { showProjectTrash = !showProjectTrash; void renderProjects(); };
$('closeProjects').onclick = () => $<HTMLDialogElement>('projectDialog').close();

(window as any).__fieldlab = ctx; // test hook
if (import.meta.env.DEV) import('./dev/drive');

// Field stage: walk the site with the SLAM device. IMU init → recording → GCP observations → stop.
import * as THREE from 'three';
import { PointerLockControls } from 'three/examples/jsm/controls/PointerLockControls.js';
import { $, fmtTime, ls, type Ctx } from '../app/ctx';
import { detectLoop, supportsRegistration } from '../core/slam/trajectory';
import { groundAt } from '../shell/plan';
import type { Gcp } from '../app/mission';
import { sfx } from '../ui/audio';
import { BASE_RADIO } from '../devices/training-base';
import { scanColors, scanTextureSamples } from '../world/site';
import { DEVICES } from '../devices/catalog';
import { SlamDevice, TIMING, WIFI, GRAB_RADIUS, USBS, type Env } from '../devices/slam-device';

function setText(id: string, value: string) { const element = $(id); if (element.textContent !== value) element.textContent = value; }

import { openCloudViewer } from '../office/cloud-viewer';
import { firstPersonRig } from './first-person-rig';
import { saveProject } from '../app/projects';

import { applyPlacementView, viewAngles } from './placement-view';
import { routeGuide } from './route-guide';
import { baseStation } from './base-station';
import { PlacementMotion } from './placement-motion';

const EYE = 1.7;

let worker: Worker | null = null;
let workerReady = false;
let controls: PointerLockControls | null = null;
/** Called when the world changes: the worker holds the old world's geometry. */
export function resetWorker() { worker?.terminate(); worker = null; workerReady = false; }

export function enterField(ctx: Ctx) {
  const m = ctx.mission!, spec = m.device.slam ?? DEVICES[0].slam!, f = m.field; // map preview (dev): devices without a simulation yet walk with the SLAM rig
  // a new run starts clean: no office cloud from the last mission, HUD zeroed
  ctx.scene.getObjectByName('officeDress')?.removeFromParent();
  setText('dvTime', '0:00'); setText('dvDist', '0 m'); setText('dvPts', '0'); setText('dvGcp', `0/${m.plan.gcps.length}`);
  const pole = spec.poleHeight;
  const denseSpec = { ...spec, azSamples: spec.azSamples * 2 };
  const { scene, camera, site } = ctx;
  // night: no sky, moonlight only, a head torch on the operator; the LiDAR doesn't care, the camera does
  const night = m.scenario === 'night', sky = () => !night;
  (scene.getObjectByName('hemi') as THREE.HemisphereLight).intensity = night ? 0.06 : 1.1;
  const sun = scene.getObjectByName('sun') as THREE.DirectionalLight;
  sun.intensity = night ? 0.08 : 2.4;
  const torch = new THREE.SpotLight(0xfff2d8, night ? 40 : 0, 25, 0.5, 0.5, 1.5);
  site.visible = true; ctx.scene.getObjectByName('sky')!.visible = sky(); scene.background = night ? new THREE.Color(0x05070d) : null;

  // ----- worker -----
  if (!worker) {
    worker = new Worker(new URL('./lidar.worker.ts', import.meta.url), { type: 'module' });
    const b = ctx.baked;
    worker.postMessage({ type: 'init', ...b, colors: scanColors });
  }

  // ----- world dressing: planned route + GCP marks -----
  const dress = new THREE.Group(); dress.name = 'fieldDress'; scene.getObjectByName('fieldDress')?.removeFromParent(); scene.add(dress);
  dress.add(torch, torch.target);
  if (m.plan.method === 'RTK' && m.plan.base) dress.add(baseStation(m.plan.base, (x, z) => groundAt(ctx, x, z)));
  const route = routeGuide(m.plan.route.map(point => new THREE.Vector3(point.x, 0, point.z)), (x, z) => groundAt(ctx, x, z));
  dress.add(route.group);
  const label = (text: string) => {
    const c = document.createElement('canvas'); c.width = 128; c.height = 48; const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 48); g.strokeStyle = '#0b0b0b'; g.lineWidth = 6; g.strokeRect(0, 0, 128, 48);
    g.fillStyle = '#0b0b0b'; g.font = '600 28px IBM Plex Mono, monospace'; g.textAlign = 'center'; g.fillText(text, 64, 34);
    const texture = new THREE.CanvasTexture(c); texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    return new THREE.Mesh(new THREE.PlaneGeometry(.64, .24).rotateX(-Math.PI / 2), material);
  };
  const markTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#000'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32); return new THREE.CanvasTexture(c); })();
  for (const p of m.plan.gcps) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.25, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: markTex }));
    disc.position.set(p.x, p.y + 0.02, p.z); dress.add(disc);
    const l = label(p.id); l.position.set(p.x, p.y + .025, p.z + .44); dress.add(l);
  }

  // Keep a bounded recent preview at every quality; all returns still go into SweepCloud.
  const stride = ctx.settings.quality === 'high' ? 1 : ctx.settings.quality === 'low' ? 4 : 2;
  const cap = 65_536 / stride;
  let displayCount = 0, displayOffset = 0;
  const cgeo = new THREE.BufferGeometry();
  cgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
  cgeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
  cgeo.setDrawRange(0, 0);
  const cloud = new THREE.Points(cgeo, new THREE.PointsMaterial({ size: 1, sizeAttenuation: false, vertexColors: true }));
  cloud.frustumCulled = false; dress.add(cloud);
  let showPoints = ls.getItem('fl.fieldPoints') !== 'off';
  let showGuidance = ls.getItem('fl.fieldGuide') !== 'off';
  function updateDisplayOptions() {
    cloud.visible = showPoints;
    for (const id of ['operationGuide', 'fieldHint', 'fieldPrompt']) $(id).classList.toggle('is-dismissed', !showGuidance);
    $('togglePoints').setAttribute('aria-pressed', String(showPoints));
    $('toggleGuidance').setAttribute('aria-pressed', String(showGuidance));
    setText('togglePoints', showPoints ? 'إخفاء النقاط' : 'إظهار النقاط');
    setText('toggleGuidance', showGuidance ? 'إخفاء الإرشادات' : 'إظهار الإرشادات');
  }
  $('togglePoints').onclick = () => { showPoints = !showPoints; ls.setItem('fl.fieldPoints', showPoints ? 'on' : 'off'); updateDisplayOptions(); };
  $('toggleGuidance').onclick = () => { showGuidance = !showGuidance; ls.setItem('fl.fieldGuide', showGuidance ? 'on' : 'off'); updateDisplayOptions(); };
  updateDisplayOptions();

  // ----- player -----
  const GATE = m.world.gate, V = m.world.view;
  camera.rotation.order = 'YXZ';
  camera.position.set(GATE.x, groundAt(ctx, GATE.x, GATE.z) + EYE, GATE.z); camera.lookAt((V.x0 + V.x1) / 2, EYE, (V.z0 + V.z1) / 2);
  // every run starts with doors closed
  for (const d of ctx.doors) { d.open = false; d.pivot.rotation.y = d.pivot.userData.closedRy; }
  controls?.dispose();
  controls = new PointerLockControls(camera, document.body);
  controls.pointerSpeed = ctx.settings.sens;
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea,[contenteditable]') || $('cloudViewer').hasAttribute('open') || $('baseBrief').hasAttribute('open')) return;
    if (paused && e.code !== 'Escape') return;
    keys.add(e.code);
    if (e.code === 'Escape') { pause(); return; }
    if (paused) return;
    if (e.code === 'Tab') { e.preventDefault(); togglePart('keys'); }
    if (e.code === 'KeyM' && !e.repeat) togglePart('phone');
    if (e.code === 'KeyV' && !e.repeat) $('togglePoints').click();
    if (e.code === 'KeyF' && !e.repeat) togglePlace();
    if (e.code === 'KeyE') toggleDoor();
    if (e.code === 'KeyG' && !e.repeat) beginGcpObservation();
    if (e.code === 'Enter' && !(e.target as HTMLElement).closest('button,form')) stopProject();
  };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  const canvas = ctx.renderer.domElement;
  canvas.onclick = () => { if (!controls!.isLocked && $('devPanel').hidden && !placement.moving && !placed) controls!.lock(); };

  // ----- the device: real operating procedure (power, phone, init, start, grab, stop) -----
  const dev = f.device = new SlamDevice(true);
  $('dvGcp').parentElement!.hidden = m.plan.method !== 'GCP';
  dev.setMode(m.plan.method); dev.log.length = 0;
  const rig = firstPersonRig(camera, scene, () => ctx.toast('تعذّر تحميل موديل Q15'));
  let paused = false;
  const deferredSweeps: MessageEvent[] = [];
  const pauseDialog = $<HTMLDialogElement>('pauseDialog');
  function pause() {
    paused = true; keys.clear(); controls!.unlock(); sfx.hum(false);
    if (!pauseDialog.open) pauseDialog.showModal();
  }
  $('pauseMission').onclick = pause; $('exitMission').onclick = pause;
  $('fieldPhone').onclick = () => togglePart('phone');
  $('fieldDevice').onclick = () => togglePart('keys');
  $('fullView').onclick = async () => {
    const full = document.body.classList.toggle('field-full-view');
    setText('fullView', full ? 'إظهار الواجهة' : 'Full view');
    if (full) {
      togglePanel(false);
      try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); }
      catch { ctx.toast('تم تفعيل العرض الكامل داخل النافذة.'); }
    } else if (document.fullscreenElement) await document.exitFullscreen();
  };
  $('resumeMission').onclick = () => { pauseDialog.close(); keys.clear(); paused = false; if (recording) sfx.hum(true); for (const event of deferredSweeps.splice(0)) worker?.onmessage?.call(worker, event); };
  pauseDialog.oncancel = event => { event.preventDefault(); $('resumeMission').click(); };
  $('saveExitMission').onclick = async () => {
    const button = $<HTMLButtonElement>('saveExitMission'); button.disabled = true;
    try { f.procErrors = dev.errors; f.camera = dev.config.camera; await saveProject(m); pauseDialog.close(); cleanup(); sfx.hum(false); ctx.go('launcher'); }
    catch { setText('saveError', 'تعذّر حفظ المشروع. حاول مرة أخرى أو استكمل المهمة.'); }
    finally { button.disabled = false; }
  };
  const placement = new PlacementMotion();
  let floorHeight = groundAt(ctx, GATE.x, GATE.z);
  let standingPitch = camera.rotation.x, standingYaw = camera.rotation.y;
  let observation: Gcp | null = null, observationYaw = 0;
  let placed = false, still = true, recording = false, usbSaving = false;
  let auto: { x: number; z: number }[] | null = null;
  let lastLoopAt: { x: number; z: number } | null = null;
  let clock = 0, sweepAcc = 0, seq = 0, lastLoopT = -99, degeneracy = 1, lastDegWarn = -99, lastTurnWarn = -99;
  const pending = new Map<number, number>(); // seq → pose index
  const ray = new THREE.Ray(), up = new THREE.Vector3(0, 1, 0);
  const env = (): Env => {
    ray.set(camera.position, up);
    const roof = ctx.walls.raycastFirst(ray, THREE.DoubleSide);
    return { still: still && !placement.moving, placed: placement.grounded, outdoor: !(roof && roof.distance < 20), x: camera.position.x, z: camera.position.z };
  };
  const nearestGcp = () => {
    const n = m.plan.gcps.map((g) => ({ id: g.id, d: Math.hypot(g.x - camera.position.x, g.z - camera.position.z) })).sort((a, b) => a.d - b.d)[0];
    return n ?? null;
  };
  dev.on = {
    message: (text, ok) => {
      ctx.toast(text); ok ? sfx.beep() : sfx.warn();
      if (ok && text.includes('successfully')) {
        setText('phoneMessageTitle', ok ? 'Message' : 'راجع الإجراء');
        setText('phoneMessageText', text); $('phoneMessage').hidden = false;
      }
    },
    start: () => {
      if (dev.current?.camera) worker?.postMessage({ type: 'textures', textures: scanTextureSamples(site) });
      recording = true; f.imuOk = true; f.startedAt = performance.now(); sfx.recStart(); sfx.hum(true);
    },
    stop: () => { recording = false; sfx.hum(false); },
    gcp: (id) => { f.obs.push({ id, pose: f.traj.truth.length - 1 }); placed = false; placement.setPlaced(false); togglePanel(false); setText('dpPlace', 'ضع الجهاز على الأرض (F)'); ctx.toast(`تم رصد ${id} · جارٍ رفع الجهاز، ثم أكمل المسار`); sfx.success(); },
  };
  const doorDist = (d: (typeof ctx.doors)[0], x: number, z: number) => {
    const a = d.axis === 'z' ? x : z, c = d.axis === 'z' ? z : x;
    return Math.hypot(Math.max(d.a0 - a, 0, a - d.a1), c - d.c);
  };
  function toggleDoor() {
    const d = ctx.doors.map((d) => ({ d, k: doorDist(d, camera.position.x, camera.position.z) })).sort((a, b) => a.k - b.k)[0];
    if (!d || d.k > 1.6) return;
    d.d.open = !d.d.open; d.d.pivot.rotation.y = d.d.pivot.userData.closedRy + (d.d.open ? -Math.PI / 2 : 0); sfx.click();
    sun.shadow.needsUpdate = true;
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

  function beginGcpObservation() {
    if (observation) { cancelGcpObservation(); return; }
    if (dev.state !== 'capturing' || dev.config.mode !== 'GCP') { ctx.toast('رصد GCP متاح أثناء التسجيل في وضع GCP فقط.'); return; }
    if (placement.moving || placed) { ctx.toast('احمل الجهاز أولًا، ثم اقترب من نقطة التحكم واضغط G.'); return; }
    const near = nearestGcp();
    if (!near || near.d > GRAB_RADIUS) { ctx.toast('اقترب من نقطة التحكم لمسافة أقل من 45 سم.'); return; }
    if (dev.current?.gcps.includes(near.id)) { ctx.toast('النقطة مسجلة بالفعل.'); return; }
    if (!dev.wifi || !browserConnected) { ctx.toast('افتح واجهة الجهاز في Safari قبل رصد النقطة.'); return; }
    observation = m.plan.gcps.find(point => point.id === near.id)!;
    ({ pitch: standingPitch, yaw: standingYaw } = viewAngles(camera));
    const dx = observation.x - camera.position.x, dz = observation.z - camera.position.z;
    observationYaw = Math.hypot(dx, dz) > .04 ? Math.atan2(-dx, -dz) : standingYaw;
    placed = true; placement.setPlaced(true); auto = null; keys.clear(); controls!.unlock();
    phoneView = 'browser'; selectPhoneTab('project'); togglePanel(true);
    setText('dpPlace', 'إلغاء الرصد ورفع الجهاز (F)');
    ctx.toast(`جارٍ وضع الجهاز على ${observation.id} · انتظر ثم اضغط Grab GCP`);
  }
  function cancelGcpObservation() {
    if (!observation || dev.state === 'grabbing' || placement.moving) return;
    placed = false; placement.setPlaced(false); keys.clear();
    setText('dpPlace', 'ضع الجهاز على الأرض (F)');
    ctx.toast('تم إلغاء الرصد · جارٍ رفع الجهاز');
  }
  function confirmGcp() {
    if (!observation || !placement.grounded) { ctx.toast('اضغط G عند النقطة أولًا، وانتظر نزول الجهاز.'); return; }
    dev.grabGcp(nearestGcp(), env()); paintPanel();
  }
  function stopProject() {
    if (observation) { ctx.toast('أكمل رصد النقطة أو ألغِه وارفع الجهاز قبل Stop.'); return; }
    dev.stop(); paintPanel();
  }
  function togglePlace() {
    if (observation) { cancelGcpObservation(); return; }
    if (placement.moving || ['initializing', 'starting', 'grabbing', 'checking'].includes(dev.state)) {
      ctx.toast('انتظر اكتمال الحركة أو العملية الحالية.'); return;
    }
    if (!placed) ({ pitch: standingPitch, yaw: standingYaw } = viewAngles(camera));
    placed = !placed;
    placement.setPlaced(placed);
    keys.clear(); controls!.unlock();
    setText('dpPlace', placed ? 'احمل الجهاز من الأرض (F)' : 'ضع الجهاز على الأرض (F)');
    paintPanel(); sfx.click();
  }
  // The device keys and the phone are two separate panels: each can be shown alone (Hosam, 2026-12-12).
  const shown = { keys: false, phone: false };
  function applyPanels() {
    const panel = $('devPanel');
    panel.classList.toggle('no-keys', !shown.keys); panel.classList.toggle('no-phone', !shown.phone);
    panel.hidden = !shown.keys && !shown.phone;
    $('fieldDevice').setAttribute('aria-pressed', String(shown.keys)); $('fieldPhone').setAttribute('aria-pressed', String(shown.phone));
    if (!panel.hidden) controls!.unlock();
    paintPanel();
  }
  function togglePart(part: 'keys' | 'phone', open = !shown[part]) { shown[part] = open; applyPanels(); }
  /** Opens or closes both parts together (procedure steps that need the phone and the keys). */
  function togglePanel(open: boolean = $('devPanel').hidden === true) { shown.keys = shown.phone = open; applyPanels(); }

  // panel wiring
  shown.keys = shown.phone = true; $('devPanel').classList.remove('no-keys', 'no-phone'); $('devPanel').hidden = false; $('fieldDevice').setAttribute('aria-pressed', 'true'); $('fieldPhone').setAttribute('aria-pressed', 'true');
  $('dpPlace').onclick = togglePlace;
  $('dpClose').onclick = () => togglePart('keys', false);
  $('devPanel').querySelectorAll<HTMLButtonElement>('[data-pwr]').forEach((b) => (b.onclick = () => { if (dev.power(b.dataset.pwr as 'master' | 'camera' | 'gnss')) { if (b.dataset.pwr === 'sensor' && dev.sensor) sfx.spinUp(); } paintPanel(); }));
  setText('phManual', `كلمة مرور التدريب: ${WIFI.password}`);
  let pickNet = '';
  let phoneView: 'home' | 'wifi' | 'browser' | 'base' = 'home';
  const selectedFiles = new Set<string>();
  $('phProjects').dataset.signature = '-';
  $('phoneMessage').hidden = true;
  $('phoneBaseApp').hidden = m.plan.method !== 'RTK';
  $('gnssPower').hidden = $('gnssLed').hidden = $('phGnssRow').hidden = m.plan.method !== 'RTK';
  $('phoneBaseApp').onclick = () => { phoneView = 'base'; paintPanel(); };
  const baseBrief = $<HTMLDialogElement>('baseBrief');
  const isRtk = m.plan.method === 'RTK' && !!m.plan.base;
  const baseCoordinates = m.plan.base ? `E ${m.plan.base.e.toFixed(3)} · N ${m.plan.base.n.toFixed(3)} · H ${m.plan.base.h.toFixed(3)}` : '—';
  const openBaseBrief = () => {
    if (!isRtk || baseBrief.open) return;
    keys.clear(); controls!.unlock();
    baseBrief.showModal();
  };
  $('openBaseBrief').hidden = !isRtk;
  $('openBaseBrief').onclick = $('phoneBaseBrief').onclick = openBaseBrief;
  $('closeBaseBrief').onclick = () => baseBrief.close();
  $('fromBriefToBase').onclick = () => { baseBrief.close(); togglePanel(true); phoneView = 'base'; paintPanel(); };
  setText('baseBriefCoordinates', baseCoordinates);
  setText('baseBriefFrequency', `${BASE_RADIO.frequency} MHz`);
  setText('baseBriefProtocol', BASE_RADIO.protocol);
  setText('baseCoordinates', baseCoordinates);
  setText('baseTeamRadio', `${BASE_RADIO.frequency} MHz · ${BASE_RADIO.protocol}`);
  $<HTMLFormElement>('baseRadioForm').reset();
  setText('baseFeedback', '');
  delete $('baseFeedback').dataset.state;
  $<HTMLFormElement>('baseRadioForm').onsubmit = event => {
    event.preventDefault();
    const matched = dev.configureBase(m.plan.base, $<HTMLSelectElement>('baseFrequency').value, $<HTMLSelectElement>('baseProtocol').value);
    setText('baseFeedback', matched ? 'تم ربط BASE-01. التصحيحات واصلة: انتظر Fixed في مكان مكشوف.' : !dev.config.gnss ? 'شغّل GNSS على الجهاز أولًا.' : dev.busy ? 'إعدادات الراديو مقفولة أثناء التسجيل.' : 'التردد أو البروتوكول لا يطابق موجز الفريق، فالمستقبل لا يستقبل تصحيحات BASE-01.');
    $('baseFeedback').dataset.state = matched ? 'connected' : 'mismatch';
    paintPanel();
  };
  $('phGnss').onchange = () => { dev.setGnss($<HTMLInputElement>('phGnss').checked); paintPanel(); };
  $<HTMLSelectElement>('phUsb').replaceChildren(new Option('اختر الفلاشة', ''), ...USBS.map((usb, index) => new Option(`${usb.label} · ${usb.format}`, String(index))));
  $('phUsb').onchange = () => {
    const choice = $<HTMLSelectElement>('phUsb').value;
    if (choice === '') dev.ejectUsb(); else dev.insertUsb(USBS[Number(choice)]);
    paintPanel();
  };
  $('phCopy').onclick = () => { dev.copy([...selectedFiles]); paintPanel(); };
  $('phEject').onclick = () => { if (dev.ejectUsb()) $<HTMLSelectElement>('phUsb').value = ''; paintPanel(); };

  let browserConnected = false;
  $('phoneHome').onclick = () => { phoneView = 'home'; paintPanel(); };
  $('phoneHomeIndicator').onclick = () => { phoneView = 'home'; paintPanel(); };
  $<HTMLInputElement>('phoneUrl').value = WIFI.address;
  $('phoneSavedAddress').onclick = () => { $<HTMLInputElement>('phoneUrl').value = WIFI.address; $<HTMLFormElement>('phoneAddress').requestSubmit(); };
  $('phoneWifiApp').onclick = () => { phoneView = 'wifi'; paintPanel(); };
  $('phoneSafariApp').onclick = () => { phoneView = 'browser'; paintPanel(); };
  $('phDataViewer').onclick = () => openCloudViewer(ctx);
  $('phRefresh').onclick = () => paintPanel();
  $('phoneWifi').onclick = () => { phoneView = 'wifi'; paintPanel(); };
  $('phoneBrowser').onclick = () => { phoneView = 'browser'; paintPanel(); };
  $<HTMLFormElement>('phoneAddress').noValidate = true;
  $('phoneAddress').onsubmit = event => {
    event.preventDefault();
    const address = $<HTMLInputElement>('phoneUrl').value.trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
    browserConnected = dev.wifi && address === WIFI.address;
    setText('phoneBrowserError', browserConnected ? '' : !dev.wifi ? 'اتصل بشبكة الجهاز أولًا.' : 'اكتب عنوان الجهاز الصحيح.');
    paintPanel();
  };
  $('phJoin').onclick = () => { dev.connectWifi(pickNet, $<HTMLInputElement>('phPass').value); paintPanel(); };
  function selectPhoneTab(tab: string) {
    $('phApp').dataset.tab = tab;
    document.querySelector<HTMLElement>('#devPanel .phone')!.dataset.captureTab = tab === 'status' ? 'system' : tab;
    $('phTabs').querySelectorAll<HTMLButtonElement>('button').forEach(button => { button.classList.toggle('on', button.dataset.t === tab); button.classList.toggle('selected', button.dataset.t === tab); });
    $('phApp').querySelectorAll<HTMLElement>('[data-tab]').forEach(page => page.hidden = page.dataset.tab !== tab);
    paintPanel();
  }
  $('phTabs').querySelectorAll<HTMLButtonElement>('[data-t]').forEach(button => button.onclick = () => selectPhoneTab(button.dataset.t!));
  $('phConfigOk').onclick = () => selectPhoneTab('status');
  $('phCameraEnabled').onchange = () => { dev.setCamera($<HTMLInputElement>('phCameraEnabled').checked); paintPanel(); };
  $('phConfigShow').onclick = () => selectPhoneTab('config');
  $('phoneMessageOk').onclick = () => { $('phoneMessage').hidden = true; rig.syncPhone(); };
  $('operationNext').onclick = () => { togglePanel(true); if (dev.wifi) { phoneView = 'browser'; if (browserConnected) selectPhoneTab(dev.initialized ? 'project' : 'status'); } paintPanel(); };
  $<HTMLInputElement>('phName').value = m.project;
  $('phInit').onclick = () => { dev.initSystem(env()); paintPanel(); };
  const startProject = () => {
    if (dev.projects.length) return dev.no('انقل التسجيل الحالي إلى الفلاشة قبل بدء مهمة أخرى.');
    return dev.start($<HTMLInputElement>('phName').value, env());
  };
  $('phStart').onclick = () => { startProject(); paintPanel(); };
  $('phGrab').onclick = confirmGcp;
  $('gcpCancel').onclick = cancelGcpObservation;
  $('phStop').onclick = stopProject;
  $('phLeave').onclick = () => { if (m.usb) finish(); };

  const NETS = [WIFI.ssid, 'Villa_Home_5G', 'TE-Data_9F21'];
  function drawPhonePreview() {
    if (!$<HTMLInputElement>('phRealtime').checked) return;
    const canvas = $<HTMLCanvasElement>('phonePreview'), g = canvas.getContext('2d')!;
    const width = canvas.width, height = canvas.height;
    g.fillStyle = '#303030'; g.fillRect(0, 0, width, height);
    const follow = $<HTMLInputElement>('phFollow').checked;
    const view = m.world.view;
    const scale = Math.min(width / (view.x1 - view.x0 + 8), height / (view.z1 - view.z0 + 8));
    const cx = follow ? camera.position.x : (view.x0 + view.x1) / 2;
    const cz = follow ? camera.position.z : (view.z0 + view.z1) / 2;
    const project = (x: number, z: number) => [width / 2 + (x - cx) * scale, height / 2 + (z - cz) * scale];
    if ($<HTMLInputElement>('phGrid').checked) {
      g.strokeStyle = '#474747'; g.lineWidth = 1;
      for (let x = -60; x <= 60; x += 5) { const a = project(x, -60), b = project(x, 60); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
      for (let z = -60; z <= 60; z += 5) { const a = project(-60, z), b = project(60, z); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    }
    if ($<HTMLInputElement>('phPoints').checked && f.traj.est.length) {
      const point = { x: 0, y: 0, z: 0 }, stride = Math.max(1, Math.ceil(f.cloud.count / 3500));
      for (let i = 0; i < f.cloud.count; i += stride) {
        f.cloud.place(i, f.traj.est, point); const p = project(point.x, point.z);
        g.fillStyle = `hsl(${200 - Math.min(1, Math.max(0, point.y / 6)) * 200},80%,45%)`; g.fillRect(p[0], p[1], 1.5, 1.5);
      }
    }
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
    f.traj.est.forEach((pose, i) => { const p = project(pose.x, pose.z); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.stroke();
    const p = project(camera.position.x, camera.position.z); g.fillStyle = '#8bff43'; g.beginPath(); g.arc(p[0], p[1], 4, 0, Math.PI * 2); g.fill();
  }
  function paintPanel() {
    $('devPanel').querySelectorAll<HTMLButtonElement>('[data-pwr]').forEach((b) => {
      if (b.dataset.pwr === 'gnss') { b.classList.toggle('on', dev.config.gnss); b.classList.remove('wait'); return; }
      const k = b.dataset.pwr as 'master' | 'camera' | 'sensor';
      b.classList.toggle('on', dev[k] && !(k === 'sensor' && !dev.sensorReady) && !(k === 'master' && dev.state === 'booting'));
      b.classList.toggle('wait', dev[k] && ((k === 'sensor' && !dev.sensorReady) || (k === 'master' && dev.state === 'booting')));
    });
    $<HTMLButtonElement>('dpPlace').disabled = placement.moving || ['initializing', 'starting', 'grabbing', 'checking'].includes(dev.state);
    setText('dpHint', observation ? (dev.state === 'grabbing' ? 'جارٍ تأكيد رصد النقطة…' : !placed ? 'جارٍ رفع الجهاز…' : placement.grounded ? 'الجهاز ثابت على النقطة. اضغط Grab GCP من Project.' : 'انتظر نزول الجهاز على النقطة…') : dev.hint);
    $('dpLog').innerHTML = dev.log.slice(0, 12).map((l) => `<li class="${l.warn ? 'warn' : ''}">${fmtTime(l.t)} · ${l.text}</li>`).join('');
    setText('phWifi', dev.wifi ? 'Wi-Fi ✓' : 'Wi-Fi ✕');
    setText('cameraLed', dev.camera ? 'Camera ON' : 'Camera OFF');
    $('cameraLed').classList.toggle('on', dev.camera);
    const rtkText = !dev.config.gnss ? 'GNSS OFF' : !dev.rtk.corrections ? 'GNSS ON · No corrections' : dev.rtk.fix === 4 ? 'GNSS · Fixed' : dev.rtk.fix === 5 ? 'GNSS · Float' : 'GNSS · No sky';
    setText('gnssLed', rtkText);
    $('gnssLed').classList.toggle('on', dev.config.gnss && dev.rtk.fix === 4);
    $('gnssLed').classList.toggle('wait', dev.config.gnss && dev.rtk.fix !== 4);
    for (const id of ['baseFrequency', 'baseProtocol', 'baseApply']) $<HTMLInputElement>(id).disabled = !dev.config.gnss || dev.busy;
    $('baseGnssOff').hidden = dev.config.gnss;
    const visible = dev.sensorReady ? NETS : NETS.slice(1);
    document.querySelector<HTMLElement>('#devPanel .phone')!.dataset.view = phoneView === 'browser' && browserConnected && dev.wifi ? 'device' : phoneView;
    $('phoneHomeScreen').hidden = phoneView !== 'home';
    $('deviceBrowserBar').hidden = phoneView !== 'browser' || !browserConnected;
    $('phConnect').hidden = phoneView !== 'wifi';
    $('phBase').hidden = phoneView !== 'base';
    $('phWifiJoin').hidden = !pickNet || dev.wifi;
    $('phManual').hidden = pickNet !== WIFI.ssid;
    $<HTMLInputElement>('phGnss').checked = dev.config.gnss;
    $<HTMLInputElement>('phGnss').disabled = m.plan.method !== 'RTK' || dev.busy;
    $('phoneAddress').hidden = phoneView !== 'browser' || browserConnected;
    $('phApp').hidden = phoneView !== 'browser' || !dev.wifi || !browserConnected;
    $('phGrab').hidden = m.plan.method !== 'GCP';
    $('dvGcp').parentElement!.hidden = m.plan.method !== 'GCP';
    $('phNets').innerHTML = visible.map((n) => `<button class="btn ${n === pickNet ? 'on' : ''}" aria-pressed="${n === pickNet}" data-n="${n}">${n === WIFI.ssid && dev.wifi ? '✓ ' : ''}${n}</button>`).join('');
    $('phNets').querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => (b.onclick = () => { pickNet = b.dataset.n!; paintPanel(); }));
    $<HTMLInputElement>('phCameraEnabled').checked = dev.config.camera;
    const r = dev.rtk;
    $('phStatus').innerHTML = [
      ['Network', dev.wifi ? 'ON' : 'OFF'], ['Battery', `${dev.battery.toFixed(1)}%`],
      ['Disk', `${(dev.storageMB / 1024).toFixed(1)}G`], ['RTK', dev.config.gnss ? (r.fix === 4 ? 'Fixed' : r.fix === 5 ? 'Float' : 'Waiting') : '0/0.0/0/N'],
      ['DIFF', r.corrections ? 'YES' : 'NO'], ['Camera', dev.camera ? `${((dev.current?.sizeMB ?? 0) / 10240).toFixed(2)}G` : '0G'],
    ].map(([label, value]) => `<div><b>${value}</b><small>${label}</small></div>`).join('');
    const seconds = dev.current?.seconds ?? dev.projects.at(-1)?.seconds ?? 0;
    $('phReadings').innerHTML = [
      ['Time', fmtTime(seconds)], ['Distance', f.traj.distance.toFixed(2)],
      ['LiDAR', String(Math.round(seconds * 10))], ['IMU', String(Math.round(seconds * 200))],
      ['GNSS/PPK/GCP', `0/0/${f.obs.length}`], ['Camera', String(dev.camera ? Math.round(seconds / +$<HTMLSelectElement>('phCameraInterval').value) : 0)],
    ].map(([label, value]) => `<div><b>${value}</b><small>${label}</small></div>`).join('');
    setText('phProjectStorage', `${dev.projects.length} / ${(dev.projects.reduce((sum, project) => sum + project.sizeMB, 0) / 1024).toFixed(1)}G`);
    $<HTMLButtonElement>('phDataViewer').disabled = !f.cloud.count;
    const projectSignature = dev.projects.map(project => `${project.id}:${project.sizeMB}:${project.copied}`).join('|');
    if ($('phProjects').dataset.signature !== projectSignature) {
      $('phProjects').dataset.signature = projectSignature;
      $('phProjects').replaceChildren(...dev.projects.map(project => {
        const row = document.createElement('li'), title = document.createElement('span'), check = document.createElement('button');
        const name = document.createElement('b'), meta = document.createElement('small');
        name.textContent = project.name;
        meta.textContent = `${fmtTime(project.seconds)} · ${(project.sizeMB / 1024).toFixed(2)} GB · ${project.gcps.length} GCP${project.copied ? ' · Copied' : ''}`;
        title.append(name, meta);
        check.className = 'btn'; check.textContent = 'Check';
        check.onclick = () => { setText('phoneMessageTitle', 'Data check'); setText('phoneMessageText', `${project.name} · ${(project.sizeMB / 1024).toFixed(2)} GB · Data check successfully!`); $('phoneMessage').hidden = false; rig.syncPhone(); };
        const select = document.createElement('input');
        select.type = 'checkbox'; select.checked = selectedFiles.has(project.id);
        select.setAttribute('aria-label', `Select ${project.name}`);
        select.onchange = () => { if (select.checked) selectedFiles.add(project.id); else selectedFiles.delete(project.id); paintPanel(); };
        row.append(select, title, check); return row;
      }));
    }
    $<HTMLProgressElement>('phCopyProgress').value = dev.copyProgress;
    $<HTMLButtonElement>('phCopy').disabled = dev.busy || usbSaving || !!pending.size || !dev.usb || !selectedFiles.size;
    $<HTMLButtonElement>('phEject').disabled = dev.state === 'copying' || !dev.usb;
    $<HTMLSelectElement>('phUsb').disabled = dev.state === 'copying';
    setText('phCopyStatus', dev.state === 'copying' ? `Copy · ${Math.floor(dev.copyProgress * 100)}%` : usbSaving ? 'جارٍ حفظ التسجيل…' : m.usb ? `تم النسخ · ${m.usb.label}` : '');
    $('phoneLog').innerHTML = $('dpLog').innerHTML;
    $<HTMLButtonElement>('phInit').disabled = !dev.wifi || !dev.sensorReady || (dev.config.camera && !dev.camera) || dev.busy || !placement.grounded || !still;
    $<HTMLButtonElement>('phStart').disabled = dev.state !== 'ready' || !dev.initialized || !placement.grounded || !!dev.projects.length || (m.plan.method === 'RTK' && r.fix !== 4);
    $<HTMLButtonElement>('phStop').disabled = dev.state !== 'capturing' || !!observation;
    $<HTMLButtonElement>('phGrab').disabled = dev.state !== 'capturing' || !observation || !placement.grounded || !still;
    $('gcpObservation').hidden = !observation;
    setText('gcpObservationText', observation ? `${observation.id} · نقطة ربط · ${dev.state === 'grabbing' ? 'جارٍ تأكيد الرصد…' : !placed ? 'جارٍ رفع الجهاز…' : placement.grounded ? 'الجهاز على النقطة · اضغط Grab GCP في Project' : 'جارٍ إنزال الجهاز على النقطة…'}` : '');
    $<HTMLButtonElement>('gcpCancel').disabled = placement.moving || dev.state === 'grabbing' || !placed;
    $<HTMLInputElement>('phName').readOnly = true;
    const steps = [
      ['تشغيل MASTER وانتظار الجاهزية', dev.sensorReady],
      ['تشغيل CAMERA من زر الجهاز', dev.camera],
      ...(m.plan.method === 'RTK' ? [['تشغيل GNSS من زر الجهاز', dev.config.gnss] as const, ['ضبط Base APP وانتظار Fixed', dev.rtk.fix === 4 || dev.projects.length > 0] as const] : []),
      ['الاتصال بشبكة الجهاز من Wi-Fi', dev.wifi],
      ['فتح المتصفح وعنوان الجهاز', browserConnected && dev.wifi],
      ['وضع الجهاز على الأرض وتهيئته من System', dev.initialized],
      ['فتح Project ثم Start والثبات 15 ثانية', ['capturing', 'grabbing', 'checking'].includes(dev.state) || dev.projects.length > 0],
      [m.plan.method === 'GCP' ? 'الحركة ورصد GCP ثم Stop وفحص البيانات' : 'الحركة وإغلاق الحلقة ثم Stop وفحص البيانات', dev.projects.length > 0],
    ] as const;
    const guideSignature = steps.map(step => Number(step[1])).join('');
    if ($('operationSteps').dataset.signature !== guideSignature) {
      $('operationSteps').dataset.signature = guideSignature;
      $('operationSteps').replaceChildren(...steps.map(([label, done], index) => {
        const item = document.createElement('li'); item.textContent = label; item.classList.toggle('done', done);
        if (!done && steps.slice(0, index).every(step => step[1])) item.setAttribute('aria-current', 'step');
        return item;
      }));
    }
    setText('operationHint', dev.hint);

    $<HTMLButtonElement>('phLeave').disabled = !m.usb || dev.busy || usbSaving;
    drawPhonePreview();
    rig.syncPhone();
  }

  ctx.toast('Tab: لوحة الجهاز · M: الموبايل. ابدأ بتشغيل MASTER');
  if (isRtk) openBaseBrief();
  setText('dvName', m.device.name);
  const dvState = $('dvState');

  const tmp = new THREE.Vector3(), col = new THREE.Color();
  const pos = cgeo.attributes.position as THREE.BufferAttribute, cc = cgeo.attributes.color as THREE.BufferAttribute;
  worker.onmessage = (e) => {
    const r = e.data;
    if (r.type === 'ready') { workerReady = true; return; }
    if (r.type !== 'sweep' || !pending.has(r.seq)) return;
    if (paused) { deferredSweeps.push(e); return; }
    const pi = pending.get(r.seq); pending.delete(r.seq); if (pi === undefined) return;
    if (supportsRegistration(r, f.traj.truth[pi], f.traj.truth[pi - 1])) f.registration?.push(pi);
    // shortcut: the drift model scales isotropically; real corridor degeneracy is mostly along the corridor axis
    degeneracy = r.count / r.rays < 0.2 ? 3 : r.cond < 0.05 && r.walls > 50 ? 4 : r.cond < 0.15 ? 2 : r.meanRange > 25 ? 2 : 1;
    if (degeneracy === 4 && clock - lastDegWarn > 20) { lastDegWarn = clock; sfx.warn(); ctx.toast('⚠ Degeneracy: المكان حواليك شبه بعضه (ممر سادة)، والجهاز مش عارف اتحرك قد إيه على طوله. امشي أبطأ.'); }
    const added = f.cloud.add(r.data, r.count, pi, r.dyn, r.rgb);
    if (!added) return;
    // Storage may thin itself during add(). The preview ring advances independently.
    const sampled = Math.ceil(added / stride), written = Math.min(sampled, cap);
    const start = f.cloud.count - added + (sampled - written) * stride;
    for (let j = 0; j < written; j++) {
      const i = start + j * stride, slot = (displayOffset + j) % cap;
      f.cloud.place(i, f.traj.truth, tmp); pos.setXYZ(slot, tmp.x, tmp.y, tmp.z);
      const v = f.cloud.intensity[i]; col.setRGB(0.15 + v * 0.85, 0.15 + v * 0.85, 0.18 + v * 0.8); cc.setXYZ(slot, col.r, col.g, col.b);
    }
    const first = Math.min(written, cap - displayOffset);
    for (const attribute of [pos, cc]) {
      attribute.addUpdateRange(displayOffset * 3, first * 3);
      if (written > first) attribute.addUpdateRange(0, (written - first) * 3);
      attribute.needsUpdate = true;
    }
    displayOffset = (displayOffset + written) % cap;
    displayCount = Math.min(cap, displayCount + written);
    cgeo.setDrawRange(0, displayCount);
  };

  function finish() {
    if (dev.busy || usbSaving) return;
    if (!m.usb) return;
    f.procErrors = dev.errors;
    f.camera = dev.projects[0]?.camera ?? false;
    $('devPanel').hidden = true; controls!.unlock(); cleanup(); sfx.hum(false); ctx.go('transfer');
  }
  function cleanup() { if (baseBrief.open) baseBrief.close(); document.body.classList.remove('field-full-view'); if (document.fullscreenElement) void document.exitFullscreen(); recording = false; pending.clear(); deferredSweeps.length = 0; rig.dispose(); route.dispose(); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); canvas.onclick = null; }

  const walls = ctx.walls, probe = new THREE.Vector3();
  const blocked = (x: number, z: number, y: number) => {
    if (ctx.doors.some((d) => !d.open && y < d.h && doorDist(d, x, z) < 0.3)) return true;
    probe.set(x, y + 0.9, z); const h = walls.closestPointToPoint(probe, undefined, 0, 0.3); if (h && h.distance < 0.3) return true;
    probe.y = y + 1.5; const h2 = walls.closestPointToPoint(probe, undefined, 0, 0.3); return !!(h2 && h2.distance < 0.3);
  };

  let panelAcc = 0;
  const fwd = new THREE.Vector3();
  ctx.frame = (dt) => {
    if (paused) return;
    if (night) { torch.position.copy(camera.position); camera.getWorldDirection(fwd); torch.target.position.copy(camera.position).add(fwd); }
    const wasPlacing = placement.moving;
    placement.tick(dt);
    const moving = !!auto?.length || (controls!.isLocked && !placed && !placement.moving && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => keys.has(k)));

    route.update(dt);
    still = !moving;
    if (controls!.isLocked && moving && placed) { ctx.toast('الجهاز على الأرض: شيله الأول (F)'); keys.clear(); still = true; }
    if (controls!.isLocked && !placed && !placement.moving) {
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const sp = (fast && !recording ? 2.2 : 1.1) * dt;
      const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
      const rt = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
      const ox = camera.position.x, oz = camera.position.z;
      const norm = Math.max(1, Math.hypot(fwd, rt));
      controls!.moveForward(fwd * sp / norm); controls!.moveRight(rt * sp / norm);
      const feet = floorHeight, gy = groundAt(ctx, camera.position.x, camera.position.z, feet + 0.6);
      if (blocked(camera.position.x, camera.position.z, gy)) { camera.position.x = ox; camera.position.z = oz; }
      floorHeight = groundAt(ctx, camera.position.x, camera.position.z, feet + 0.6);
    }
    if (auto && !placed) { // test autopilot: walk the waypoints at 1 m/s
      const t = auto[0]; if (t) {
        const dx = t.x - camera.position.x, dz = t.z - camera.position.z, d = Math.hypot(dx, dz);
        if (d < 0.05) auto.shift(); else { const st = Math.min(d, 1.0 * dt); camera.position.x += dx / d * st; camera.position.z += dz / d * st; camera.rotation.set(0, Math.atan2(-dx, -dz), 0); }
        floorHeight = groundAt(ctx, camera.position.x, camera.position.z, floorHeight + .6);
      }
    }

    camera.position.y = floorHeight + placement.eyeHeight;
    if (wasPlacing || placement.moving || placed) {
      const targetPitch = observation ? -Math.atan2(.77, Math.max(.12, Math.hypot(observation.x - camera.position.x, observation.z - camera.position.z))) : -.72;
      applyPlacementView(camera, standingPitch, standingYaw, targetPitch, observation ? observationYaw : standingYaw, placement.amount);
    }
    rig.update(dt, moving, placement.amount, dev.state === 'grabbing', floorHeight, observation ?? undefined);
    if (observation && !placed && !placement.moving) { observation = null; $('gcpObservation').hidden = true; }
    movePeople(dt);
    const prevState = dev.state;
    dev.tick(dt, env());
    if (prevState === 'checking' && dev.state === 'ready') {
      selectedFiles.clear();
      selectPhoneTab('data');
      ctx.toast('تم فحص التسجيل. افتح Data واختر المشروع والفلاشة، ثم اضغط Copy.');
    }
    if (prevState === 'copying' && dev.state === 'ready' && dev.usb && dev.projects.some(project => project.copied)) {
      usbSaving = true;
      m.usb = { label: dev.usb.label, copiedAt: Date.now() };
      f.camera = dev.projects[0]?.camera ?? false;
      f.procErrors = dev.errors;
      void saveProject(m).catch(() => { m.usb = undefined; ctx.toast('تعذّر حفظ نسخة الفلاشة. أعد النسخ بعد التأكد من مساحة المتصفح.'); })
        .finally(() => { usbSaving = false; if (ctx.mission === m) paintPanel(); });
      paintPanel();
    }
    dvState.textContent = { off: 'OFF', booting: 'BOOT', warming: 'WARM-UP', powered: 'ON', initializing: 'INIT…', ready: 'READY', starting: 'STILL…', capturing: '● REC', grabbing: 'GRAB…', checking: 'CHECK…', copying: 'COPY…' }[dev.state];
    dvState.className = 'pill' + (recording ? ' rec' : '');
    const timed = dev.state === 'initializing' || dev.state === 'starting' || dev.state === 'grabbing';
    $('imuBox').hidden = !timed;
    if (timed) {
      const full = dev.state === 'initializing' ? TIMING.init : dev.state === 'starting' ? TIMING.standstill : TIMING.grabHold;
      setText('imuTitle', { initializing: 'Init System', starting: 'ثبات قبل التسجيل (IMU)', grabbing: 'Grab GCP' }[dev.state as 'starting']);
      setText('imuText', dev.state === 'grabbing' ? 'الجهاز نازل على العلامة. متتحركش' : 'الجهاز على الأرض. متتحركش');
      ($('imuBar') as HTMLElement).style.width = `${(1 - Math.max(0, dev.timer) / full) * 100}%`;
    }
    if ((panelAcc += dt) > 0.5) { panelAcc = 0; paintPanel(); }

    if (recording) {
      clock += dt; f.duration = clock; f.batteryUsed = clock / (spec.batteryMin * 60);
      sweepAcc += dt;
      if (sweepAcc >= 1 / spec.sweepHz && workerReady && pending.size < 3 && !f.cloud.full) {
        sweepAcc = 0;
        const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
        const yaw = Math.atan2(dir.x, dir.z);
        const gy = floorHeight;
        const prev = f.traj.truth[f.traj.truth.length - 1];
        // during Grab GCP the device is lowered onto the mark
        const h = dev.state === 'grabbing' ? .15 : THREE.MathUtils.lerp(pole, .25, placement.amount);
        f.traj.push({ t: clock, x: observation ? THREE.MathUtils.lerp(camera.position.x, observation.x, placement.amount) : camera.position.x, y: gy + h, z: observation ? THREE.MathUtils.lerp(camera.position.z, observation.z, placement.amount) : camera.position.z, yaw }, degeneracy);
        if (!observation && prev && Math.hypot(camera.position.x - prev.x, camera.position.z - prev.z) / (clock - prev.t) > 1.5) f.fastSteps++;
        // sharp turns smear the scan matching: warn when the heading swings faster than ~170°/s while recording
        if (prev && clock > prev.t) {
          const turn = Math.abs(Math.atan2(Math.sin(yaw - prev.yaw), Math.cos(yaw - prev.yaw))) / (clock - prev.t);
          if (turn > 3) { f.fastTurns = (f.fastTurns ?? 0) + 1; if (clock - lastTurnWarn > 8) { lastTurnWarn = clock; sfx.warn(); ctx.toast('⚠ لفّيت بسرعة: الالتفاف المفاجئ بيأثر على الدقة. لف بالراحة.'); } }
        }
        const j = f.traj.truth.length - 1;
        // one closure per revisit: after a closure the operator has to walk ≥ 5 m away before the next one counts
        const here = f.traj.truth[j], awayFromLast = !lastLoopAt || Math.hypot(here.x - lastLoopAt.x, here.z - lastLoopAt.z) >= 5;
        if (awayFromLast && clock - lastLoopT > 5) {
          const i = detectLoop(f.traj.truth, j, 2, 30);
          if (i >= 0) { f.loops.push({ i, j }); lastLoopT = clock; lastLoopAt = { x: here.x, z: here.z }; sfx.loop(); ctx.toast('↻ Loop closure: رجعت لمكان اتمسح قبل كده، والدريفت هيتصلح'); }
        }
        if (dev.config.gnss && dev.rtk.fix === 4) f.gnssFix.push(j);
        pending.set(++seq, j);
        const doors = ctx.doors.map(({ pivot, a0, a1, h }) => ({
          x: pivot.position.x, z: pivot.position.z, yaw: pivot.rotation.y, width: a1 - a0, height: h,
        }));
        worker!.postMessage({ type: 'sweep', seq, pose: f.traj.truth[j], spec: denseSpec, colorize: dev.current?.camera, doors, people: people.map((p) => ({ x: p.x, z: p.z, r: 0.28, h: 1.75 })) });
      }
      setText('dvTime', fmtTime(clock));
      setText('dvDist', `${f.traj.distance.toFixed(0)} m`);
      setText('dvPts', f.cloud.count > 1e6 ? `${(f.cloud.count / 1e6).toFixed(2)}M` : `${(f.cloud.count / 1e3).toFixed(0)}k`);
      setText('dvGcp', `${f.obs.length}/${m.plan.gcps.length}`);
      const fast = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const q = Math.max(0.1, 1 / degeneracy - (fast ? 0.45 : 0));
      const tr = $('dvTrack'); tr.style.width = `${q * 100}%`; tr.style.background = q < 0.5 ? '#e5484d' : '#b8f03c';
    }
    setText('dvBat', `${dev.battery.toFixed(0)}%`);
    setText('dvMem', dev.current ? `${(dev.current.sizeMB / 1024).toFixed(2)} GB` : '—');
    // prompt near a GCP
    const n = nearestGcp(), pr = $('fieldPrompt');
    const pend = !observation && n && n.d < 1.2 && !f.obs.some((o) => o.id === n.id) && recording && dev.config.mode === 'GCP';
    pr.className = 'placement ' + (pend && n!.d <= GRAB_RADIUS ? 'ok' : 'bad');
    pr.textContent = !pend ? '' : n!.d <= GRAB_RADIUS ? `اضغط G لإنزال الجهاز على ${n!.id}` : `قرّب من ${n!.id} (${(n!.d * 100).toFixed(0)} سم، المطلوب ≤ 45)`;
  };

  /** Test hooks: drive the procedure without pointer lock. */
  const fast = (sec: number) => { for (let t = 0; t < sec; t += 0.1) dev.tick(0.1, env()); };
  (window as any).__field = {
    dev, setPose(x: number, z: number, yaw = 0) { camera.position.set(x, groundAt(ctx, x, z) + EYE, z); camera.rotation.set(0, yaw, 0); },
    /** Full correct procedure up to recording. */
    quickStart() { placed = true; still = true; placement.setPlaced(true); placement.tick(2); dev.power('master'); fast(5.1); if (!dev.integratedPower) { dev.power('sensor'); fast(15.1); } dev.power('camera'); if (m.plan.method === 'RTK') { dev.power('gnss'); dev.configureBase(m.plan.base, BASE_RADIO.frequency, BASE_RADIO.protocol); fast(8.5); } dev.connectWifi(WIFI.ssid, WIFI.password); dev.initSystem(env()); fast(2.2); startProject(); fast(15.2); placed = false; placement.setPlaced(false); placement.tick(2); },
    grab() { return confirmGcp(); }, connect() { browserConnected = true; }, copyAll() { dev.insertUsb(USBS[1]); return dev.copy(dev.projects.map(project => project.id)); }, observe: beginGcpObservation, stop: stopProject, finish, place: togglePlace, panel: togglePanel,
    walk(p: { x: number; z: number }[]) { auto = [...p]; }, get walking() { return !!auto?.length; }, get state() { return dev.state; }, get loops() { return f.loops.length; }, door: toggleDoor, get degeneracy() { return degeneracy; },
  };
}

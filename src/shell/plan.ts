import { BASE_RADIO, trainingBase } from '../devices/training-base';
import { toCrs } from '../core/slam/georef';
import { saveProject } from '../app/projects';
// Planning: draw the walking route and place control points on a top view of the site.
import * as THREE from 'three';
import { $, fmtTime, type Ctx } from '../app/ctx';
import { hullCoverage } from '../core/slam/georef';
import { WORLDS_BY_DEVICE, type Area } from '../devices/catalog';
import { SUGGESTED, suggestionSvg } from './suggested-plans';

const DEFAULT_AREAS = WORLDS_BY_DEVICE.slam[0].areas;


export interface PlanReport { length: number; time: number; closed: boolean; indoor: boolean; gcps: number; hull: number; farGcps: string[]; warnings: { ok: boolean; text: string }[] }

export function analysePlan(route: { x: number; z: number }[], gcps: { id: string; x: number; z: number }[], area: number, method: 'LOCAL' | 'GCP' | 'RTK' = 'GCP', _mount: string | null = 'handheld', areas: Area[] = DEFAULT_AREAS, hullMin = 0.35): PlanReport {
  let length = 0;
  for (let i = 1; i < route.length; i++) length += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
  const closed = route.length > 2 && Math.hypot(route[0].x - route[route.length - 1].x, route[0].z - route[route.length - 1].z) < 3;
  // route is 2D: an area counts as planned if a route segment passes through its rectangle (ground-level areas only)
  const through = (a: Area) => route.some((p, i) => i > 0 && [0.25, 0.5, 0.75, 1].some((t) => { const x = route[i - 1].x + (p.x - route[i - 1].x) * t, z = route[i - 1].z + (p.z - route[i - 1].z) * t; return x > a.rect[0] && x < a.rect[1] && z > a.rect[2] && z < a.rect[3]; }));
  const missing = areas.filter((a) => a.required && a.y[0] < 0 && !through(a));
  const indoor = !missing.length;
  const distToRoute = (g: { x: number; z: number }) => {
    let best = Infinity;
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1], b = route[i], dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((g.x - a.x) * dx + (g.z - a.z) * dz) / L));
      best = Math.min(best, Math.hypot(a.x + t * dx - g.x, a.z + t * dz - g.z));
    }
    return best;
  };
  const farGcps = gcps.filter((g) => distToRoute(g) > 2).map((g) => g.id);
  const hull = hullCoverage(gcps, area);
  const w: PlanReport['warnings'] = [];
  w.push(closed ? { ok: true, text: 'المسار بيرجع لنقطة البداية (loop) ✓' } : { ok: false, text: 'المسار لازم يرجع لنقطة البداية عشان الـ loop closure.' });
  w.push(indoor ? { ok: true, text: 'المسار بيغطي كل الأماكن المطلوبة ✓' } : { ok: false, text: `المسار مش بيعدّي على: ${missing.map((a) => a.name).join('، ')}.` });
  if (method === 'GCP') {
    w.push(gcps.length >= 3 ? { ok: true, text: `${gcps.length} نقاط ربط ✓` }
      : { ok: false, text: `وزّع 3 نقاط ربط على الأقل. عندك ${gcps.length}.` });
    if (gcps.length >= 3) w.push(hull >= hullMin ? { ok: true, text: `توزيع النقاط بيغطي ${(hull * 100).toFixed(0)}% من المنطقة ✓` } : { ok: false, text: `النقاط متجمعة: بتغطي ${(hull * 100).toFixed(0)}% بس. وزّعها على الأطراف.` });
    if (farGcps.length) w.push({ ok: false, text: `النقاط ${farGcps.join('، ')} بعيدة عن المسار، مش هتعدي عليها.` });
    w.push({ ok: true, text: 'وزّع العلامات حول الموقع، وراعِ اختلاف المناسيب لو فيه أسطح ثابتة وآمنة للرصد.' });
  } else if (method === 'RTK') {
    w.push({ ok: true, text: 'RTK Handheld: اختر موضع Base مكشوفًا، ثم طابق إعدادات الراديو في الموقع.' });
    if (indoor) w.push({ ok: false, text: 'جوه المبنى مفيش FIX: الدريفت هيرجع لحد ما تطلع. قصّر الجزء الداخلي واقفله بـ loop.' });
  } else w.push({ ok: true, text: 'LOCAL يحفظ القياسات في مرجع محلي بالمتر.' });
  return { length, time: length / 1.0 + gcps.length * 15, closed, indoor, gcps: gcps.length, hull, farGcps, warnings: w };
}

let topImage: HTMLCanvasElement | null = null;
export const resetTop = () => { topImage = null; };
function renderTop(ctx: Ctx) {
  const VIEW = ctx.mission!.world.view;
  const w = 1200, h = Math.round(w * (VIEW.z1 - VIEW.z0) / (VIEW.x1 - VIEW.x0));
  const cam = new THREE.OrthographicCamera(VIEW.x0, VIEW.x1, -VIEW.z0, -VIEW.z1, 0.1, 200);
  cam.position.set(0, 100, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
  const rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
  const sky = ctx.scene.getObjectByName('sky')!; sky.visible = false;
  ctx.scene.background = new THREE.Color(0xf5f5ef);
  ctx.renderer.setRenderTarget(rt); ctx.renderer.render(ctx.scene, cam); ctx.renderer.setRenderTarget(null);
  sky.visible = true; ctx.scene.background = null;
  const px = new Uint8Array(w * h * 4); ctx.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px); rt.dispose();
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const img = c.getContext('2d')!.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // flip
  c.getContext('2d')!.putImageData(img, 0, 0);
  return c;
}

export function enterPlan(ctx: Ctx) {
  const m = ctx.mission!, VIEW = m.world.view, GATE = m.world.gate;
  topImage ??= renderTop(ctx);
  const cv = $<HTMLCanvasElement>('planCanvas'), g = cv.getContext('2d')!;
  let mode: 'route' | 'gcp' | 'base' = 'route';
  const hist: ('route' | 'gcp' | 'base')[] = [];
  const previousBases: (typeof m.plan.base)[] = [];
  if (!m.plan.route.length) m.plan.route.push({ ...GATE });
  const paintMethod = () => {
    $('planMethod').querySelectorAll<HTMLButtonElement>('button').forEach(button => button.classList.toggle('on', button.dataset.v === m.plan.method));
    const gcpButton = $('planMode').querySelector<HTMLButtonElement>('[data-v="gcp"]')!;
    gcpButton.hidden = m.plan.method !== 'GCP';
    $('planMode').querySelector<HTMLButtonElement>('[data-v="base"]')!.hidden = m.plan.method !== 'RTK';
    if ((mode === 'gcp' && m.plan.method !== 'GCP') || (mode === 'base' && m.plan.method !== 'RTK')) mode = 'route';
    $('planMode').querySelectorAll<HTMLButtonElement>('button').forEach(button => button.classList.toggle('on', button.dataset.v === mode));
  };
  $('planMethod').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => { m.plan.method = b.dataset.v as 'GCP'; paintMethod(); draw(); }));
  paintMethod();

  const fit = () => {
    const r = cv.parentElement!.getBoundingClientRect();
    cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio;
    const s = Math.min(cv.width / topImage!.width, cv.height / topImage!.height);
    return { s, ox: (cv.width - topImage!.width * s) / 2, oy: (cv.height - topImage!.height * s) / 2 };
  };
  let T = fit();
  const toPx = (x: number, z: number) => ({ x: T.ox + ((x - VIEW.x0) / (VIEW.x1 - VIEW.x0)) * topImage!.width * T.s, y: T.oy + ((z - VIEW.z0) / (VIEW.z1 - VIEW.z0)) * topImage!.height * T.s });
  const toWorld = (px: number, py: number) => ({ x: VIEW.x0 + ((px - T.ox) / (topImage!.width * T.s)) * (VIEW.x1 - VIEW.x0), z: VIEW.z0 + ((py - T.oy) / (topImage!.height * T.s)) * (VIEW.z1 - VIEW.z0) });

  function draw() {
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(topImage!, T.ox, T.oy, topImage!.width * T.s, topImage!.height * T.s);
    const d = devicePixelRatio;
    // Estimated horizontal visibility along the planned path, clipped by walls.
    const coverage = new Path2D();
    const scanRay = new THREE.Raycaster();
    scanRay.far = Math.min(m.device.slam!.maxRange, 12);
    for (let index = 1; index < m.plan.route.length; index++) {
      const from = m.plan.route[index - 1], to = m.plan.route[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 2));
      for (let step = 0; step <= steps; step++) {
        const fraction = step / steps;
        const x = from.x + (to.x - from.x) * fraction, z = from.z + (to.z - from.z) * fraction;
        const height = groundAt(ctx, x, z) + m.device.slam!.poleHeight;
        for (let angle = 0; angle <= 64; angle++) {
          const theta = angle * Math.PI * 2 / 64;
          scanRay.set(new THREE.Vector3(x, height, z), new THREE.Vector3(Math.cos(theta), 0, Math.sin(theta)));
          const distance = scanRay.intersectObject(ctx.site, true)[0]?.distance ?? scanRay.far;
          const point = toPx(x + Math.cos(theta) * distance, z + Math.sin(theta) * distance);
          if (angle === 0) coverage.moveTo(point.x, point.y); else coverage.lineTo(point.x, point.y);
        }
        coverage.closePath();
      }
    }
    g.fillStyle = '#46c49a35'; g.fill(coverage);
    // route
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [col, wid] of [['#0b0b0b', 9], ['#b8f03c', 5]] as const) {
      g.strokeStyle = col; g.lineWidth = wid * d; g.beginPath();
      m.plan.route.forEach((p, i) => { const q = toPx(p.x, p.z); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.stroke();
    }
    // arrows along route
    g.fillStyle = '#0b0b0b';
    for (let i = 1; i < m.plan.route.length; i++) {
      const a = toPx(m.plan.route[i - 1].x, m.plan.route[i - 1].z), b = toPx(m.plan.route[i].x, m.plan.route[i].z);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, ang = Math.atan2(b.y - a.y, b.x - a.x);
      g.save(); g.translate(mx, my); g.rotate(ang); g.beginPath(); g.moveTo(7 * d, 0); g.lineTo(-5 * d, -5 * d); g.lineTo(-5 * d, 5 * d); g.fill(); g.restore();
    }
    const s0 = toPx(GATE.x, GATE.z);
    g.fillStyle = '#0b0b0b'; g.fillRect(s0.x - 9 * d, s0.y - 9 * d, 18 * d, 18 * d);
    g.fillStyle = '#fff'; g.font = `${11 * d}px IBM Plex Sans Arabic`; g.textAlign = 'center'; g.fillText('بداية', s0.x, s0.y + 24 * d);
    // GCPs
    for (const p of m.plan.method === 'GCP' ? m.plan.gcps : []) {
      const q = toPx(p.x, p.z);
      g.fillStyle = '#fff'; g.strokeStyle = '#0b0b0b'; g.lineWidth = 2 * d;
      g.beginPath(); g.moveTo(q.x, q.y - 11 * d); g.lineTo(q.x + 10 * d, q.y + 7 * d); g.lineTo(q.x - 10 * d, q.y + 7 * d); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#0b0b0b'; g.font = `600 ${12 * d}px IBM Plex Mono`; g.fillText(p.id, q.x, q.y - 15 * d);
    }
    if (m.plan.method === 'RTK' && m.plan.base) {
      const b = m.plan.base, q = toPx(b.x, b.z);
      // Radio range ring, then a tripod mark, then a label with a halo so it reads on any floor colour.
      g.strokeStyle = '#237aff'; g.setLineDash([4 * d, 4 * d]); g.lineWidth = 1.5 * d;
      g.beginPath(); g.arc(q.x, q.y, 22 * d, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#237aff'; g.strokeStyle = '#0b0b0b'; g.lineWidth = 2 * d;
      g.beginPath(); g.arc(q.x, q.y, 9 * d, 0, Math.PI * 2); g.fill(); g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 2 * d; g.beginPath();
      g.moveTo(q.x, q.y - 5 * d); g.lineTo(q.x - 4.5 * d, q.y + 4.5 * d); g.moveTo(q.x, q.y - 5 * d); g.lineTo(q.x + 4.5 * d, q.y + 4.5 * d); g.moveTo(q.x, q.y - 5 * d); g.lineTo(q.x, q.y + 5 * d); g.stroke();
      g.font = `700 ${12 * d}px IBM Plex Mono`; g.lineWidth = 4 * d; g.strokeStyle = '#0b0b0b'; g.fillStyle = '#fff';
      g.strokeText('BASE-01', q.x, q.y - 15 * d); g.fillText('BASE-01', q.x, q.y - 15 * d);
      $('planBaseInfo').textContent = `● BASE-01 · E ${b.e.toFixed(3)} · N ${b.n.toFixed(3)} · H ${b.h.toFixed(3)} · ${BASE_RADIO.frequency} MHz ${BASE_RADIO.protocol}`;
    } else $('planBaseInfo').textContent = '';
    const r = analysePlan(m.plan.route, m.plan.gcps, m.world.area, m.plan.method, m.prep.mount, m.world.areas, m.world.hullMin);
    $('planStats').innerHTML = `<div><dt>طول المسار</dt><dd>${r.length.toFixed(0)} m</dd></div><div><dt>الوقت المتوقع</dt><dd>${fmtTime(r.time)}</dd></div>
      ${m.plan.method === 'GCP' ? `<div><dt>نقاط التحكم</dt><dd>${r.gcps}</dd></div>` : ''}<div><dt>الذاكرة</dt><dd>${((r.time / 60) * m.device.slam!.mbPerMin).toFixed(0)} MB</dd></div>`;
    $('planWarn').innerHTML = r.warnings.map((w) => `<li class="${w.ok ? 'good' : ''}">${w.text}</li>`).join('');
  }

  cv.onclick = (e) => {
    const r = cv.getBoundingClientRect();
    const p = toWorld((e.clientX - r.left) * devicePixelRatio, (e.clientY - r.top) * devicePixelRatio);
    if (p.x < VIEW.x0 || p.x > VIEW.x1 || p.z < VIEW.z0 || p.z > VIEW.z1) return;
    if (mode === 'route') m.plan.route.push(p);
    else if (mode === 'base') {
      const y = groundAt(ctx, p.x, p.z);
      const roof = ctx.walls.raycastFirst(new THREE.Ray(new THREE.Vector3(p.x, y + .3, p.z), new THREE.Vector3(0, 1, 0)), THREE.DoubleSide);
      if (roof && roof.distance < 20) { ctx.toast('اختر موقعًا مكشوفًا للمحطة.'); return; }
      previousBases.push(m.plan.base); m.plan.base = trainingBase(p.x, y, p.z);
    } else {
      const y = groundAt(ctx, p.x, p.z);
      m.plan.gcps.push({ reference: toCrs({ ...p, y }), id: `GCP${m.plan.gcps.length + 1}`, x: p.x, z: p.z, y });
    }
    hist.push(mode); draw();
  };
  $('planMode').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    mode = b.dataset.v as typeof mode; $('planMode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  // Suggested route + control layout, shown once per plan as a popup and on demand from the side panel.
  const suggestion = SUGGESTED[m.world.id], suggestDialog = $<HTMLDialogElement>('suggestDialog');
  $('planSuggest').hidden = !suggestion;
  const showSuggestion = () => {
    if (!suggestion) return;
    $('suggestMap').innerHTML = suggestionSvg(m.world, suggestion, m.plan.method);
    $('suggestWhy').innerHTML = suggestion.why.map(t => `<li>${t}</li>`).join('');
    if (!suggestDialog.open) suggestDialog.showModal();
  };
  $('planSuggest').onclick = showSuggestion;
  $('suggestClose').onclick = $('suggestDismiss').onclick = () => suggestDialog.close();
  $('suggestApply').onclick = () => {
    if (!suggestion) return;
    m.plan.route = suggestion.route.map(p => ({ ...p }));
    m.plan.gcps = m.plan.method === 'GCP' ? suggestion.gcps.map((p, i) => { const y = groundAt(ctx, p.x, p.z); return { reference: toCrs({ ...p, y }), id: `GCP${i + 1}`, x: p.x, z: p.z, y }; }) : [];
    if (m.plan.method === 'RTK') m.plan.base = trainingBase(suggestion.base.x, groundAt(ctx, suggestion.base.x, suggestion.base.z), suggestion.base.z);
    hist.length = 0; previousBases.length = 0;
    suggestDialog.close(); draw();
  };
  if (suggestion && m.plan.route.length <= 1) showSuggestion();
  $('planUndo').onclick = () => {
    const k = hist.pop();
    if (k === 'route' && m.plan.route.length > 1) m.plan.route.pop();
    if (k === 'gcp') m.plan.gcps.pop();
    if (k === 'base') m.plan.base = previousBases.pop();
    draw();
  };
  $('planClear').onclick = () => { m.plan.route = [{ ...GATE }]; m.plan.gcps = []; m.plan.checkPointId = undefined; m.plan.base = undefined; hist.length = 0; previousBases.length = 0; draw(); };
  $('toField').onclick = () => { if (m.plan.method === 'RTK' && !m.plan.base) { ctx.toast('حدد مكان Base على الخريطة أولًا.'); return; } void saveProject(m).catch(() => ctx.toast('تعذّر حفظ الخطة')); ctx.go('field'); };
  window.onresize = () => { T = fit(); draw(); };
  requestAnimationFrame(() => { T = fit(); draw(); });
}

const down = new THREE.Raycaster();
/** Walkable height under (x,z), searching down from fromY (feet + step height in the field; above the ground floor elsewhere). */
export function groundAt(ctx: Ctx, x: number, z: number, fromY = 2.5) {
  down.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0)); down.far = fromY + 2; down.firstHitOnly = true;
  const hit = down.intersectObjects(ctx.surfaces, false)[0];
  return hit ? hit.point.y : 0;
}

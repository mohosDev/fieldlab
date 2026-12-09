// Planning: draw the walking route and place control points on a top view of the site.
import * as THREE from 'three';
import { $, fmtTime, type Ctx } from '../app/ctx';
import { hullCoverage } from '../core/slam/georef';
import { WORLDS_BY_DEVICE, type Area } from '../devices/catalog';

const DEFAULT_AREAS = WORLDS_BY_DEVICE.slam[0].areas;


export interface PlanReport { length: number; time: number; closed: boolean; indoor: boolean; gcps: number; hull: number; farGcps: string[]; warnings: { ok: boolean; text: string }[] }

export function analysePlan(route: { x: number; z: number }[], gcps: { id: string; x: number; z: number }[], area: number, method: 'LOCAL' | 'GCP' | 'RTK' = 'GCP', mount: string | null = 'handheld', areas: Area[] = DEFAULT_AREAS, hullMin = 0.35): PlanReport {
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
    w.push(gcps.length >= 4 ? { ok: true, text: `${gcps.length} نقاط تحكم ✓` } : { ok: false, text: `محتاج على الأقل 4 نقاط تحكم (عندك ${gcps.length}).` });
    if (gcps.length >= 3) w.push(hull >= hullMin ? { ok: true, text: `توزيع النقاط بيغطي ${(hull * 100).toFixed(0)}% من المنطقة ✓` } : { ok: false, text: `النقاط متجمعة: بتغطي ${(hull * 100).toFixed(0)}% بس. وزّعها على الأطراف.` });
    if (farGcps.length) w.push({ ok: false, text: `النقاط ${farGcps.join('، ')} بعيدة عن المسار، مش هتعدي عليها.` });
  } else if (method === 'RTK') {
    w.push(mount === 'backpack' ? { ok: true, text: 'RTK على الظهر (backpack) ✓' } : { ok: false, text: 'RTK محتاج الجهاز على الظهر عشان هوائي الـ GNSS. ارجع التجهيز وغيّر طريقة الشيل.' });
    if (indoor) w.push({ ok: false, text: 'جوه المبنى مفيش FIX: الدريفت هيرجع لحد ما تطلع. قصّر الجزء الداخلي واقفله بـ loop.' });
  } else w.push({ ok: false, text: 'LOCAL مش هيدّي إحداثيات المشروع، والبريفنج طالبها.' });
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
  let mode: 'route' | 'gcp' = 'route';
  const hist: ('route' | 'gcp')[] = [];
  if (!m.plan.route.length) m.plan.route.push({ ...GATE });
  const paintMethod = () => $('planMethod').querySelectorAll<HTMLButtonElement>('button').forEach((x) => x.classList.toggle('on', x.dataset.v === m.plan.method));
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
    for (const p of m.plan.gcps) {
      const q = toPx(p.x, p.z);
      g.fillStyle = '#fff'; g.strokeStyle = '#0b0b0b'; g.lineWidth = 2 * d;
      g.beginPath(); g.moveTo(q.x, q.y - 11 * d); g.lineTo(q.x + 10 * d, q.y + 7 * d); g.lineTo(q.x - 10 * d, q.y + 7 * d); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#0b0b0b'; g.font = `600 ${12 * d}px IBM Plex Mono`; g.fillText(p.id, q.x, q.y - 15 * d);
    }
    const r = analysePlan(m.plan.route, m.plan.gcps, m.world.area, m.plan.method, m.prep.mount, m.world.areas, m.world.hullMin);
    $('planStats').innerHTML = `<div><dt>طول المسار</dt><dd>${r.length.toFixed(0)} m</dd></div><div><dt>الوقت المتوقع</dt><dd>${fmtTime(r.time)}</dd></div>
      <div><dt>نقاط التحكم</dt><dd>${r.gcps}</dd></div><div><dt>الذاكرة</dt><dd>${((r.time / 60) * m.device.slam!.mbPerMin).toFixed(0)} MB</dd></div>`;
    $('planWarn').innerHTML = r.warnings.map((w) => `<li class="${w.ok ? 'good' : ''}">${w.text}</li>`).join('');
  }

  cv.onclick = (e) => {
    const r = cv.getBoundingClientRect();
    const p = toWorld((e.clientX - r.left) * devicePixelRatio, (e.clientY - r.top) * devicePixelRatio);
    if (mode === 'route') m.plan.route.push(p);
    else m.plan.gcps.push({ id: `GCP${m.plan.gcps.length + 1}`, x: p.x, z: p.z, y: groundAt(ctx, p.x, p.z) });
    hist.push(mode); draw();
  };
  $('planMode').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    mode = b.dataset.v as typeof mode; $('planMode').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('planUndo').onclick = () => { const k = hist.pop(); if (k === 'route' && m.plan.route.length > 1) m.plan.route.pop(); if (k === 'gcp') m.plan.gcps.pop(); draw(); };
  $('planClear').onclick = () => { m.plan.route = [{ ...GATE }]; m.plan.gcps = []; hist.length = 0; draw(); };
  $('toField').onclick = () => ctx.go('field');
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

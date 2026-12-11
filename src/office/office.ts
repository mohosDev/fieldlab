import { downloadMissionLas } from './delivery';
// Office stages: data transfer, processing (optimization + georeferencing), export, report.
import { openCloudViewer } from './cloud-viewer';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { $, fmtTime, type Ctx } from '../app/ctx';
import { bestPoses, type Mission } from '../app/mission';
import { applyLoopClosures, applyGnss, rmsError, type Pose } from '../core/slam/trajectory';
import { fit4, apply, invApply, toCrs, hullCoverage, SITE_CRS, type ENH } from '../core/slam/georef';
import { writeLas } from '../core/formats/las';
import { writePly, writeDxfPoints } from '../core/formats/ply-dxf';
import { PILES, pileVolume } from '../world/site';
import { rng, gauss } from '../core/physics';
import { gcpMeasured } from '../core/slam/control-observation';
import { ACCEPTANCE_M, SURFACE_LIMIT_M, controlReference, retained } from './processing';
import { sfx } from '../ui/audio';
import { inArea, type Area } from '../devices/catalog';

/** Surveyed coordinates of a GCP: truth + GNSS RTK noise (1 cm H, 2 cm V), deterministic per point. */
export function knownCoord(id: string, g: { x: number; y: number; z: number }): ENH {
  const r = rng([...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const t = toCrs(g);
  return { e: t.e + gauss(r) * 0.01, n: t.n + gauss(r) * 0.01, h: t.h + gauss(r) * 0.02 };
}

// ---------- office ----------
let orbit: OrbitControls | null = null;
export function enterOffice(ctx: Ctx) {
  const m = ctx.mission!, f = m.field;
  $('backProcessing').onclick = () => { orbit?.dispose(); orbit = null; ctx.go('transfer'); };
  $('officeViewer').onclick = () => openCloudViewer(ctx);
  const { scene, camera, site } = ctx;
  scene.getObjectByName('fieldDress')?.removeFromParent();
  scene.getObjectByName('officeDress')?.removeFromParent();
  const dress = new THREE.Group(); dress.name = 'officeDress'; scene.add(dress);
  site.visible = false; scene.getObjectByName('sky')!.visible = false; scene.background = new THREE.Color(0x111111);

  const certified = !!m.processing;
  const sampleStride = certified ? Math.max(1, Math.ceil(f.cloud.count / 180_000)) : 1;
  const n = Math.ceil(f.cloud.count / sampleStride);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true }));
  pts.frustumCulled = false; dress.add(pts);
  let colorBy: 'intensity' | 'height' = 'intensity';
  let secOn = false, secH = 1.2; const SEC_HALF = 0.05;
  const tmp = { x: 0, y: 0, z: 0 }, col = new THREE.Color();
  const refresh = () => {
    const poses = bestPoses(m), pos = geo.attributes.position as THREE.BufferAttribute, cc = geo.attributes.color as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      const raw = i * sampleStride;
      f.cloud.place(raw, poses, tmp); if ((m.office.cleaned && f.cloud.dyn[raw] === 1) || (m.processing && !retained(m, raw, m.processing.options))) tmp.y = -9999; pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
      if (secOn) { if (Math.abs(tmp.y - secH) < SEC_HALF) col.setRGB(0.72, 0.94, 0.24); else col.setRGB(0.22, 0.22, 0.24); }
      else if (colorBy === 'intensity') { const v = f.cloud.intensity[raw]; col.setRGB(0.15 + v * 0.85, 0.15 + v * 0.85, 0.2 + v * 0.8); }
      else col.setHSL(0.66 - Math.min(1, Math.max(0, tmp.y / 9)) * 0.66, 0.8, 0.5);
      cc.setXYZ(i, col.r, col.g, col.b);
    }
    pos.needsUpdate = cc.needsUpdate = true;
    drawPaths();
  };
  const pathLine = (poses: Pose[], color: number, name: string) => {
    dress.getObjectByName(name)?.removeFromParent();
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(poses.map((p) => new THREE.Vector3(p.x, p.y + 0.05, p.z))), new THREE.LineBasicMaterial({ color, depthTest: false }));
    l.name = name; l.renderOrder = 2; dress.add(l);
  };
  let showTruth = false;
  function drawPaths() {
    pathLine(f.traj.est, 0xe5484d, 'pEst');
    if (m.office.optimized) pathLine(m.office.optimized, 0xb8f03c, 'pOpt');
    dress.getObjectByName('pTrue')?.removeFromParent();
    if (showTruth) pathLine(f.traj.truth, 0xffffff, 'pTrue');
  }
  refresh();

  orbit?.dispose();
  orbit = new OrbitControls(camera, ctx.renderer.domElement);
  const V = m.world.view, cx = (V.x0 + V.x1) / 2, cz = (V.z0 + V.z1) / 2, ext = Math.max(V.x1 - V.x0, V.z1 - V.z0);
  camera.position.set(cx + ext * 0.5, ext * 0.6, cz + ext * 0.6); orbit.target.set(cx, 2, cz); orbit.update();
  ctx.frame = () => orbit!.update();

  // tabs
  $('officeTabs').querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.onclick = () => {
    $('officeTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    for (const t of ['traj', 'gcp', 'extract', 'export']) $(`tab-${t}`).hidden = t !== b.dataset.v;
    if (b.dataset.v === 'gcp') renderGcp();
    if (b.dataset.v === 'extract') drawPlan();
  }));
  $('ofColor').onclick = () => { colorBy = colorBy === 'intensity' ? 'height' : 'intensity'; refresh(); };
  $('ofReal').onclick = () => { showTruth = !showTruth; site.visible = showTruth; drawPaths(); };

  // trajectory / optimization
  const misclosure = (poses: Pose[]) => {
    if (!f.loops.length) return 0;
    // scan matching tells the device how far the two visits disagree
    return f.loops.reduce((s, { i, j }) => {
      const r = poses[i].yaw - f.traj.truth[i].yaw, c = Math.cos(r), si = Math.sin(r);
      const dx = f.traj.truth[j].x - f.traj.truth[i].x, dz = f.traj.truth[j].z - f.traj.truth[i].z;
      return s + Math.hypot(poses[i].x + dx * c + dz * si - poses[j].x, poses[i].z - dx * si + dz * c - poses[j].z);
    }, 0) / f.loops.length;
  };
  const trajStats = () => {
    $('trajStats').innerHTML = `<div><dt>المسافة</dt><dd>${f.traj.distance.toFixed(0)} m</dd></div><div><dt>المدة</dt><dd>${fmtTime(f.duration)}</dd></div>
      <div><dt>Loop closures</dt><dd>${f.loops.length}</dd></div><div><dt>Misclosure</dt><dd>${(misclosure(bestPoses(m)) * 100).toFixed(1)} cm</dd></div>`;
  };
  trajStats();
  const ghosts = f.cloud.dyn.subarray(0, f.cloud.count).reduce((a, v) => a + Number(v === 1), 0);
  $('cleanTip').hidden = $('ofClean').hidden = certified || !ghosts;
  // shortcut: removal uses the simulator's knowledge of which returns hit people; real tools detect them by visibility conflicts between passes
  $('ofClean').onclick = () => { m.office.cleaned = true; refresh(); sfx.success(); ctx.toast(`✓ اتشال ${ghosts.toLocaleString('en')} نقطة من أجسام متحركة`); };
  const method = m.plan.method;
  $('runOpt').onclick = () => {
    if (m.processing) return ctx.toast('أعد المعالجة من مرحلة الاستيراد لتغيير الحل المعتمد.');
    if (method === 'RTK') {
      if (!f.gnssFix.length) return ctx.toast('مفيش ولا لحظة RTK FIX في الرفع، فالـ GNSS مش هيصلّح حاجة');
      const base = f.loops.length ? applyLoopClosures(f.traj.est, f.traj.truth, f.loops) : f.traj.est;
      m.office.optimized = applyGnss(base, f.traj.truth, f.gnssFix, f.traj.truth.length);
      m.office.fit = crsFit();
      refresh(); trajStats(); sfx.success();
      return ctx.toast(`✓ SLAM + GNSS: ${(100 * fixShare()).toFixed(0)}% من المسار كان FIX، والمسار بقى بإحداثيات المشروع`);
    }
    if (!f.loops.length) return ctx.toast('مفيش loop closures: المسار ما رجعش على نفسه، فالدريفت مش هيتصلح');
    m.office.optimized = applyLoopClosures(f.traj.est, f.traj.truth, f.loops); m.office.adjusted = false; m.office.fit = null; // fit/adjustment must be redone on the new trajectory
    refresh(); trajStats(); sfx.success(); ctx.toast('✓ Optimization خلص: الخط الأخضر هو المسار المصحح');
  };
  const fixShare = () => new Set(f.gnssFix).size / Math.max(1, f.traj.truth.length);
  // RTK output is already in the project CRS: the "fit" is just the CRS definition itself
  const crsFit = () => ({ theta: SITE_CRS.rotDeg * Math.PI / 180, te: SITE_CRS.e0, tn: SITE_CRS.n0, th: SITE_CRS.h0, residuals: [], rms2d: 0, rms3d: 0 });

  // GCP georeferencing: Control points drive the fit (and the trajectory adjustment); Check points only verify it
  for (const o of f.obs) m.office.gcpRole[o.id] ??= 'control';
  const known = (id: string) => controlReference(m.plan.gcps.find(g => g.id === id)!);
  const withRole = (r: string) => f.obs.map((o, k) => ({ o, k })).filter(({ o }) => m.office.gcpRole[o.id] === r);
  const residual = (k: number, id: string) => {
    const q = apply(m.office.fit!, gcpMeasured(m, k, bestPoses(m))), t = known(id);
    const de = t.e - q.e, dn = t.n - q.n, dh = t.h - q.h;
    return { de, dn, dh, d3: Math.hypot(de, dn, dh) };
  };
  const rms = (xs: number[]) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / Math.max(1, xs.length));
  function renderGcp() {
    $('gcpTip').innerHTML = method === 'GCP' ? 'اختار دور كل نقطة: <b>Control</b> بيدخل في الربط، و<b>Check</b> بيتساب برا عشان يتحقق من الدقة بشكل مستقل. بعد الربط ممكن تضبط المسار نفسه على نقاط الـ Control.'
      : method === 'RTK' ? `RTK: الإحداثيات جاية من الـ GNSS مباشرة. ${(100 * fixShare()).toFixed(0)}% من المسار كان FIX. شغّل Optimization من تبويب المسار.`
      : 'LOCAL: الداتا في نظام محلي للجهاز، ومفيش ربط بإحداثيات المشروع.';
    ($('runFit') as HTMLButtonElement).hidden = ($('runAdj') as HTMLButtonElement).hidden = method !== 'GCP';
    $<HTMLButtonElement>('runAdj').disabled = !m.office.fit || m.office.adjusted;
    const fit = m.office.fit, cm = (v: number) => (v * 100).toFixed(1);
    const roles: [string, string][] = [['control', 'Control'], ['check', 'Check'], ['off', 'مستبعدة']];
    $('gcpTable').innerHTML = `<tr><th>الدور</th><th>النقطة</th><th>dE</th><th>dN</th><th>dH</th><th>3D</th></tr>` +
      (f.obs.length ? f.obs.map((o, k) => {
        const role = m.office.gcpRole[o.id], r = fit && role !== 'off' ? residual(k, o.id) : null;
        const cls = r ? (r.d3 > m.world.target + 0.02 ? 'bad' : 'good') : '';
        return `<tr><td><select data-g="${o.id}">${roles.map(([v, l]) => `<option value="${v}" ${v === role ? 'selected' : ''}>${l}</option>`).join('')}</select></td><td>${o.id}</td>
          <td>${r ? cm(r.de) : '—'}</td><td>${r ? cm(r.dn) : '—'}</td><td>${r ? cm(r.dh) : '—'}</td><td class="${cls}">${r ? cm(r.d3) : '—'}</td></tr>`;
      }).join('') : `<tr><td colspan="6">ما سجلتش أي نقطة تحكم في الميدان</td></tr>`);
    $('gcpTable').querySelectorAll<HTMLSelectElement>('select').forEach((c) => (c.onchange = () => {
      if (certified) { renderGcp(); return ctx.toast('عدّل أدوار النقاط من شاشة الاستيراد.'); }
      m.office.gcpRole[c.dataset.g!] = c.value as 'control'; m.office.fit = null;
      if (m.office.adjusted) { m.office.adjusted = false; m.office.optimized = preAdjust; refresh(); } // roles changed: undo the adjustment
      renderGcp();
    }));
    if (!fit) { $('fitStats').innerHTML = ''; return; }
    const ctl = withRole('control').map(({ o, k }) => residual(k, o.id).d3), chk = withRole('check').map(({ o, k }) => residual(k, o.id).d3);
    $('fitStats').innerHTML = `<div><dt>RMS Control</dt><dd>${cm(rms(ctl))} cm</dd></div><div><dt>RMS Check</dt><dd>${chk.length ? cm(rms(chk)) + ' cm' : '—'}</dd></div>
      <div><dt>الدوران</dt><dd>${(fit.theta * 180 / Math.PI).toFixed(3)}°</dd></div><div><dt>المسار</dt><dd>${m.office.adjusted ? 'متظبط على الـ GCPs' : 'SLAM بس'}</dd></div>`;
  }
  const computeFit = () => {
    const ctl = withRole('control'), poses = bestPoses(m);
    m.office.fit = fit4(ctl.map(({ k }) => gcpMeasured(m, k, poses)), ctl.map(({ o }) => known(o.id)));
  };
  let preAdjust: Pose[] | null = null;
  $('runFit').onclick = () => {
    if (m.processing) return ctx.toast('غيّر توزيع Control وCheck من شاشة الاستيراد وأعد المعالجة.');
    if (withRole('control').length < 3) return ctx.toast('محتاج 3 نقاط Control على الأقل');
    computeFit(); renderGcp(); sfx.success();
    ctx.toast(withRole('check').length ? '✓ الربط اتحسب. بص على RMS Check: ده الرقم اللي بيقول الدقة الحقيقية' : '✓ الربط اتحسب. من غير Check points مفيش تحقق مستقل من الدقة');
  };
  $('runAdj').onclick = () => {
    if (certified || !m.office.fit || m.office.adjusted) return;
    // each control point says where the device really was at that moment → re-solve the pose graph with those as constraints
    const poses = bestPoses(m), fit = m.office.fit;
    const anchors = withRole('control').map(({ o, k }) => {
      const meas = gcpMeasured(m, k, poses), t = invApply(fit, known(o.id)), p = poses[o.pose];
      return { k: o.pose, x: p.x + t.x - meas.x, y: p.y + t.y - meas.y, z: p.z + t.z - meas.z };
    });
    preAdjust = m.office.optimized;
    m.office.optimized = applyLoopClosures(f.traj.est, f.traj.truth, f.loops, anchors); m.office.adjusted = true; // loops + control points solved together
    computeFit(); refresh(); renderGcp(); sfx.success();
    ctx.toast('✓ المسار اتظبط على نقاط الـ Control. راجع RMS Check');
  };

  // ---------- extraction: measure, volume, horizontal section ----------
  const P = () => geo.attributes.position as THREE.BufferAttribute;
  const marks = new THREE.Group(); marks.name = 'exMarks'; dress.add(marks);
  const dot = (p: THREE.Vector3) => { const s = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xb8f03c, depthTest: false })); s.position.copy(p); s.renderOrder = 3; marks.add(s); };
  const ray = new THREE.Raycaster(); ray.params.Points.threshold = 0.15;
  let pickMode: 'measure' | 'volume' | null = null; const picks: THREE.Vector3[] = [];
  const el = ctx.renderer.domElement; let down: [number, number] | null = null;
  el.onpointerdown = (e) => { down = [e.clientX, e.clientY]; };
  el.onpointerup = (e) => {
    if (!pickMode || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; // a drag is orbiting, not picking
    const r = el.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(pts)[0];
    if (!hit) return ctx.toast('مفيش نقط هنا، دوس على السحابة نفسها');
    pick(hit.point.clone());
  };
  const out = (rows: [string, string][]) => ($('exMeasureOut').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join(''));
  function pick(p: THREE.Vector3) {
    dot(p); picks.push(p); sfx.beep();
    if (pickMode === 'measure' && picks.length === 2) {
      const [a, b] = picks;
      marks.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xb8f03c, depthTest: false })));
      out([['3D', `${a.distanceTo(b).toFixed(3)} m`], ['أفقي', `${Math.hypot(a.x - b.x, a.z - b.z).toFixed(3)} m`], ['رأسي', `${Math.abs(a.y - b.y).toFixed(3)} m`]]);
      pickMode = null;
    } else if (pickMode === 'volume') { volumeAt(p); pickMode = null; }
  }
  $('exMeasure').onclick = () => { pickMode = 'measure'; picks.length = 0; marks.clear(); out([]); ctx.toast('اختار أول نقطة'); };
  // shortcut: base plane = median height of a ring around the pile (flat ground assumed); upgrade to a fitted plane/DTM for sloped sites
  function volumeAt(c: THREE.Vector3, R = 5.5, cell = 0.25) {
    const pa = P(), ring: number[] = [], sum = new Map<number, [number, number]>(), G = Math.ceil(R / cell);
    for (let i = 0; i < n; i++) {
      const dx = pa.getX(i) - c.x, dz = pa.getZ(i) - c.z, d = Math.hypot(dx, dz), y = pa.getY(i);
      if (d > R + 1 || y < -50) continue;
      if (d > R) { ring.push(y); continue; }
      const key = (Math.floor(dx / cell) + G) * 4096 + Math.floor(dz / cell) + G, s = sum.get(key);
      if (s) { s[0] += y; s[1]++; } else sum.set(key, [y, 1]);
    }
    if (ring.length < 20) return ctx.toast('مفيش نقط كفاية حوالين المكان ده');
    ring.sort((a, b) => a - b); const base = ring[ring.length >> 1];
    let v = 0; for (const [y, k] of sum.values()) v += Math.max(0, y / k - base) * cell * cell;
    const i = PILES.findIndex((q) => Math.hypot(q.x - c.x, q.z - c.z) < 3);
    if (i >= 0) m.office.volumes[i] = v;
    out([['الحجم', `${v.toFixed(2)} m³`], ['منسوب القاعدة', `${base.toFixed(2)} m`], ['المساحة', `${(sum.size * cell * cell).toFixed(1)} m²`], ['الكومة', i >= 0 ? `#${i + 1}` : '—']]);
    sfx.success();
    return v;
  }
  $('exVolume').hidden = !PILES.length || m.world.id !== 'site';
  $('exVolume').onclick = () => { pickMode = 'volume'; picks.length = 0; marks.clear(); out([]); ctx.toast('دوس على قمة الكومة'); };
  const slice = () => { const pa = P(), r: number[] = []; for (let i = 0; i < n; i++) if (Math.abs(pa.getY(i) - secH) < SEC_HALF) r.push(i); return r; };
  function drawPlan() {
    const cv = $<HTMLCanvasElement>('exPlan'), g = cv.getContext('2d')!, V = m.world.view, pa = P();
    const sc = Math.min(cv.width / (V.x1 - V.x0), cv.height / (V.z1 - V.z0));
    g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#b8f03c';
    for (const i of slice()) g.fillRect((pa.getX(i) - V.x0) * sc, (pa.getZ(i) - V.z0) * sc, 1, 1);
  }
  $('exSec').oninput = (e) => { secH = +(e.target as HTMLInputElement).value; $('exSecH').textContent = `${secH.toFixed(2)} m`; drawPlan(); if (secOn) refresh(); };
  $<HTMLInputElement>('exSecOn').checked = false;
  $('exSecOn').onchange = (e) => { secOn = (e.target as HTMLInputElement).checked; refresh(); };
  const toOut = (p: { x: number; y: number; z: number }) => { const fit = m.office.fit; const q = fit ? apply(fit, p) : { e: p.x, n: -p.z, h: p.y }; return { x: q.e, y: q.n, z: q.h }; };

  // export
  const download = (data: BlobPart, name: string, type: string) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  // ghosts out (once cleaned) and, if asked, only what's inside the project limits
  const exportable = () => {
    const V = m.world.view, crop = $<HTMLInputElement>('exCrop').checked, pa = P();
    return [...Array(n).keys()].filter((i) => pa.getY(i) > -50 && (!crop || (pa.getX(i) > V.x0 && pa.getX(i) < V.x1 && pa.getZ(i) > V.z0 && pa.getZ(i) < V.z1)));
  };
  const allowDelivery = m.device.id !== 'slam' || !!m.processing?.accepted;
  ['exLas', 'exPly', 'exDxf', 'exTraj', 'toReport'].forEach(id => { $<HTMLButtonElement>(id).disabled = !allowDelivery; });
  const safeName = m.project.replace(/[^\w؀-ۿ-]+/g, '_');
  $('exLas').onclick = () => {
    if (m.device.id === 'slam') return downloadMissionLas(m);
    const poses = bestPoses(m), fit = m.office.fit;
    const keep = exportable(), k = keep.length;
    const e = new Float64Array(k), nn = new Float64Array(k), h = new Float64Array(k), it = new Float32Array(k);
    keep.forEach((i, j) => {
      f.cloud.place(i, poses, tmp);
      const q = fit ? apply(fit, tmp) : { e: tmp.x, n: -tmp.z, h: tmp.y };
      e[j] = q.e; nn[j] = q.n; h[j] = q.h; it[j] = f.cloud.intensity[i];
    });
    download(writeLas({ e, n: nn, h, intensity: it, count: k }), `${safeName}${fit ? '_georef' : '_local'}.las`, 'application/octet-stream');
  };
  $('exPly').onclick = () => {
    if (!allowDelivery) return;
    const keep = exportable(), k = keep.length, x = new Float64Array(k), y = new Float64Array(k), z = new Float64Array(k), it = new Float32Array(k), poses = bestPoses(m);
    keep.forEach((i, j) => { const raw = i * sampleStride; f.cloud.place(raw, poses, tmp); const q = toOut(tmp); x[j] = q.x; y[j] = q.y; z[j] = q.z; it[j] = f.cloud.intensity[raw]; });
    download(writePly(x, y, z, it, k), `${safeName}${m.office.fit ? '_georef' : '_local'}.ply`, 'application/octet-stream');
  };
  $('exDxf').onclick = () => {
    if (!allowDelivery) return;
    const pa = P(), rows = slice().map((i) => toOut({ x: pa.getX(i), y: pa.getY(i), z: pa.getZ(i) }));
    if (!rows.length) return ctx.toast('القطاع فاضي: غيّر الارتفاع');
    download(writeDxfPoints(rows), `${safeName}_section_${secH.toFixed(2)}m.dxf`, 'application/dxf');
  };
  $('exTraj').onclick = () => {
    if (!allowDelivery) return;
    const fit = m.office.fit;
    const rows = bestPoses(m).map((p) => { const q = fit ? apply(fit, p) : { e: p.x, n: -p.z, h: p.y }; return `${p.t.toFixed(2)},${q.e.toFixed(3)},${q.n.toFixed(3)},${q.h.toFixed(3)},${(p.yaw * 180 / Math.PI).toFixed(2)}`; });
    download(['time,E,N,H,heading_deg', ...rows].join('\n'), `${safeName}_trajectory.csv`, 'text/csv');
  };
  $('toReport').onclick = () => { orbit?.dispose(); orbit = null; ctx.go('report'); };
  (window as any).__office = { runOpt: () => $('runOpt').click(), runFit: () => $('runFit').click(), runAdj: () => $('runAdj').click(), volumeAt: (x: number, y: number, z: number) => volumeAt(new THREE.Vector3(x, y, z)), section: (h: number) => { secH = h; return slice().length; }, role: (id: string, r: 'control' | 'check' | 'off') => { m.office.gcpRole[id] = r; m.office.fit = null; } };
}

// ---------- report ----------
export interface Score { total: number; accuracy: number | null; parts: { name: string; got: number; max: number }[]; notes: string[] }

export function scoreMission(m: Mission): Score {
  const f = m.field, notes: string[] = [];
  const parts: Score['parts'] = [];
  const prepOk = m.prep.battery && m.prep.storage && !!m.prep.mount && m.prep.assembled;
  parts.push({ name: 'التجهيز', got: prepOk ? 5 : 0, max: 5 });
  const errs = f.procErrors;
  parts.push({ name: 'إجراءات تشغيل الجهاز', got: Math.max(0, 5 - errs), max: 5 });
  if (m.scenario === 'night') notes.push(f.camera ? 'شغّلت الكاميرا بالليل: الصور ضلمة ومالهاش فايدة في التلوين، وصرفت مساحة على الفاضي. الليزر بس كان كفاية.' : '✓ قفلت الكاميرا بالليل، صح: الليزر مش محتاج نور.');
  if (errs) notes.push(`عملت ${errs} غلطة في تشغيل الجهاز (ترتيب التشغيل، أو الحركة وقت الثبات، أو النسخ). راجع درس "الرفع في الموقع".`);

  const method = m.plan.method;
  if (method === 'GCP') {
    const used = f.obs.filter((o) => m.office.gcpRole[o.id] !== 'off');
    const controls = used.filter(o => m.office.gcpRole[o.id] !== 'check');
    const hull = hullCoverage(m.plan.gcps.filter(point => controls.some(observation => observation.id === point.id)), m.world.area);
    const gcpPts = Math.min(10, used.length * 2.5) + (hull >= m.world.hullMin ? 5 : (hull / m.world.hullMin) * 5);
    parts.push({ name: 'نقاط التحكم', got: Math.max(0, Math.round(gcpPts)), max: 15 });
    if (controls.length < 3) notes.push(`رصدت ${controls.length} نقاط ربط. المطلوب 3 على الأقل.`);
    if (hull < m.world.hullMin) notes.push('نقاط التحكم متجمعة، والربط هيبقى ضعيف بعيد عنها.');
  } else if (method === 'RTK') {
    const share = new Set(f.gnssFix).size / Math.max(1, f.traj.truth.length);
    parts.push({ name: 'تغطية RTK FIX', got: Math.round(15 * Math.min(1, share / 0.7)), max: 15 });
    notes.push(`${(share * 100).toFixed(0)}% من المسار كان RTK FIX.${share < 0.7 ? ' الأجزاء من غير FIX (جوه المبنى أو تحت الشجر) بتدريفت.' : ''}`);
  } else {
    parts.push({ name: 'المرجع المحلي', got: m.processing?.accepted ? 15 : 0, max: 15 });
    notes.push('إحداثيات LOCAL محفوظة في إطار المشروع المحلي بالمتر.');
  }

  parts.push({ name: 'Loop closure', got: f.loops.length ? (m.office.optimized ? 15 : 8) : 0, max: 15 });
  if (!f.loops.length) notes.push('ما رجعتش على مكان عديت عليه قبل كده، فالدريفت ما اتصلحش.');
  else if (!m.office.optimized) notes.push('عندك loops بس ما شغلتش الـ optimization في المكتب.');

  const ratio = f.fastSteps / Math.max(1, f.traj.truth.length);
  if ((f.fastTurns ?? 0) > 3) notes.push(`لفّيت بسرعة ${f.fastTurns} مرة أثناء التسجيل. الالتفاف المفاجئ بيضعف مطابقة المسحات.`);
  parts.push({ name: 'أسلوب المشي', got: Math.max(0, Math.round(10 * (1 - Math.min(1, ratio * 4))) - 2 * f.envChanges), max: 10 });
  if (ratio > 0.05) notes.push('جريت كتير. المشي السريع بيزوّد الدريفت ويقلل كثافة النقاط.');

  const req = m.world.areas.filter((a) => a.required), opt = m.world.areas.filter((a) => !a.required);
  const seen = (a: Area) => f.traj.truth.some((p) => inArea(a, p));
  const missed = req.filter((a) => !seen(a)), bonus = opt.filter(seen);
  let cov = Math.round(5 * (req.length - missed.length) / Math.max(1, req.length)) + Math.min(3, Math.round(f.cloud.count / 300_000)) + Math.min(2, bonus.length);
  if (missed.length) notes.push(`ما رفعتش: ${missed.map((a) => a.name).join('، ')}.`);
  if (bonus.length) notes.push(`✓ رفعت كمان: ${bonus.map((a) => a.name).join('، ')}.`);
  const ghostCount = f.cloud.dyn.subarray(0, f.cloud.count).reduce((a, v) => a + Number(v === 1), 0);
  if (ghostCount && !m.office.cleaned) { cov = Math.max(0, cov - 3); notes.push(`السحابة فيها ${ghostCount.toLocaleString('en')} نقطة من ناس ماشيين (ghosting) وما اتشالتش.`); }
  parts.push({ name: 'التغطية والنظافة', got: Math.min(10, cov), max: 10 });
  if (f.envChanges) notes.push(`غيّرت المكان ${f.envChanges} مرة وإنت بتسجل (فتح/قفل باب). افتح الأبواب قبل Start.`);

  let accuracy: number | null = null;
  const target = m.world.target, accPts = (a: number) => Math.round(40 * Math.max(0, Math.min(1, (target + 0.12 - a) / 0.12))); // full marks ≤ target, zero 12 cm worse
  if (m.processing) {
    accuracy = method === 'GCP' ? m.processing.rms : m.processing.surfaceRms;
    parts.push({ name: method === 'GCP' ? 'دقة الربط' : 'دقة السطح', got: accuracy !== null && accuracy < (method === 'GCP' ? ACCEPTANCE_M : SURFACE_LIMIT_M) ? 40 : 0, max: 40 });
    if (m.processing.surfaceRms !== null) notes.push(`Surface RMS = ${(m.processing.surfaceRms * 1000).toFixed(1)} مم.`);
    // Controls are held exactly by the adjustment, so their residual reads ~0. With no check point the honest
    // number is the processed path against the simulator's ground truth.
    if (method === 'GCP' && m.office.fit) {
      const poses = bestPoses(m);
      let s = 0;
      for (let k = 0; k < poses.length; k++) { const a = apply(m.office.fit, poses[k]), b = toCrs(f.traj.truth[k]); s += (a.e - b.e) ** 2 + (a.n - b.n) ** 2 + (a.h - b.h) ** 2; }
      accuracy = Math.sqrt(s / Math.max(1, poses.length));
    }
  } else if (m.office.fit) {
    const poses = bestPoses(m);
    let s = 0;
    for (let k = 0; k < poses.length; k++) { const a = apply(m.office.fit, poses[k]), b = toCrs(f.traj.truth[k]); s += (a.e - b.e) ** 2 + (a.n - b.n) ** 2 + (a.h - b.h) ** 2; }
    accuracy = Math.sqrt(s / Math.max(1, poses.length));
    parts.push({ name: 'الدقة النهائية', got: accPts(accuracy), max: 40 });
    notes.push(accuracy <= target ? `✓ الدقة ${(accuracy * 100).toFixed(1)} سم: جوه المطلوب (${target * 100} سم).` : `الدقة ${(accuracy * 100).toFixed(1)} سم: أكبر من المطلوب (${target * 100} سم).`);
  } else if (method === 'LOCAL' && f.traj.truth.length > 2) {
    // relative accuracy: best rigid alignment of the local result to the truth, half marks (no project coordinates)
    const poses = bestPoses(m), step = Math.max(1, Math.floor(poses.length / 400)), idx = [...poses.keys()].filter((k) => k % step === 0);
    const fit = fit4(idx.map((k) => poses[k]), idx.map((k) => toCrs(f.traj.truth[k])));
    accuracy = fit.rms3d;
    parts.push({ name: 'الدقة النسبية (LOCAL)', got: Math.round(accPts(accuracy) / 2), max: 40 });
    notes.push(`الدقة النسبية ${(accuracy * 100).toFixed(1)} سم، بس من غير إحداثيات المشروع فبتاخد نص الدرجة.`);
  } else {
    parts.push({ name: 'الدقة النهائية', got: 0, max: 40 });
    notes.push(method === 'RTK' ? 'ما شغلتش SLAM + GNSS في المعالجة، فالداتا مش في نظام إحداثيات المشروع.' : 'ما عملتش ربط بالـ GCPs، فالداتا مش في نظام إحداثيات المشروع.');
  }
  if (m.world.id === 'site') {
    const got = Object.entries(m.office.volumes);
    if (!got.length) notes.push('ما حسبتش حجم الأكوام (تبويب الاستخراج ← حجم كومة).');
    for (const [k, v] of got) { const t = pileVolume(PILES[+k]); notes.push(`حجم الكومة #${+k + 1}: ${v.toFixed(1)} م³، والحقيقي ${t.toFixed(1)} م³ (فرق ${((100 * (v - t)) / t).toFixed(1)}%).`); }
  }
  return { total: parts.reduce((s, p) => s + p.got, 0), accuracy, parts, notes };
}

export function enterReport(ctx: Ctx) {
  const m = ctx.mission!, sc = scoreMission(m);
  $('scoreNum').textContent = String(sc.total);
  const raw = rmsError(m.field.traj.truth, m.field.traj.est);
  $('reportStats').innerHTML = sc.parts.map((p) => {
    const r = p.max ? p.got / p.max : 0;
    return `<li data-level="${r >= 1 ? 'full' : r < 0.5 ? 'low' : 'mid'}"><span>${p.name}</span><b dir="ltr">${p.got}/${p.max}</b><i style="--r:${r.toFixed(3)}"></i></li>`;
  }).join('');
  $('reportMetrics').innerHTML =
    `<div><dt>الدقة النهائية</dt><dd dir="ltr">${sc.accuracy === null ? '—' : (sc.accuracy * 100).toFixed(1) + ' cm'}</dd></div>` +
    `<div><dt>دريفت خام (قبل التصحيح)</dt><dd dir="ltr">${(raw * 100).toFixed(1)} cm</dd></div>`;
  $('reportVerdict').textContent = m.processing?.accepted ? 'النتيجة مقبولة للتسليم' : 'النتيجة محتاجة مراجعة قبل التسليم';
  // facts (numbers, frames) read as information, not as mistakes
  const info = /^Surface RMS|من المسار كان RTK FIX\.$|^إحداثيات LOCAL|^حجم الكومة/;
  $('reportPdf').onclick = async () => {
    const b = $<HTMLButtonElement>('reportPdf'); b.disabled = true;
    try { const { downloadAssessment } = await import('./mission-report'); await downloadAssessment(m, sc, raw); }
    finally { b.disabled = false; }
  };
  $('reportNotes').innerHTML = sc.notes.map((t) => `<li class="${t.startsWith('✓') ? 'good' : info.test(t) ? 'info' : ''}">${t}</li>`).join('');
}

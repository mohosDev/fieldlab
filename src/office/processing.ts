import type { Mission } from '../app/mission';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { apply, fit4, hullCoverage, toCrs, SITE_CRS } from '../core/slam/georef';
import { applyGnss, applyLoopClosures, applySimulatedObservations, type Pose } from '../core/slam/trajectory';
import { inArea } from '../devices/catalog';
import { gcpMeasured } from '../core/slam/control-observation';

export interface ProcessingOptions { moving: boolean; weak: boolean; rgb: boolean }
export interface ProcessingResult {
  options: ProcessingOptions;
  processedAt?: number;
  count: number;
  rms: number | null;
  surfaceRms: number | null;
  areaTravel?: { name: string; metres: number }[];
  issues: (string | ProcessingIssue)[];
  accepted: boolean;
}
/** setup = fixable by re-running processing with other settings; resurvey = needs a new field capture. */
export interface ProcessingIssue { text: string; fix: 'setup' | 'resurvey' }
// Projects saved before issues carried a fix are plain strings.
export const issueOf = (issue: string | ProcessingIssue): ProcessingIssue => typeof issue === 'string' ? { text: issue, fix: 'resurvey' } : issue;
export const ACCEPTANCE_M = .01;
// Surface RMS of correct villa runs lands at 8–11 mm (median point 6 mm, p90 17 mm), so a 10 mm limit
// rejected good work at random. 15 mm still fails a run without loop closure or with fast walking.
export const SURFACE_LIMIT_M = .015;
export const controlReference = (point: Mission['plan']['gcps'][number]) => point.reference ?? toCrs(point);

export function retained(mission: Mission, index: number, options: ProcessingOptions) {
  const cloud = mission.field.cloud;
  return !!mission.field.traj.est[cloud.pose[index]]
    && (!options.moving || cloud.dyn[index] !== 1) && (!options.weak || cloud.intensity[index] >= .08);
}

export function generateMissionCloud(mission: Mission, poses: Pose[], options: ProcessingOptions, baked: { positions: Float32Array; index: Uint32Array }) {
  const cloud = mission.field.cloud;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(baked.positions, 3));
  geometry.setIndex(new BufferAttribute(baked.index, 1));
  try {
    const surface = new MeshBVH(geometry, { indirect: true });
    const point = new Vector3();
    const stride = Math.max(1, Math.floor(cloud.count / 3000));
    let count = 0;
    for (let index = 0; index < cloud.count; index++) {
      if (retained(mission, index, options)) count++;
    }
    // Sample throughout the recording. Vary the offset between blocks to avoid
    // bias towards the same LiDAR channel when a sweep has a regular size.
    let samples = 0, squared = 0;
    for (let block = 0, start = 0; start < cloud.count; block++, start += stride) {
      const offset = ((Math.imul(block, 0x9e3779b9) >>> 0) % stride);
      const index = start + offset;
      if (index >= cloud.count || cloud.dyn[index] || !retained(mission, index, options)) continue;
      cloud.place(index, poses, point);
      const hit = surface.closestPointToPoint(point, undefined, 0, .25);
      squared += (hit?.distance ?? .25) ** 2; samples++;
    }
    return { count, surfaceRms: samples ? Math.sqrt(squared / samples) : null };
  } finally { geometry.dispose(); }
}

export function calculateMissionPose(mission: Mission) {
  const { field, office, plan } = mission;
  const observations = field.obs.map((observation, index) => ({ observation, index }))
    .filter(({ observation }) => plan.gcps.some(point => point.id === observation.id) && !!field.traj.est[observation.pose]);
  const controls = observations.filter(({ observation }) => office.gcpRole[observation.id] === 'control');
  // Synthetic scan-matching constraints are available at geometric revisits. The
  // truth trajectory generates these measurements in the training environment.
  // The trainer emulates local registration only at sweeps with overlapping
  // geometry. The positions carry noise and never substitute for the report checks.
  const registration = field.registration?.length
    ? applySimulatedObservations(field.traj.est, field.traj.truth, field.registration, field.traj.truth.length + 17, .0015, .002, .00006)
    : field.traj.est;
  const loopPose = applyLoopClosures(registration, field.traj.truth, field.loops);
  office.optimized = plan.method === 'RTK' && field.gnssFix.length
    ? applyGnss(loopPose, field.traj.truth, field.gnssFix, field.traj.truth.length, .002, .003, .00008)
    : loopPose;
  office.fit = null;
  office.adjusted = false;
  if (plan.method === 'RTK' && field.gnssFix.length && plan.base) {
    const reference = toCrs(plan.base);
    office.fit = { theta: SITE_CRS.rotDeg * Math.PI / 180, te: SITE_CRS.e0 + plan.base.e - reference.e,
      tn: SITE_CRS.n0 + plan.base.n - reference.n, th: SITE_CRS.h0 + plan.base.h - reference.h,
      rms2d: 0, rms3d: 0, residuals: [] };
  }
  if (plan.method === 'GCP' && controls.length >= 3) {
    const references = controls.map(({ observation }) => controlReference(plan.gcps.find(point => point.id === observation.id)!));
    office.fit = fit4(controls.map(({ index }) => gcpMeasured(mission, index, loopPose)), references);
    const anchors = controls.map(({ observation }, row) => {
      const error = office.fit!.residuals[row];
      const cos = Math.cos(office.fit!.theta), sin = Math.sin(office.fit!.theta);
      const pose = loopPose[observation.pose];
      return { k: observation.pose, x: pose.x + error.de * cos + error.dn * sin,
        y: pose.y + error.dh, z: pose.z + error.de * sin - error.dn * cos };
    });
    office.optimized = applyLoopClosures(loopPose, field.traj.truth, field.loops, anchors);
    office.fit = fit4(controls.map(({ index }) => gcpMeasured(mission, index, office.optimized!)), references);
    office.adjusted = true;
  }
  return office.optimized;
}

export function assessProcessing(mission: Mission, poses: Pose[], options: ProcessingOptions, count: number, surfaceRms: number | null): ProcessingResult {
  const { field, plan, office, world } = mission;
  const issues: ProcessingIssue[] = [];
  const need = (text: string, fix: ProcessingIssue['fix'] = 'resurvey') => issues.push({ text, fix });
  if (!field.imuOk) need('الجهاز لم يكمل Init والثبات قبل التسجيل.');
  if (field.traj.distance < 5) need(`مسار الرفع ${field.traj.distance.toFixed(1)} م فقط، والمطلوب 5 م على الأقل.`);
  if (!field.loops.some(({ i, j }) => {
    const a = field.traj.truth[i], b = field.traj.truth[j];
    return a && b && field.traj.truth.slice(i, j).some(pose => Math.hypot(pose.x - a.x, pose.z - a.z) >= 5);
  })) need('المسار لم يرجع لنقطة سبق المرور بها بعد الابتعاد 5 م (لم يتحقق Loop closure).');
  const areaTravel = world.areas.filter(area => area.required).map(area => {
    let traversed = 0;
    for (let index = 1; index < field.traj.truth.length; index++) {
      const previous = field.traj.truth[index - 1], current = field.traj.truth[index];
      if (inArea(area, previous) && inArea(area, current)) traversed += Math.hypot(current.x - previous.x, current.z - previous.z);
    }
    return { name: area.name, metres: traversed };
  });
  const missing = areaTravel.filter(area => area.metres < 2);
  if (missing.length) need(`المسار لم يمر بـ: ${missing.map(area => area.name).join('، ')} (مطلوب 2 م مشي داخل كل منطقة).`);
  if (field.fastSteps > 0) need('المشي كان أسرع من حد التسجيل في بعض الأجزاء.');
  if (field.envChanges > 0) need('تم فتح أو إغلاق باب أثناء التسجيل. جهّز الأبواب قبل Start.');
  if (count < 1000) need(`عدد النقاط بعد الفلترة ${count.toLocaleString('en-US')}، والمطلوب 1,000 على الأقل.`, options.weak || options.moving ? 'setup' : 'resurvey');
  if (surfaceRms === null || surfaceRms >= SURFACE_LIMIT_M) need(surfaceRms === null ? 'خطأ السطح لم يُحسب.' : `خطأ السطح ${(surfaceRms * 1000).toFixed(1)} mm، والحد أقل من ${SURFACE_LIMIT_M * 1000} mm.`, options.moving ? 'resurvey' : 'setup');

  let rms: number | null = null;
  if (plan.method === 'GCP') {
    // Every observed mark is a Control (tie) point; there is no separate Check point (Hosam, 2026-12-12).
    // The reported accuracy is the RMS of the Control residuals after the fit, as survey software shows it.
    const observed = new Set(field.obs.map(point => point.id));
    const controls = plan.gcps.filter(point => observed.has(point.id) && office.gcpRole[point.id] !== 'off');
    const spread = hullCoverage(controls, world.area);
    if (controls.length < 3 || spread < world.hullMin)
      need(controls.length < 3 ? `نقاط الربط المرصودة ${controls.length}، والمطلوب 3 على الأقل.` : `نقاط الربط تغطي ${Math.round(spread * 100)}% من مساحة الموقع، والمطلوب ${Math.round(world.hullMin * 100)}%. وزّعها على أطراف منطقة العمل.`);
    const residuals = field.obs.map((observation, index) => ({ observation, index }))
      .filter(({ observation }) => poses[observation.pose] && controls.some(point => point.id === observation.id));
    if (residuals.length && office.fit) {
      const sum = residuals.reduce((total, { observation, index }) => {
        const expected = controlReference(plan.gcps.find(point => point.id === observation.id)!);
        const actual = apply(office.fit!, gcpMeasured(mission, index, poses));
        return total + (expected.e - actual.e) ** 2 + (expected.n - actual.n) ** 2 + (expected.h - actual.h) ** 2;
      }, 0);
      rms = Math.sqrt(sum / residuals.length);
    }
    if (controls.length >= 3 && (rms === null || rms >= ACCEPTANCE_M)) need(rms === null ? 'خطأ الربط لم يُحسب.' : `خطأ الربط ${(rms * 1000).toFixed(1)} mm، والحد أقل من 10 mm.`);
  }
  if (plan.method === 'RTK' && (!plan.base || !field.gnssFix.length)) need(!plan.base ? 'لم يُحدد مكان Base في التخطيط.' : 'لا توجد أرصاد GNSS Fixed في التسجيل. شغّل GNSS وانتظر Fixed في مكان مكشوف.');
  return { options, count, rms, surfaceRms, areaTravel, issues, accepted: !issues.length };
}

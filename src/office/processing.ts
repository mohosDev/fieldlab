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
  issues: string[];
  accepted: boolean;
}
export const ACCEPTANCE_M = .01;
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
    let count = 0, samples = 0, squared = 0;
    // Sample throughout the recording. Vary the offset between blocks to avoid
    // bias towards the same LiDAR channel when a sweep has a regular size.
    for (let index = 0; index < cloud.count; index++) {
      if (!retained(mission, index, options)) continue;
      count++;
      const block = Math.floor(index / stride);
      const offset = ((Math.imul(block, 0x9e3779b9) >>> 0) % stride);
      if (index % stride !== offset || cloud.dyn[index]) continue;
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
  const issues: string[] = [];
  if (!field.imuOk) issues.push('أعد التسجيل بعد إتمام التهيئة والثبات.');
  if (field.traj.distance < 5) issues.push('غطِّ الموقع بمسار رفع فعلي لا يقل عن 5 م.');
  if (!field.loops.some(({ i, j }) => {
    const a = field.traj.truth[i], b = field.traj.truth[j];
    return a && b && field.traj.truth.slice(i, j).some(pose => Math.hypot(pose.x - a.x, pose.z - a.z) >= 5);
  })) issues.push('ارجع إلى منطقة البداية بعد المرور بالموقع لإغلاق حلقة فعلية.');
  const areaTravel = world.areas.filter(area => area.required).map(area => {
    let traversed = 0;
    for (let index = 1; index < field.traj.truth.length; index++) {
      const previous = field.traj.truth[index - 1], current = field.traj.truth[index];
      if (inArea(area, previous) && inArea(area, current)) traversed += Math.hypot(current.x - previous.x, current.z - previous.z);
    }
    return { name: area.name, metres: traversed };
  });
  const missing = areaTravel.filter(area => area.metres < 2);
  if (missing.length) issues.push(`أعد الرفع لتغطية: ${missing.map(area => area.name).join('، ')}.`);
  if (field.fastSteps > 0) issues.push('حافظ على سرعة المشي أثناء التسجيل.');
  if (field.envChanges > 0) issues.push('جهّز الأبواب قبل التسجيل وحافظ على ثبات المشهد أثناء الرفع.');
  if (count < 1000) issues.push('سجّل نقاطًا كافية قبل التسليم.');
  if (surfaceRms === null || surfaceRms >= ACCEPTANCE_M) issues.push('خطأ السطح يتطلب إعادة رفع أو مراجعة الفلاتر والمسار لتحقيق أقل من 1 سم.');

  let rms: number | null = null;
  if (plan.method === 'GCP') {
    const observed = new Set(field.obs.map(point => point.id));
    const controls = plan.gcps.filter(point => observed.has(point.id) && office.gcpRole[point.id] === 'control');
    const checks = field.obs.map((observation, index) => ({ observation, index }))
      .filter(({ observation }) => office.gcpRole[observation.id] === 'check' && poses[observation.pose]
        && plan.gcps.some(point => point.id === observation.id));
    if (controls.length < 3 || hullCoverage(controls, world.area) < world.hullMin)
      issues.push('ارصد 3 نقاط Control موزعة حول منطقة العمل، وزِد انتشارها على الخريطة.');
    if (!checks.length) issues.push('ارصد نقطة Check مستقلة على الأقل.');
    if (checks.length && office.fit) {
      const sum = checks.reduce((total, { observation, index }) => {
        const expected = controlReference(plan.gcps.find(point => point.id === observation.id)!);
        const actual = apply(office.fit!, gcpMeasured(mission, index, poses));
        return total + (expected.e - actual.e) ** 2 + (expected.n - actual.n) ** 2 + (expected.h - actual.h) ** 2;
      }, 0);
      rms = Math.sqrt(sum / checks.length);
    }
    if (checks.length && (rms === null || rms >= ACCEPTANCE_M)) issues.push('خطأ Check يتجاوز حد التسليم أو لم يُحسب.');
  }
  if (plan.method === 'RTK' && (!plan.base || !field.gnssFix.length)) issues.push('فعّل GNSS وتأكد من Fixed في الأجزاء المكشوفة من المسار.');
  return { options, count, rms, surfaceRms, areaTravel, issues, accepted: !issues.length };
}

import { expect, it, vi } from 'vitest';
import { Texture, TextureLoader } from 'three';
import { newMission } from '../src/app/mission';
import { toCrs } from '../src/core/slam/georef';
import { supportsRegistration, Trajectory, type Pose } from '../src/core/slam/trajectory';
import { DEVICES, WORLDS_BY_DEVICE } from '../src/devices/catalog';
import { trainingBase } from '../src/devices/training-base';
import { missionLas } from '../src/office/delivery';
import { assessProcessing, calculateMissionPose, generateMissionCloud } from '../src/office/processing';
import { bakeForScan, buildSite, scanColors } from '../src/world/site';

interface Sweep {
  data: Float32Array; dyn: Uint8Array; rgb?: Uint8Array;
  count: number; cond: number; walls: number;
}

it('delivers a closed Villa survey with four control points', async () => {
  const texture = vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture());
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) });
  let sweep: Sweep | undefined;
  const worker = {
    onmessage: (_message: { data: unknown }) => {},
    postMessage: (message: Sweep) => { sweep = message; },
  };
  vi.stubGlobal('self', worker);
  try {
    await import('../src/field/lidar.worker');
    const device = DEVICES[0], spec = { ...device.slam!, azSamples: device.slam!.azSamples * 2 };
    const mission = newMission('villa-regression', device, WORLDS_BY_DEVICE[device.id][0], 'day');
    const field = mission.field;
    field.traj = new Trajectory(21);
    field.imuOk = true;
    const geometry = bakeForScan(buildSite('villa'));
    worker.onmessage({ data: { type: 'init', ...geometry, colors: scanColors } });
    const waypoints = [
      [0, 17], [-17, 17], [-17, -14], [17, -14], [17, 17], [0, 8],
      [0, 3], [-3, 0], [-3, 3], [0, 3], [0, 8], [0, 17],
    ];
    const marks = new Map<number, 'control'>([[1, 'control'], [2, 'control'], [3, 'control'], [4, 'control']]);
    let lastYaw = 0;
    for (let leg = 1; leg < waypoints.length; leg++) {
      const [x, z] = waypoints[leg - 1], [nextX, nextZ] = waypoints[leg];
      const steps = Math.ceil(Math.hypot(nextX - x, nextZ - z) / .4);
      const yaw = Math.atan2(nextX - x, nextZ - z);
      for (let step = leg === 1 ? 0 : 1; step <= steps; step++) {
        const k = field.traj.truth.length, fraction = step / steps;
        const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
        const pose: Pose = { x: x + fraction * (nextX - x), y: 1.25, z: z + fraction * (nextZ - z), yaw: lastYaw + turn * Math.min(1, step / 5), t: k * .4 };
        field.traj.push(pose);
        worker.onmessage({ data: { type: 'sweep', seq: k + 1, pose, spec, colorize: true,
          doors: [{ x: -.55, z: 4.5, yaw: -Math.PI / 2, width: 1.1, height: 2.2 }] } });
        if (supportsRegistration(sweep!, pose, field.traj.truth[k - 1])) field.registration!.push(k);
        field.cloud.add(sweep!.data, sweep!.count, k, sweep!.dyn, sweep!.rgb);
      }
      lastYaw = yaw;
      const role = marks.get(leg);
      if (role) {
        const point = { id: `GCP${leg}`, x: nextX, z: nextZ, y: 0 };
        mission.plan.gcps.push({ ...point, reference: toCrs(point) });
        mission.office.gcpRole[point.id] = role;
        field.obs.push({ id: point.id, pose: field.traj.truth.length - 1 });
      }
    }
    field.loops.push({ i: 0, j: field.traj.truth.length - 1 });
    const options = { moving: true, weak: true, rgb: true };
    const poses = calculateMissionPose(mission);
    const { count, surfaceRms } = generateMissionCloud(mission, poses, options, geometry);
    const result = assessProcessing(mission, poses, options, count, surfaceRms);
    expect(count).toBeGreaterThan(500_000);
    expect(result.issues, JSON.stringify(result)).toEqual([]);
    expect(result.rms).toBeLessThan(.01);
    expect(result.surfaceRms).toBeLessThan(.01);
    mission.processing = result;
    const las = new DataView(missionLas(mission)!);
    expect(las.getUint8(104)).toBe(2);
    expect(las.getUint32(107, true)).toBe(count);
    expect(las.byteLength).toBe(227 + 26 * count);
    expect(las.getUint16(247, true) % 257).toBe(0);

    field.obs.pop(); field.obs.pop(); // two controls left: below the minimum of three
    mission.processing = assessProcessing(mission, poses, options, count, surfaceRms);
    expect(mission.processing.accepted).toBe(false);
    expect(missionLas(mission)).toBeDefined(); // LAS is never locked (Hosam, 2026-12-12)

    mission.plan.method = 'LOCAL';
    mission.plan.gcps = [];
    field.obs = [];
    const local = calculateMissionPose(mission);
    const localCloud = generateMissionCloud(mission, local, options, geometry);
    expect(assessProcessing(mission, local, options, localCloud.count, localCloud.surfaceRms).accepted).toBe(true);
    expect(mission.office.fit).toBeNull();

    mission.plan.method = 'RTK';
    mission.plan.base = trainingBase(-11, 0, 11);
    expect(assessProcessing(mission, local, options, localCloud.count, localCloud.surfaceRms).accepted).toBe(false);
    field.gnssFix = field.traj.truth.flatMap((pose, index) => Math.abs(pose.x) > 6 || Math.abs(pose.z) > 6 ? [index] : []);
    const rtk = calculateMissionPose(mission);
    const rtkCloud = generateMissionCloud(mission, rtk, options, geometry);
    expect(assessProcessing(mission, rtk, options, rtkCloud.count, rtkCloud.surfaceRms).accepted).toBe(true);
    expect(mission.office.fit).not.toBeNull();
  } finally {
    vi.unstubAllGlobals(); texture.mockRestore();
  }
}, 30_000);

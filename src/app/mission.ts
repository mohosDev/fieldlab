// One mission = one job, from kit check to delivered data. Every screen reads and writes this.
import { Trajectory, type LoopClosure, type Pose } from '../core/slam/trajectory';
import type { Fit } from '../core/slam/georef';
import type { Device, WorldInfo } from '../devices/catalog';
import type { SlamDevice } from '../devices/slam-device';

export const MAX_POINTS = 3_000_000; // shortcut: in-memory cap per mission; stream to IndexedDB for longer jobs

export interface Gcp { id: string; x: number; z: number; y: number }
export interface GcpObs { id: string; pose: number }

/** Point cloud kept in the sensor frame + the pose it was seen from, so any trajectory can re-place it. */
export class SweepCloud {
  local = new Float32Array(MAX_POINTS * 3);
  intensity = new Float32Array(MAX_POINTS);
  pose = new Uint32Array(MAX_POINTS);
  dyn = new Uint8Array(MAX_POINTS); // 1 = return from a moving object (person): ghosting
  count = 0;
  add(data: Float32Array, n: number, poseIndex: number, dyn?: Uint8Array) {
    const k = Math.min(n, MAX_POINTS - this.count);
    for (let j = 0; j < k; j++) {
      const i = this.count + j;
      this.local[3 * i] = data[4 * j]; this.local[3 * i + 1] = data[4 * j + 1]; this.local[3 * i + 2] = data[4 * j + 2];
      this.intensity[i] = data[4 * j + 3]; this.pose[i] = poseIndex; this.dyn[i] = dyn ? dyn[j] : 0;
    }
    this.count += k;
    return k;
  }
  get full() { return this.count >= MAX_POINTS; }
  /** World position of point i under a trajectory. */
  place(i: number, poses: Pose[], out: { x: number; y: number; z: number }) {
    const p = poses[this.pose[i]], c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const lx = this.local[3 * i], ly = this.local[3 * i + 1], lz = this.local[3 * i + 2];
    out.x = p.x + lx * c + lz * s; out.y = p.y + ly; out.z = p.z - lx * s + lz * c;
    return out;
  }
}

export interface Mission {
  project: string;
  device: Device;
  world: WorldInfo;
  scenario: string;
  prep: { battery: boolean; storage: boolean; mount: 'handheld' | 'backpack' | null; assembled: boolean };
  plan: { route: { x: number; z: number }[]; gcps: Gcp[]; method: 'LOCAL' | 'GCP' | 'RTK' };
  field: {
    traj: Trajectory; loops: LoopClosure[]; obs: GcpObs[]; cloud: SweepCloud;
    startedAt: number; duration: number; fastSteps: number; imuOk: boolean; batteryUsed: number;
    device: SlamDevice | null; procErrors: number; camera: boolean; gnssFix: number[]; envChanges: number;
  };
  office: { optimized: Pose[] | null; fit: Fit | null; gcpRole: Record<string, 'control' | 'check' | 'off'>; adjusted: boolean; volumes: Record<number, number>; cleaned: boolean };
}

export function newMission(project: string, device: Device, world: WorldInfo, scenario: string): Mission {
  return {
    project, device, world, scenario,
    prep: { battery: false, storage: false, mount: null, assembled: false },
    plan: { route: [], gcps: [], method: 'GCP' },
    field: { traj: new Trajectory(Date.now() % 100000), loops: [], obs: [], cloud: new SweepCloud(), startedAt: 0, duration: 0, fastSteps: 0, imuOk: false, batteryUsed: 0, device: null, procErrors: 0, camera: false, gnssFix: [], envChanges: 0 },
    office: { optimized: null, fit: null, gcpRole: {}, adjusted: false, volumes: {}, cleaned: false },
  };
}

/** Best trajectory available right now (optimized if the office step ran). */
export const bestPoses = (m: Mission) => m.office.optimized ?? m.field.traj.est;

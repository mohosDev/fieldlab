// One mission = one job, from kit check to delivered data. Every screen reads and writes this.
import { Trajectory, type LoopClosure, type Pose } from '../core/slam/trajectory';
import type { TrainingBase } from '../devices/training-base';
import type { ProcessingResult } from '../office/processing';
import type { ENH, Fit } from '../core/slam/georef';
import type { Device, WorldInfo } from '../devices/catalog';
import type { SlamDevice } from '../devices/slam-device';

export const MAX_POINTS = 6_000_000; // shortcut: in-memory cap per mission; past it the cloud is thinned (see thin), not stopped

export interface Gcp { reference?: ENH; id: string; x: number; z: number; y: number }
export interface GcpObs { id: string; pose: number }

/** Point cloud kept in the sensor frame + the pose it was seen from, so any trajectory can re-place it. */
export class SweepCloud {
  local = new Float32Array(0);
  intensity = new Float32Array(0);
  pose = new Uint32Array(0);
  // 1 = moving object, 2 = operable door (absent from the static reference geometry).
  dyn = new Uint8Array(0);
  rgb?: Uint8Array;
  count = 0;
  reserve(required: number) {
    if (required <= this.pose.length) return;
    const size = Math.min(MAX_POINTS, Math.max(required, Math.ceil(this.pose.length * 1.5), 16_384));
    const local = new Float32Array(size * 3), intensity = new Float32Array(size);
    const pose = new Uint32Array(size), dyn = new Uint8Array(size);
    local.set(this.local); intensity.set(this.intensity); pose.set(this.pose); dyn.set(this.dyn);
    this.local = local; this.intensity = intensity; this.pose = pose; this.dyn = dyn;
    if (this.rgb) {
      const rgb = new Uint8Array(size * 3);
      rgb.set(this.rgb); this.rgb = rgb;
    }
  }
  /** Keeps every other point, in place. Long jobs lose density evenly instead of the recording stopping. */
  thin() {
    let w = 0;
    for (let r = 0; r < this.count; r += 2, w++) {
      this.local[3 * w] = this.local[3 * r]; this.local[3 * w + 1] = this.local[3 * r + 1]; this.local[3 * w + 2] = this.local[3 * r + 2];
      this.intensity[w] = this.intensity[r]; this.pose[w] = this.pose[r]; this.dyn[w] = this.dyn[r];
      if (this.rgb) { this.rgb[3 * w] = this.rgb[3 * r]; this.rgb[3 * w + 1] = this.rgb[3 * r + 1]; this.rgb[3 * w + 2] = this.rgb[3 * r + 2]; }
    }
    this.count = w;
  }
  add(data: Float32Array, n: number, poseIndex: number, dyn?: Uint8Array, rgb?: Uint8Array) {
    if (this.count + n > MAX_POINTS && this.count > n) this.thin();
    const k = Math.min(n, MAX_POINTS - this.count);
    this.reserve(this.count + k);
    for (let j = 0; j < k; j++) {
      const i = this.count + j;
      this.local[3 * i] = data[4 * j]; this.local[3 * i + 1] = data[4 * j + 1]; this.local[3 * i + 2] = data[4 * j + 2];
      this.intensity[i] = data[4 * j + 3]; this.pose[i] = poseIndex; this.dyn[i] = dyn ? dyn[j] : 0;
    }
    if (rgb && k) {
      this.rgb ??= new Uint8Array(this.local.length);
      this.rgb.set(rgb.subarray(0, k * 3), this.count * 3);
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
  plan: { base?: TrainingBase; checkPointId?: string; route: { x: number; z: number }[]; gcps: Gcp[]; method: 'LOCAL' | 'GCP' | 'RTK' };
  field: {
    traj: Trajectory; loops: LoopClosure[]; obs: GcpObs[]; cloud: SweepCloud;
    startedAt: number; duration: number; fastSteps: number; fastTurns?: number; imuOk: boolean; batteryUsed: number;
    device: SlamDevice | null; procErrors: number; camera: boolean; gnssFix: number[]; envChanges: number;
    registration?: number[];
  };
  usb?: { label: string; copiedAt: number };
  processing?: ProcessingResult;
  office: { optimized: Pose[] | null; fit: Fit | null; gcpRole: Record<string, 'control' | 'check' | 'off'>; adjusted: boolean; volumes: Record<number, number>; cleaned: boolean };
}

export function newMission(project: string, device: Device, world: WorldInfo, scenario: string): Mission {
  return {
    project, device, world, scenario,
    prep: { battery: false, storage: false, mount: null, assembled: false },
    plan: { route: [], gcps: [], method: 'GCP' },
    field: { traj: new Trajectory(Date.now() % 100000), loops: [], obs: [], cloud: new SweepCloud(), startedAt: 0, duration: 0, fastSteps: 0, imuOk: false, batteryUsed: 0, device: null, procErrors: 0, camera: false, gnssFix: [], envChanges: 0, registration: [] },
    office: { optimized: null, fit: null, gcpRole: {}, adjusted: false, volumes: {}, cleaned: false },
  };
}

/** Best trajectory available right now (optimized if the office step ran). */
export const bestPoses = (m: Mission) => m.office.optimized ?? m.field.traj.est;

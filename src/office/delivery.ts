import { bestPoses, type Mission } from '../app/mission';
import { apply } from '../core/slam/georef';
import { writeLas } from '../core/formats/las';
import { retained } from './processing';

export function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function missionLas(mission: Mission) {
  const result = mission.processing;
  if (!result) return; // delivery is never locked: the result panel lists what to fix, the trainee decides
  const cloud = mission.field.cloud, poses = bestPoses(mission);
  const e = new Float64Array(result.count), n = new Float64Array(result.count), h = new Float64Array(result.count);
  const intensity = new Float32Array(result.count);
  const rgb = result.options.rgb && cloud.rgb ? new Uint8Array(result.count * 3) : undefined;
  const point = { x: 0, y: 0, z: 0 };
  for (let i = 0, j = 0; i < cloud.count; i++) {
    if (!retained(mission, i, result.options)) continue;
    cloud.place(i, poses, point);
    const world = mission.office.fit ? apply(mission.office.fit, point) : { e: point.x, n: -point.z, h: point.y };
    e[j] = world.e; n[j] = world.n; h[j] = world.h; intensity[j] = cloud.intensity[i];
    if (rgb && cloud.rgb) rgb.set(cloud.rgb.subarray(i * 3, i * 3 + 3), j * 3);
    j++;
  }
  return writeLas({ e, n, h, intensity, count: result.count, rgb });
}
export function downloadMissionLas(mission: Mission) {
  const data = missionLas(mission);
  if (data) download(data, `${mission.project.replace(/[^\p{L}\p{N}_-]/gu, '_')}.las`, 'application/octet-stream');
}


import type { Mission } from '../app/mission';
import type { Pose } from '../core/slam/trajectory';
import { retained, type ProcessingOptions } from './processing';

export type Return = { x: number; y: number; z: number; intensity: number; color?: string };
const formatColor = (rgb: Uint8Array, offset: number) => `rgb(${rgb[offset]}, ${rgb[offset + 1]}, ${rgb[offset + 2]})`;

export function previewReturns(mission: Mission, poses: Pose[], options: ProcessingOptions, limit = 30_000) {
  const cloud = mission.field.cloud, sample: Return[] = [];
  const point = { x: 0, y: 0, z: 0 };
  const stride = Math.max(1, Math.ceil(cloud.count / limit));
  for (let index = 0; index < cloud.count; index += stride) {
    if (!retained(mission, index, options)) continue;
    cloud.place(index, poses, point);
    sample.push({ ...point, intensity: cloud.intensity[index], color: options.rgb && cloud.rgb ? formatColor(cloud.rgb, index * 3) : undefined });
  }
  return sample;
}

export function drawProcessingPreview(canvas: HTMLCanvasElement, mission: Mission, poses: Pose[], stage: number, fraction: number, sample: Return[], paper = false) {
  const g = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  g.fillStyle = paper ? '#f2f5ef' : '#111b19'; g.fillRect(0, 0, w, h);
  const pad = Math.min(w, h) * .11;
  const view = mission.world.view;
  const iso = stage >= 1;
  const project = (x: number, y: number, z: number) => iso ? { x: .83 * x - .55 * z, y: .3 * x + .45 * z - .84 * y } : { x, y: z };
  const corners = [project(view.x0, 0, view.z0), project(view.x1, 0, view.z0), project(view.x0, 0, view.z1), project(view.x1, 0, view.z1)];
  const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x));
  const minY = Math.min(...corners.map(p => p.y)) - (iso ? 7 : 0), maxY = Math.max(...corners.map(p => p.y));
  const scale = Math.min((w - pad * 2) / Math.max(1, maxX - minX), (h - pad * 2) / Math.max(1, maxY - minY));
  const plot = (x: number, y: number, z: number) => {
    const p = project(x, y, z);
    return { x: w / 2 + (p.x - (minX + maxX) / 2) * scale, y: h / 2 + (p.y - (minY + maxY) / 2) * scale };
  };
  const drawLine = (a: { x: number; y: number }, b: { x: number; y: number }) => { g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); };
  g.strokeStyle = paper ? '#d9e4d7' : '#344640'; g.lineWidth = 1;
  const grid = Math.max(2, Math.ceil(Math.max(view.x1 - view.x0, view.z1 - view.z0) / 18 / 2) * 2);
  g.beginPath();
  for (let x = view.x0; x <= view.x1; x += grid) drawLine(plot(x, 0, view.z0), plot(x, 0, view.z1));
  for (let z = view.z0; z <= view.z1; z += grid) drawLine(plot(view.x0, 0, z), plot(view.x1, 0, z));
  g.stroke();

  if (iso) {
    g.save();
    const count = stage === 1 ? Math.ceil(sample.length * Math.max(.025, fraction)) : sample.length;
    const colored = stage >= 2 ? sample.length * fraction : 0;
    const size = Math.max(1, w / 850);
    for (let i = 0; i < count; i++) {
      const p = sample[i], xy = plot(p.x, p.y, p.z);
      const shade = Math.round(105 + p.intensity * 140);
      g.fillStyle = i < colored && p.color ? p.color : `rgb(${shade * .78}, ${shade}, ${shade * .89})`;
      g.fillRect(xy.x, xy.y, size, size);
    }
    g.restore();
    return;
  }
  const drawPath = (path: { x: number; z: number }[], color: string, thickness: number, dashed = false) => {
    g.setLineDash(dashed ? [8, 7] : []); g.strokeStyle = color; g.lineWidth = thickness;
    g.lineJoin = g.lineCap = 'round'; g.beginPath();
    const stride = Math.max(1, Math.ceil(path.length / 2200));
    for (let i = 0; i < path.length; i += stride) {
      const p = plot(path[i].x, 0, path[i].z);
      if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
    }
    g.stroke(); g.setLineDash([]);
  };
  const path = mission.field.traj.est;
  drawPath(mission.plan.route, paper ? '#819383' : '#829389', Math.max(1, w / 640), true);
  const visible = Math.min(poses.length, Math.ceil(poses.length * Math.max(.03, fraction)));
  drawPath((stage === 0 && poses.length ? poses : path).slice(0, stage === 0 ? visible : path.length), paper ? '#3d6e27' : '#b7f34d', Math.max(2, w / 370));
  if (stage === 0 && !paper && visible > 0) {
    const position = poses[visible - 1], cursor = plot(position.x, 0, position.z);
    g.fillStyle = '#b7f34d'; g.beginPath(); g.arc(cursor.x, cursor.y, Math.max(4, w / 170), 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1b3129'; g.lineWidth = 2; g.stroke();
  }
  const points = mission.plan.method === 'GCP' ? mission.plan.gcps : [];
  for (const mark of points) {
    const p = plot(mark.x, 0, mark.z), isCheck = mark.id === mission.plan.checkPointId || mission.office.gcpRole[mark.id] === 'check';
    g.fillStyle = isCheck ? (paper ? '#1558a5' : '#87bcff') : (paper ? '#373e36' : '#fff');
    g.beginPath(); g.arc(p.x, p.y, Math.max(3, w / 150), 0, Math.PI * 2); g.fill();
  }
  const start = path[0];
  if (start) {
    const p = plot(start.x, 0, start.z);
    g.fillStyle = paper ? '#294725' : '#fff'; g.beginPath(); g.arc(p.x, p.y, Math.max(3, w / 140), 0, Math.PI * 2); g.fill();
  }
  if (mission.plan.method === 'RTK' && mission.plan.base) {
    const p = plot(mission.plan.base.x, 0, mission.plan.base.z);
    g.fillStyle = paper ? '#1558a5' : '#87bcff';
    const size = Math.max(6, w / 120);
    g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
  }
}

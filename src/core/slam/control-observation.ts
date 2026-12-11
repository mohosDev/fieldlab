import type { Mission } from '../../app/mission';

/** Measured GCP position under a trajectory: the device sits on the mark, offset by where the operator actually stood. */
export function gcpMeasured(m: Mission, obsIndex: number, poses = m.field.traj.est) {
  const o = m.field.obs[obsIndex], g = m.plan.gcps.find((x) => x.id === o.id)!;
  const t = m.field.traj.truth[o.pose], e = poses[o.pose];
  const r = e.yaw - t.yaw, c = Math.cos(r), s = Math.sin(r), dx = g.x - t.x, dz = g.z - t.z;
  return { x: e.x + dx * c + dz * s, y: e.y - (t.y - g.y), z: e.z - dx * s + dz * c };
}


// Station validity rules (from field practice and VRscan3D):
// the tripod must stand on a surface no steeper than 30° and keep 20 cm clear of any object.
import * as THREE from 'three';
import type { MeshBVH } from 'three-mesh-bvh';

export const MAX_SLOPE_DEG = 30;
export const CLEARANCE = 0.2;
export const LEG_SPREAD = 0.35;   // tripod leg radius at the floor
export const HEAD_HEIGHT = 1.5;   // scanner mirror centre above the floor

export type StationCheck = { ok: true } | { ok: false; reason: 'slope' | 'clearance' | 'nosurface' };

/** `obstacles` is a BVH of everything except walkable ground; `normal` is the surface normal under the tripod. */
export function checkStation(p: THREE.Vector3, normal: THREE.Vector3 | null, obstacles: MeshBVH): StationCheck {
  if (!normal) return { ok: false, reason: 'nosurface' };
  if (normal.angleTo(new THREE.Vector3(0, 1, 0)) > MAX_SLOPE_DEG * THREE.MathUtils.DEG2RAD) return { ok: false, reason: 'slope' };
  const q = new THREE.Vector3();
  for (const h of [0.15, 0.5, 1.0, HEAD_HEIGHT]) {
    const r = h < 0.6 ? LEG_SPREAD * (1 - h / 1.2) + CLEARANCE : 0.12 + CLEARANCE;
    q.set(p.x, p.y + h, p.z);
    const hit = obstacles.closestPointToPoint(q, undefined, 0, r);
    if (hit && hit.distance < r) return { ok: false, reason: 'clearance' };
  }
  return { ok: true };
}

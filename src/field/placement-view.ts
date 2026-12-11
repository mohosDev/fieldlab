import { Euler, MathUtils, type Object3D } from 'three';

/** PointerLockControls uses YXZ. Never mix XYZ pitch edits with its quaternion. */
export function viewAngles(camera: Object3D) {
  const euler = new Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  return { pitch: euler.x, yaw: euler.y };
}
export function applyPlacementView(camera: Object3D, pitch: number, yaw: number, targetPitch: number, targetYaw: number, amount: number) {
  const delta = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  camera.rotation.set(MathUtils.lerp(pitch, targetPitch, amount), yaw + delta * amount, 0, 'YXZ');
}

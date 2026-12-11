import { expect, it } from 'vitest';
import { PerspectiveCamera, Euler } from 'three';
import { applyPlacementView, viewAngles } from '../src/field/placement-view';
import { PlacementMotion } from '../src/field/placement-motion';
it('restores the exact upright view after 100 lower/pickup cycles at different headings', () => {
  for (const yaw of [-3.1, -1.8, -.6, 0, 1.8, 3.1]) {
    const camera = new PerspectiveCamera(); camera.rotation.set(.18, yaw, 0, 'YXZ');
    const original = camera.quaternion.clone();
    for (let cycle = 0; cycle < 100; cycle++) {
      const start = viewAngles(camera), motion = new PlacementMotion();
      for (const placed of [true, false]) {
        motion.setPlaced(placed);
        do { motion.tick(.017); applyPlacementView(camera, start.pitch, start.yaw, -1.2, yaw + .7, motion.amount); } while (motion.moving);
      }
      expect(camera.quaternion.angleTo(original)).toBeLessThan(.000001);
      expect(Math.abs(new Euler().setFromQuaternion(camera.quaternion,'YXZ').z)).toBeLessThan(.000001);
    }
  }
});

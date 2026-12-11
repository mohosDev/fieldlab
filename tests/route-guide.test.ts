import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { roundedRoute, routeGuide } from '../src/field/route-guide';

it('rounds route corners without gaps or overshooting the planned boundary', () => {
  const { path, closed } = roundedRoute([new Vector3(0,0,0), new Vector3(4,0,0), new Vector3(4,0,4)]);
  expect(closed).toBe(false);
  for (let i = 1; i < path.curves.length; i++) expect(path.curves[i-1].getPoint(1).distanceTo(path.curves[i].getPoint(0))).toBeLessThan(.00001);
  for (const point of path.getPoints(100)) { expect(point.x).toBeGreaterThanOrEqual(0); expect(point.x).toBeLessThanOrEqual(4); expect(point.z).toBeGreaterThanOrEqual(0); expect(point.z).toBeLessThanOrEqual(4); }
});
it('connects the last corner of a closed route and bounds the moving arrow count', () => {
  const points = [new Vector3(0,0,0),new Vector3(10,0,0),new Vector3(10,0,10),new Vector3(0,0,0)];
  const { path, closed } = roundedRoute(points);
  expect(closed).toBe(true); expect(path.getPoint(0).distanceTo(path.getPoint(1))).toBeLessThan(.00001);
  const guide = routeGuide(points, () => 0);
  guide.update(.5);
  const arrows = guide.group.children.find(object => 'isInstancedMesh' in object) as import('three').InstancedMesh;
  expect(arrows.count).toBeLessThanOrEqual(80); expect(arrows.count).toBeGreaterThan(1);
  guide.dispose();
});

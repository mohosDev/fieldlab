import * as THREE from 'three';

/** Small corner fillets keep the guide close to the planned straight segments. */
export function roundedRoute(points: THREE.Vector3[], radius = .45) {
  const input = points.filter((point, index) => !index || point.distanceTo(points[index - 1]) > .01).map(point => point.clone());
  const closed = input.length > 2 && input[0].distanceTo(input.at(-1)!) < .5;
  if (closed) input.pop();
  const path = new THREE.CurvePath<THREE.Vector3>();
  if (input.length < 2) return { path, closed };
  const corners = input.map((point, index) => {
    if (!closed && (!index || index === input.length - 1)) return { start: point, end: point, point };
    const before = input[(index - 1 + input.length) % input.length], after = input[(index + 1) % input.length];
    const cut = Math.min(radius, before.distanceTo(point) * .25, after.distanceTo(point) * .25);
    return { point, start: point.clone().add(before.clone().sub(point).normalize().multiplyScalar(cut)), end: point.clone().add(after.clone().sub(point).normalize().multiplyScalar(cut)) };
  });
  const count = closed ? corners.length : corners.length - 1;
  for (let index = 0; index < count; index++) {
    const current = corners[index], next = corners[(index + 1) % corners.length];
    path.add(new THREE.LineCurve3(current.end, next.start));
    if (next.start.distanceTo(next.end) > .001) path.add(new THREE.QuadraticBezierCurve3(next.start, next.point, next.end));
  }
  return { path, closed };
}

export function routeGuide(points: THREE.Vector3[], ground: (x: number, z: number) => number) {
  const group = new THREE.Group(); group.name = 'plannedRoute';
  const { path, closed } = roundedRoute(points);
  const length = path.curves.length ? path.getLength() : 0;
  if (!length) return { group, update(_dt: number) {}, dispose() {} };
  const count = Math.min(1600, Math.max(20, Math.ceil(length / .12)));
  const positions: number[] = [], indices: number[] = [], edges: THREE.Vector3[][] = [[], []];
  const arrowPositions: THREE.Vector3[] = [], arrowTangents: THREE.Vector3[] = [];
  const point = new THREE.Vector3(), tangent = new THREE.Vector3();
  for (let i = 0; i <= count; i++) {
    path.getPointAt(i / count, point); path.getTangentAt(i / count, tangent);
    // Sample the guide's terrain once so animated arrows don't raycast every frame.
    arrowPositions.push(new THREE.Vector3(point.x, ground(point.x, point.z) + .05, point.z));
    arrowTangents.push(tangent.clone());
    const size = Math.hypot(tangent.x, tangent.z) || 1;
    const nx = -tangent.z / size * .095, nz = tangent.x / size * .095;
    for (const side of [-1, 1]) {
      const x = point.x + nx * side, z = point.z + nz * side, y = ground(x, z) + .035;
      positions.push(x, y, z); edges[side < 0 ? 0 : 1].push(new THREE.Vector3(x, y, z));
    }
    if (i < count) { const a = i * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setIndex(indices);
  const fill = new THREE.MeshBasicMaterial({ color: 0x64d7b9, transparent: true, opacity: .22, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  group.add(new THREE.Mesh(geometry, fill));
  const edgeMaterial = new THREE.LineBasicMaterial({ color: 0xb8f03c, transparent: true, opacity: .7, depthWrite: false });
  for (const edge of edges) group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(edge), edgeMaterial));
  const arrowGeometry = new THREE.BufferGeometry();
  arrowGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-.10,0,.11, 0,0,-.10, -.035,0,.11, 0,0,-.10, .10,0,.11, .035,0,.11], 3));
  const arrowMaterial = new THREE.MeshBasicMaterial({ color: 0xc3f565, side: THREE.DoubleSide, transparent: true, opacity: .9, depthWrite: false });
  const arrows = new THREE.InstancedMesh(arrowGeometry, arrowMaterial, Math.min(80, Math.max(1, Math.floor(length / 2.4))));
  arrows.instanceMatrix.setUsage(THREE.DynamicDrawUsage); arrows.frustumCulled = false; group.add(arrows);
  const dummy = new THREE.Object3D(); let clock = 0;
  if (!closed) {
    for (const t of [0, 1]) { const p = path.getPointAt(t); const cap = new THREE.Mesh(new THREE.CircleGeometry(.095, 12).rotateX(-Math.PI / 2), fill); cap.position.set(p.x, ground(p.x, p.z) + .035, p.z); group.add(cap); }
  }
  return {
    group,
    update(dt: number) {
      clock += dt;
      for (let i = 0; i < arrows.count; i++) {
        // positive modulo: the distance can wrap to a negative remainder when dt is replayed; keep the fraction in [0,1)
        const travelled = (((clock * .65 + i * length / arrows.count) % length) + length) % length;
        const sample = travelled / length * count;
        const index = Math.min(count - 1, Math.max(0, Math.floor(sample))), mix = sample - index;
        dummy.position.lerpVectors(arrowPositions[index], arrowPositions[index + 1], mix);
        tangent.lerpVectors(arrowTangents[index], arrowTangents[index + 1], mix);
        dummy.rotation.set(0, Math.atan2(-tangent.x, -tangent.z), 0);
        dummy.updateMatrix(); arrows.setMatrixAt(i, dummy.matrix);
      }
      arrows.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>();
      group.traverse(object => { if ((object as THREE.Mesh).geometry) geometries.add((object as THREE.Mesh).geometry); });
      geometries.forEach(value => value.dispose()); fill.dispose(); edgeMaterial.dispose(); arrowMaterial.dispose(); arrows.dispose(); group.removeFromParent();
    },
  };
}

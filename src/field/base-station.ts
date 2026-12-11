import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { TrainingBase } from '../devices/training-base';

/** RTK base on a tripod at the planned point, with the survey-team droid standing beside it. */
export function baseStation(base: TrainingBase, groundAt: (x: number, z: number) => number) {
  const group = new THREE.Group(); group.name = 'BASE-01';
  const metal = new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: .6, roughness: .45 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: .6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f1ec, roughness: .4 });
  const station = new THREE.Group(); station.position.set(base.x, base.y, base.z); group.add(station);
  const head = 1.55;
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3, foot = new THREE.Vector3(Math.cos(a) * .42, 0, Math.sin(a) * .42), top = new THREE.Vector3(0, head - .08, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(.018, .022, foot.distanceTo(top), 8), yellow);
    leg.position.copy(foot).add(top).multiplyScalar(.5); leg.lookAt(top); leg.rotateX(Math.PI / 2); station.add(leg);
  }
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, .05, 16), metal); plate.position.y = head - .06; station.add(plate);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.016, .016, .22, 8), metal); pole.position.y = head + .08; station.add(pole);
  const receiver = new THREE.Mesh(new THREE.CylinderGeometry(.11, .09, .09, 24), white); receiver.position.y = head + .23; station.add(receiver);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(.11, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), white); dome.position.y = head + .275; station.add(dome);
  const whip = new THREE.Mesh(new THREE.CylinderGeometry(.006, .01, .55, 6), metal); whip.position.set(.13, head + .2, 0); station.add(whip);
  const radio = new THREE.Mesh(new THREE.BoxGeometry(.16, .22, .08), metal); radio.position.set(.13, head - .3, 0); station.add(radio);
  const led = new THREE.Mesh(new THREE.SphereGeometry(.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0x58bf57 })); led.position.set(.13, head - .2, .042); station.add(led);
  station.traverse(object => { object.castShadow = true; });

  const textures = new THREE.TextureLoader();
  const body = textures.load('models/droid-body.jpg'), face = textures.load('models/droid-face.jpg');
  body.colorSpace = face.colorSpace = THREE.SRGBColorSpace;
  const droid = new THREE.Group(); group.add(droid);
  // Beside the tripod, facing back towards the operator's start gate (+z side of the site).
  const dx = base.x + .85, dz = base.z + .35;
  droid.position.set(dx, groundAt(dx, dz), dz); droid.lookAt(base.x, droid.position.y, base.z + 6);
  new GLTFLoader().load('models/base-droid.glb', gltf => {
    gltf.scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (material.name === 'Body') material.map = body;
      if (material.name === 'face') material.map = face;
      if (material.map) material.color.set(0xffffff);
      mesh.castShadow = true;
    });
    droid.add(gltf.scene);
  }, undefined, () => {
    // shortcut: without the model the station still shows; the droid is decoration only.
  });
  return group;
}

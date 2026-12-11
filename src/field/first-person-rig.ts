import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { phoneMirror } from './phone-mirror';

export function firstPersonRig(camera: THREE.Camera, scene: THREE.Scene, onError: () => void) {
  const root = new THREE.Group(); root.name = 'firstPersonRig'; camera.add(root); scene.add(camera);
  const rightGrip = new THREE.Vector3(.2, -.29, -.48);
  const scanner = new THREE.Group(); scanner.position.copy(rightGrip); root.add(scanner);
  const groundPosition = new THREE.Vector3();
  const groundRotation = new THREE.Quaternion();
  const cameraRotation = new THREE.Quaternion();
  const localGround = new THREE.Vector3();
  const upright = new THREE.Quaternion();
  let previousPlacement = 0;
  const phone = new THREE.Group(); phone.position.set(-.15, -.15, -.43); root.add(phone);
  phone.rotation.set(-.08, .1, -.04);
  const screenAnchor = new THREE.Object3D(); screenAnchor.position.z = .00665; phone.add(screenAnchor);
  const mirror = phoneMirror(document.querySelector<HTMLElement>('.phone')!, camera);
  const draco = new DRACOLoader(); draco.setDecoderPath('/models/draco/');
  const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
  let disposed = false, elapsed = 0;
  const models: THREE.Object3D[] = [];
  function release(model: THREE.Object3D) {
    const textures = new Set<THREE.Texture>(), materials = new Set<THREE.Material>();
    model.traverse(object => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      for (const material of mesh.material ? Array.isArray(mesh.material) ? mesh.material : [mesh.material] : []) {
        materials.add(material);
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
      }
    });
    materials.forEach(material => material.dispose()); textures.forEach(texture => texture.dispose());
  }
  loader.load('/models/q15-runtime.glb', gltf => {
    if (disposed) { release(gltf.scene); return; }
    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    gltf.scene.position.sub(center);
    const holder = new THREE.Group(); holder.add(gltf.scene);
    holder.scale.setScalar(.48 / Math.max(size.x, size.y, size.z));
    holder.rotation.y = Math.PI; holder.position.y = .13;
    scanner.add(holder); models.push(gltf.scene);
  }, undefined, onError);
  loader.load('/models/iphone.glb', gltf => {
    if (disposed) { release(gltf.scene); return; }
    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const center = bounds.getCenter(new THREE.Vector3());
    gltf.scene.position.sub(center);
    const holder = new THREE.Group(); holder.add(gltf.scene);
    holder.scale.setScalar(.17 / (bounds.max.y - bounds.min.y));
    holder.rotation.y = Math.PI; phone.add(holder); models.push(gltf.scene);
  }, undefined, onError);
  return {
    syncPhone() { mirror.sync(); },
    update(dt: number, moving: boolean, placement: number, lowered: boolean, floorHeight: number, groundTarget?: { x: number; y: number; z: number }) {
      elapsed += dt;
      root.updateWorldMatrix(true, true);
      if (placement > 0 && previousPlacement === 0) {
        const direction = new THREE.Vector3(); camera.getWorldDirection(direction); direction.y = 0; direction.normalize();
        groundPosition.copy(camera.position).addScaledVector(direction, .48);
        groundPosition.y = floorHeight + .11;
        if (groundTarget) groundPosition.set(groundTarget.x, groundTarget.y + .11, groundTarget.z);
        groundRotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-direction.x, -direction.z));
      }
      previousPlacement = placement;
      localGround.copy(groundPosition); root.worldToLocal(localGround);
      scanner.position.copy(rightGrip).lerp(localGround, placement);
      if (lowered && placement === 0) scanner.position.y = -.8;
      camera.getWorldQuaternion(cameraRotation);
      upright.copy(cameraRotation).invert().multiply(groundRotation);
      scanner.quaternion.identity().slerp(upright, placement);
      root.position.y = THREE.MathUtils.damp(root.position.y, moving ? Math.sin(elapsed * 7) * .008 : 0, 8, dt);
      root.updateWorldMatrix(true, true);
      mirror.render(screenAnchor.matrixWorld, true);
    },
    dispose() {
      disposed = true; root.removeFromParent();
      mirror.dispose(); draco.dispose(); models.forEach(release);
    },
  };
}

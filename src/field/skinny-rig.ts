import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Bind the supplied rigid robot parts to a two-bone arm rig. */
export function loadSkinny(parent: THREE.Group, onError: () => void) {
  const group = new THREE.Group(); group.position.set(0, -1.65, .02); parent.add(group);
  const root = new THREE.Bone(); root.name = 'SkinnyRoot'; group.add(root);
  const chains = [-1, 1].map(side => {
    const shoulder = new THREE.Bone(), elbow = new THREE.Bone(), wrist = new THREE.Bone();
    shoulder.name = side > 0 ? 'RightShoulder' : 'LeftShoulder';
    shoulder.position.set(side * .21, 1.4, -.045);
    elbow.position.set(side * .24, -.17, 0); wrist.position.set(side * .24, -.16, 0);
    root.add(shoulder); shoulder.add(elbow); elbow.add(wrist);
    return { side, shoulder, elbow, wrist, upper: elbow.position.clone(), lower: wrist.position.clone() };
  });
  const skeleton = new THREE.Skeleton([root, ...chains.flatMap(chain => [chain.shoulder, chain.elbow, chain.wrist])]);
  let disposed = false;
  const resources: THREE.Mesh[] = [];
  const textureLoader = new THREE.TextureLoader();
  const bodyTexture = textureLoader.load('/models/robot-textures/Body_Base_Color.png');
  bodyTexture.colorSpace = THREE.SRGBColorSpace; bodyTexture.flipY = false;
  new GLTFLoader().load('/models/skinny-arms-runtime.glb', gltf => {
    if (disposed) return;
    const source = gltf.scene;
    source.updateMatrixWorld(true);
    // Bind against the rest pose, even if loading completed after the IK started.
    for (const chain of chains) {
      chain.shoulder.quaternion.identity(); chain.elbow.quaternion.identity(); chain.wrist.quaternion.identity();
    }
    group.updateMatrixWorld(true);
    source.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry.attributes.position.count) return;
      // The source robot faces +Z. First person faces -Z: rotate the actual
      // anatomy before assigning left/right bones, so thumbs remain on the inside.
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).rotateY(Math.PI);
      const positions = geometry.attributes.position;
      const indices = new Uint16Array(positions.count * 4), weights = new Float32Array(positions.count * 4);
      for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index), y = positions.getY(index), distance = Math.abs(x);
        let bone = 0;
        if (y > .98 && y < 1.56 && distance > .19) {
          const base = x < 0 ? 1 : 4;
          bone = distance < .41 ? base : distance < .57 ? base + 1 : base + 2;
        }
        indices[index * 4] = bone; weights[index * 4] = 1;
      }
      geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
      const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(material => {
        const result = new THREE.MeshStandardMaterial({ color: (material as THREE.MeshPhongMaterial).color ?? 0x919ba1, metalness: .55, roughness: .55 });
        const map = (material as THREE.MeshPhongMaterial).map;
        if (map) result.map = map;
        else if (/body/i.test(material.name)) { result.map = bodyTexture; result.alphaTest = .5; }
        return result;
      });
      const skinned = new THREE.SkinnedMesh(geometry, materials.length === 1 ? materials[0] : materials);
      skinned.frustumCulled = false; group.add(skinned); resources.push(skinned);
      group.updateMatrixWorld(true); skinned.bind(skeleton);
    });
  }, undefined, onError);
  const target = new THREE.Vector3(), direction = new THREE.Vector3(), pole = new THREE.Vector3();
  return {
    update(right: THREE.Vector3, left: THREE.Vector3) {
      for (const chain of chains) {
        target.copy(chain.side > 0 ? right : left).sub(group.position);
        direction.copy(target).sub(chain.shoulder.position);
        const a = chain.upper.length(), b = chain.lower.length();
        const length = Math.min(direction.length(), a + b - .002);
        direction.normalize();
        pole.set(chain.side, -.8, -.5).addScaledVector(direction, -pole.dot(direction)).normalize();
        const along = (a * a - b * b + length * length) / (2 * length);
        const height = Math.sqrt(Math.max(0, a * a - along * along));
        const elbow = direction.clone().multiplyScalar(along).addScaledVector(pole, height);
        chain.shoulder.quaternion.setFromUnitVectors(chain.upper.clone().normalize(), elbow.clone().normalize());
        const lower = direction.clone().multiplyScalar(length).sub(elbow).applyQuaternion(chain.shoulder.quaternion.clone().invert());
        chain.elbow.quaternion.setFromUnitVectors(chain.lower.clone().normalize(), lower.normalize());
        // Keep the palm upright around the scanner/phone grip.
        chain.wrist.quaternion.copy(chain.shoulder.quaternion).multiply(chain.elbow.quaternion).invert();
        chain.wrist.rotateZ(chain.side * Math.PI / 2);
      }
    },
    dispose() {
      disposed = true; group.removeFromParent();
      for (const mesh of resources) { mesh.geometry.dispose(); for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose(); }
      skeleton.dispose(); bodyTexture.dispose();
    },
  };
}

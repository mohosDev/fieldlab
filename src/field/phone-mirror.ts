import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js';

/** Render the same phone controls on the side panel and on the handheld screen. */
export function phoneMirror(source: HTMLElement, camera: THREE.Camera) {
  const renderer = new CSS3DRenderer();
  renderer.domElement.className = 'phone-world-layer';
  document.body.append(renderer.domElement);
  const element = document.createElement('div');
  element.className = 'phone physical-phone capture-v7 capture-v8';
  element.dataset.phoneMirror = '';
  element.style.width = '320px';
  element.style.left = '0'; element.style.top = '0';
  renderer.domElement.style.direction = 'ltr';
  element.style.direction = 'rtl';
  element.style.height = '650px';
  const object = new CSS3DObject(element);
  const scene = new THREE.Scene(); scene.add(object);
  object.matrixAutoUpdate = false;
  // CSS3D uses pixels. Convert both camera and screen from metres to millimetres.
  const cssCamera = camera.clone();
  const pixelsPerMetre = 1000;
  // Front display bounds measured from the supplied GLB after normalising its height to 0.17 m.
  const screenScale = new THREE.Matrix4().makeScale(.07596 / 320, .16412 / 650, .07596 / 320);
  const worldScale = new THREE.Matrix4().makeScale(pixelsPerMetre, pixelsPerMetre, pixelsPerMetre);
  let originals: HTMLElement[] = [];
  let previous = '';
  function syncValues() {
    element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[data-phone-control],select[data-phone-control]').forEach(input => {
      const original = originals[Number(input.dataset.phoneControl)] as HTMLInputElement | HTMLSelectElement;
      if (!original) return;
      if (document.activeElement !== input) input.value = original.value;
      if (input instanceof HTMLInputElement && original instanceof HTMLInputElement) input.checked = original.checked;
    });
  }
  function copyCanvases() {
    source.querySelectorAll<HTMLCanvasElement>('canvas[data-phone-canvas]').forEach(original => {
      const copy = element.querySelector<HTMLCanvasElement>(`canvas[data-phone-canvas="${original.dataset.phoneCanvas}"]`);
      if (copy) copy.getContext('2d')?.drawImage(original, 0, 0);
    });
  }
  function sync() {
    element.dataset.captureTab = source.dataset.captureTab;
    copyCanvases();
    const viewChanged = element.dataset.view !== source.dataset.view;
    if (!viewChanged && element.contains(document.activeElement) && document.activeElement?.matches('input:not([type=checkbox]),select')) return;
    const signature = source.innerHTML + source.dataset.view;
    if (signature === previous) { syncValues(); return; }
    previous = signature;
    element.dataset.view = source.dataset.view;
    const clone = source.cloneNode(true) as HTMLElement;
    originals = Array.from(source.querySelectorAll<HTMLElement>('button,input,select,form'));
    clone.querySelectorAll<HTMLElement>('button,input,select,form').forEach((control, index) => {
      control.dataset.phoneControl = String(index);
    });
    clone.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
    element.replaceChildren(...clone.childNodes);
    syncValues(); copyCanvases();
  }
  element.addEventListener('click', event => {
    const control = (event.target as HTMLElement).closest<HTMLElement>('[data-phone-control]');
    if (!(control instanceof HTMLButtonElement)) return;
    event.preventDefault();
    const original = originals[Number(control.dataset.phoneControl)];
    if (original instanceof HTMLButtonElement && original.type === 'submit' && original.form) original.form.requestSubmit(original);
    else original?.click();
  });
  function forwardValue(event: Event) {
    const control = event.target;
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement)) return;
    const original = originals[Number(control.dataset.phoneControl)];
    if (!(original instanceof HTMLInputElement || original instanceof HTMLSelectElement)) return;
    original.value = control.value;
    if (control instanceof HTMLInputElement && original instanceof HTMLInputElement) original.checked = control.checked;
    if (event.type === 'change' && control instanceof HTMLSelectElement) control.blur();
    original.dispatchEvent(new Event(event.type, { bubbles: true }));
  }
  element.addEventListener('input', forwardValue);
  element.addEventListener('change', forwardValue);
  element.addEventListener('submit', event => {
    event.preventDefault();
    const form = originals[Number((event.target as HTMLElement).dataset.phoneControl)];
    if (form instanceof HTMLFormElement) form.requestSubmit();
  });
  const resize = () => renderer.setSize(innerWidth, innerHeight);
  resize(); window.addEventListener('resize', resize);
  return {
    sync,
    render(matrix: THREE.Matrix4, visible: boolean) {
      object.visible = visible;
      camera.updateWorldMatrix(true, false);
      cssCamera.copy(camera, false);
      camera.getWorldPosition(cssCamera.position).multiplyScalar(pixelsPerMetre);
      camera.getWorldQuaternion(cssCamera.quaternion);
      cssCamera.updateMatrixWorld(true);
      object.matrix.copy(worldScale).multiply(matrix).multiply(screenScale);
      renderer.render(scene, cssCamera);
    },
    dispose() { window.removeEventListener('resize', resize); renderer.domElement.remove(); },
  };
}

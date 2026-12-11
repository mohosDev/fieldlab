import { downloadMissionLas } from './delivery';
import { retained } from './processing';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { $, type Ctx } from '../app/ctx';
import { bestPoses } from '../app/mission';

/** An on-demand, bounded preview; never changes the stored survey data. */
export function openCloudViewer(ctx: Ctx) {
  const dialog = $<HTMLDialogElement>('cloudViewer');
  if (dialog.open || !ctx.mission) return;
  dialog.showModal();
  const mission = ctx.mission;
  const cloud = mission.field.cloud, poses = bestPoses(mission), result = mission.processing;
  const stride = Math.max(1, Math.ceil(cloud.count / 180_000));
  const sample: number[] = [];
  for (let i = 0; i < cloud.count; i += stride) {
    if (poses[cloud.pose[i]] && (!result || retained(mission, i, result.options))) sample.push(i);
  }
  const n = sample.length, positions = new Float32Array(n * 3), colors = new Float32Array(n * 3);
  const point = { x: 0, y: 0, z: 0 }, color = new THREE.Color();
  sample.forEach((index, j) => {
    cloud.place(index, poses, point);
    positions[j * 3] = point.x; positions[j * 3 + 1] = point.y; positions[j * 3 + 2] = point.z;
  });
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('viewerCanvas'), antialias: false }); }
  catch { dialog.close(); ctx.toast('تعذّر فتح عارض النقاط. جرّب إغلاق تبويبات العرض الأخرى.'); return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#10151a');
  const camera = new THREE.PerspectiveCamera(55, 1, .02, 5000);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true });
  const points = new THREE.Points(geometry, material); scene.add(points);
  const bounds = n ? new THREE.Box3().setFromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute) : new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 5, 5));
  const center = bounds.getCenter(new THREE.Vector3()), extent = Math.max(bounds.getSize(new THREE.Vector3()).length(), 2);
  const orbit = new OrbitControls(camera, renderer.domElement); orbit.enableDamping = true;
  const fit = (top = false) => { camera.up.set(0, 1, 0); orbit.target.copy(center); camera.position.copy(center).add(top ? new THREE.Vector3(0, extent * 1.1, .001) : new THREE.Vector3(extent * .65, extent * .5, extent * .65)); camera.lookAt(center); orbit.update(); };
  fit();
  const select = $<HTMLSelectElement>('viewerColor');
  const rgbOption = select.querySelector<HTMLOptionElement>('[value=rgb]')!;
  rgbOption.disabled = !(result?.options.rgb && cloud.rgb);
  select.value = rgbOption.disabled ? 'height' : 'rgb';
  const recolor = () => {
    const mode = select.value;
    for (let j = 0; j < n; j++) {
      if (mode === 'rgb' && cloud.rgb) {
        const i = sample[j] * 3; color.setRGB(cloud.rgb[i] / 255, cloud.rgb[i + 1] / 255, cloud.rgb[i + 2] / 255, THREE.SRGBColorSpace);
      } else if (mode === 'height') color.setHSL(.66 - .66 * (positions[j * 3 + 1] - bounds.min.y) / Math.max(bounds.max.y - bounds.min.y, .01), .8, .6);
      else { const intensity = .2 + cloud.intensity[sample[j]] * .8; color.setRGB(intensity, intensity, intensity); }
      colors[j * 3] = color.r; colors[j * 3 + 1] = color.g; colors[j * 3 + 2] = color.b;
    }
    geometry.attributes.color.needsUpdate = true;
  };
  recolor();
  $('viewerInfo').textContent = `${mission.project} · ${(result?.count ?? cloud.count).toLocaleString()} points · preview ${n.toLocaleString()}`;
  $('viewerEmpty').hidden = n > 0;
  $('viewerFit').onclick = () => fit(); $('viewerTop').onclick = () => fit(true);
  $('viewerColor').onchange = recolor;
  $<HTMLInputElement>('viewerPointSize').value = '2';
  $('viewerPointSize').oninput = () => { material.size = +$<HTMLInputElement>('viewerPointSize').value; };
  let measuring = false;
  let first: THREE.Vector3 | null = null, start: { x: number; y: number } | null = null;
  const ray = new THREE.Raycaster();
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(lineGeom, new THREE.LineBasicMaterial({ color: 0xa4ee34, depthTest: false }));
  line.visible = false; line.frustumCulled = false; line.renderOrder = 10; scene.add(line);
  $('viewerDistance').textContent = '';
  $('viewerMeasure').setAttribute('aria-pressed', 'false');
  $('viewerMeasure').onclick = () => {
    measuring = !measuring; first = null; line.visible = false;
    $('viewerMeasure').setAttribute('aria-pressed', String(measuring));
    $('viewerDistance').textContent = measuring ? 'اختار أول نقطة' : '';
  };
  $<HTMLButtonElement>('viewerLas').disabled = !result?.accepted;
  $('viewerLas').onclick = () => downloadMissionLas(mission);
  const canvas = renderer.domElement;
  canvas.onpointerdown = event => { start = { x: event.clientX, y: event.clientY }; };
  canvas.onpointerup = event => {
    if (!measuring || !start || event.button !== 0 || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
    const rect = canvas.getBoundingClientRect();
    ray.params.Points!.threshold = Math.min(.12, camera.position.distanceTo(orbit.target) * .009);
    ray.setFromCamera(new THREE.Vector2(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height), camera);
    const hit = ray.intersectObject(points).find(candidate => candidate.index !== undefined);
    if (!hit) { $('viewerDistance').textContent = 'اختار نقطة ظاهرة في السحابة'; return; }
    const picked = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute, hit.index!);
    if (!first) { first = picked; line.visible = false; $('viewerDistance').textContent = 'اختار النقطة الثانية'; return; }
    const path = lineGeom.attributes.position;
    path.setXYZ(0, first.x, first.y, first.z); path.setXYZ(1, picked.x, picked.y, picked.z);
    path.needsUpdate = true; line.visible = true;
    $('viewerDistance').textContent = `${first.distanceTo(picked).toFixed(3)} m`; first = null;
  };
  const stage = renderer.domElement.parentElement!;
  const resize = () => { const { width, height } = stage.getBoundingClientRect(); renderer.setSize(width, height, false); camera.aspect = width / Math.max(1, height); camera.updateProjectionMatrix(); };
  const observer = new ResizeObserver(resize); observer.observe(stage); resize();
  let frame = 0;
  const draw = () => { orbit.update(); renderer.render(scene, camera); frame = requestAnimationFrame(draw); }; draw();
  const cleanup = () => { cancelAnimationFrame(frame); observer.disconnect(); canvas.onpointerdown = canvas.onpointerup = null; lineGeom.dispose(); line.material.dispose(); orbit.dispose(); geometry.dispose(); material.dispose(); renderer.dispose(); dialog.removeEventListener('close', cleanup); };
  dialog.addEventListener('close', cleanup);
  $('closeViewer').onclick = () => dialog.close();
}

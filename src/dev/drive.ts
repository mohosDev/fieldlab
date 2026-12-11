// Test driver for scripted end-to-end runs in the browser (vite dev server only; never in builds).
// Usage from the console: await __go(__runs.gcp)  ·  await __go(__runs.rtk)
/* eslint-disable @typescript-eslint/no-explicit-any */
import { trainingBase } from '../devices/training-base';
import { groundAt } from '../shell/plan';
type P = { x: number; z: number };
interface Run { method: 'LOCAL' | 'GCP' | 'RTK'; scenario?: string; route: P[]; gcps?: [number, number][]; check?: string; base?: P; process?: boolean; stay?: boolean; openDoor?: boolean }
const w = window as any;
const q = (s: string) => document.querySelector(s) as HTMLElement;
const yieldT = () => new Promise((r) => setTimeout(r, 0));

w.__go = async ({ method, scenario = 'day', route, gcps = [], check, base, process = true, stay = false, openDoor = false }: Run) => {
  const ctx = w.__fieldlab;
  ctx.go('launcher'); q('[data-go=devices]').click(); q('[data-dev=slam]').click();
  (q('#projectName') as HTMLInputElement).value = `CL_${method}_${Date.now().toString().slice(-5)}`; q('#toCategories').click();
  q('#techSkip').click(); q(`[data-w=villa][data-s=${scenario}]`).click(); q('#toBriefing').click(); q('#briefStart').click();
  ['#ckBattery', '#ckStorage'].forEach((s) => q(s + ' button').click()); q('#ckMount [data-v=handheld]').click(); q('#toPlan').click();
  const m = ctx.mission;
  q(`#planMethod [data-v=${method}]`).click();
  m.plan.route = [m.world.gate, ...route];
  m.plan.gcps = gcps.map(([x, z], i) => ({ id: 'GCP' + (i + 1), x, z, y: groundAt(ctx, x, z) }));
  m.plan.checkPointId = check;
  if (base) m.plan.base = trainingBase(base.x, groundAt(ctx, base.x, base.z), base.z);
  q('#toField').click(); await yieldT();
  const F = w.__field;
  const pump = async (s: number) => { for (let t = 0; t < s; t += 0.1) { ctx.frame(0.1); if (((t * 10) | 0) % 5 === 0) await yieldT(); } };
  const walkTo = async (pts: P[]) => { F.walk(pts); let n = 0; while (F.walking && n < 8000) { ctx.frame(0.1); n++; if (n % 5 === 0) await yieldT(); } };
  (q('#baseBrief') as HTMLDialogElement).close();
  // Doors are prepared before recording: changing the scene while recording is a fault.
  if (openDoor) { await walkTo([{ x: 0, z: 14 }, { x: 0, z: 5.6 }]); F.door(); await walkTo([{ x: 0, z: 14 }, { x: 0, z: 21 }]); }
  F.connect(); F.quickStart(); await pump(.5);
  if (stay) return { state: F.state };
  for (const p of route) {
    await walkTo([p]);
    const gcp = m.plan.gcps.find((g: any) => Math.hypot(g.x - p.x, g.z - p.z) < .05);
    if (gcp && method === 'GCP') { F.observe(); await pump(1.6); F.grab(); await pump(3.2); }
  }
  await pump(1); F.stop(); await pump(3); F.copyAll();
  for (let i = 0; i < 600 && F.state === 'copying'; i++) { ctx.frame(0.1); if (i % 10 === 0) await yieldT(); }
  for (let i = 0; i < 300 && q('#s-transfer').hidden; i++) { F.finish(); await new Promise((r) => setTimeout(r, 100)); }
  if (!process) return { obs: m.field.obs.length, points: m.field.cloud.count };
  // Processing stages wait 30 s each by design; skip the waits in the driver.
  const now = performance.now.bind(performance); let skew = 0; performance.now = () => now() + skew;
  const runner = setInterval(() => { skew += 31_000; }, 50);
  q('#runProcessing').click();
  for (let i = 0; i < 400 && !m.processing?.processedAt; i++) await new Promise((r) => setTimeout(r, 100));
  await new Promise((r) => setTimeout(r, 400)); clearInterval(runner); performance.now = now;
  const r = m.processing;
  return { accepted: r?.accepted, count: r?.count, surfaceMm: r?.surfaceRms && +(r.surfaceRms * 1000).toFixed(2), checkMm: r?.rms && +(r.rms * 1000).toFixed(2),
    issues: r?.issues, fix: m.field.gnssFix.length, obs: m.field.obs.map((o: any) => o.id) };
};

const loop: P[] = [{ x: 0, z: 14 }, { x: 13, z: 14 }, { x: 13, z: -13 }, { x: -13, z: -13 }, { x: -13, z: 14 }, { x: 0, z: 14 }, { x: 0, z: 20 }];
const gcpLoop: P[] = [{ x: 0, z: 14 }, { x: 7, z: 14 }, { x: 13, z: 14 }, { x: 13, z: 12 }, { x: 13, z: -12 }, { x: 13, z: -13 }, { x: -12, z: -13 }, { x: -13, z: -13 }, { x: -13, z: 12 }, { x: -13, z: 14 }, { x: 0, z: 14 }, { x: 0, z: 20 }];
const inside: P[] = [{ x: 0, z: 6 }, { x: 0, z: 2 }, { x: -4, z: 2 }, { x: -4, z: -2.5 }, { x: 3, z: -2.5 }, { x: 3, z: 2 }, { x: 0, z: 2 }, { x: 0, z: 6 }, { x: 0, z: 14 }];
const full = (route: P[]) => [...route.slice(0, -1), ...inside, { x: 0, z: 20 }];
// Four controls at the corners (hull ≈ 47% of the site) and an independent check by the entrance.
const gcps: [number, number][] = [[13, 12], [13, -12], [-12, -13], [-13, 12], [7, 14]];
w.__runs = {
  // Outside only: rejected for not covering the ground floor.
  local: { method: 'LOCAL', route: loop },
  rtk: { method: 'RTK', route: loop, base: { x: -8, z: 17 } },
  gcp: { method: 'GCP', check: 'GCP5', gcps, route: gcpLoop },
  // Door opened before recording, outside loop + ground floor: should be accepted.
  localFull: { method: 'LOCAL', openDoor: true, route: full(loop) },
  rtkFull: { method: 'RTK', openDoor: true, route: full(loop), base: { x: -8, z: 17 } },
  gcpFull: { method: 'GCP', check: 'GCP5', gcps, openDoor: true, route: full(gcpLoop) },
};
export {};

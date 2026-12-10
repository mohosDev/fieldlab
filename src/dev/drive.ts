// Test driver for scripted end-to-end runs in the browser (vite dev server only; never in builds).
/* eslint-disable @typescript-eslint/no-explicit-any */
type P = { x: number; z: number };
interface Run { world?: string; scenario?: string; method?: string; mount?: string; gcps?: number[][]; legs?: P[][]; grabs?: boolean;
  pre?: (F: any, walkTo: (p: P[]) => Promise<void>, pump: (s: number) => Promise<void>) => Promise<void>; post?: (O: any) => Promise<unknown> }
const w = window as any;
w.__go = async ({ world = 'villa', scenario = 'day', method = 'GCP', mount = 'handheld', gcps = [], pre, legs = [], grabs = true, post }: Run) => {
  const q = (s: string) => document.querySelector(s) as HTMLElement, ctx = w.__fieldlab, yieldT = () => new Promise((r) => setTimeout(r, 0));
  ctx.go('launcher'); q('[data-go=newproject]').click(); q('#toCategories').click(); q('[data-dev=slam]').click(); q('#techSkip').click();
  q(`[data-w=${world}][data-s=${scenario}]`).click(); q('#toBriefing').click(); ctx.go('prep');
  ['#ckBattery', '#ckStorage', '#ckAssemble'].forEach((s) => (q(s + ' button')).click()); q(`#ckMount [data-v=${mount}]`).click(); q('#toPlan').click();
  const m = ctx.mission;
  m.plan.route = [m.world.gate, ...legs.flat()]; m.plan.gcps = gcps.map((g, i) => ({ id: 'GCP' + (i + 1), x: g[0], z: g[1], y: g[2] ?? 0.1 }));
  q(`#planMethod [data-v=${method}]`).click();
  ctx.go('field'); const F = w.__field;
  const pump = async (s: number) => { for (let t = 0; t < s; t += 0.1) { ctx.frame(0.1); if (((t * 10) | 0) % 5 === 0) await yieldT(); } };
  const walkTo = async (pts: P[]) => { F.walk(pts); let n = 0; while (F.walking && n < 6000) { ctx.frame(0.1); n++; if (n % 5 === 0) await yieldT(); } };
  if (pre) await pre(F, walkTo, pump);
  F.quickStart(); const deg: number[] = [];
  for (let i = 0; i < legs.length; i++) { await walkTo(legs[i]); deg.push(F.degeneracy); if (grabs && i < gcps.length) { await pump(0.3); F.grab(); await pump(1.5); } }
  await pump(1); F.stop(); await pump(3); F.finish(); const dev = m.field.device; q('#xferUsb [data-u="2"]').click(); q('#xferCopy').click();
  for (let i = 0; i < 400 && dev.state === 'copying'; i++) { ctx.frame(0.1); if (i % 10 === 0) await yieldT(); }
  q('#toOffice').click(); if (!q('#ofClean').hidden) q('#ofClean').click(); q('#runOpt').click();
  const extra = post ? await post(w.__office) : null; if (!post && method === 'GCP') q('#runFit').click();
  q('#toReport').click();
  return { extra, deg: deg.join(''), obs: m.field.obs.length, score: q('#scoreNum').textContent,
    parts: [...document.querySelectorAll('#reportStats div')].map((d) => d.textContent).join(' | '), notes: q('#reportNotes').textContent };
};
const stats = () => [...document.querySelectorAll('#fitStats div')].map((d) => d.textContent).join(' | ');
w.__adj = async (O: any) => { O.role('GCP3', 'check'); O.runFit(); const before = stats(); O.runAdj(); return { before, after: stats() }; };
w.__runs = {
  villaIn: { world: 'villa', gcps: [[12, 12], [12, -12], [-12, -12], [-12, 12], [-1, -3.85]], post: w.__adj,
    pre: async (F: any, walkTo: any) => { await walkTo([{ x: 0, z: 14 }, { x: 0, z: 5.6 }]); F.door(); await walkTo([{ x: 0, z: 14 }, { x: 0, z: 21 }]); },
    legs: [[{ x: 0, z: 14 }, { x: 12, z: 14 }, { x: 12, z: 12 }], [{ x: 13, z: 12 }, { x: 13, z: -12 }, { x: 12, z: -12 }], [{ x: 12, z: -13 }, { x: -12, z: -13 }, { x: -12, z: -12 }], [{ x: -13, z: -12 }, { x: -13, z: 12 }, { x: -12, z: 12 }],
      [{ x: 0, z: 12 }, { x: 0, z: 6 }, { x: 0, z: 2 }, { x: -1.0, z: 2 }, { x: -1.0, z: -3.85 }], [{ x: -5.45, z: -3.85 }], [{ x: -5.45, z: -2.5 }, { x: 3, z: -2.5 }, { x: 3, z: 2.5 }, { x: -5, z: 2.5 }, { x: -5.45, z: -2.5 }], [{ x: -5.45, z: -3.85 }, { x: -1.0, z: -3.85 }], [{ x: -1.0, z: 2 }, { x: 0, z: 2 }, { x: 0, z: 6 }, { x: 0, z: 14 }, { x: 0, z: 20 }]] },
};
export {};

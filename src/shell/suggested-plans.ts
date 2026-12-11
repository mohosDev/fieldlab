// Suggested route and control layout per world: a worked example the trainee can view as a popup
// and apply to the plan, or ignore and draw their own. Routes start and end at the world's gate,
// keep clear of walls and props, and pass within 2 m of every control point.
import type { WorldInfo } from '../devices/catalog';

type P = { x: number; z: number };
export interface SuggestedPlan { route: P[]; gcps: P[]; base: P; why: string[] }

const pts = (list: number[][]): P[] => list.map(([x, z]) => ({ x, z }));

export const SUGGESTED: Record<string, SuggestedPlan> = {
  villa: {
    route: pts([[0, 21], [0, 14], [13, 14], [13, -13], [-13, -13], [-13, 14], [0, 14], [0, 6], [0, 2], [-4, 2], [-4, -2.5], [3, -2.5], [3, 2], [0, 2], [0, 6], [0, 14], [0, 21]]),
    gcps: pts([[13, 12], [13, -12], [-12, -13], [-13, 12]]),
    base: { x: -8, z: 17 },
    why: ['لفة كاملة حوالين المبنى، وبعدها تدخل الدور الأرضي من الباب الأمامي وترجع من نفس الطريق.',
      'افتح الباب الأمامي قبل Start، ومتقفلوش وإنت بتسجل.',
      'أربع نقاط ربط في أركان الحديقة، فبتغطي أغلب الموقع.',
      'الرجوع لنقطة البداية بيقفل الـ loop وبيصلّح الدريفت.'],
  },
  office: {
    route: pts([[-40, 0], [-33, 0], [-30, -5.2], [-27, -4], [-27, 4], [-30, 5], [-33, 0], [-25, 0], [22, 0], [25, -1], [25, -6], [28, -6], [28, -2], [23.6, -0.7], [23.6, 0.7], [25, 6], [28, 6], [28, 1], [22, 0.5], [-25, 0], [-33, 0], [-40, 0]]),
    gcps: pts([[-30, -5.2], [-30, 5], [25, -6], [25, 6]]),
    base: { x: -42, z: 5 },
    why: ['لف اللوبي الأول وهو غني بالتفاصيل، فالجهاز بيثبت قبل ما يدخل الممر.',
      'امشي في الممر ببطء: الحيطان السادة بتعمل Degeneracy.',
      'ادخل الأوضتين اللي في الآخر، وارجع بنفس الممر لحد اللوبي عشان الـ loop.',
      'نقطتين ربط في اللوبي ونقطتين في الأوض، يعني على طرفي المبنى.'],
  },
  tunnel: {
    route: pts([[-44, 0], [-38, 0], [0, 0], [0, 3], [-1.5, 5], [0, 3], [0, 0], [38, 0], [-38, 0], [-44, 0]]),
    gcps: pts([[-38, 1.5], [-12, -1.5], [12, 1.5], [38, -1.5]]),
    base: { x: -42, z: 6 },
    why: ['النفق متكرر وطويل، فالدريفت بيزيد على طوله. امشي بهدوء.',
      'خش غرفة التفتيش في النص، وبعدها كمّل لآخر النفق وارجع.',
      'نقاط الربط متوزعة على طول النفق، بالتبادل بين الجنبين.'],
  },
  street: {
    route: pts([[-58, 0], [-56, -4.6], [56, -4.6], [56, 4.6], [-56, 4.6], [-58, 0]]),
    gcps: pts([[-50, -5], [50, -5], [50, 5], [-50, 5]]),
    base: { x: -58, z: -2 },
    why: ['امشي على رصيف ورجّع على الرصيف التاني، فبتشوف الواجهتين من زاويتين.',
      'استنى العربيات المركونة تبان كويس، ومتقفش جنب عواميد النور.',
      'نقاط الربط في أطراف الشارع الأربعة.'],
  },
  site: {
    route: pts([[0, 30], [0, 24], [26, 24], [26, -24], [-28, -24], [-28, 24], [0, 24], [0, 30]]),
    gcps: pts([[24, 22], [24, -22], [-26, -22], [-26, 14]]),
    base: { x: -8, z: 26 },
    why: ['لفة واسعة جوه السور حوالين الهيكل والأكوام والحفرة.',
      'خلي الأكوام على جنبك وإنت ماشي، عشان تتمسح من أكتر من زاوية لحساب الحجم.',
      'أربع نقاط ربط قرب أركان السور.'],
  },
  tank: {
    route: pts([[0, 12], [0, 8], [0, 4], [4.5, 1], [1.5, -4.5], [-1.5, -4.5], [-4.5, 1], [0, 4], [0, 8], [0, 12]]),
    gcps: pts([[4.8, 3], [3, -5], [-3, -5], [-4.8, 3]]),
    base: { x: 6, z: 12 },
    why: ['ادخل من فتحة الخزان، ولف جوه حوالين الأعمدة، واخرج من نفس الفتحة.',
      'المكان مقفول وكله معدن: امشي ببطء ولف بالراحة.',
      'أربع نقاط ربط على أرضية الخزان.'],
  },
};

/** The suggestion drawn as a small schematic: work areas, route, control triangles, base, start gate. */
export function suggestionSvg(world: WorldInfo, plan: SuggestedPlan, method: 'LOCAL' | 'GCP' | 'RTK') {
  const { x0, x1, z0, z1 } = world.view, w = 640, h = Math.round(w * (z1 - z0) / (x1 - x0));
  const X = (x: number) => ((x - x0) / (x1 - x0)) * w, Z = (z: number) => ((z - z0) / (z1 - z0)) * h;
  const areas = world.areas.filter(a => a.y[0] < 0).map(a =>
    `<rect x="${X(a.rect[0])}" y="${Z(a.rect[2])}" width="${X(a.rect[1]) - X(a.rect[0])}" height="${Z(a.rect[3]) - Z(a.rect[2])}" class="sg-area${a.required ? '' : ' opt'}"/>`).join('');
  const route = `<polyline class="sg-route" points="${plan.route.map(p => `${X(p.x)},${Z(p.z)}`).join(' ')}"/>`;
  const gcps = method === 'GCP' ? plan.gcps.map((p, i) => {
    const x = X(p.x), y = Z(p.z);
    return `<path class="sg-gcp" d="M${x} ${y - 9}L${x + 8} ${y + 6}L${x - 8} ${y + 6}Z"/><text x="${x}" y="${y - 13}" class="sg-label">GCP${i + 1}</text>`;
  }).join('') : '';
  const base = method === 'RTK' ? `<circle class="sg-base" cx="${X(plan.base.x)}" cy="${Z(plan.base.z)}" r="8"/><text x="${X(plan.base.x)}" y="${Z(plan.base.z) - 13}" class="sg-label">BASE</text>` : '';
  const gate = `<rect class="sg-gate" x="${X(world.gate.x) - 7}" y="${Z(world.gate.z) - 7}" width="14" height="14"/>`;
  return `<svg viewBox="0 0 ${w} ${h}" class="sg-map" role="img" aria-label="المسار المقترح">${areas}${route}${gcps}${base}${gate}</svg>`;
}

import { MT60, Q15_HEADS, type LidarHead } from '../core/slam/lidar-pattern';
import { DEV } from '../app/channel';

// Training categories. Each brings its sensor spec, the environments it works in, and its worlds.
// shortcut: SLAM Scanner numbers are representative of handheld spinning-LiDAR units, not one product's datasheet.
export interface SlamSpec {
  heads?: LidarHead[]; hFov?: number; nominalPointRate?: number;
  channels: number; vFov: [number, number]; azSamples: number; sweepHz: number;
  minRange: number; maxRange: number; rangeNoiseM: number;
  batteryMin: number; storageGB: number; mbPerMin: number; poleHeight: number;
}
export type Env = 'indoor' | 'outdoor' | 'utility' | 'concrete' | 'confined';
export const ENV_LABEL: Record<Env, string> = { indoor: 'Indoor · داخلي', outdoor: 'Outdoor · خارجي', utility: 'Utility · مرافق', concrete: 'Concrete · خرسانة', confined: 'أماكن مقفولة' };

export interface Device {
  id: string; name: string; family: string; img: string;
  blurb: string; available: boolean; envs: Env[]; slam?: SlamSpec;
}

const svg = (body: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90" fill="none" stroke="#0B0B0B" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`)}`;
const L = '#B8F03C', P = '#fff';

export const DEVICES: Device[] = [
  {
    id: 'slam', name: 'Q15 · SLAM Scanner', family: 'SLAM · محمول', img: 'img/q15.png', available: true, envs: ['indoor', 'outdoor'],
    blurb: 'جهاز Q15 قطعة واحدة، للمسح باليد أثناء المشي. الجهاز بيبني الخريطة ويحدد مكانه في نفس الوقت.',
    slam: { heads: Q15_HEADS, hFov: MT60.horizontalFovDeg, nominalPointRate: 4 * MT60.pointsPerSecond, channels: 12, vFov: [-30, 30], azSamples: 80, sweepHz: 5, minRange: 0.5, maxRange: MT60.rangeMetres, rangeNoiseM: MT60.precisionMetres, batteryMin: 90, storageGB: 256, mbPerMin: 180, poleHeight: 1.25 },
  },
  { id: 'tls', name: 'Fixed Laser Scanner', family: 'TLS · ثابت', img: 'img/cat/tls.png', available: false, envs: ['indoor', 'outdoor'], blurb: 'وقفات على ترايبود، وتداخل بين الوقفات، وربط. أعلى دقة وكثافة.' },
  {
    id: 'mms', name: 'Mobile Mapping', family: 'MMS · على عربية', available: false, envs: ['outdoor'], blurb: 'رفع الطرق والشوارع والممرات من عربية ماشية، مع GNSS و IMU.',
    img: svg(`<rect x="14" y="42" width="84" height="24" fill="${P}"/><path d="M26 42 L36 28 H76 L86 42" fill="${P}"/><circle cx="34" cy="68" r="8" fill="${P}"/><circle cx="80" cy="68" r="8" fill="${P}"/><rect x="48" y="14" width="18" height="14" fill="${L}"/><path d="M57 14 V8"/><path d="M66 20 L104 10 M66 22 L106 28" stroke="${L}" stroke-width="4"/><path d="M66 20 L104 10 M66 22 L106 28" stroke-width="1"/>`),
  },
  {
    id: 'drone', name: 'Drone · LiDAR / Photo', family: 'UAV · جوي', available: false, envs: ['outdoor'], blurb: 'خطة طيران، وتداخل صور، ونقاط تحكم أرضية. مساحات كبيرة في وقت قليل.',
    img: svg(`<path d="M40 40 H80 L74 52 H46 Z" fill="${P}"/><path d="M40 42 L22 30 M80 42 L98 30 M44 50 L26 60 M76 50 L94 60"/><ellipse cx="20" cy="28" rx="13" ry="3" fill="${L}"/><ellipse cx="100" cy="28" rx="13" ry="3" fill="${L}"/><ellipse cx="24" cy="62" rx="13" ry="3" fill="${L}"/><ellipse cx="96" cy="62" rx="13" ry="3" fill="${L}"/><path d="M60 52 V58"/><path d="M60 58 L44 86 M60 58 L76 86" stroke="${L}" stroke-width="4"/><path d="M60 58 L44 86 M60 58 L76 86" stroke-width="1"/>`),
  },
  {
    id: 'confined', name: 'Internal Inspection', family: 'Caged drone · فحص داخلي', available: false, envs: ['confined'], blurb: 'درون في قفص حماية لفحص الخزانات والمواسير والأماكن المقفولة اللي الإنسان مايدخلهاش.',
    img: svg(`<circle cx="60" cy="46" r="34" fill="${P}"/><path d="M26 46 H94 M60 12 V80 M36 22 Q60 46 36 70 M84 22 Q60 46 84 70"/><rect x="50" y="38" width="20" height="16" fill="${L}"/><circle cx="60" cy="46" r="4" fill="#0B0B0B"/>`),
  },
  {
    id: 'gpr', name: 'GPR', family: 'Ground Penetrating Radar', available: false, envs: ['utility', 'concrete'], blurb: 'كشف المواسير والكابلات تحت الأرض، وتسليح الخرسانة، من غير حفر.',
    img: svg(`<path d="M8 50 H112" /><rect x="36" y="34" width="40" height="16" fill="${L}"/><circle cx="40" cy="52" r="4" fill="${P}"/><circle cx="72" cy="52" r="4" fill="${P}"/><path d="M76 34 L96 10 H104"/><path d="M8 50 H112 V86 H8 Z" fill="${P}" stroke-width="0"/><path d="M14 78 Q38 60 56 70 T110 66" stroke-dasharray="4 4"/><path d="M24 72 Q56 56 88 72" stroke="${L}" stroke-width="4"/><path d="M24 72 Q56 56 88 72" stroke-width="1"/><path d="M8 50 H112"/>`),
  },
  {
    id: 'ts', name: 'Total Station', family: 'Total station · توتال', available: false, envs: ['indoor', 'outdoor'], blurb: 'نقاط تحكم، وترافرس، وتوقيع. أساس أي ربط دقيق.',
    img: svg(`<path d="M60 52 L36 88 M60 52 L84 88 M60 52 V88"/><rect x="44" y="40" width="32" height="12" fill="${P}"/><path d="M46 40 V18 H74 V40" fill="${P}"/><rect x="52" y="22" width="16" height="12" fill="${L}"/><path d="M68 28 L110 20" stroke="${L}" stroke-width="4"/><path d="M68 28 L110 20" stroke-width="1"/>`),
  },
  {
    id: 'gnss', name: 'GNSS RTK', family: 'GNSS · أقمار صناعية', available: false, envs: ['outdoor'], blurb: 'Base و Rover، وتصحيحات CORS، ودقة سنتيمترات في الأماكن المفتوحة.',
    img: svg(`<path d="M60 40 V88"/><ellipse cx="60" cy="32" rx="18" ry="8" fill="${L}"/><path d="M42 32 Q60 14 78 32" fill="${P}"/><rect x="66" y="54" width="14" height="20" fill="${P}"/><path d="M18 10 l8 4 M98 8 l-8 5 M14 24 l9 2" /><circle cx="14" cy="10" r="3" fill="${L}"/><circle cx="104" cy="6" r="3" fill="${L}"/>`),
  },
];

/** An area the brief asks you to cover: horizontal rect + height band of the device. */
export interface Area { name: string; rect: [number, number, number, number]; y: [number, number]; required: boolean }
export interface WorldInfo {
  id: string; img?: string; name: string; env: Env[]; blurb: string; area: number; available: boolean;
  gate: { x: number; z: number }; view: { x0: number; x1: number; z0: number; z1: number };
  areas: Area[]; goals: string[]; tips: string[]; target: number; // required final accuracy (m)
  hullMin: number; // GCP spread considered good (share of area); long thin buildings can't reach a villa's value
  scenarios: { id: string; name: string; available: boolean }[];
}

const SOON = { area: 0, target: 0.03, hullMin: 0.35, gate: { x: 0, z: 0 }, view: { x0: 0, x1: 1, z0: 0, z1: 1 }, areas: [], goals: [], tips: [], scenarios: [], available: false };
const day = (name = 'نهار') => [{ id: 'day', name, available: true }];

/** Every world once; devices list which of them make sense for that instrument. */
const WORLDS: Record<string, WorldInfo> = Object.fromEntries(([
    {
      id: 'villa', img: 'img/learn/villa-floorplan.jpg', name: 'فيلا وحديقة', env: ['outdoor', 'indoor'], available: true,
      blurb: 'مبنى دورين بباب وسلم وبلكونة، وحديقة مقفولة بسور. بتربط الخارجي بالداخلي من الباب. مناسب لأول رفع.',
      area: 40 * 36, target: 0.03, hullMin: 0.35, gate: { x: 0, z: 21 }, view: { x0: -24, x1: 24, z0: -20, z1: 26 },
      areas: [
        { name: 'الخارج حوالين المبنى', rect: [-20, 20, -16, 20], y: [-1, 2.6], required: true },
        { name: 'الدور الأرضي من جوه', rect: [-5.8, 5.8, -4.3, 4.3], y: [-1, 2.6], required: true },
        { name: 'الدور التاني (السلم)', rect: [-5.8, 5.8, -4.3, 4.3], y: [3.5, 6], required: false },
      ],
      goals: ['رفع كامل للمبنى من بره والدور الأرضي من جوه. الدور التاني من السلم ميزة إضافية.', 'خطأ تحقق أقل من <b>1 سم</b> وفق شروط المهمة التدريبية.', 'في GCP، ارصد <b>3 نقاط Control ونقطة Check مستقلة</b> على الأقل.', 'ارجع لنقطة البداية (Loop) عشان الدريفت يتصلح.', 'سلّم ملف <b>LAS</b> متربط وتقرير.'],
      tips: ['الباب الأمامي مقفول: افتحه (<kbd>E</kbd>) <b>قبل</b> ما تبدأ التسجيل، لأن أي تغيير في المكان أثناء الرفع بيبوّظ المطابقة.', 'عدّي الباب ببطء ووشّك ناحية الأوضة، والسلم كمان ببطء.'],
      scenarios: [{ id: 'day', name: 'نهار · فاضي', available: true }, { id: 'crowd', name: 'ناس ماشيين (ghosting)', available: true }, { id: 'night', name: 'ليل', available: true }],
    },
    {
      id: 'office', name: 'مبنى إداري · ممر طويل', env: ['indoor'], available: true,
      blurb: 'لوبي، وممر طويل 50 م حيطانه سادة، وأوض في الآخر. أصعب حاجة للـ SLAM: الممر الفاضي (degeneracy).',
      area: 70 * 16, target: 0.05, hullMin: 0.15, gate: { x: -40, z: 0 }, view: { x0: -44, x1: 32, z0: -12, z1: 12 },
      areas: [
        { name: 'اللوبي', rect: [-34, -25, -5, 5], y: [-1, 2.6], required: true },
        { name: 'الممر', rect: [-25, 22, -1.3, 1.3], y: [-1, 2.6], required: true },
        { name: 'الأوض في آخر الممر', rect: [22, 30, -6, 6], y: [-1, 2.6], required: true },
      ],
      goals: ['رفع اللوبي والممر كله والأوضتين اللي في الآخر.', 'دقة نهائية أحسن من <b>5 سم</b> (جوه مبنى من غير GNSS).', 'نقاط تحكم جوه المبنى (متقاسة بتوتال ستيشن): في اللوبي، وفي نص الممر، وفي الأوض.', 'ارجع للوبي من نفس الممر عشان تقفل الـ Loop.'],
      tips: ['الممر الفاضي بيخلي الـ SLAM مش عارف هو اتحرك قد إيه على طوله (degeneracy). امشي ببطء، وبص على الأبواب والتفاصيل، وحط نقطة تحكم في النص.', 'مفيش GNSS جوه: RTK مش هيشتغل هنا.'],
      scenarios: [{ id: 'day', name: 'يوم عادي · فاضي', available: true }],
    },
    {
      id: 'tunnel', name: 'نفق خدمات', env: ['indoor', 'utility'], available: true,
      blurb: 'نفق خرساني طوله 80 م فيه مواسير وكابلات، وغرفة تفتيش في النص. تكرار ومفيش GNSS.',
      area: 90 * 8, target: 0.05, hullMin: 0.1, gate: { x: -44, z: 0 }, view: { x0: -46, x1: 46, z0: -10, z1: 10 },
      areas: [{ name: 'النفق', rect: [-40, 40, -2, 2], y: [-1, 2.6], required: true }, { name: 'غرفة التفتيش', rect: [-3, 3, 2, 7], y: [-1, 2.6], required: true }],
      goals: ['رفع النفق كله وغرفة التفتيش.', 'دقة أحسن من <b>5 سم</b> من غير GNSS.', 'نقاط تحكم عند المدخلين وفي غرفة التفتيش.'],
      tips: ['النفق متكرر: الأجهزة بتتوه فيه. امشي ببطء، وارجع من نفس الطريق.'],
      scenarios: day('تشغيل عادي'),
    },
    {
      id: 'street', name: 'شارع ورصيف', env: ['outdoor', 'utility'], available: true,
      blurb: 'شارع 120 م بحارتين، وأرصفة، وأعمدة إنارة، وغرف تفتيش، وعربيات راكنة، ومباني على الجانبين.',
      area: 120 * 30, target: 0.03, hullMin: 0.15, gate: { x: -58, z: 0 }, view: { x0: -62, x1: 62, z0: -18, z1: 18 },
      areas: [{ name: 'الشارع والأرصفة', rect: [-60, 60, -9, 9], y: [-1, 3], required: true }],
      goals: ['رفع الشارع والأرصفة والواجهات.', 'غرف التفتيش وأعمدة الإنارة لازم تبان واضحة.'],
      tips: ['الشارع مفتوح للسما: GNSS بيشتغل كويس هنا.'],
      scenarios: day(),
    },
    {
      id: 'site', name: 'موقع إنشاء', env: ['outdoor', 'concrete'], available: true,
      blurb: 'هيكل خرساني دورين تحت الإنشاء، وأعمدة وبلاطات، وأكوام ردم، وحفرة أساسات، وسقالات.',
      area: 70 * 60, target: 0.03, hullMin: 0.3, gate: { x: 0, z: 30 }, view: { x0: -36, x1: 36, z0: -30, z1: 34 },
      areas: [{ name: 'حوالين الهيكل', rect: [-30, 30, -26, 26], y: [-3, 3], required: true }, { name: 'جوه الدور الأرضي', rect: [-10, 10, -7, 7], y: [-1, 3], required: false }],
      goals: ['رفع الهيكل والأكوام والحفرة.', 'احسب حجم الأكوام التلاتة من السحابة (تبويب الاستخراج).'],
      tips: ['الأرض مش مستوية: انتبه للحفرة.'],
      scenarios: day(),
    },
    {
      id: 'tank', name: 'خزان أسطواني', env: ['confined'], available: true,
      blurb: 'خزان صلب قطره 14 م وارتفاعه 10 م، بفتحة دخول واحدة، وسلم ودعامات جوه.',
      area: 154, target: 0.02, hullMin: 0.2, gate: { x: 0, z: 12 }, view: { x0: -10, x1: 10, z0: -10, z1: 14 },
      areas: [{ name: 'جوه الخزان', rect: [-7, 7, -7, 7], y: [-1, 10], required: true }],
      goals: ['تغطية جدران الخزان والسقف والأرضية من جوه.', 'كشف أي تشوّه أو تآكل في الجدار (قريبًا).'],
      tips: ['مكان مقفول ومفيش إضاءة: الكاميرا مش هتساعد.'],
      scenarios: day('فاضي · مقفول'),
    },
    { id: 'heritage', name: 'حارة تراثية', env: ['outdoor'], blurb: 'تفاصيل وزخارف، وحواري ضيقة، وناس.', ...SOON },
  ] as WorldInfo[]).map((w) => [w.id, w]));

/** Released in production; the dev channel opens every world that's built. */
const RELEASED = new Set(['slam:villa', 'slam:office']);
const pick = (dev: string, ids: string[]) => ids.map((id) => ({ ...WORLDS[id], available: WORLDS[id].available && (DEV || RELEASED.has(`${dev}:${id}`)) }));

/** Worlds per training category; only listed where they make sense for that kind of instrument. */
export const WORLDS_BY_DEVICE: Record<string, WorldInfo[]> = {
  slam: pick('slam', ['villa', 'office', 'tunnel', 'site', 'heritage']),
  tls: pick('tls', ['villa', 'site', 'tunnel', 'heritage']),
  mms: pick('mms', ['street']),
  drone: pick('drone', ['site', 'villa', 'street']),
  confined: pick('confined', ['tank']),
  gpr: pick('gpr', ['street', 'site']),
  ts: pick('ts', ['villa', 'site', 'office']),
  gnss: pick('gnss', ['villa', 'street', 'site']),
};

/** Is a pose inside an area? */
export const inArea = (a: Area, p: { x: number; y: number; z: number }) => p.x > a.rect[0] && p.x < a.rect[1] && p.z > a.rect[2] && p.z < a.rect[3] && p.y > a.y[0] && p.y < a.y[1];

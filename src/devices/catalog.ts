// Training categories. Each brings its sensor spec, the environments it works in, and its worlds.
// shortcut: SLAM Scanner numbers are representative of handheld spinning-LiDAR units, not one product's datasheet.
export interface SlamSpec {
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
    id: 'slam', name: 'SLAM Scanner', family: 'SLAM · محمول', img: '/img/cat/slam.png', available: true, envs: ['indoor', 'outdoor'],
    blurb: 'رفع وإنت ماشي، باليد أو على الظهر. الجهاز بيبني الخريطة ويحدد مكانه في نفس الوقت.',
    slam: { channels: 16, vFov: [-55, 85], azSamples: 240, sweepHz: 5, minRange: 0.5, maxRange: 70, rangeNoiseM: 0.012, batteryMin: 90, storageGB: 256, mbPerMin: 180, poleHeight: 1.25 },
  },
  { id: 'tls', name: 'Fixed Laser Scanner', family: 'TLS · ثابت', img: '/img/cat/tls.png', available: false, envs: ['indoor', 'outdoor'], blurb: 'وقفات على ترايبود، وتداخل بين الوقفات، وربط. أعلى دقة وكثافة.' },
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

export interface WorldInfo { id: string; img?: string; name: string; env: Env[]; blurb: string; area: number; bounds: [number, number, number, number]; available: boolean; scenarios: { id: string; name: string; available: boolean }[] }

/** Worlds per training category; only listed where they make sense for that kind of instrument. */
export const WORLDS_BY_DEVICE: Record<string, WorldInfo[]> = {
  slam: [
    {
      id: 'villa', img: '/img/learn/villa-floorplan.jpg', name: 'فيلا وحديقة', env: ['outdoor', 'indoor'], available: true,
      blurb: 'مبنى دورين بسلم وبلكونة وحديقة مقفولة بسور. بتربط الخارجي بالدور الأرضي من الباب. مناسب لأول رفع.',
      area: 40 * 36, bounds: [-20, 20, -16, 20],
      scenarios: [{ id: 'day', name: 'نهار · فاضي', available: true }, { id: 'crowd', name: 'ناس ماشيين (ghosting)', available: false }, { id: 'night', name: 'ليل', available: false }],
    },
    { id: 'office', name: 'مبنى إداري متعدد الأدوار', env: ['indoor'], available: false, blurb: 'سلالم، وممرات طويلة فقيرة في الملامح، وربط الأدوار ببعض.', area: 0, bounds: [0, 0, 0, 0], scenarios: [] },
    { id: 'tunnel', name: 'نفق خدمات', env: ['indoor'], available: false, blurb: 'أصعب بيئة للـ SLAM: تكرار ومفيش GNSS.', area: 0, bounds: [0, 0, 0, 0], scenarios: [] },
    { id: 'heritage', name: 'حارة تراثية', env: ['outdoor'], available: false, blurb: 'تفاصيل وزخارف، وحواري ضيقة، وناس.', area: 0, bounds: [0, 0, 0, 0], scenarios: [] },
    { id: 'site', name: 'موقع إنشاء', env: ['outdoor'], available: false, blurb: 'أعمدة وحديد، ومعدات بتتحرك، ورفع تقدم الأعمال.', area: 0, bounds: [0, 0, 0, 0], scenarios: [] },
  ],
};

// Device catalog. Each device brings its own sensor spec and the worlds it trains on.
// shortcut: R8+ numbers are representative placeholders until checked against the datasheet.
export interface SlamSpec {
  channels: number; vFov: [number, number]; azSamples: number; sweepHz: number;
  minRange: number; maxRange: number; rangeNoiseM: number;
  batteryMin: number; storageGB: number; mbPerMin: number; poleHeight: number;
}
export interface Device {
  id: string; name: string; family: 'SLAM' | 'TLS' | 'Drone' | 'Total station' | 'GNSS';
  blurb: string; available: boolean; maps: string[]; slam?: SlamSpec;
}

export const DEVICES: Device[] = [
  {
    id: 'r8plus', name: 'OmniSLAM R8+', family: 'SLAM', available: true, maps: ['villa'],
    blurb: 'ماسح SLAM محمول باليد أو على الظهر. بترفع وإنت ماشي.',
    slam: { channels: 16, vFov: [-55, 85], azSamples: 240, sweepHz: 5, minRange: 0.5, maxRange: 70, rangeNoiseM: 0.012, batteryMin: 90, storageGB: 256, mbPerMin: 180, poleHeight: 1.25 },
  },
  { id: 'tls', name: 'Terrestrial Laser Scanner', family: 'TLS', available: false, maps: [], blurb: 'ماسح ثابت على ترايبود. وقفات، وتداخل، وربط.' },
  { id: 'drone', name: 'LiDAR / Photogrammetry Drone', family: 'Drone', available: false, maps: [], blurb: 'رفع جوي: خطة طيران، وتداخل صور، و GCPs.' },
  { id: 'ts', name: 'Total Station', family: 'Total station', available: false, maps: [], blurb: 'نقاط تحكم، وترافرس، وتوقيع.' },
  { id: 'gnss', name: 'GNSS RTK', family: 'GNSS', available: false, maps: [], blurb: 'Base و Rover، وتصحيحات، ودقة.' },
];

export interface WorldInfo { id: string; name: string; blurb: string; area: number; bounds: [number, number, number, number]; scenarios: { id: string; name: string; available: boolean }[] }
export const WORLDS: Record<string, WorldInfo> = {
  villa: {
    id: 'villa', name: 'فيلا وحديقة', blurb: 'مبنى دورين بسلم وبلكونة وحديقة مقفولة بسور. مناسب لأول رفع.',
    area: 40 * 36, bounds: [-20, 20, -16, 20],
    scenarios: [
      { id: 'day', name: 'نهار · فاضي', available: true },
      { id: 'crowd', name: 'ناس ماشيين (ghosting)', available: false },
      { id: 'night', name: 'ليل', available: false },
    ],
  },
};

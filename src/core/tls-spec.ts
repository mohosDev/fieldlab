// Scanner specifications and the settings math shown in the scanner panel.
// Point spacing is entered as millimetres at 10 m (industry convention);
// everything else (angular step, grid, points, time, file size) derives from it.

export interface ScannerModel {
  id: string;
  name: string;
  kind: 'phase' | 'pulse' | 'compact';
  minRange: number;          // m
  maxRange: number;          // m (on ~80% albedo)
  vFov: [number, number];    // elevation limits, degrees (below horizon negative)
  rangeNoiseMm: number;      // constant part, 1 sigma
  rangePpm: number;          // distance-proportional part
  angularArcsec: number;     // 1 sigma per axis
  pointsPerSecond: number;
  overheadSec: number;       // levelling, mirror spin-up, compensator
  spacingPresetsMm: number[]; // @10m
  defaultSpacingMm: number;
  cameraSec: { off: 0; on: number; hdr: number };
}

export const SCANNERS: ScannerModel[] = [
  {
    id: 'phase-x', name: 'Phase TLS · X', kind: 'phase',
    minRange: 0.6, maxRange: 130, vFov: [-60, 90],
    rangeNoiseMm: 1.0, rangePpm: 10, angularArcsec: 18,
    pointsPerSecond: 976_000, overheadSec: 20,
    spacingPresetsMm: [3.1, 6.1, 12.3, 24.5, 49.1], defaultSpacingMm: 12.3,
    cameraSec: { off: 0, on: 60, hdr: 180 },
  },
  {
    id: 'pulse-l', name: 'Pulse TLS · L', kind: 'pulse',
    minRange: 0.4, maxRange: 330, vFov: [-60, 90],
    rangeNoiseMm: 1.2, rangePpm: 10, angularArcsec: 8,
    pointsPerSecond: 500_000, overheadSec: 30,
    spacingPresetsMm: [1.6, 3.1, 6.3, 12.5, 25, 50], defaultSpacingMm: 6.3,
    cameraSec: { off: 0, on: 120, hdr: 300 },
  },
  {
    id: 'compact-c', name: 'Compact TLS · C', kind: 'compact',
    minRange: 0.5, maxRange: 60, vFov: [-60, 90],
    rangeNoiseMm: 4, rangePpm: 0, angularArcsec: 40,
    pointsPerSecond: 360_000, overheadSec: 10,
    spacingPresetsMm: [5, 10, 20], defaultSpacingMm: 10,
    cameraSec: { off: 0, on: 40, hdr: 90 },
  },
];

export const DEG = Math.PI / 180;

/** Angular step (radians) for a spacing given in mm at 10 m. */
export const stepRad = (spacingMm: number) => (spacingMm / 1000) / 10;

/** Grid size: columns over 360° azimuth (mirror covers both halves), rows over the vertical FOV. */
export function grid(model: ScannerModel, spacingMm: number) {
  const step = stepRad(spacingMm);
  const cols = Math.round((2 * Math.PI) / step);
  const rows = Math.round(((model.vFov[1] - model.vFov[0]) * DEG) / step);
  return { step, cols, rows, points: cols * rows };
}

/** Point spacing (mm) a given spacing setting produces at distance d (m), on a surface facing the scanner. */
export const spacingAt = (spacingMm: number, d: number) => spacingMm * (d / 10);

/** Range 1-sigma (m) at distance d before surface effects. */
export const rangeSigma = (m: ScannerModel, d: number) => (m.rangeNoiseMm + m.rangePpm * 1e-6 * d * 1000) / 1000;

export type Camera = 'off' | 'on' | 'hdr';

/** Real-world duration estimate of one station, seconds. */
export function scanTime(model: ScannerModel, spacingMm: number, camera: Camera) {
  return model.overheadSec + grid(model, spacingMm).points / model.pointsPerSecond + model.cameraSec[camera];
}

/** Approximate file size (bytes) of one structured station exported as E57 (XYZ float32 + intensity uint16, ~60% returns). */
export const fileBytes = (points: number) => Math.round(points * 0.6 * 14);

export function formatDuration(sec: number) {
  const s = Math.round(sec), m = Math.floor(s / 60), r = s % 60;
  return m ? `${m}:${String(r).padStart(2, '0')}` : `0:${String(r).padStart(2, '0')}`;
}

export function formatBytes(b: number) {
  if (b > 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b > 1e6) return `${(b / 1e6).toFixed(0)} MB`;
  return `${(b / 1e3).toFixed(0)} KB`;
}

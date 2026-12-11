import { toCrs } from '../core/slam/georef';

export const BASE_RADIO = { frequency: '450.125', protocol: 'RTCM 3.2' } as const;
export interface TrainingBase {
  x: number; y: number; z: number;
  e: number; n: number; h: number;
}
export function trainingBase(x: number, y: number, z: number): TrainingBase {
  const coordinates = toCrs({ x, y, z });
  return { x, y, z, e: +coordinates.e.toFixed(3), n: +coordinates.n.toFixed(3), h: +coordinates.h.toFixed(3) };
}

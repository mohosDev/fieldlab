// Per-return laser physics: what a single beam measures when it hits a surface.
// Pure functions so the worker and the tests share them.

export interface LaserMaterial {
  reflectivity: number;   // 0..1 albedo at the laser wavelength
  transparency: number;   // 0..1 chance the beam passes through (glass, foliage gaps)
  specular: number;       // 0..1 mirror-like: extra noise and dropouts at grazing angles
  roughness: number;      // 0..1 extra range scatter (grass, gravel)
}

export const MATERIALS: Record<string, LaserMaterial> = {
  plaster:  { reflectivity: 0.75, transparency: 0,    specular: 0.05, roughness: 0.05 },
  brick:    { reflectivity: 0.45, transparency: 0,    specular: 0.02, roughness: 0.2 },
  concrete: { reflectivity: 0.55, transparency: 0,    specular: 0.03, roughness: 0.1 },
  asphalt:  { reflectivity: 0.12, transparency: 0,    specular: 0.02, roughness: 0.15 },
  grass:    { reflectivity: 0.35, transparency: 0,    specular: 0,    roughness: 0.9 },
  foliage:  { reflectivity: 0.4,  transparency: 0.55, specular: 0,    roughness: 1 },
  bark:     { reflectivity: 0.3,  transparency: 0,    specular: 0,    roughness: 0.4 },
  glass:    { reflectivity: 0.05, transparency: 0.88, specular: 0.9,  roughness: 0 },
  metal:    { reflectivity: 0.8,  transparency: 0,    specular: 0.85, roughness: 0.05 },
  paint:    { reflectivity: 0.6,  transparency: 0,    specular: 0.4,  roughness: 0.02 },
  tile:     { reflectivity: 0.5,  transparency: 0,    specular: 0.25, roughness: 0.05 },
  wood:     { reflectivity: 0.5,  transparency: 0,    specular: 0.1,  roughness: 0.1 },
  rooftile: { reflectivity: 0.35, transparency: 0,    specular: 0.05, roughness: 0.3 },
  dark:     { reflectivity: 0.04, transparency: 0,    specular: 0.1,  roughness: 0.05 },
  target:   { reflectivity: 0.9,  transparency: 0,    specular: 0,    roughness: 0 },
};

/** Max range shrinks with low reflectivity (ranging budget ~ sqrt of albedo ratio vs the 80% spec). */
export const effectiveMaxRange = (maxRange: number, reflectivity: number) =>
  maxRange * Math.sqrt(Math.max(reflectivity, 0.01) / 0.8);

/** Recorded intensity 0..1: albedo × incidence cosine, attenuated with distance. */
export function intensity(m: LaserMaterial, cosInc: number, d: number) {
  const v = m.reflectivity * Math.max(cosInc, 0.05) / (1 + (d / 60) ** 2);
  return Math.min(1, v * 1.25);
}

/**
 * Probability that a hit produces a valid return. Weak signal (dark, far, grazing)
 * and mirror-like surfaces at grazing angles drop out.
 */
export function returnProbability(m: LaserMaterial, cosInc: number, d: number, maxRange: number) {
  if (d > effectiveMaxRange(maxRange, m.reflectivity)) return 0;
  const signal = m.reflectivity * Math.max(cosInc, 0) / (1 + (d / 60) ** 2);
  let p = signal < 0.01 ? signal / 0.01 : 1;
  if (m.specular > 0.5) p *= 0.25 + 0.75 * cosInc; // shiny surfaces send energy away from the scanner
  return Math.max(0, Math.min(1, p));
}

/** Range noise multiplier from surface effects: grazing angles, roughness, specular scatter. */
export function noiseFactor(m: LaserMaterial, cosInc: number) {
  const grazing = 1 / Math.sqrt(Math.max(cosInc, 0.08));
  return grazing * (1 + 3 * m.roughness) * (1 + 4 * m.specular * (1 - cosInc));
}

/** Seedable PRNG (mulberry32) so a station rescans identically. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample (Box–Muller). */
export function gauss(rand: () => number) {
  const u = Math.max(rand(), 1e-12), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
